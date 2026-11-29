// Memory panel: DEBUG-style dump (D command), click-to-edit bytes, 1 MB minimap with segment windows,
// and the live little-endian split for word accesses.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLab, lab } from './store';
import { hex, Val } from './ValueTip';
import { SREG } from '../core/types';
import { physAddr } from '../core/memory';
import { useNarrow, useMedia } from './useMedia';

const ROWS = 6;
type SegSel = { name: string; value?: number };

export function MemoryPanel() {
  const L = useLab();
  const cpu = L.viewCpu();
  const [seg, setSeg] = useState<SegSel>({ name: 'DS' });
  const [off, setOff] = useState(0x0000);
  const [follow, setFollow] = useState(true);
  const [editing, setEditing] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const COLS = useNarrow() ? 8 : 16;

  const segValue = seg.value ?? cpu.sregs[SREG.indexOf(seg.name as never)];
  const start = off & (0x10000 - COLS);
  const rec = L.record;
  const stage = L.stage;

  // jump to the program's first data address when a new program loads
  useEffect(() => {
    const first = L.m.program?.setup.mem[0];
    if (first && typeof first.seg === 'string') { setSeg({ name: first.seg }); setOff(Math.max(0, (first.off & 0xfff0) - 0x10)); }
    else if (first?.phys !== undefined) { const sv = (first.phys >> 4) & 0xff00; setSeg({ name: 'phys', value: sv }); setOff(Math.max(0, ((first.phys - (sv << 4)) & 0xfff0) - 0x10)); }
    else { setSeg({ name: 'DS' }); setOff(0); }
    setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L.m]);

  // follow the active access
  const access = rec?.bus.find((b) => b.kind === 'memRead' || b.kind === 'memWrite');
  useEffect(() => {
    if (!follow || !access) return;
    setSeg({ name: access.segName! });
    const o = access.offset!;
    if (o < start || o + access.size / 8 > start + ROWS * COLS) setOff(Math.max(0, (o & 0xfff0) - COLS));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec?.index, follow]);

  const activeAddrs = new Set<number>();
  let activeKind: 'read' | 'write' | null = null;
  if (rec && L.animating && stage && (stage.kind === 'read' || stage.kind === 'write')) {
    for (const b of rec.bus) {
      if ((stage.kind === 'read' && b.kind === 'memRead') || (stage.kind === 'write' && b.kind === 'memWrite')) {
        b.bytes.forEach((x) => activeAddrs.add(x.addr));
        activeKind = stage.kind;
      }
    }
  }
  const changed = new Set(rec && L.reached('write') ? rec.memDiff.map((d) => d.addr) : []);
  const codeStart = physAddr(L.m.codeSeg, L.m.program?.origin ?? 0);
  const codeEnd = codeStart + (L.m.program?.bytes.length ?? 0);

  const word = rec && L.animating && stage && (stage.kind === 'read' || stage.kind === 'write')
    ? rec.bus.find((b) => b.size === 16 && ((stage.kind === 'read' && b.kind === 'memRead') || (stage.kind === 'write' && b.kind === 'memWrite')))
    : undefined;

  const rows = [];
  for (let r = 0; r < ROWS; r++) {
    const o = (start + r * COLS) & 0xffff;
    const cells = [];
    let ascii = '';
    for (let c = 0; c < COLS; c++) {
      const a = physAddr(segValue, o + c);
      const v = L.viewByte(a);
      ascii += v >= 0x20 && v < 0x7f ? String.fromCharCode(v) : '.';
      const cls = [
        'cell mono',
        activeAddrs.has(a) ? `active ${activeKind}` : '',
        changed.has(a) ? 'changed' : '',
        a >= codeStart && a < codeEnd ? 'code' : '',
        v === 0 ? 'zero' : '',
        c === 8 && COLS === 16 ? 'gap' : '',
      ].join(' ');
      cells.push(
        editing === a ? (
          <input key={c} className="cell-edit mono" autoFocus defaultValue={hex(v, 8)} maxLength={2}
            onBlur={(e) => { commit(a, e.currentTarget.value); setEditing(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { commit(a, e.currentTarget.value); setEditing(null); } if (e.key === 'Escape') setEditing(null); }} />
        ) : (
          <span key={c} data-addr={a} className={cls} onClick={() => setEditing(a)} title={`${seg.name}:${hex(o + c)} = ${hex(a, 20)}H · انقر للتعديل`}>
            {hex(v, 8)}
          </span>
        ),
      );
    }
    rows.push(
      <div className="mem-row" key={r}>
        <span className="mem-addr mono">{seg.value !== undefined ? hex(segValue) : seg.name}:{hex(o)}</span>
        <span className="mem-cells">{cells}</span>
        <span className="mem-ascii mono">{ascii}</span>
      </div>,
    );
  }

  function commit(a: number, text: string) {
    const v = parseInt(text, 16);
    if (!Number.isNaN(v) && v >= 0 && v <= 0xff) lab.editByte(a, v);
  }

  return (
    <section className="panel mem-panel">
      <header className="panel-head">
        <h2>الذاكرة <small>D · DEBUG</small></h2>
        <div className="seg-tabs" role="tablist">
          {['DS', 'ES', 'SS', 'CS'].map((s) => (
            <button key={s} role="tab" aria-selected={seg.name === s && seg.value === undefined} className={`chip ${seg.name === s && seg.value === undefined ? 'on' : ''} seg-${s}`}
              onClick={() => { setSeg({ name: s }); setOff(s === 'CS' ? (L.m.program?.origin ?? 0x100) & 0xfff0 : s === 'SS' ? Math.max(0, (cpu.regs[4] & 0xfff0) - 0x30) : 0); setFollow(false); }}>
              {s}
            </button>
          ))}
          <label className="offset-in">
            <span>:</span>
            <input className="mono" value={hex(start)} onChange={(e) => { const v = parseInt(e.target.value, 16); if (!Number.isNaN(v)) { setOff(v & 0xffff); setFollow(false); } }} />
          </label>
          <button className={`chip follow ${follow ? 'on' : ''}`} onClick={() => setFollow(!follow)} title="تتبّع الخلية النشطة تلقائيًا">تتبّع</button>
        </div>
      </header>
      <div className="mem-scroll" onWheel={(e) => { setOff((o) => Math.max(0, Math.min(0xff80, (o & 0xfff0) + Math.sign(e.deltaY) * COLS))); setFollow(false); }}>
        <div className="mem-grid" ref={gridRef}>
          <div className="mem-row head mono">
            <span className="mem-addr" />
            <span className="mem-cells">{Array.from({ length: COLS }, (_, i) => <span key={i} className={`cell hd ${i === 8 && COLS === 16 ? 'gap' : ''}`}>{i.toString(16).toUpperCase()}</span>)}</span>
            <span className="mem-ascii">ASCII</span>
          </div>
          {rows}
          <LittleEndian grid={gridRef} word={word} kind={stage?.kind} />
        </div>
      </div>
      <Minimap segs={cpu.sregs} viewBase={physAddr(segValue, start)} access={access?.addr} onPick={(p) => { setSeg({ name: 'phys', value: (p >> 4) & 0xff00 }); setOff(p - (((p >> 4) & 0xff00) << 4)); setFollow(false); }} />
      <div className="mem-legend">
        <span><i className="lg code" /> كود البرنامج</span>
        <span><i className="lg read" /> READ</span>
        <span><i className="lg write" /> WRITE</span>
        <span><i className="lg changed" /> تغيّرت</span>
      </div>
    </section>
  );
}

function LittleEndian({ grid, word, kind }: { grid: React.RefObject<HTMLDivElement | null>; word?: { value: number; bytes: { addr: number; value: number }[]; addr: number; kind: string }; kind?: string }) {
  const [pos, setPos] = useState<{ x: number; y: number }[] | null>(null);
  useLayoutEffect(() => {
    if (!word || !grid.current) { setPos(null); return; }
    const g = grid.current.getBoundingClientRect();
    const ps = word.bytes.map((b) => {
      const el = grid.current!.querySelector(`[data-addr="${b.addr}"]`) as HTMLElement | null;
      if (!el) return { x: g.width / 2, y: g.height + 20 };
      const r = el.getBoundingClientRect();
      return { x: r.left - g.left + r.width / 2, y: r.top - g.top + r.height / 2 };
    });
    setPos(ps);
  }, [word, grid]);
  if (!word || !pos) return null;
  const isWrite = kind === 'write';
  // card sits above the target row, or below it when the row is near the top
  const below = pos[0].y < 80;
  const cardTop = below ? pos[0].y + 18 : pos[0].y - 70;
  const cx = Math.min(Math.max(pos[0].x + 10, 90), 300), cy = cardTop + 6;
  return (
    <AnimatePresence>
      <motion.div className="le-card" style={{ top: cardTop, left: cx - 70 }} key={word.addr + (kind ?? '')} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
        <div className="le-word mono">{hex(word.value)}H</div>
        <div className="le-cap">Little Endian · البايت الأدنى في العنوان الأصغر</div>
      </motion.div>
      {word.bytes.map((b, i) => {
        const from = isWrite ? { x: cx + (i ? 20 : -20), y: cy + 20 } : pos[i];
        const to = isWrite ? pos[i] : { x: cx + (i ? 20 : -20), y: cy + 20 };
        return (
          <motion.div key={`${word.addr}-${i}-${kind}`} className={`le-byte mono ${i ? 'hi' : 'lo'}`}
            initial={{ x: from.x - 18, y: from.y - 12, opacity: 0, scale: 0.8 }}
            animate={{ x: to.x - 18, y: to.y - 12, opacity: [0, 1, 1, isWrite ? 0.0 : 1], scale: 1 }}
            transition={{ duration: 1.1, delay: 0.25 + i * 0.18, ease: [0.22, 1, 0.36, 1], opacity: { duration: 1.6, times: [0, 0.15, 0.85, 1] } }}>
            {hex(b.value, 8)}
            <span className="le-tag">{i ? 'High' : 'Low'} · {hex(b.addr, 20)}</span>
          </motion.div>
        );
      })}
    </AnimatePresence>
  );
}

function Minimap({ segs, viewBase, access, onPick }: { segs: number[]; viewBase: number; access?: number; onPick: (p: number) => void }) {
  const MB = 0x100000;
  const pct = (a: number) => `${(a / MB) * 100}%`;
  return (
    <div className="minimap" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); const f = (r.right - e.clientX) / r.width; onPick(Math.floor(f * MB) & 0xffff0); }}>
      <div className="mm-track">
        {(['CS', 'DS', 'SS', 'ES'] as const).map((s, i) => {
          const base = segs[SREG.indexOf(s)] << 4;
          return (
            <motion.div key={s} className={`mm-seg seg-${s}`} style={{ top: `${i * 25}%` }} animate={{ right: pct(base), width: pct(Math.min(0x10000, MB - base)) }} transition={{ type: 'spring', stiffness: 120, damping: 20 }}>
              <span>{s}</span>
            </motion.div>
          );
        })}
        <motion.div className="mm-view" animate={{ right: pct(viewBase) }} transition={{ type: 'spring', stiffness: 160, damping: 22 }} />
        {access !== undefined && <motion.div className="mm-access" animate={{ right: pct(access) }} />}
      </div>
      <div className="mm-scale mono"><span>00000</span><span>40000</span><span>80000</span><span>C0000</span><span>FFFFF</span></div>
    </div>
  );
}

