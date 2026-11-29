// Time machine: a scrubbable timeline of every step (touch + mouse), with change markers
// and a side-by-side "compare" view of any two steps.
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { lab, useLab } from './store';
import { hex } from './ValueTip';
import { REG16, SREG, F, type CpuSnapshot, type FlagName, type StepRecord } from '../core/types';
import { sfx } from './sound';

function markerOf(r: StepRecord): string[] {
  const m: string[] = [];
  if (r.error) m.push('err');
  if (r.memDiff.length) m.push('mem');
  if (r.flagChanges.some((c) => c.before !== c.after)) m.push('flags');
  if (r.ioDiff.length || r.bus.some((b) => b.kind === 'ioRead')) m.push('io');
  return m;
}

export function Timeline({ compact }: { compact?: boolean }) {
  const L = useLab();
  const trace = L.m.trace;
  const n = trace.length;
  const cur = L.m.cursor;
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const [compare, setCompare] = useState(false);

  const posToStep = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const f = (r.right - clientX) / r.width; // RTL: step 0 on the right
    return Math.max(0, Math.min(n, Math.round(f * n)));
  };
  const seekTo = (k: number) => { if (k !== lab.m.cursor) { lab.seek(k); sfx.tick(); } };
  const pct = (k: number) => (n ? (k / n) * 100 : 0);

  return (
    <div className={`timeline ${compact ? 'compact' : ''}`}>
      <span className="tl-label">آلة الزمن</span>
      <div
        className={`tl-track ${drag ? 'drag' : ''} ${n === 0 ? 'empty' : ''}`}
        ref={track}
        role="slider"
        aria-label="آلة الزمن"
        aria-valuemin={0}
        aria-valuemax={n}
        aria-valuenow={cur}
        tabIndex={0}
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if (!n || L.dirty) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setDrag(true);
          seekTo(posToStep(e.clientX));
        }}
        onPointerMove={(e) => { if (drag) seekTo(posToStep(e.clientX)); }}
        onPointerUp={() => setDrag(false)}
        onPointerCancel={() => setDrag(false)}
        onKeyDown={(e) => {
          if (e.key === 'Home') seekTo(0);
          if (e.key === 'End') seekTo(n);
        }}
      >
        <div className="tl-rail" />
        <motion.div className="tl-fill" animate={{ width: `${pct(cur)}%` }} transition={{ type: 'spring', stiffness: 400, damping: 40 }} />
        {trace.map((r, i) => {
          const mk = markerOf(r);
          return (
            <div key={i} className={`tl-tick ${i < cur ? 'past' : ''}`} style={{ right: `${pct(i + 1)}%` }} title={`${i + 1}: ${r.text}`}>
              {mk.map((k, j) => <i key={k} className={`tl-mark ${k}`} style={{ top: -6 - j * 5 }} />)}
            </div>
          );
        })}
        <motion.div className="tl-thumb" animate={{ right: `${pct(cur)}%` }} transition={{ type: 'spring', stiffness: 500, damping: 40 }}>
          <span className="mono">{cur}</span>
        </motion.div>
      </div>
      <button className="btn ghost tl-compare" onClick={() => setCompare(true)} disabled={n === 0 || L.dirty} title="قارن بين خطوتين">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 2v20" /></svg>
        <span>قارن</span>
      </button>
      {createPortal(<AnimatePresence>{compare && <CompareModal onClose={() => setCompare(false)} />}</AnimatePresence>, document.body)}
    </div>
  );
}

// ── compare two steps ───────────────────────────────────────
function cpuAt(trace: StepRecord[], k: number, initial: CpuSnapshot): CpuSnapshot {
  return k === 0 ? (trace[0]?.before ?? initial) : trace[k - 1].after;
}
function memAt(trace: StepRecord[], addr: number, k: number, now: (a: number) => number, cursor: number): number {
  // value after step k: last write with index < k, else the value before the first write after k, else current
  for (let i = k - 1; i >= 0; i--) { const d = trace[i].memDiff.find((x) => x.addr === addr); if (d) return d.after; }
  for (let i = k; i < trace.length; i++) { const d = trace[i].memDiff.find((x) => x.addr === addr); if (d) return d.before; }
  void cursor;
  return now(addr);
}

