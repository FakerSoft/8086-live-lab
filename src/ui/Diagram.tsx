// Live 8086 architecture diagram (SVG). Paths light up per journey stage:
// data = cyan, address = amber, control = pink.
import { memo, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useLab } from './store';
import { useValueTip, hex } from './ValueTip';
import type { StepRecord, CpuSnapshot } from '../core/types';
import type { Stage } from '../core/explain';
import { REG16, REG8, SREG } from '../core/types';

export type Kind = 'addr' | 'data' | 'ctrl';
export interface Flow { d: string; kind: Kind; label?: string; id: string; lx?: number; ly?: number }

// ── geometry ────────────────────────────────────────────────
const BUS_Y = 318;
const GP = ['AX', 'BX', 'CX', 'DX'];
const PI = ['SP', 'BP', 'SI', 'DI'];
const SEGS = ['CS', 'DS', 'SS', 'ES'];
const rowY = (i: number) => 374 + 50 * i;
const segY = (i: number) => 56 + 38 * i;
const IP_Y = 232;

const reg16Of = (name: string) => (name.length === 2 && (name[1] === 'L' || name[1] === 'H') && 'ABCD'.includes(name[0]) ? name[0] + 'X' : name);

function regAnchor(name: string): { out: string; inn: (prefix: string) => string } | undefined {
  const r = reg16Of(name);
  const gi = GP.indexOf(r), pi = PI.indexOf(r), si = SEGS.indexOf(r);
  if (gi >= 0) { const y = rowY(gi) + 18; return { out: `M490,${y} H505 V${BUS_Y}`, inn: (p) => `${p} H505 V${y} H490` }; }
  if (pi >= 0) { const y = rowY(pi) + 18; return { out: `M640,${y} H655 V${BUS_Y}`, inn: (p) => `${p} H655 V${y} H640` }; }
  if (si >= 0) { const y = segY(si) + 16; return { out: `M580,${y} H596 V${BUS_Y}`, inn: (p) => `${p} H596 V${y} H580` }; }
  return undefined;
}

const P = {
  sigmaToMem: 'M300,110 H166',
  ctrlMem: 'M282,262 H232 V190 H166',
  memToBcu: 'M166,150 H214 V220 H337 V' + BUS_Y,
  bcuToMem: `M337,${BUS_Y} V220 H214 V150 H166`,
  memToQueue: 'M166,150 H214 V220 H392 V216 H610 V258 H640',
  queueToDec: 'M930,280 V360',
  decToAlu: 'M890,430 H858',
  aluOut: `M770,480 V512 H685 V${BUS_Y}`,
  aluToFlags: 'M815,480 V560',
  busToA: 'V400',
  addrIO: 'M282,242 H196 V370 H166',
  ctrlIO: 'M282,262 H232 V420 H166',
  ioToBcu: `M166,395 H214 V220 H337 V${BUS_Y}`,
  bcuToIO: `M337,${BUS_Y} V220 H214 V395 H166`,
  queueToSigma: `M660,280 V300 H404 V150 C404,132 384,120 358,118`,
  queueToAluB: `M760,280 V300 H835 V400`,
};
const segToSigma = (seg: string) => { const y = segY(SEGS.indexOf(seg)) + 16; return `M420,${y} C392,${y} 392,110 360,110`; };
const ipToSigma = `M420,${IP_Y + 16} C384,${IP_Y + 16} 356,176 342,136`;
const regToSigma = (r: string) => { const a = regAnchor(r); return a ? `${a.out} H404 V150 C404,132 384,120 358,118` : ''; };
const regToA = (r: string) => { const a = regAnchor(r); return a ? `${a.out} H735 V400` : ''; };
const regToB = (r: string) => { const a = regAnchor(r); return a ? `${a.out} H835 V400` : ''; };
const aluToReg = (r: string) => { const a = regAnchor(r); return a ? a.inn(P.aluOut) : ''; };
const memToReg = (r: string) => { const a = regAnchor(r); return a ? a.inn(P.memToBcu) : ''; };
const ioToReg = (r: string) => { const a = regAnchor(r); return a ? a.inn(P.ioToBcu) : ''; };
const regToMem = (r: string) => { const a = regAnchor(r); return a ? `${a.out} H337 V220 H214 V150 H166` : ''; };
const regToIO = (r: string) => { const a = regAnchor(r); return a ? `${a.out} H337 V220 H214 V395 H166` : ''; };
const regToReg = (s: string, d: string) => { const a = regAnchor(s), b = regAnchor(d); return a && b ? b.inn(a.out) : ''; };

