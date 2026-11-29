// Logic analyzer: 8086 minimum-mode bus signals for the current instruction.
// Cursor auto-runs after each step; tap/drag to move it, tap a cycle to zoom on it, +/− to zoom.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  SIGNALS, waveform, levelAt, cycleAt, CYCLE_LABEL, addrText,
  type BusTimeline, type Level, type Seg, type SigId, type BusCycle,
} from '../core/buscycles';

let ROW = 27;            // row height (denser on phones)
let AD_ROW = 38;       // the multiplexed bus row is taller (caption under the value)
const BAND = 42;         // cycle band + T labels
const PAD = 10;

export const SIG_INFO: Record<SigId, string> = {
  CLK: 'الساعة من مولّد 8284A: كل دورة ساعة حالة T واحدة (200ns عند 5 MHz)، وهي منخفضة ثلثي الوقت.',
  ALE: 'Address Latch Enable: نبضة في T1 تجعل المزلاج 8282 يحفظ العنوان قبل أن تتغير الخطوط.',
  AD: 'خطوط مشتركة: تحمل العنوان في T1، ثم البيانات في T2/T3. هذا هو «تعدد الاستخدام».',
  AH: 'في T1 تحمل أعلى 4 بتات من العنوان، ثم تحمل الحالة S3–S6: S4 S3 تخبر أي مقطع يُستخدم.',
  BHE: 'Bus High Enable (فعّال عند 0): يفعّل النصف العالي AD8–AD15 من ناقل البيانات.',
  MIO: '1 = دورة ذاكرة، 0 = دورة منفذ I/O.',
  RD: 'Read (فعّال عند 0): المعالج يطلب قراءة من الذاكرة أو المنفذ.',
  WR: 'Write (فعّال عند 0): المعالج يكتب في الذاكرة أو المنفذ.',
  DTR: 'Data Transmit/Receive: 1 = المعالج يرسل (كتابة)، 0 = يستقبل (قراءة). يحدد اتجاه المخازن 8286.',
  DEN: 'Data Enable (فعّال عند 0): يفتح مخازن البيانات 8286 في وقت نقل البيانات.',
};

const COLOR: Record<SigId, string> = {
  CLK: '#94a3b8', ALE: 'var(--ctrl)', AD: 'var(--addr)', AH: 'var(--addr)', BHE: 'var(--la-vio)',
  MIO: 'var(--la-vio)', RD: 'var(--ctrl)', WR: 'var(--ctrl)', DTR: 'var(--la-vio)', DEN: 'var(--ctrl)',
};
const ACTIVE_LOW: Partial<Record<SigId, true>> = { RD: true, WR: true, DEN: true, BHE: true };
const toneColor = (t?: string) => (t === 'data' ? 'var(--data)' : t === 'code' ? 'var(--la-code)' : t === 'status' ? 'var(--la-vio)' : 'var(--addr)');

export function levelText(v: Level | undefined): string {
  if (v === undefined) return '';
  if (typeof v === 'object') return v.text;
  return v === 'X' ? '—' : String(v);
}

const OL = ({ children }: { children: ReactNode }) => <span className="ol">{children}</span>;
/** signal names with the active-low bar drawn as a real overline */
export const SIG_NAME: Record<SigId, ReactNode> = {
  CLK: 'CLK', ALE: 'ALE', AD: 'AD15–AD0', AH: 'A19–A16 / S6–S3',
  BHE: <><OL>BHE</OL> / S7</>, MIO: <>M/<OL>IO</OL></>, RD: <OL>RD</OL>, WR: <OL>WR</OL>, DTR: <>DT/<OL>R</OL></>, DEN: <OL>DEN</OL>,
};

const rowH = (id: SigId) => (id === 'AD' ? AD_ROW : ROW);