const FLAG_LIST: FlagName[] = ['OF', 'DF', 'IF', 'TF', 'SF', 'ZF', 'AF', 'PF', 'CF'];

function CompareModal({ onClose }: { onClose: () => void }) {
  const L = useLab();
  const trace = L.m.trace;
  const n = trace.length;
  const [a, setA] = useState(Math.max(0, L.m.cursor - 1));
  const [b, setB] = useState(Math.min(n, Math.max(L.m.cursor, 1)));
  const init = L.m.snapshot();
  const A = cpuAt(trace, a, init), B = cpuAt(trace, b, init);
  const addrs = useMemo(() => {
    const s = new Set<number>();
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let i = lo; i < hi; i++) trace[i].memDiff.forEach((d) => s.add(d.addr));
    return [...s].sort((x, y) => x - y);
  }, [a, b, trace]);
  const now = (x: number) => L.m.mem.read8(x);

  const rows: [string, number, number, 16 | 8][] = [
    ...REG16.map((r, i) => [r, A.regs[i], B.regs[i], 16] as [string, number, number, 16]),
    ...SREG.map((r, i) => [r, A.sregs[i], B.sregs[i], 16] as [string, number, number, 16]),
    ['IP', A.ip, B.ip, 16],
    ['FLAGS', A.flags, B.flags, 16],
  ];
  const stepLabel = (k: number) => (k === 0 ? 'البداية' : `بعد ${k}: ${trace[k - 1].text}`);
  const fv = (c: CpuSnapshot, f: FlagName) => ((c.undef >> F[f]) & 1 ? '?' : String((c.flags >> F[f]) & 1));

  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="modal compare" role="dialog" aria-label="مقارنة خطوتين" initial={{ y: 24, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 16, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>قارن بين خطوتين</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <div className="cmp-pickers">
          {([['A', a, setA], ['B', b, setB]] as const).map(([name, val, set]) => (
            <label key={name} className={`cmp-pick ${name}`}>
              <b>{name}</b>
              <input type="range" min={0} max={n} value={val} onChange={(e) => set(Number(e.target.value))} dir="rtl" />
              <span className="mono">{val}</span>
              <small>{stepLabel(val)}</small>
            </label>
          ))}
        </div>
        <div className="cmp-body">
          <table className="cmp-table mono" dir="ltr">
            <thead><tr><th /><th>A</th><th>B</th></tr></thead>
            <tbody>
              {rows.map(([name, va, vb]) => (
                <tr key={name} className={va !== vb ? 'diff' : ''}><td>{name}</td><td>{hex(va)}</td><td>{hex(vb)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="cmp-side">
            <h3>الفلاكات</h3>
            <div className="cmp-flags mono" dir="ltr">
              {FLAG_LIST.map((f) => {
                const x = fv(A, f), y = fv(B, f);
                return <div key={f} className={x !== y ? 'diff' : ''}><span>{f}</span><b>{x}</b><b>{y}</b></div>;
              })}
            </div>
            <h3>الذاكرة التي تغيّرت بينهما</h3>
            {addrs.length === 0 ? <p className="muted">لا تغيير في الذاكرة.</p> : (
              <div className="cmp-mem mono" dir="ltr">
                {addrs.slice(0, 48).map((ad) => {
                  const lo = Math.min(a, b), hi = Math.max(a, b);
                  const va = memAt(trace, ad, a, now, L.m.cursor), vb = memAt(trace, ad, b, now, L.m.cursor);
                  void lo; void hi;
                  return <div key={ad} className={va !== vb ? 'diff' : ''}><span>{hex(ad, 20)}</span><b>{hex(va, 8)}</b><b>{hex(vb, 8)}</b></div>;
                })}
              </div>
            )}
          </div>
        </div>
        <footer className="modal-foot">
          <button className="btn ghost" onClick={() => { lab.seek(a); onClose(); }}>انتقل إلى A</button>
          <button className="btn primary" onClick={() => { lab.seek(b); onClose(); }}>انتقل إلى B</button>
        </footer>
      </motion.div>
    </motion.div>
  );
}
