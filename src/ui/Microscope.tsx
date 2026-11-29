// Bit microscope: the ALU's ripple-carry addition/subtraction, bit by bit, right to left.
// Every flag is born where it comes from: CF from the last carry-out, AF from bit 3→4,
// OF from carry-in ≠ carry-out of the top bit, SF from the top bit, ZF from all bits, PF from the low byte.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { FlagName, StepRecord } from '../core/types';
import { aluFlagReason } from '../core/explain';
import { lab } from './store';
import { sfx } from './sound';
import { hex, signed } from './ValueTip';

export const canMicroscope = (r?: StepRecord) => !!r?.alu?.chain && !r.error;

type FlagKey = 'CF' | 'AF' | 'OF' | 'SF' | 'ZF' | 'PF';
const FLAG_AR: Record<FlagKey, string> = { CF: 'الحمل', AF: 'الحمل المساعد', OF: 'الفيضان', SF: 'الإشارة', ZF: 'الصفر', PF: 'التماثل' };

export function Microscope({ rec, onClose }: { rec: StepRecord; onClose: () => void }) {
  const t = rec.alu!;
  const w = t.width;
  const chain = t.chain!;
  const sub = t.mode === 'sub';
  const total = w + 3; // w bits, then SF, ZF, PF
  const [s, setS] = useState(0);
  const [playing, setPlaying] = useState(true);
  const board = useRef<HTMLDivElement>(null);

  // flags that this instruction actually sets (INC/DEC keep CF)
  const affects = (f: FlagKey) => rec.flagChanges.some((c) => c.flag === f);
  const flagVal = (f: FlagKey): 0 | 1 => {
    const c = rec.flagChanges.find((x) => x.flag === f);
    return (c ? c.after : 0) as 0 | 1;
  };
  const born: Record<FlagKey, boolean> = {
    AF: s >= 4, CF: s >= w, OF: s >= w, SF: s >= w + 1, ZF: s >= w + 2, PF: s >= w + 3,
  };

  // autoplay
  useEffect(() => {
    if (!playing || s >= total) { if (s >= total) setPlaying(false); return; }
    const ms = (s < w ? (w === 16 ? 420 : 620) : 1000) / lab.speed;
    const id = setTimeout(() => setS((x) => x + 1), s === 0 ? 700 / lab.speed : ms);
    return () => clearTimeout(id);
  }, [s, playing, total, w]);

  // sounds
  useEffect(() => {
    if (s === 0) return;
    if (s <= w) {
      const b = chain[s - 1];
      if (b.cout) sfx.play('carry', { pitch: 0.8 + (s / w) * 0.6 }); else sfx.play('tick', { pitch: 0.7 + (s / w) * 0.6 });
      if (s === 4 || s === w) sfx.play('flag');
    } else sfx.play('flag');
    if (s === total) setTimeout(() => sfx.play('success'), 250);
  }, [s, w, total, chain]);

  // keyboard
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'm') { e.stopPropagation(); onClose(); }
      if (e.key === 'ArrowLeft' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setPlaying(false); setS((x) => Math.min(total, x + 1)); }
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setPlaying(false); setS((x) => Math.max(0, x - 1)); }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [onClose, total]);

  const cols = Array.from({ length: w }, (_, k) => w - 1 - k); // bit indices, MSB first (left)
  const cur = s >= 1 && s <= w ? s - 1 : -1; // bit computed in this step
  const carryAt = s < w ? s : -1; // the carry currently entering bit `s`
  const lowOnes = useMemo(() => {
    const ones: number[] = [];
    for (let i = 0; i < 8; i++) if ((t.result >> i) & 1) ones.push(i);
    return ones;
  }, [t.result]);

  const opSign = sub ? '−' : '+';
  const word = sub ? 'Borrow' : 'Carry';
  const wordAr = sub ? 'الاستعارة' : 'الحمل';
  const H = (v: number) => hex(v, w) + 'H';

  const opLine = (() => {
    switch (t.op) {
      case 'NEG': return `0 − ${H(t.b)}`;
      case 'INC': return `${H(t.a)} + 1`;
      case 'DEC': return `${H(t.a)} − 1`;
      case 'ADC': return `${H(t.a)} + ${H(t.b)} + CF(${t.carryIn})`;
      case 'SBB': return `${H(t.a)} − ${H(t.b)} − CF(${t.carryIn})`;
      default: return `${H(t.a)} ${opSign} ${H(t.b)}`;
    }
  })();

  // narration for the current step
  const narration = (() => {
    if (s === 0) return t.carryIn
      ? `نبدأ من البت 0 (اليمين). ${t.op === 'ADC' ? 'ADC تدخل CF = 1 كحمل أولي.' : 'SBB تدخل CF = 1 كاستعارة أولية.'}`
      : `نبدأ من البت 0 (أقصى اليمين)، ونمشي نحو البت ${w - 1}. ${sub ? 'الطرح بتًا بتًا مع الاستعارة.' : 'الجمع بتًا بتًا مع الحمل.'}`;
    if (s <= w) {
      const b = chain[s - 1];
      const extra = s === 4 ? ` · ${wordAr} الخارج من البت 3 إلى البت 4 = ${b.cout}، ومنه يولد AF.` : '';
      if (!sub) return `البت ${b.i}: ${b.a} + ${b.b} + ${b.cin} (حمل) = ${b.a + b.b + b.cin} ← الناتج ${b.r}، والحمل ${b.cout} ينتقل للبت التالي.${extra}`;
      return `البت ${b.i}: ${b.a} − ${b.b} − ${b.cin} (استعارة) ← ${b.cout ? 'نستعير من البت التالي، ' : ''}الناتج ${b.r}، والاستعارة ${b.cout}.${extra}`;
    }
    if (s === w + 1) return `SF = البت الأعلى (${w - 1}) من الناتج = ${(t.result >> (w - 1)) & 1}.`;
    if (s === w + 2) return t.result ? 'يوجد بت واحد على الأقل = 1، فالناتج ليس صفرًا: ZF = 0.' : 'كل البتات أصفار: ZF = 1.';
    return `نعد الواحدات في البايت الأدنى فقط: ${lowOnes.length} ${lowOnes.length % 2 ? '(فردي) ← PF = 0' : '(زوجي) ← PF = 1'}.`;
  })();

  // measure origin points for flag "sparks"
  const [pts, setPts] = useState<Record<string, { x: number; y: number }>>({});
  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const base = el.getBoundingClientRect();
    const at = (sel: string) => {
      const n = el.querySelector(sel) as HTMLElement | null;
      if (!n) return undefined;
      const r = n.getBoundingClientRect();
      return { x: r.left - base.left + r.width / 2, y: r.top - base.top + r.height / 2 };
    };
    const p: Record<string, { x: number; y: number }> = {};
    const o = {
      CF: at('.mc-cout'), AF: at('.mc-carry .c-3'), OF: at(`.mc-carry .c-${w - 1}`), SF: at(`.mc-res .c-${w - 1}`),
      ZF: at('.mc-res'), PF: at('.mc-res .c-3'),
    };
    for (const [k, v] of Object.entries(o)) if (v) p['o' + k] = v;
    for (const f of ['CF', 'AF', 'OF', 'SF', 'ZF', 'PF']) { const v = at(`.fc-${f}`); if (v) p['d' + f] = v; }
    setPts(p);
  }, [w]);

  const reason = (f: FlagKey) => (affects(f) ? aluFlagReason(f as FlagName, flagVal(f), t) : `${t.op} لا تغيّر CF، فيبقى كما كان.`);

  return (
    <motion.div className="modal-back mic-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="modal microscope" role="dialog" aria-label="مجهر البتات"
        initial={{ opacity: 0, scale: 0.96, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: 10 }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>
            <span className="mic-icon">🔬</span> مجهر البتات
            <span className="mono instr-chip">{rec.text}</span>
          </h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>

        <div className="mic-sum mono" dir="ltr">
          <span>{opLine}</span> <b>= {H(t.result)}</b>
          <small>
            unsigned: {sub ? (t.op === 'NEG' ? `0 − ${t.b}` : `${t.a} − ${t.b}${t.carryIn ? ' − 1' : ''}`) : `${t.a} + ${t.b}${t.carryIn ? ' + 1' : ''}`} → {t.result}
            {'   '}signed: {signed(t.result, w)}
          </small>
        </div>

        <div className="mic-board" ref={board} dir="ltr" style={{ ['--w' as string]: w }} onClick={() => { setPlaying(false); setS((x) => Math.min(total, x + 1)); }}>
          {/* bit numbers */}
          <div className="mc-row mc-idx">
            <span className="mc-lab" />
            <span className="mc-x" />
            {cols.map((i) => <span key={i} className={`mc-cell c-${i} ${i === 3 || i === 7 || i === 11 ? 'nib' : ''} ${i === w - 1 ? 'sign' : ''}`}>{i}</span>)}
            <span className="mc-end" />
          </div>
          {/* carry / borrow row */}
          <div className="mc-row mc-carry">
            <span className="mc-lab">{word}</span>
            <span className="mc-x mc-cout">
              {s >= w && <motion.span layoutId="carry-dot" className={`carry-dot ${chain[w - 1].cout ? 'one' : ''}`} transition={{ type: 'spring', stiffness: 320, damping: 22 }} />}
              {s >= w && <span className="cout-lab">CF←{chain[w - 1].cout}</span>}
            </span>
            {cols.map((i) => {
              const done = i < s; // carry-in of bit i is known once we reach it
              const c = chain[i].cin;
              return (
                <span key={i} className={`mc-cell c-${i} ${i === 3 || i === 7 || i === 11 ? 'nib' : ''} ${born.AF && (i === 3 || i === 4) ? 'af-edge' : ''} ${born.OF && i === w - 1 ? 'of-col' : ''}`}>
                  {done && <span className={`cin ${c ? 'one' : ''}`}>{c}</span>}
                  {carryAt === i && (
                    <motion.span layoutId="carry-dot" className={`carry-dot ${chain[i].cin ? 'one' : ''}`} transition={{ type: 'spring', stiffness: 320, damping: 22 }} />
                  )}
                </span>
              );
            })}
            <span className="mc-end" />
          </div>
          {/* A */}
          <div className="mc-row mc-a">
            <span className="mc-lab">A</span>
            <span className="mc-x" />
            {cols.map((i) => <span key={i} className={`mc-cell c-${i} bit ${(t.a >> i) & 1 ? 'one' : ''} ${cur === i ? 'cur' : ''} ${i === 3 || i === 7 || i === 11 ? 'nib' : ''}`}>{(t.a >> i) & 1}</span>)}
            <span className="mc-end mono">{H(t.a)}</span>
          </div>
          {/* B */}
          <div className="mc-row mc-b">
            <span className="mc-lab op">{opSign}</span>
            <span className="mc-x" />
            {cols.map((i) => <span key={i} className={`mc-cell c-${i} bit ${(t.b >> i) & 1 ? 'one' : ''} ${cur === i ? 'cur' : ''} ${i === 3 || i === 7 || i === 11 ? 'nib' : ''}`}>{(t.b >> i) & 1}</span>)}
            <span className="mc-end mono">{H(t.b)}</span>
          </div>
          <div className="mc-line" />
          {/* result */}
          <div className={`mc-row mc-res ${born.ZF ? (t.result ? 'nz' : 'zero') : ''}`}>
            <span className="mc-lab">=</span>
            <span className="mc-x" />
            {cols.map((i) => {
              const shown = i < s;
              const bit = (t.result >> i) & 1;
              const pfIdx = born.PF && i < 8 && bit ? lowOnes.indexOf(i) + 1 : 0;
              return (
                <span key={i} className={`mc-cell c-${i} bit res ${shown && bit ? 'one' : ''} ${cur === i ? 'cur' : ''} ${i === 3 || i === 7 || i === 11 ? 'nib' : ''} ${born.SF && i === w - 1 ? 'sf' : ''} ${born.PF && i < 8 ? 'pf-zone' : ''}`}>
                  <AnimatePresence>
                    {shown && <motion.span key="b" initial={{ y: -16, opacity: 0, scale: 0.6 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 20 }}>{bit}</motion.span>}
                  </AnimatePresence>
                  {pfIdx > 0 && <motion.i className="pf-count" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: pfIdx * 0.12 }}>{pfIdx}</motion.i>}
                </span>
              );
            })}
            <span className="mc-end mono">{s >= w ? H(t.result) : ''}</span>
          </div>
          {/* current column glow */}
          {cur >= 0 && <motion.div className="mc-colglow" layout style={{ ['--col' as string]: w - 1 - cur }} transition={{ type: 'spring', stiffness: 300, damping: 30 }} />}

          {/* sparks from origin to flag card */}
          {(['AF', 'CF', 'OF', 'SF', 'ZF', 'PF'] as FlagKey[]).map((f) => born[f] && pts['o' + f] && pts['d' + f] ? (
            <motion.span key={'sp' + f} className={`spark sp-${f}`}
              initial={{ left: pts['o' + f].x, top: pts['o' + f].y, opacity: 1, scale: 1.4 }}
              animate={{ left: pts['d' + f].x, top: pts['d' + f].y, opacity: 0, scale: 0.6 }}
              transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }} />
          ) : null)}

          {/* flag cards */}
          <div className="mc-flags" dir="rtl">
            {(['CF', 'AF', 'OF', 'SF', 'ZF', 'PF'] as FlagKey[]).map((f) => (
              <div key={f} className={`fcard fc-${f} ${born[f] ? 'born' : ''} ${born[f] && (affects(f) ? flagVal(f) : 0) ? 'on' : ''} ${!affects(f) ? 'na' : ''}`} title={born[f] ? reason(f) : ''}>
                <div className="fc-top"><b className="mono">{f}</b><span>{FLAG_AR[f]}</span></div>
                <AnimatePresence mode="wait">
                  {born[f] ? (
                    <motion.div key="v" className="fc-val mono" initial={{ scale: 0.3, opacity: 0, rotateX: -90 }} animate={{ scale: 1, opacity: 1, rotateX: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.55 }}>
                      {affects(f) ? flagVal(f) : '—'}
                    </motion.div>
                  ) : <motion.div key="q" className="fc-val mono dim" exit={{ opacity: 0 }}>·</motion.div>}
                </AnimatePresence>
                <div className="fc-why">{born[f] ? reason(f) : FLAG_ORIGIN[f](w)}</div>
              </div>
            ))}
          </div>
        </div>

        <p className="mic-narr" aria-live="polite">{narration}</p>

        <footer className="mic-ctl">
          <button className="btn ghost" onClick={() => { setS(0); setPlaying(true); }} aria-label="من البداية">⟲ <span className="lbl">من البداية</span></button>
          <button className="btn ghost" onClick={() => { setPlaying(false); setS((x) => Math.max(0, x - 1)); }} disabled={s === 0} aria-label="البت السابق">→</button>
          <button className="btn primary" onClick={() => setPlaying(!playing)} disabled={s >= total}>{playing ? '❚❚ إيقاف' : '▶ تشغيل'}</button>
          <button className="btn ghost" onClick={() => { setPlaying(false); setS((x) => Math.min(total, x + 1)); }} disabled={s >= total} aria-label="البت التالي">←</button>
          <input className="mic-range" type="range" min={0} max={total} value={s} onChange={(e) => { setPlaying(false); setS(Number(e.target.value)); }} dir="rtl" aria-label="الموضع" />
        </footer>
      </motion.div>
    </motion.div>
  );
}

const FLAG_ORIGIN: Record<FlagKey, (w: number) => string> = {
  CF: (w) => `يولد من الحمل الخارج من البت ${w - 1}`,
  AF: () => 'يولد من الحمل بين البت 3 والبت 4',
  OF: (w) => `يولد من مقارنة الحمل الداخل للبت ${w - 1} بالخارج منه`,
  SF: (w) => `يولد من البت ${w - 1} في الناتج`,
  ZF: () => 'يولد من فحص كل بتات الناتج',
  PF: () => 'يولد من عدد الواحدات في البايت الأدنى',
};