export function LogicAnalyzer({ tl, prevDTR, t, setT, playing, onPlay, label, simplify, dense }: {
  tl: BusTimeline; prevDTR: 0 | 1; t: number; setT: (t: number) => void;
  playing: boolean; onPlay: () => void; label: ReactNode; simplify?: ReactNode; dense?: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [bh, setBh] = useState(0);
  useLayoutEffect(() => {
    const el = body.current!;
    const ro = new ResizeObserver(() => setBh(el.clientHeight));
    ro.observe(el); setBh(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  // rows grow to fill tall panels (tablets, big screens), never below the readable minimum
  const base = dense ? 23 : 27;
  ROW = Math.min(46, Math.max(base, Math.floor((bh - BAND - 8 - 11) / 10)));
  AD_ROW = ROW + 11;
  const scroller = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [focus, setFocus] = useState<SigId | null>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const pts = useRef(new Map<number, number>());

  useLayoutEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setZoom(1), [tl]);

  const total = Math.max(1, tl.totalT);
  const fit = Math.max(40, (w - PAD * 2) / total); // at least 40px per T state; narrow screens scroll
  const px = fit * zoom;
  const width = total * px + PAD * 2;
  const x = (tt: number) => PAD + tt * px;
  const waves = useMemo(() => SIGNALS.map((s) => ({ ...s, segs: waveform(tl, s.id, prevDTR) })), [tl, prevDTR]);
  const rows = waves.map((s, i) => ({ ...s, top: BAND + waves.slice(0, i).reduce((a, r) => a + rowH(r.id), 0) }));
  const height = rows[rows.length - 1].top + rowH('DEN') + 8;
  const cur = cycleAt(tl, Math.min(t, total - 1e-6));

  // keep the cursor visible while it runs
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    const cx = x(t);
    if (cx < el.scrollLeft + 40 || cx > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = cx - el.clientWidth / 2;
  }, [t, zoom, w]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomTo = (z: number, centerT = t) => {
    const nz = Math.min(12, Math.max(1, z));
    setZoom(nz);
    requestAnimationFrame(() => {
      const el = scroller.current;
      if (el) el.scrollLeft = PAD + centerT * fit * nz - el.clientWidth / 2;
    });
  };
  const zoomCycle = (c: BusCycle) => {
    const z = Math.min(12, Math.max(1, total / (c.len + 0.6)));
    setT(c.start + 0.02);
    zoomTo(z, c.start + c.len / 2);
  };
  const tAtClient = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    const xx = clientX - r.left + scroller.current!.scrollLeft;
    return Math.min(total - 0.001, Math.max(0, (xx - PAD) / px));
  };

  return (
    <div className="la" dir="ltr">
      <div className="la-head" dir="rtl">
        <div className="la-title">
          <b>محلل الإشارات</b> <span className="mono faint">Logic Analyzer</span>
          <span className="la-instr mono">{label}</span>
        </div>
        <div className="la-tools">
          {simplify}
          <span className="la-clock mono" dir="ltr" title="تردد 8086 الأصلي">5 MHz · T = 200ns</span>
          <button className="btn ghost icon" onClick={onPlay} aria-label={playing ? 'إيقاف' : 'تشغيل'} title={playing ? 'أوقف الزمن' : 'شغّل من البداية'}>{playing ? '❚❚' : '▶'}</button>
          <button className="btn ghost icon" onClick={() => zoomTo(zoom / 1.5)} disabled={zoom <= 1} aria-label="تصغير">−</button>
          <button className="btn ghost icon" onClick={() => zoomTo(zoom * 1.5)} disabled={zoom >= 12} aria-label="تكبير">+</button>
          <button className="btn ghost icon" onClick={() => zoomTo(1)} disabled={zoom <= 1} aria-label="ملاءمة الكل" title="ملاءمة الكل">⤢</button>
        </div>
      </div>
      <div className="la-body" ref={body}>
        <div className="la-names" style={{ height }}>
          <div className="la-names-band" style={{ height: BAND }}><span>T</span></div>
          {rows.map((r) => {
            const v = levelAt(r.segs, t);
            return (
              <button key={r.id} className={`la-name ${focus === r.id ? 'on' : ''}`} style={{ height: rowH(r.id) }}
                onClick={() => setFocus(focus === r.id ? null : r.id)} title={SIG_INFO[r.id]}>
                <span className="mono nm" style={{ color: COLOR[r.id] }}>{SIG_NAME[r.id]}</span>
                <span className="pin mono">pin {r.pin}</span>
                <span className={`val mono ${v === 'Z' ? 'z' : ''}`} style={typeof v === 'object' ? { color: toneColor(v.tone) } : undefined}>{levelText(v)}</span>
              </button>
            );
          })}
        </div>
        <div className="la-scroll" ref={scroller}
          onPointerDown={(e) => {
            pts.current.set(e.pointerId, e.clientX);
            if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.abs(a - b), z: zoom }; return; }
            const band = (e.target as Element).closest('.la-band-hit');
            if (e.pointerType === 'mouse' || band) { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setT(tAtClient(e.clientX)); }
          }}
          onPointerMove={(e) => {
            if (!pts.current.has(e.pointerId)) return;
            pts.current.set(e.pointerId, e.clientX);
            if (pinch.current && pts.current.size === 2) { const [a, b] = [...pts.current.values()]; if (pinch.current.d > 10) zoomTo(pinch.current.z * Math.abs(a - b) / pinch.current.d); return; }
            if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) setT(tAtClient(e.clientX));
          }}
          onPointerUp={(e) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; }}
          onPointerCancel={(e) => { pts.current.delete(e.pointerId); pinch.current = null; }}
          onClick={(e) => { if ((e.target as Element).closest('.la-cyc')) return; setT(tAtClient(e.clientX)); }}
          onWheel={(e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), tAtClient(e.clientX)); }}
        >
          <svg width={width} height={height} className="la-svg">
            <defs>
              <pattern id="la-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(148,163,184,0.35)" strokeWidth="1.5" />
              </pattern>
            </defs>
            {/* cycles: band, T labels, column shading */}
            {tl.cycles.map((c, i) => {
              const x0 = x(c.start), x1 = x(c.start + c.len);
              const active = cur?.cycle === c;
              return (
                <g key={i} className={`la-cyc k-${c.kind} ${active ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); zoomCycle(c); }}>
                  <rect className="la-cyc-bg" x={x0} y={BAND} width={x1 - x0} height={height - BAND} />
                  <rect className="la-cyc-band" x={x0 + 1} y={2} width={x1 - x0 - 2} height={22} rx={6} />
                  <text className="la-cyc-label" x={(x0 + x1) / 2} y={17} textAnchor="middle" direction="rtl">
                    {x1 - x0 > 120 ? `${CYCLE_LABEL[c.kind]}${c.kind !== 'idle' ? ' · ' + addrText(c) : ''}` : x1 - x0 > 54 ? CYCLE_LABEL[c.kind] : ''}
                  </text>
                  {Array.from({ length: c.len }, (_, k) => {
                    const tx = x(c.start + k);
                    const on = active && cur!.tState === (c.kind === 'idle' ? 0 : k + 1) && (c.kind !== 'idle' || Math.floor(t) === c.start + k);
                    return (
                      <g key={k}>
                        {on && <rect className="la-t-on" x={tx} y={BAND} width={px} height={height - BAND} />}
                        <line className="la-grid" x1={tx} x2={tx} y1={26} y2={height} />
                        {px > 22 && <text className={`la-t ${on ? 'on' : ''}`} x={tx + px / 2} y={39} textAnchor="middle">{c.kind === 'idle' ? 'Ti' : `T${k + 1}`}</text>}
                      </g>
                    );
                  })}
                </g>
              );
            })}
            <rect className="la-band-hit" x={0} y={26} width={width} height={BAND - 26} fill="transparent" />
            {/* rows */}
            {rows.map((r) => (
              <g key={r.id} className={`la-row ${focus && focus !== r.id ? 'dim' : ''}`}>
                <line className="la-row-sep" x1={0} x2={width} y1={r.top + rowH(r.id)} y2={r.top + rowH(r.id)} />
                <Wave segs={r.segs} x={x} top={r.top} h={rowH(r.id)} color={COLOR[r.id]} activeLow={!!ACTIVE_LOW[r.id]} activeHigh={r.id === 'ALE'} bus={!!r.bus} caption={r.id === 'AD'} />
              </g>
            ))}
            {/* cursor */}
            <g className="la-cursor" transform={`translate(${x(t)},0)`}>
              <line x1={0} x2={0} y1={26} y2={height} />
              <rect className="knob" x={-7} y={26} width={14} height={14} rx={4} />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

function Wave({ segs, x, top, h, color, activeLow, activeHigh, bus, caption }: {
  segs: Seg[]; x: (t: number) => number; top: number; h: number; color: string;
  activeLow: boolean; activeHigh: boolean; bus: boolean; caption: boolean;
}) {
  const yh = top + 6, yl = top + h - (caption ? 15 : 6), ym = (yh + yl) / 2;
  const out: ReactNode[] = [];
  let d = '';
  let prevY: number | null = null;
  const lineTo = (x0: number, x1: number, y: number) => {
    if (prevY === null) d += `M${x0},${y}`;
    else if (prevY !== y) d += `L${x0},${prevY}L${x0},${y}`;
    else d += `L${x0},${y}`;
    d += `L${x1},${y}`;
    prevY = y;
  };
  const flush = () => { if (d) out.push(<path key={`p${out.length}`} d={d} className="la-line" stroke={color} />); d = ''; prevY = null; };
  segs.forEach((s, i) => {
    const x0 = x(s.t0), x1 = x(s.t1);
    if (s.v === 0 || s.v === 1) {
      const y = s.v ? yh : yl;
      lineTo(x0, x1, y);
      if ((activeLow && s.v === 0) || (activeHigh && s.v === 1)) out.push(<rect key={`a${i}`} className="la-active" x={x0} y={yh} width={x1 - x0} height={yl - yh} fill={color} />);
    } else if (s.v === 'Z') {
      flush();
      out.push(<line key={`z${i}`} className="la-z" x1={x0} x2={x1} y1={ym} y2={ym} />);
    } else if (s.v === 'X') {
      flush();
      out.push(<rect key={`x${i}`} x={x0} y={yh} width={x1 - x0} height={yl - yh} fill="url(#la-hatch)" className="la-x" />);
      if (x1 - x0 > 30) out.push(<text key={`xt${i}`} className="la-xt" x={(x0 + x1) / 2} y={ym + 4} textAnchor="middle">S7</text>);
    } else {
      flush();
      const k = Math.min(5, (x1 - x0) / 4);
      const c = toneColor(s.v.tone);
      out.push(
        <g key={`b${i}`} className={`la-bus tone-${s.v.tone}`}>
          <path d={`M${x0},${ym}L${x0 + k},${yh}L${x1 - k},${yh}L${x1},${ym}L${x1 - k},${yl}L${x0 + k},${yl}Z`} stroke={c} fill={c} />
          {x1 - x0 > s.v.text.length * 7.4 + 8 && <text x={(x0 + x1) / 2} y={ym + 4} textAnchor="middle" fill={c}>{s.v.text}</text>}
          {caption && x1 - x0 > 40 && <text className="la-cap" x={(x0 + x1) / 2} y={top + h - 3} textAnchor="middle" direction="rtl">{s.v.tone === 'data' ? 'بيانات' : s.v.tone === 'code' ? 'بايتات التعليمة' : 'عنوان'}</text>}
        </g>,
      );
    }
  });
  flush();
  void bus;
  return <>{out}</>;
}
