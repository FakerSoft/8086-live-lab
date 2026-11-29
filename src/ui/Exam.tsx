// Exam mode: random short programs + tracing questions, graded with explanations.
import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { generateExam, type ExamItem, type ExamQ } from '../lessons/examGen';
import { Machine } from '../core/machine';
import { explainStep } from '../core/explain';
import { lab } from './store';
import { sfx } from './sound';

const parse = (s: string, digits: number) => {
  const t = (s ?? '').trim().toUpperCase().replace(/^0X/, '').replace(/H$/, '');
  if (!new RegExp(`^[0-9A-F]{1,${Math.max(digits, 4)}}$`).test(t)) return null;
  return parseInt(t, 16);
};
const fmt = (q: ExamQ) => (q.kind === 'flag' ? (q.answer === 'U' ? '؟' : String(q.answer)) : (q.answer as number).toString(16).toUpperCase().padStart(q.digits, '0') + 'H');
const correct = (q: ExamQ, a: string | undefined) => (q.kind === 'flag' ? a === String(q.answer) : parse(a ?? '', q.digits) === q.answer);

function why(item: ExamItem): string[] {
  const m = new Machine(); m.load(item.code); const recs = m.run();
  const out: string[] = [];
  const H = (v: number, d: number) => v.toString(16).toUpperCase().padStart(d, '0') + 'H';
  for (const r of recs) {
    const ea = explainStep(r).find((s) => s.kind === 'ea');
    if (ea?.detail) out.push(...ea.detail.map((d) => '   ' + d));
    const parts = r.regWrites.filter((w) => w.name !== 'FLAGS').map((w) => `${w.name}=${H(w.after, w.size === 8 ? 2 : 4)}`);
    if (r.memDiff.length) parts.push(`[${H(r.memDiff[0].addr, 5)}]=${r.memDiff.map((d) => H(d.after, 2)).join(',')}`);
    const fl = r.flagChanges.filter((c) => ['CF', 'ZF', 'SF', 'OF', 'AF', 'PF'].includes(c.flag)).map((c) => `${c.flag}=${c.after === 'U' ? '?' : c.after}`);
    out.push(`${r.text.padEnd(18)} → ${[...parts, ...fl].join('  ') || '—'}`);
  }
  return out;
}

export function ExamView({ onClose }: { onClose: () => void }) {
  const [seed, setSeed] = useState(() => Date.now() % 1_000_000);
  const exam = useMemo(() => generateExam(seed, 6), [seed]);
  const [i, setI] = useState(0);
  const [ans, setAns] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const done = i >= exam.length;
  const item = exam[i];
  const key = (k: number, j: number) => `${k}:${j}`;
  const score = exam.reduce((s, it, k) => s + it.questions.filter((q, j) => correct(q, ans[key(k, j)])).length, 0);
  const total = exam.reduce((s, it) => s + it.questions.length, 0);

  const check = () => {
    setChecked({ ...checked, [i]: true });
    const all = item.questions.every((q, j) => correct(q, ans[key(i, j)]));
    sfx.play(all ? 'flag' : 'error');
  };
  const next = () => {
    const n = i + 1;
    setI(n);
    if (n >= exam.length) setTimeout(() => sfx.play(score / total >= 0.7 ? 'success' : 'flag'), 200);
  };

  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="modal exam sheet" role="dialog" aria-label="الامتحان" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}>
        <header className="modal-head">
          <h2>📝 الامتحان</h2>
          <div className="exam-dots" aria-hidden>
            {exam.map((it, k) => {
              const st = checked[k] ? (it.questions.every((q, j) => correct(q, ans[key(k, j)])) ? 'ok' : 'bad') : k === i ? 'cur' : '';
              return <i key={k} className={st} />;
            })}
          </div>
          <button className="btn ghost icon" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <AnimatePresence mode="wait">
          {!done ? (
            <motion.div key={i} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.22 }}>
              <p className="exam-meta">السؤال {i + 1} من {exam.length} · {item.topic}</p>
              <pre className="exam-code mono" dir="ltr">{item.code}</pre>
              <p className="exam-hint">نفّذ البرنامج في ذهنك، ثم أجب عن الحالة بعد آخر تعليمة. القيم بالـ Hex.</p>
              <div className="exam-qs">
                {item.questions.map((q, j) => {
                  const k = key(i, j);
                  const st = checked[i] ? (correct(q, ans[k]) ? 'right' : 'wrong') : '';
                  return (
                    <div key={j} className={`pred-q ${st}`}>
                      <span className="pq-label">{q.label}</span>
                      {q.kind === 'flag' ? (
                        <div className="seg" dir="ltr">
                          {['0', '1', 'U'].map((v) => <button key={v} disabled={!!checked[i]} className={ans[k] === v ? 'on' : ''} onClick={() => setAns({ ...ans, [k]: v })}>{v === 'U' ? '؟' : v}</button>)}
                        </div>
                      ) : (
                        <input className="mono" dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={!!checked[i]}
                          placeholder={'0'.repeat(q.digits) + 'H'} value={ans[k] ?? ''} onChange={(e) => setAns({ ...ans, [k]: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') (checked[i] ? next() : check()); }} />
                      )}
                      {checked[i] && !correct(q, ans[k]) && <small className="pred-fix">الصحيح: <b className="mono">{fmt(q)}</b></small>}
                    </div>
                  );
                })}
              </div>
              {checked[i] && (
                <div className="calc mono exam-why" dir="ltr">{why(item).map((l, k) => <div key={k}>{l}</div>)}</div>
              )}
              <footer className="modal-foot">
                <button className="btn ghost" onClick={() => { lab.setSource(item.code); onClose(); }}>افتحه في المختبر</button>
                {!checked[i] ? <button className="btn primary" onClick={check}>صحّح</button> : <button className="btn primary" onClick={next} autoFocus>{i + 1 < exam.length ? 'التالي ←' : 'النتيجة'}</button>}
              </footer>
            </motion.div>
          ) : (
            <motion.div key="end" className="exam-end" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
              <div className={`exam-score ${score / total >= 0.7 ? 'good' : ''}`}>
                <b className="mono">{score}/{total}</b>
                <span>{score === total ? 'ممتاز! علامة كاملة 🎉' : score / total >= 0.7 ? 'أحسنت! أداء قوي.' : 'راجع الأسئلة الحمراء، ثم جرّب امتحانًا جديدًا.'}</span>
              </div>
              <ul className="exam-review">
                {exam.map((it, k) => {
                  const ok = it.questions.filter((q, j) => correct(q, ans[key(k, j)])).length;
                  return (
                    <li key={k} className={ok === it.questions.length ? 'ok' : 'bad'}>
                      <span>{it.title}</span><b className="mono">{ok}/{it.questions.length}</b>
                      <button className="btn ghost" onClick={() => { lab.setSource(it.code); onClose(); }}>شاهد التنفيذ</button>
                    </li>
                  );
                })}
              </ul>
              <footer className="modal-foot">
                <button className="btn ghost" onClick={onClose}>إغلاق</button>
                <button className="btn primary" onClick={() => { setSeed(Date.now() % 1_000_000); setI(0); setAns({}); setChecked({}); }}>امتحان جديد</button>
              </footer>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
