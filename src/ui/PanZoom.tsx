// Touch-friendly pan & pinch-zoom container (pointer events: mouse, pen, touch).
// The content keeps its aspect ratio and starts fitted to the panel HEIGHT (readable on phones);
// swipe to move sideways, pinch / double-tap to zoom, "fit" shows everything.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface View { s: number; x: number; y: number }
const MAX = 4;

export function PanZoom({ children, aspect = 1000 / 690, focusX }: { children: ReactNode; aspect?: number; focusX?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [v, setV] = useState<View>({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ v: View; d: number; mx: number; my: number } | null>(null);
  const lastTap = useRef(0);
  const moved = useRef(false);
  const userUntil = useRef(0);
  const [smooth, setSmooth] = useState(false);

  // content = height-fitted, width from aspect
  const cw = size.h * aspect, ch = size.h;
  const fitS = Math.min(1, size.w / cw); // scale that shows the whole width
  const clamp = (n: View): View => {
    const s = Math.min(MAX, Math.max(fitS, n.s));
    const w = cw * s, h = ch * s;
    const x = w <= size.w ? (size.w - w) / 2 : Math.min(0, Math.max(size.w - w, n.x));
    const y = h <= size.h ? (size.h - h) / 2 : Math.min(0, Math.max(size.h - h, n.y));
    return { s, x, y };
  };

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  // initial: height-fit, centered horizontally
  useEffect(() => { setV(clamp({ s: 1, x: (size.w - cw) / 2, y: 0 })); }, [size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // follow the active unit (fraction 0..1 of the content width) unless the user panned recently
  useEffect(() => {
    if (focusX === undefined || Date.now() < userUntil.current) return;
    setSmooth(true);
    setV((cur) => clamp({ ...cur, x: size.w / 2 - focusX * cw * cur.s }));
    const id = setTimeout(() => setSmooth(false), 650);
    return () => clearTimeout(id);
  }, [focusX, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = (factor: number, cx: number, cy: number, base = v) => {
    const s = Math.min(MAX, Math.max(fitS, base.s * factor));
    const k = s / base.s;
    return clamp({ s, x: cx - (cx - base.x) * k, y: cy - (cy - base.y) * k });
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const snapshot = () => {
    const p = [...pts.current.values()];
    if (p.length >= 2) start.current = { v, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), mx: (p[0].x + p[1].x) / 2, my: (p[0].y + p[1].y) / 2 };
    else if (p.length === 1) start.current = { v, d: 0, mx: p[0].x, my: p[0].y };
    else start.current = null;
  };

  return (
    <div
      ref={box}
      className="panzoom"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.pz-buttons')) return;
        pts.current.set(e.pointerId, local(e));
        moved.current = false;
        userUntil.current = Date.now() + 4000;
        setSmooth(false);
        snapshot();
        const now = Date.now();
        if (pts.current.size === 1 && now - lastTap.current < 300) {
          const p = local(e);
          setV(v.s > 1.05 ? clamp({ s: 1, x: (size.w - cw) / 2, y: 0 }) : zoomAt(2, p.x, p.y));
        }
        lastTap.current = now;
      }}
      onPointerMove={(e) => {
        if (!pts.current.has(e.pointerId)) return;
        pts.current.set(e.pointerId, local(e));
        const st = start.current;
        if (!st) return;
        const p = [...pts.current.values()];
        if (p.length >= 2 && st.d > 0) {
          const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
          const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
          const z = zoomAt(d / st.d, st.mx, st.my, st.v);
          setV(clamp({ ...z, x: z.x + (mx - st.mx), y: z.y + (my - st.my) }));
        } else if (p.length === 1) {
          const dx = p[0].x - st.mx, dy = p[0].y - st.my;
          if (Math.abs(dx) + Math.abs(dy) > 6 && !moved.current) { moved.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
          if (moved.current) setV(clamp({ ...st.v, x: st.v.x + dx, y: st.v.y + dy }));
        }
      }}
      onPointerUp={(e) => { pts.current.delete(e.pointerId); snapshot(); }}
      onPointerCancel={(e) => { pts.current.delete(e.pointerId); snapshot(); }}
      onWheel={(e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const p = local(e); setV(zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y)); }}
    >
      <div className="pz-inner" style={{ width: cw, height: ch, transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transition: smooth ? 'transform 0.6s cubic-bezier(0.22,1,0.36,1)' : 'none' }}>{children}</div>
      <div className="pz-buttons">
        <button aria-label="تكبير" onClick={() => setV(zoomAt(1.4, size.w / 2, size.h / 2))}>+</button>
        <button aria-label="تصغير" onClick={() => setV(zoomAt(1 / 1.4, size.w / 2, size.h / 2))}>−</button>
        <button aria-label="ملاءمة الكل" onClick={() => setV(clamp({ s: fitS, x: 0, y: 0 }))}>⤢</button>
      </div>
      {cw > size.w + 4 && v.s <= 1.01 && <div className="pz-hint">اسحب يمينًا ويسارًا · اقرص للتكبير</div>}
    </div>
  );
}