function regName(o: StepRecord['instr']['operands'][number] | undefined): string | undefined {
  if (!o) return;
  if (o.kind === 'reg') return o.size === 8 ? REG8[o.reg] : REG16[o.reg];
  if (o.kind === 'sreg') return SREG[o.reg];
}

/** Which paths and units light up in a given stage. */
export function flowsFor(r: StepRecord, st: Stage): { flows: Flow[]; units: Set<string> } {
  const flows: Flow[] = [];
  const units = new Set<string>();
  const add = (id: string, d: string, kind: Kind, label?: string, lx?: number, ly?: number) => { if (d) flows.push({ id, d, kind, label, lx, ly }); };
  const ins = r.instr;
  const [o1, o2] = ins.operands;
  const dReg = regName(o1), sReg = regName(o2);
  const memRd = r.bus.filter((b) => b.kind === 'memRead');
  const memWr = r.bus.filter((b) => b.kind === 'memWrite');
  const ioRd = r.bus.find((b) => b.kind === 'ioRead');
  const ioWr = r.bus.find((b) => b.kind === 'ioWrite');
  const stackish = r.bus.some((b) => b.purpose === 'stack');
  const destRegs = r.regWrites.filter((w) => w.name !== 'SP' && w.name !== 'FLAGS').map((w) => w.name);
  const addrIn = () => {
    if (r.ea) {
      units.add('sigma'); units.add('seg:' + r.ea.segName);
      add('seg', segToSigma(r.ea.segName), 'addr');
      if (r.ea.base) { add('base', regToSigma(r.ea.base.name), 'addr'); units.add('reg:' + r.ea.base.name); }
      if (r.ea.index && r.ea.index.name !== 'AL') { add('index', regToSigma(r.ea.index.name), 'addr'); units.add('reg:' + r.ea.index.name); }
      if (r.ea.index?.name === 'AL') { add('index', regToSigma('AX'), 'addr'); units.add('reg:AL'); }
      if (r.ea.hasDisp) add('disp', P.queueToSigma, 'addr');
    }
  };
  const stackAddr = () => { units.add('sigma'); units.add('seg:SS'); units.add('reg:SP'); add('seg', segToSigma('SS'), 'addr'); add('sp', regToSigma('SP'), 'addr'); };

  switch (st.kind) {
    case 'fetch':
      units.add('seg:CS'); units.add('reg:IP'); units.add('sigma'); units.add('mem'); units.add('bcu'); units.add('queue');
      add('cs', segToSigma('CS'), 'addr'); add('ip', ipToSigma, 'addr');
      add('a', P.sigmaToMem, 'addr', 'CS:IP', 18, 46);
      add('c', P.ctrlMem, 'ctrl', 'MEMR', 112, 46);
      add('d', P.memToQueue, 'data');
      break;
    case 'decode':
      units.add('queue'); units.add('decoder');
      add('q', P.queueToDec, 'data');
      break;
    case 'ea':
      addrIn();
      break;
    case 'read': {
      if (memRd.length) {
        if (stackish && !r.ea) stackAddr(); else addrIn();
        if (stackish && r.ea && ins.mnemonic === 'POP') stackAddr();
        units.add('mem'); units.add('bcu');
        add('a', P.sigmaToMem, 'addr', `${hex(memRd[0].addr, 20)}H`, 18, 46);
        add('c', P.ctrlMem, 'ctrl', 'MEMR', 112, 46);
        if (r.alu) { add('d', `${P.memToBcu} H835 V400`, 'data'); units.add('alu'); }
        else if (destRegs.length) destRegs.slice(0, 2).forEach((n, i) => { add('d' + i, memToReg(n), 'data'); units.add('reg:' + n); });
        else add('d', P.memToBcu, 'data');
      }
      if (ioRd) {
        units.add('io'); units.add('bcu');
        add('ia', P.addrIO, 'addr', `PORT ${hex(ioRd.addr)}H`, 18, 326);
        add('ic', P.ctrlIO, 'ctrl', 'IOR', 124, 326);
        add('id', ioToReg(destRegs[0] ?? 'AX'), 'data');
        if (ins.portDX) { add('dx', regToSigma('DX').replace(/ H404.*/, ''), 'addr'); units.add('reg:DX'); }
      }
      break;
    }
    case 'alu': {
      units.add('alu'); units.add('decoder');
      add('ctl', P.decToAlu, 'ctrl');
      const t = r.alu!;
      if (t.mode === 'mul' || t.mode === 'div') {
        add('a', regToA('AX'), 'data'); units.add('reg:AX');
        if (t.mode === 'div' && t.width === 16) { add('dxa', regToA('DX'), 'data'); units.add('reg:DX'); }
        if (dReg) { add('b', regToB(dReg), 'data'); units.add('reg:' + dReg); }
      } else if (ins.mnemonic === 'NEG') {
        if (dReg) { add('b', regToB(dReg), 'data'); units.add('reg:' + dReg); }
      } else {
        if (dReg) { add('a', regToA(dReg), 'data'); units.add('reg:' + dReg); }
        if (sReg) { add('b', regToB(sReg), 'data'); units.add('reg:' + sReg); }
        else if (o2?.kind === 'imm' || ins.mnemonic === 'INC' || ins.mnemonic === 'DEC') add('b', P.queueToAluB, 'data');
      }
      break;
    }
    case 'write': {
      if (memWr.length) {
        if (stackish) stackAddr(); else addrIn();
        units.add('mem'); units.add('bcu');
        add('a', P.sigmaToMem, 'addr', `${hex(memWr[0].addr, 20)}H`, 18, 46);
        add('c', P.ctrlMem, 'ctrl', 'MEMW', 112, 46);
        if (r.alu) add('d', `${P.aluOut} H337 V220 H214 V150 H166`, 'data');
        else {
          const src = ins.mnemonic === 'PUSH' || ins.mnemonic === 'PUSHF' ? (ins.mnemonic === 'PUSHF' ? undefined : dReg) : ins.mnemonic === 'XCHG' ? (o1.kind === 'mem' ? sReg : dReg) : sReg;
          add('d', src ? regToMem(src) : P.bcuToMem, 'data');
          if (src) units.add('reg:' + src);
          if (ins.mnemonic === 'PUSHF') units.add('flags');
        }
      }
      if (ioWr) {
        units.add('io'); units.add('bcu');
        add('ia', P.addrIO, 'addr', `PORT ${hex(ioWr.addr)}H`, 18, 326);
        add('ic', P.ctrlIO, 'ctrl', 'IOW', 124, 326);
        add('id', regToIO('AX'), 'data');
        units.add('reg:' + (ioWr.size === 8 ? 'AL' : 'AX'));
      }
      for (const [i, n] of destRegs.entries()) {
        units.add('reg:' + n);
        if (memRd.length || ioRd) continue; // already delivered in the read stage
        if (r.alu) add('w' + i, aluToReg(n), 'data');
        else if (ins.mnemonic === 'MOV' && sReg) add('w' + i, regToReg(sReg, n), 'data');
        else if (ins.mnemonic === 'XCHG' && sReg && dReg) add('w' + i, regToReg(n === dReg ? sReg : dReg, n), 'data');
        else if (ins.mnemonic === 'LEA') add('w' + i, regAnchor(n)?.inn(`M404,150 V${BUS_Y}`) ?? '', 'addr');
        else if (ins.mnemonic === 'LAHF') { add('w' + i, regAnchor('AX')?.inn(`M700,590 H685 V${BUS_Y}`) ?? '', 'data'); units.add('flags'); }
        else if (o2?.kind === 'imm') add('w' + i, regAnchor(n)?.inn(`M760,280 V${BUS_Y}`) ?? '', 'data');
      }
      break;
    }
    case 'flags':
      units.add('flags');
      if (r.alu) { add('f', P.aluToFlags, 'ctrl'); units.add('alu'); }
      if (ins.mnemonic === 'SAHF') { add('f', `${regAnchor('AX')!.out} H685 V590 H700`, 'data'); units.add('reg:AH'); }
      if (ins.mnemonic === 'POPF') { add('f', `${P.memToBcu} H685 V590 H700`, 'data'); }
      break;
    case 'ip':
      units.add('reg:IP');
      break;
    case 'error':
      units.add('alu'); units.add('error');
      break;
  }
  return { flows, units };
}

