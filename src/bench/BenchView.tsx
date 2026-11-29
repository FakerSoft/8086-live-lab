// «طاولة المختبر»: the logic analyzer (and, next layer step, the breadboard) for the current instruction.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLab, lab } from '../ui/store';
import { busTimelines, cycleAt, explainT, laneText, CYCLE_LABEL, addrText, type BusTimeline, type CycleKind } from '../core/buscycles';
import { LogicAnalyzer } from './LogicAnalyzer';
import { ViewSwitch } from '../ui/ViewSwitch';
import { Editor } from '../ui/Editor';
import { ErrorBoundary as EB } from '../ui/ErrorBoundary';

const MS_PER_T = 430;

const SIMPLIFY = [
  'الجلب المسبق يظهر كدورات منفصلة قبل التعليمة مباشرة. في المعالج الحقيقي يجري متداخلًا مع تنفيذ التعليمات السابقة، كلما فرغ بايتان في الطابور (6 بايتات).',
  'الحالات الداخلية Ti مختصرة إلى حالة أو حالتين. عددها الحقيقي في جدول توقيتات Intel أكبر.',
  'لا توجد حالات انتظار Tw: نفترض أن READY = 1 دائمًا.',
  'مواضع الحواف داخل كل حالة T تقريبية. الترتيب نفسه مطابق لورقة البيانات.',
];

/** what makes each kind of cycle different (shown for the cycles of the current instruction) */
const KIND_NOTE: Partial<Record<CycleKind, string>> = {
  memRead: 'قراءة ذاكرة: M/IO̅ = 1 و DT/R̅ = 0، و RD̅ ينخفض، والبيانات تصل من الذاكرة في T3.',
  memWrite: 'كتابة ذاكرة: M/IO̅ = 1 و DT/R̅ = 1، و WR̅ ينخفض بدل RD̅، والبيانات تخرج من المعالج مبكرًا في T2.',
  ioRead: 'قراءة منفذ: M/IO̅ = 0، والعنوان 16 بت فقط (A16–A19 = 0)، و RD̅ ينخفض.',
  ioWrite: 'كتابة منفذ: M/IO̅ = 0، والعنوان 16 بت فقط (A16–A19 = 0)، و WR̅ ينخفض.',
};

const EMPTY: BusTimeline = { cycles: [], totalT: 1 };

