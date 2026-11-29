// «توقّع أولًا»: before each instruction the student predicts the new values and flags,
// then it executes, compares, and explains every mistake.
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { lab, useLab } from './store';
import { sfx } from './sound';
import type { StepRecord } from '../core/types';
import { h2, h4 } from '../core/explain';
import { questionsFor, parseHex, type Q } from './predictLogic';

export function PredictCard() {
  const L = useLab();
  const r = L.nextRecord;
  const open = L.askPredict && !!r;
  return createPortal(<AnimatePresence>{open && r && <Card key={r.index} r={r} />}</AnimatePresence>, document.body);
}

function Card({ r }: { r: StepRecord }) {
  const L = useLab();
  const qs = useMemo(() => questionsFor(r), [r]);
  const [ans, setAns] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  const ok = (q: Q) => {
    const a = ans[q.id];
    if (q.kind === 'val') return parseHex(a ?? '') === q.answer;
    if (q.kind === 'flag') return a === String(q.answer);
    return a === 'no';
  };
  const vals = qs.filter((q) => q.kind !== 'flag');
  const flags = qs.filter((q) => q.kind === 'flag');
  const score = qs.filter(ok).length;
  const check = () => {
    setChecked(true);
    const all = score === qs.length;
    lab.answerPredict(all);
    sfx.play(all ? 'success' : 'error');
  };
  const show = (q: Q) => (q.kind === 'val' ? (q.size === 8 ? h2(q.answer) : h4(q.answer)) : q.kind === 'flag' ? (q.answer === 'U' ? '؟' : String(q.answer)) : 'لا');

  return (
    <motion.div className="modal-back predict-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="modal predict sheet" role="dialog" aria-label="توقّع أولًا"
        initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
        <header className="modal-head">
          <h2>🔮 توقّع أولًا <span className="mono instr-chip">{r.text}</span></h2>
          <span className="pred-stats mono">{L.predictStats.right}/{L.predictStats.total}</span>
          <button className="btn ghost icon" onClick={() => lab.cancelPredict()} aria-label="إغلاق">✕</button>
        </header>
        {qs.length === 0 ? (
          <p className="explain-text">هذه التعليمة لا تغيّر أي مسجّل أو ذاكرة أو فلاك. توقّع ذلك، ثم نفّذ!</p>
        ) : (
          <>
            {vals.length > 0 && (
              <div className="pred-vals">
                {vals.map((q) => (
                  <label key={q.id} className={`pred-q ${checked ? (ok(q) ? 'right' : 'wrong') : ''}`}>
                    <span className="pq-label">{q.label}</span>
                    {q.kind === 'err' ? (
                      <div className="seg" dir="ltr">
                        {[['yes', 'نعم'], ['no', 'لا، خطأ']].map(([v, t]) => (
                          <button key={v} type="button" className={ans[q.id] === v ? 'on' : ''} disabled={checked} onClick={() => setAns({ ...ans, [q.id]: v })}>{t}</button>
                        ))}
                      </div>
                    ) : (
                      <input className="mono" dir="ltr" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                        placeholder={q.size === 8 ? '00H' : '0000H'} value={ans[q.id] ?? ''} disabled={checked}
                        onChange={(e) => setAns({ ...ans, [q.id]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !checked) check(); }} />
                    )}
                    {checked && !ok(q) && <small className="pred-fix">الصحيح: <b className="mono">{show(q)}</b>. {q.why}</small>}
                  </label>
                ))}
              </div>
            )}
            {flags.length > 0 && (
              <div className="pred-flags">
                {flags.map((q) => (
                  <div key={q.id} className={`pred-flag ${checked ? (ok(q) ? 'right' : 'wrong') : ''}`}>
                    <b className="mono">{q.label}</b>
                    <div className="seg" dir="ltr">
                      {['0', '1', 'U'].map((v) => (
                        <button key={v} type="button" className={ans[q.id] === v ? 'on' : ''} disabled={checked} onClick={() => setAns({ ...ans, [q.id]: v })}>{v === 'U' ? '؟' : v}</button>
                      ))}
                    </div>
                    {checked && !ok(q) && <small className="pred-fix">الصحيح {show(q)}: {q.why}</small>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <footer className="modal-foot">
          {!checked && qs.length > 0 ? (
            <>
              <button className="btn ghost" onClick={() => lab.continueAfterPredict()}>تخطَّ ونفّذ</button>
              <button className="btn primary" onClick={check}>تحقّق</button>
            </>
          ) : (
            <>
              {checked && <span className={`pred-score ${score === qs.length ? 'good' : ''}`}>{score === qs.length ? '🎉 كل توقعاتك صحيحة!' : `${score} من ${qs.length} صحيحة`}</span>}
              <button className="btn primary" onClick={() => lab.continueAfterPredict()} autoFocus>نفّذ وشاهد ←</button>
            </>
          )}
        </footer>
      </motion.div>
    </motion.div>
  );
}