// ── drawing ─────────────────────────────────────────────────
function FlowPath({ f, idx }: { f: Flow; idx: number }) {
  const color = `var(--${f.kind})`;
  const start = /M\s*([\d.]+),([\d.]+)/.exec(f.d);
  const nums = f.d.match(/-?[\d.]+/g)!.map(Number);
  const ex = nums[nums.length - 2], ey = nums[nums.length - 1];
  return (
    <g className="flow">
      <path d={f.d} stroke={color} strokeWidth={7} opacity={0.14} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <motion.path d={f.d} stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.45, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }} />
      <path d={f.d} stroke="white" strokeWidth={1.2} fill="none" className="flow-dash" opacity={0.55} />
      <circle r={4} fill={color} filter="url(#glow)">
        <animateMotion dur="1.1s" repeatCount="indefinite" path={f.d} begin={`${idx * 0.08}s`} />
      </circle>
      <circle cx={ex} cy={ey} r={3} fill={color} />
      {f.label && start && (
        <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.25 }} transform={`translate(${f.lx ?? Number(start[1])},${f.ly ?? Number(start[2]) - 10})`}>
          <rect x={0} y={-13} rx={5} width={f.label.length * 7.6 + 12} height={18} fill="var(--bg)" stroke={color} strokeWidth={1} />
          <text x={6} y={1} fontSize={12} fill={color} className="mono" fontWeight={700}>{f.label}</text>
        </motion.g>
      )}
    </g>
  );
}

