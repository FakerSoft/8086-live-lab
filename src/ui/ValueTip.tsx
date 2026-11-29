// Hover any value → Hex / Binary / Unsigned / Signed.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export const hex = (v: number, w: 8 | 16 | 20 = 16) =>
  (v >>> 0).toString(16).toUpperCase().padStart(w === 8 ? 2 : w === 16 ? 4 : 5, '0');
export const bin = (v: number, w: 8 | 16) => (v >>> 0).toString(2).padStart(w, '0');
export const signed = (v: number, w: 8 | 16) => (v & (1 << (w - 1)) ? v - (1 << w) : v);

interface Tip { v: number; w: 8 | 16 | 20; label?: string; x: number; y: number }
const Ctx = createContext<(t: Tip | null) => void>(() => {});

export function ValueTipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<Tip | null>(null);
  return (
    <Ctx.Provider value={setTip}>
      {children}
      <AnimatePresence>
        {tip && (
          <motion.div
            key="tip"
            className="value-tip"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            style={{ left: tip.x, top: tip.y }}
          >
            {tip.label && <div className="vt-label">{tip.label}</div>}
            <TipBody v={tip.v} w={tip.w} />
          </motion.div>
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}

function TipBody({ v, w }: { v: number; w: 8 | 16 | 20 }) {
  if (w === 20) {
    return (
      <div className="vt-grid">
        <span>Hex</span><b className="mono">{hex(v, 20)}H</b>
        <span>عشري</span><b className="mono">{v}</b>
      </div>
    );
  }
  const b = bin(v, w);
  const groups = b.match(/.{4}/g)!;
  return (
    <div className="vt-grid">
      <span>Hex</span><b className="mono">{hex(v, w)}H</b>
      <span>Binary</span>
      <b className="mono vt-bin">{groups.map((g, i) => <i key={i}>{g}</i>)}</b>
      <span>بدون إشارة</span><b className="mono">{v}</b>
      <span>بإشارة</span><b className="mono">{signed(v, w)}</b>
    </div>
  );
}

/** Wrap a value to give it the hover card. */
export function Val({ v, w = 16, label, children, className = '' }: { v: number; w?: 8 | 16 | 20; label?: string; children?: ReactNode; className?: string }) {
  const set = useContext(Ctx);
  const ref = useRef<HTMLSpanElement>(null);
  const show = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const x = Math.min(window.innerWidth - 230, Math.max(10, r.left + r.width / 2 - 110));
    const y = r.bottom + 220 > window.innerHeight ? r.top - 150 : r.bottom + 8;
    set({ v, w, label, x, y });
  }, [v, w, label, set]);
  return (
    <span ref={ref} className={`val mono ${className}`} onMouseEnter={show} onMouseLeave={() => set(null)} onClick={(e) => { e.stopPropagation(); show(); setTimeout(() => set(null), 2600); }}>
      {children ?? hex(v, w)}
    </span>
  );
}

/** SVG variant (tspan can't host DOM events reliably, so we use a <g>). */
export function useValueTip() {
  const set = useContext(Ctx);
  return {
    show: (e: React.MouseEvent, v: number, w: 8 | 16 | 20, label?: string) => {
      const r = (e.currentTarget as Element).getBoundingClientRect();
      const x = Math.min(window.innerWidth - 230, Math.max(10, r.left + r.width / 2 - 110));
      const y = r.bottom + 220 > window.innerHeight ? r.top - 150 : r.bottom + 8;
      set({ v, w, label, x, y });
    },
    hide: () => set(null),
  };
}