export function BenchView({ compact }: { compact: boolean }) {
  const L = useLab();
  const rec = L.record;
  const cursor = L.m.cursor;
  const trace = L.m.trace;
  const tls = useMemo(() => busTimelines(trace.slice(0, cursor), (a) => lab.m.mem.read8(a)), [trace, cursor, L.loadedSource]); // eslint-disable-line react-hooks/exhaustive-deps
  const tl = tls[cursor - 1] ?? EMPTY;
  const prev = tls[cursor - 2];
  const prevBus = prev?.cycles.filter((c) => c.kind !== 'idle').pop();
  const prevDTR: 0 | 1 = prevBus ? (prevBus.kind === 'memWrite' || prevBus.kind === 'ioWrite' ? 1 : 0) : 1;

  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showSimp, setShowSimp] = useState(false);
  const raf = useRef(0);

  // a new instruction: run the cursor from T0 if it was just executed, otherwise park it on the data cycle
  useEffect(() => {
    if (!rec) { setT(0); setPlaying(false); return; }
    if (lab.animating) { setT(0); setPlaying(true); return; }
    const d = tl.cycles.find((c) => c.kind !== 'fetch' && c.kind !== 'idle') ?? tl.cycles[0];
    setT(d ? d.start + 0.5 : 0);
    setPlaying(false);
  }, [rec]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = now - last; last = now;
      let done = false;
      setT((cur) => {
        const n = cur + (dt / MS_PER_T) * lab.speed;
        if (n >= tl.totalT - 0.001) { done = true; return tl.totalT - 0.001; }
        return n;
      });
      if (done) setPlaying(false); else raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, tl]);

  const cur = rec ? cycleAt(tl, t) : undefined;
  const data = tl.cycles.filter((c) => c.kind !== 'fetch' && c.kind !== 'idle');
  const fetches = tl.cycles.filter((c) => c.kind === 'fetch');

  const nowCard = cur && (
    <div className={`bench-now k-${cur.cycle.kind}`} aria-live="polite">
      <div className="bench-now-head">
        <span className="tstate mono">{cur.tState ? `T${cur.tState}` : 'Ti'}</span>
        <b>{CYCLE_LABEL[cur.cycle.kind]}</b>
        {cur.cycle.kind !== 'idle' && <span className="mono muted">{addrText(cur.cycle)}{cur.cycle.seg !== 'none' && ` · ${cur.cycle.seg}`}</span>}
      </div>
      <p>{explainT(cur.cycle, cur.tState)}</p>
      {cur.cycle.kind !== 'idle' && <p className="lane">{laneText(cur.cycle)}</p>}
    </div>
  );

  const inspector = (
    <section className="panel bench-insp">
      <header className="panel-head">
        <h2>دورات الناقل <small>Bus cycles · Minimum mode</small></h2>
        <ViewSwitch />
      </header>
      {!rec ? (
        <div className="bench-empty">اضغط «التالي» لتنفيذ أول تعليمة، وشاهد إشاراتها على الناقل.</div>
      ) : (
        <div className="bench-insp-body">
          <div className="bench-summary">
            <div className="bench-instr mono">{rec.text}</div>
            {data.length === 0 ? (
              <div className="bench-key nodata">⚡ هذه التعليمة لا تصل للذاكرة: لا توجد دورة ناقل للبيانات، فقط جلب بايتات التعليمة.</div>
            ) : (
              <div className="bench-key">
                <b>{data.length === 1 ? 'دورة ناقل واحدة للبيانات' : `${data.length} دورات ناقل للبيانات`}
                {data.length > 1 && data.every((c) => c.kind === data[0].kind) && (data[0].addr & 1) === 1 && ' (كلمة على عنوان فردي تحتاج دورتين)'}</b>
                {[...new Set(data.map((c) => c.kind))].map((k) => <span key={k} className={`kn k-${k}`}>{KIND_NOTE[k]}</span>)}
              </div>
            )}
            <div className="bench-chips">
              {tl.cycles.map((c, i) => (
                <button key={i} className={`bench-chip k-${c.kind} ${cur?.cycle === c ? 'on' : ''}`} onClick={() => { setPlaying(false); setT(c.start + 0.02); }}>
                  <b>{CYCLE_LABEL[c.kind]}</b>
                  {c.kind !== 'idle' && <span className="mono">{addrText(c)}</span>}
                </button>
              ))}
            </div>
            {fetches.length === 0 && <div className="muted small">بايتات هذه التعليمة كانت في الطابور مسبقًا (جُلبت مع التعليمة السابقة).</div>}
          </div>
          {!compact && nowCard}
        </div>
      )}
    </section>
  );
  const analyzer = (
    <section className="panel bench-la">
      <EB label="محلل الإشارات">
        <LogicAnalyzer tl={tl} prevDTR={prevDTR} t={t} setT={(v) => { setPlaying(false); setT(v); }}
          playing={playing} onPlay={() => { if (playing) setPlaying(false); else { if (t >= tl.totalT - 0.01) setT(0); setPlaying(true); } }}
          label={rec ? rec.text : '—'} dense={compact}
          simplify={
            <div className="simp-wrap">
              <button className="simp-btn" onClick={() => setShowSimp(!showSimp)} aria-expanded={showSimp} title="ما الذي بسّطناه؟"><span className="simp-tag">تبسيط</span></button>
              {showSimp && <ul className="simp-pop" onClick={() => setShowSimp(false)}>{SIMPLIFY.map((s) => <li key={s}>{s}</li>)}</ul>}
            </div>
          } />
      </EB>
    </section>
  );

  return (
    <main className={`bench ${compact ? 'compact' : ''}`}>
      {!compact && (
        <section className="panel editor-panel bench-editor">
          <header className="panel-head"><h2>البرنامج <small>Assembly</small></h2></header>
          <EB label="المحرر"><Editor /></EB>
        </section>
      )}
      {inspector}
      {analyzer}
      {compact && nowCard}
    </main>
  );
}