function Box({ x, y, w, h, active, label, sub, error }: { x: number; y: number; w: number; h: number; active?: boolean; label?: string; sub?: string; error?: boolean }) {
  return (
    <g>
      <motion.rect x={x} y={y} width={w} height={h} rx={10}
        animate={{ stroke: error ? 'var(--err)' : active ? 'var(--accent)' : 'var(--line)', fill: active ? 'var(--unit-active)' : 'var(--unit)' }}
        transition={{ duration: 0.35 }} strokeWidth={1.2} filter={active ? 'url(#softglow)' : undefined} />
      {label && <text x={x + w / 2} y={y + 18} textAnchor="middle" className="u-label">{label}</text>}
      {sub && <text x={x + w / 2} y={y + 32} textAnchor="middle" className="u-sub">{sub}</text>}
    </g>
  );
}

function RegRow({ name, x, y, w, value, active, changed, split, tip }: {
  name: string; x: number; y: number; w: number; value: number; active: Set<string>; changed: boolean; split?: boolean; tip: ReturnType<typeof useValueTip>;
}) {
  const on = active.has('reg:' + name) || active.has('seg:' + name);
  const hiOn = active.has('reg:' + name[0] + 'H');
  const loOn = active.has('reg:' + name[0] + 'L');
  const h = name === 'IP' ? 32 : SEGS.includes(name) ? 32 : 36;
  const vx = x + 44;
  return (
    <g>
      <motion.rect x={x} y={y} width={w} height={h} rx={7}
        animate={{ fill: on || hiOn || loOn ? 'var(--reg-active)' : 'var(--reg)', stroke: changed ? 'var(--data)' : on ? 'var(--accent)' : 'var(--line)' }}
        transition={{ duration: 0.3 }} strokeWidth={changed ? 1.6 : 1} />
      <text x={x + 12} y={y + h / 2 + 4} className="r-name">{name}</text>
      {split ? (
        <>
          {[1, 0].map((half) => {
            const hv = half ? value >> 8 : value & 0xff;
            const hn = name[0] + (half ? 'H' : 'L');
            const hx = vx + (half ? 0 : (w - 52) / 2);
            const hw = (w - 56) / 2;
            const lit = half ? hiOn : loOn;
            return (
              <g key={half} onMouseEnter={(e) => tip.show(e, hv, 8, hn)} onMouseLeave={tip.hide} style={{ cursor: 'help' }}>
                <rect x={hx} y={y + 5} width={hw} height={h - 10} rx={5} fill={lit ? 'var(--half-active)' : 'var(--half)'} />
                <text x={hx + hw / 2} y={y + h / 2 + 4.5} textAnchor="middle" className="r-val mono">
                  <motion.tspan key={hv} initial={{ opacity: 0.2 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>{hex(hv, 8)}</motion.tspan>
                </text>
                <text x={hx + hw / 2} y={y - 2} textAnchor="middle" className="r-half">{hn}</text>
              </g>
            );
          })}
        </>
      ) : (
        <g onMouseEnter={(e) => tip.show(e, value, 16, name)} onMouseLeave={tip.hide} style={{ cursor: 'help' }}>
          <rect x={vx} y={y + 5} width={w - 54} height={h - 10} rx={5} fill="var(--half)" />
          <text x={vx + (w - 54) / 2} y={y + h / 2 + 4.5} textAnchor="middle" className="r-val mono">
            <motion.tspan key={value} initial={{ opacity: 0.2 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>{hex(value, 16)}</motion.tspan>
          </text>
        </g>
      )}
    </g>
  );
}

function DiagramInner({ cpu, rec, stage, animating, nextQueue }: { cpu: CpuSnapshot; rec?: StepRecord; stage?: Stage; animating: boolean; nextQueue: number[] }) {
  const tip = useValueTip();
  const { flows, units } = useMemo(() => (rec && stage && animating ? flowsFor(rec, stage) : { flows: [], units: new Set<string>() }), [rec, stage, animating]);
  const changed = new Set(rec && (!animating || stage?.kind === 'write' || stage?.kind === 'flags' || stage?.kind === 'ip') ? rec.regWrites.map((w) => reg16Of(w.name)) : []);
  if (rec && animating && stage?.kind === 'ip') changed.add('IP');
  const stageNo = rec && stage ? ['fetch', 'decode', 'ea', 'read', 'alu', 'write', 'flags', 'ip'].indexOf(stage.kind) + 1 : 0;

  const queueBytes = rec && animating ? rec.fetch.queue : nextQueue;
  const queueUsed = rec && animating && stage && stage.kind !== 'fetch' ? rec.instr.length : 0;
  const ea = rec?.ea;
  const showSigma = animating && (stage?.kind === 'ea' || stage?.kind === 'read' || stage?.kind === 'write' || stage?.kind === 'fetch');
  const sigmaText = stage?.kind === 'fetch' && rec
    ? `${hex(rec.fetch.cs)}0+${hex(rec.fetch.ip)}`
    : ea ? `${hex(ea.segValue)}0+${hex(ea.ea)}` : rec?.bus[0]?.seg !== undefined ? `${hex(rec.bus[0].seg!)}0+${hex(rec.bus[0].offset!)}` : '';
  const sigmaRes = stage?.kind === 'fetch' && rec ? rec.fetch.phys : ea ? ea.phys : rec?.bus.find((b) => b.kind.startsWith('mem'))?.addr;
  const busNow = rec && animating && stage ? rec.bus.find((b) => (stage.kind === 'read' && (b.kind === 'memRead' || b.kind === 'ioRead')) || (stage.kind === 'write' && (b.kind === 'memWrite' || b.kind === 'ioWrite'))) : undefined;
  const fl = (bit: number) => ((cpu.undef >> bit) & 1 ? '?' : String((cpu.flags >> bit) & 1));

  return (
    <svg viewBox="0 0 1000 690" className="diagram" direction="ltr" role="img" aria-label="مخطط معمارية 8086">
      <defs>
        <filter id="glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <filter id="softglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" in="SourceAlpha" result="b" /><feFlood floodColor="var(--accent)" floodOpacity="0.35" /><feComposite in2="b" operator="in" /><feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <linearGradient id="bus" x1="0" x2="1"><stop offset="0" stopColor="var(--data)" stopOpacity="0.05" /><stop offset="0.5" stopColor="var(--data)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--data)" stopOpacity="0.05" /></linearGradient>
      </defs>

      {/* external: memory + I/O */}
      <Box x={16} y={60} w={150} h={180} active={units.has('mem')} label="الذاكرة" sub="Memory · 1 MB" />
      <text x={91} y={130} textAnchor="middle" className="u-mono mono">00000–FFFFFH</text>
      {busNow?.kind.startsWith('mem') && (
        <motion.g initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} key={busNow.kind + busNow.addr}>
          <text x={91} y={170} textAnchor="middle" className="u-mono mono" fill="var(--addr)">{hex(busNow.addr, 20)}H</text>
          <text x={91} y={192} textAnchor="middle" className="u-big mono" fill="var(--data)">{busNow.size === 8 ? hex(busNow.value, 8) : hex(busNow.value)}H</text>
          <text x={91} y={214} textAnchor="middle" className="u-sub">{busNow.kind === 'memRead' ? 'READ' : 'WRITE'}</text>
        </motion.g>
      )}
      <Box x={16} y={340} w={150} h={100} active={units.has('io')} label="منافذ I/O" sub="64K ports" />
      {busNow?.kind.startsWith('io') && (
        <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <text x={91} y={402} textAnchor="middle" className="u-mono mono" fill="var(--addr)">PORT {hex(busNow.addr)}H</text>
          <text x={91} y={424} textAnchor="middle" className="u-big mono" fill="var(--data)">{busNow.size === 8 ? hex(busNow.value, 8) : hex(busNow.value)}H</text>
        </motion.g>
      )}

      {/* system bus */}
      {[[196, 'addr', 'A19–A0'], [214, 'data', 'D15–D0'], [232, 'ctrl', 'RD/WR']].map(([x, k, l]) => (
        <g key={k as string}>
          <line x1={x as number} x2={x as number} y1={70} y2={440} stroke={`var(--${k})`} strokeOpacity={0.35} strokeWidth={2} />
          <text x={x as number} y={458} textAnchor="end" transform={`rotate(-60 ${x} 458)`} className="bus-label mono" fill={`var(--${k})`}>{l as string}</text>
        </g>
      ))}
      {[110, 150, 190].map((y, i) => <line key={y} x1={166} x2={[196, 214, 232][i]} y1={y} y2={y} stroke={`var(--${['addr', 'data', 'ctrl'][i]})`} strokeOpacity={0.3} strokeWidth={1.5} />)}
      {[370, 395, 420].map((y, i) => <line key={y} x1={166} x2={[196, 214, 232][i]} y1={y} y2={y} stroke={`var(--${['addr', 'data', 'ctrl'][i]})`} strokeOpacity={0.3} strokeWidth={1.5} />)}
      <line x1={282} x2={214} y1={220} y2={220} stroke="var(--data)" strokeOpacity={0.3} strokeWidth={1.5} />
      <line x1={282} x2={196} y1={242} y2={242} stroke="var(--addr)" strokeOpacity={0.3} strokeWidth={1.5} />
      <line x1={282} x2={232} y1={262} y2={262} stroke="var(--ctrl)" strokeOpacity={0.3} strokeWidth={1.5} />
      <line x1={300} x2={196} y1={110} y2={110} stroke="var(--addr)" strokeOpacity={0.3} strokeWidth={1.5} />

      {/* BIU */}
      <rect x={260} y={20} width={724} height={284} rx={16} className="region" />
      <text x={968} y={44} textAnchor="end" className="region-title">BIU · وحدة واجهة الناقل</text>
      <Box x={282} y={196} w={110} h={84} active={units.has('bcu')} label="التحكم بالناقل" sub="Bus Control" />
      {/* Σ adder */}
      <motion.circle cx={330} cy={110} r={30} animate={{ stroke: units.has('sigma') ? 'var(--addr)' : 'var(--line)', fill: units.has('sigma') ? 'var(--sigma-active)' : 'var(--unit)' }} strokeWidth={1.4} />
      <text x={330} y={118} textAnchor="middle" className="sigma">Σ</text>
      <text x={330} y={160} textAnchor="middle" className="u-sub" direction="ltr">seg×10H + offset</text>
      {showSigma && sigmaText && (
        <motion.g initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} key={sigmaText + stage?.kind}>
          <rect x={262} y={26} width={136} height={42} rx={8} fill="var(--bg)" stroke="var(--addr)" strokeOpacity={0.7} />
          <text x={330} y={43} textAnchor="middle" className="u-mono mono" fill="var(--addr)">{sigmaText}</text>
          <text x={330} y={61} textAnchor="middle" className="u-mono mono" fontWeight={700} fill="var(--addr)">= {sigmaRes !== undefined ? hex(sigmaRes, 20) + 'H' : ''}</text>
        </motion.g>
      )}
      {/* segment registers + IP */}
      {SEGS.map((s, i) => <RegRow key={s} name={s} x={420} y={segY(i)} w={160} value={cpu.sregs[SREG.indexOf(s as never)]} active={units} changed={changed.has(s)} tip={tip} />)}
      <RegRow name="IP" x={420} y={IP_Y} w={160} value={cpu.ip} active={units} changed={changed.has('IP')} tip={tip} />
      <text x={500} y={IP_Y + 48} textAnchor="middle" className="u-sub">مؤشر التعليمة</text>
      {/* queue */}
      <text x={790} y={226} textAnchor="middle" className="u-sub">Instruction Queue · طابور التعليمات (6 بايت)</text>
      {Array.from({ length: 6 }, (_, i) => {
        const b = queueBytes[i] ?? 0;
        const used = i < queueUsed;
        const inInstr = rec && animating && i < rec.instr.length;
        return (
          <g key={i}>
            <motion.rect x={640 + i * 50} y={236} width={44} height={44} rx={8}
              animate={{ fill: inInstr ? (used ? 'var(--q-used)' : 'var(--q-active)') : 'var(--reg)', stroke: units.has('queue') && inInstr ? 'var(--data)' : 'var(--line)', opacity: used ? 0.55 : 1 }}
              transition={{ duration: 0.3, delay: stage?.kind === 'fetch' ? i * 0.06 : 0 }} strokeWidth={1} />
            <text x={662 + i * 50} y={263} textAnchor="middle" className="r-val mono">{hex(b, 8)}</text>
          </g>
        );
      })}
      <text x={652} y={296} className="u-sub" textAnchor="start">← EU تأخذ من هنا</text>
      <Box x={620} y={64} w={344} h={120} label="" />
      <text x={792} y={88} textAnchor="middle" className="u-sub">التعليمة الحالية</text>
      <text x={792} y={124} textAnchor="middle" className="instr-text mono">{rec && (animating || true) ? rec.text : '—'}</text>
      <text x={792} y={152} textAnchor="middle" className="u-mono mono" fill="var(--muted)">
        {rec ? rec.fetch.bytes.map((b) => hex(b, 8)).join(' ') : ''}
      </text>
      {rec?.error && <text x={792} y={172} textAnchor="middle" className="u-sub" fill="var(--err)">{rec.error.code === 'DIVIDE_ERROR' ? 'Divide Error → INT 0' : 'خطأ'}</text>}

      {/* internal bus */}
      <rect x={300} y={BUS_Y - 5} width={660} height={10} rx={5} fill="url(#bus)" />
      <text x={958} y={BUS_Y - 9} textAnchor="end" className="bus-label">الناقل الداخلي 16 بت</text>
      <line x1={337} x2={337} y1={280} y2={BUS_Y} stroke="var(--data)" strokeOpacity={0.3} strokeWidth={1.5} />
      <line x1={930} x2={930} y1={280} y2={360} stroke="var(--data)" strokeOpacity={0.25} strokeWidth={1.5} strokeDasharray="3 4" />

      {/* EU */}
      <rect x={260} y={336} width={724} height={344} rx={16} className="region" />
      <text x={968} y={666} textAnchor="end" className="region-title">EU · وحدة التنفيذ</text>
      {GP.map((r, i) => <RegRow key={r} name={r} x={290} y={rowY(i)} w={200} value={cpu.regs[REG16.indexOf(r as never)]} active={units} changed={changed.has(r)} split tip={tip} />)}
      {PI.map((r, i) => <RegRow key={r} name={r} x={520} y={rowY(i)} w={120} value={cpu.regs[REG16.indexOf(r as never)]} active={units} changed={changed.has(r)} tip={tip} />)}
      <text x={390} y={598} textAnchor="middle" className="u-sub">مسجّلات عامة</text>
      <text x={580} y={598} textAnchor="middle" className="u-sub">مؤشرات وفهارس</text>
      {/* ALU */}
      <motion.path d="M700,400 L770,400 L785,425 L800,400 L870,400 L835,480 L735,480 Z"
        animate={{ fill: units.has('alu') ? (units.has('error') ? 'var(--err-soft)' : 'var(--alu-active)') : 'var(--unit)', stroke: units.has('alu') ? (units.has('error') ? 'var(--err)' : 'var(--data)') : 'var(--line)' }}
        strokeWidth={1.4} filter={units.has('alu') ? 'url(#softglow)' : undefined} />
      <text x={785} y={458} textAnchor="middle" className="alu-label">ALU</text>
      {rec?.alu && animating && stage?.kind === 'alu' && (
        <motion.text initial={{ opacity: 0 }} animate={{ opacity: 1 }} x={785} y={474} textAnchor="middle" className="u-mono mono" fill="var(--data)">
          {rec.alu.op} → {rec.alu.divError ? '!' : (rec.alu.width === 8 ? hex(rec.alu.result, 8) : hex(rec.alu.result))}
        </motion.text>
      )}
      <Box x={890} y={360} w={80} h={110} active={units.has('decoder')} label="الفك" sub="Decoder" />
      <text x={930} y={420} textAnchor="middle" className="u-sub">Control</text>
      {rec && animating && (stage?.kind === 'decode') && <motion.text initial={{ opacity: 0 }} animate={{ opacity: 1 }} x={930} y={448} textAnchor="middle" className="u-mono mono" fill="var(--ctrl)">{rec.instr.mnemonic}</motion.text>}
      {/* flags mini */}
      <Box x={700} y={560} w={264} h={66} active={units.has('flags')} />
      <text x={832} y={578} textAnchor="middle" className="u-sub">FLAGS</text>
      {(['OF', 'DF', 'IF', 'TF', 'SF', 'ZF', 'AF', 'PF', 'CF'] as const).map((f, i) => {
        const bit = { OF: 11, DF: 10, IF: 9, TF: 8, SF: 7, ZF: 6, AF: 4, PF: 2, CF: 0 }[f];
        const v = fl(bit);
        return (
          <g key={f}>
            <text x={718 + i * 28.5} y={598} textAnchor="middle" className="f-name">{f}</text>
            <text x={718 + i * 28.5} y={616} textAnchor="middle" className={`f-val mono ${v === '1' ? 'on' : v === '?' ? 'u' : ''}`}>{v}</text>
          </g>
        );
      })}

      {/* active flows */}
      <g>{flows.map((f, i) => <FlowPath key={`${rec?.index}-${stage?.kind}-${f.id}`} f={f} idx={i} />)}</g>

      {/* stage badge */}
      {animating && stageNo > 0 && stage && (
        <motion.g key={stage.kind} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }} style={{ transformOrigin: '300px 330px' }}>
          <rect x={420} y={302} width={160} height={30} rx={15} fill="var(--bg)" stroke="var(--accent)" />
          <text x={500} y={322} textAnchor="middle" className="stage-badge">{stageNo}. {stage.title}</text>
        </motion.g>
      )}
    </svg>
  );
}

const MemoDiagram = memo(DiagramInner);

export function Diagram() {
  const L = useLab();
  const cpu = L.viewCpu();
  const rec = L.record;
  const cs = cpu.sregs[1];
  const nextQueue = Array.from({ length: 6 }, (_, i) => L.m.mem.read8(((cs << 4) + ((cpu.ip + i) & 0xffff)) & 0xfffff));
  return <MemoDiagram cpu={cpu} rec={rec} stage={L.stage} animating={L.animating} nextQueue={nextQueue} />;
}