export function StackTower() {
  const L = useLab();
  const cpu = L.viewCpu();
  const ss = cpu.sregs[2];
  const sp = cpu.regs[4];
  const rec = L.record;
  const sp0 = L.m.trace.length ? L.m.trace[0].before.regs[4] : L.m.regs[4];
  // window of word slots around SP
  const slots: number[] = [];
  const short = useMedia('(min-width: 1100px) and (max-height: 820px)');
  for (let k = -1; k <= (short ? 2 : 3); k++) slots.push((sp + k * 2) & 0xffff);
  const stackOp = rec?.bus.find((b) => b.purpose === 'stack');
  const pushing = L.animating && stackOp?.kind === 'memWrite';
  return (
    <section className="panel stack-panel">
      <header className="panel-head">
        <h2 title="المكدس ينمو نحو العناوين الأصغر: PUSH تنقص SP بمقدار 2، و POP تزيده 2.">المكدس <small>SS:SP</small></h2>
        <span className="mono muted">SS={hex(ss)} · SP={hex(sp)}</span>
      </header>
      <div className="tower">
        {slots.map((off) => {
          const a = physAddr(ss, off);
          const v = L.viewByte(a) | (L.viewByte(physAddr(ss, off + 1)) << 8);
          const inside = off >= sp;
          const top = off === sp;
          const fresh = stackOp && stackOp.offset === off && L.animating;
          return (
            <motion.div layout key={off} className={`slot ${inside ? 'in' : 'free'} ${top ? 'top' : ''} ${fresh ? (pushing ? 'push' : 'pop') : ''}`}
              initial={fresh && pushing ? { y: -40, opacity: 0 } : false} animate={{ y: 0, opacity: inside ? 1 : 0.35 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}>
              <span className="slot-off mono">{hex(off)}</span>
              <Val v={v} w={16} label={`SS:${hex(off)} (${hex(a, 20)}H)`} className="slot-val">{hex(v)}</Val>
              {off === sp0 && <span className="slot-base">بداية SP</span>}
            </motion.div>
          );
        })}
        <motion.div className="sp-arrow" layout transition={{ type: 'spring', stiffness: 200, damping: 20 }}>
          <span>SP →</span>
        </motion.div>
      </div>
          </section>
  );
}
