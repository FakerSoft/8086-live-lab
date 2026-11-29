// Presentation helpers: fullscreen, laser pointer (mouse + touch), toast.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { lab, useLab } from './store';

export async function enterPresent() {
  lab.setPresent(true);
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.(); } catch { /* iOS: not supported */ }
}
export async function exitPresent() {
  lab.setPresent(false);
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ignore */ }
}

/** Glowing red dot with a fading trail; follows mouse or finger. */
export function LaserPointer() {
  const L = useLab();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!L.laser) return;
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; };
    resize();
    window.addEventListener('resize', resize);
    const pts: { x: number; y: number; t: number }[] = [];
    const move = (e: PointerEvent) => { pts.push({ x: e.clientX, y: e.clientY, t: performance.now() }); };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', move, { passive: true });
    let raf = 0;
    const draw = () => {
      const now = performance.now();
      while (pts.length && now - pts[0].t > 500) pts.shift();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = 1; i < pts.length; i++) {
        const a = 1 - (now - pts[i].t) / 500;
        g.strokeStyle = `rgba(255,60,60,${a * 0.55})`;
        g.lineWidth = 2 + a * 6;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(pts[i - 1].x, pts[i - 1].y); g.lineTo(pts[i].x, pts[i].y); g.stroke();
      }
      const p = pts[pts.length - 1];
      if (p) {
        const grd = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 22);
        grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.2, 'rgba(255,50,50,1)'); grd.addColorStop(1, 'rgba(255,0,0,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(p.x, p.y, 22, 0, Math.PI * 2); g.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', move); };
  }, [L.laser]);
  if (!L.laser) return null;
  return createPortal(<canvas ref={canvas} className="laser" aria-hidden />, document.body);
}

export function Toast() {
  const L = useLab();
  return createPortal(
    <AnimatePresence>
      {L.toast && (
        <motion.div key={L.toast.id} className="toast" role="status" initial={{ opacity: 0, y: 20, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 10, x: '-50%' }}>
          {L.toast.text}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
