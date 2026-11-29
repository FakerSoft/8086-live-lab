// Random short programs + tracing questions. Answers are computed by the real simulator.
import { Machine } from '../core/machine';
import type { FlagName, FlagValue } from '../core/types';

export interface ExamQ {
  label: string;
  kind: 'val' | 'flag';
  /** register name, 'PA' (physical address of the step's operand), or '[xxxxx]' memory byte */
  target: string;
  digits: number; // hex digits expected (2, 4, 5)
  answer: number | FlagValue;
}
export interface ExamItem { title: string; code: string; questions: ExamQ[]; topic: string }

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1_000_000) / 1_000_000; };
}

const hx = (v: number, d: number) => v.toString(16).toUpperCase().padStart(d, '0');
const EDGE8 = [0x00, 0x01, 0x7f, 0x80, 0xff, 0x0f, 0xf0];

type Tpl = (r: () => number) => { title: string; topic: string; code: string; ask: { label?: string; target: string; kind?: 'val' | 'flag' }[] };

const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];
const byte = (r: () => number) => (r() < 0.4 ? pick(r, EDGE8) : Math.floor(r() * 256));
const word = (r: () => number) => Math.floor(r() * 0x10000);
const flags2 = (r: () => number, pool: FlagName[]) => {
  const a = pool[Math.floor(r() * pool.length)];
  let b = pool[Math.floor(r() * pool.length)];
  if (b === a) b = pool[(pool.indexOf(a) + 1) % pool.length];
  return [a, b];
};

const TEMPLATES: Tpl[] = [
  (r) => {
    const op = pick(r, ['ADD', 'SUB', 'ADC', 'SBB', 'CMP']);
    const [f1, f2] = flags2(r, ['CF', 'ZF', 'SF', 'OF', 'AF', 'PF']);
    return { title: `${op} على بايت`, topic: 'الحساب والفلاكات', code: `; @setup AL=${hx(byte(r), 2)}H BL=${hx(byte(r), 2)}H CF=${r() < 0.5 ? 1 : 0}\n${op} AL, BL`, ask: [{ target: 'AL' }, { target: f1, kind: 'flag' }, { target: f2, kind: 'flag' }] };
  },
  (r) => {
    const op = pick(r, ['INC', 'DEC']);
    return { title: `${op} و CF`, topic: 'INC و DEC', code: `; @setup AL=${hx(pick(r, [0xff, 0x00, 0x7f, 0x80, byte(r)]), 2)}H CF=${r() < 0.5 ? 1 : 0}\n${op} AL`, ask: [{ target: 'AL' }, { target: 'CF', kind: 'flag' }, { target: pick(r, ['ZF', 'OF', 'SF'] as const), kind: 'flag' }] };
  },
  (r) => ({ title: 'NEG', topic: 'NEG', code: `; @setup AL=${hx(pick(r, [0, 0x80, 0x01, 0xff, byte(r)]), 2)}H\nNEG AL`, ask: [{ target: 'AL' }, { target: 'CF', kind: 'flag' }, { target: 'OF', kind: 'flag' }] }),
  (r) => {
    const op = pick(r, ['MUL', 'IMUL']);
    return { title: `${op} BL`, topic: 'الضرب', code: `; @setup AL=${hx(byte(r), 2)}H BL=${hx(byte(r), 2)}H\n${op} BL`, ask: [{ target: 'AX' }, { target: 'CF', kind: 'flag' }, { target: 'ZF', kind: 'flag' }] };
  },
  (r) => {
    const d = 2 + Math.floor(r() * 30), q = Math.floor(r() * 256), m = Math.floor(r() * d);
    return { title: 'DIV BL', topic: 'القسمة', code: `; @setup AX=${hx(q * d + m, 4)}H BL=${hx(d, 2)}H\nDIV BL`, ask: [{ target: 'AL', label: 'AL (خارج القسمة)' }, { target: 'AH', label: 'AH (الباقي)' }] };
  },
  (r) => ({ title: 'المكدس', topic: 'PUSH و POP', code: `; @setup AX=${hx(word(r), 4)}H BX=${hx(word(r), 4)}H SP=0100H\nPUSH AX\nPUSH BX\nPOP AX`, ask: [{ target: 'AX' }, { target: 'SP' }] }),
  (r) => {
    const ds = 0x1000 + Math.floor(r() * 0x30) * 0x100, bx = Math.floor(r() * 0x40) * 0x10, si = Math.floor(r() * 0x40) * 2, d = Math.floor(r() * 0x80);
    const mode = pick(r, [`[BX+SI+${hx(d, 2)}H]`, `[BX+${hx(d, 2)}H]`, '[BX+SI]', `[SI+${hx(d, 2)}H]`]);
    return { title: 'العنوان الفيزيائي', topic: 'أنماط العنونة', code: `; @setup DS=${hx(ds, 4)}H BX=${hx(bx, 4)}H SI=${hx(si, 4)}H\nMOV AL, ${mode}`, ask: [{ target: 'PA', label: 'العنوان الفيزيائي للمعامل' }] };
  },
  (r) => {
    const bp = Math.floor(r() * 0x40) * 0x10, d = Math.floor(r() * 0x40) * 4;
    return { title: 'BP والمقطع', topic: 'المقطع الافتراضي', code: `; @setup DS=2000H SS=3000H BP=${hx(bp, 4)}H\nMOV AX, [BP+${hx(d, 2)}H]`, ask: [{ target: 'PA', label: 'العنوان الفيزيائي (انتبه للمقطع)' }] };
  },
  (r) => {
    const v = word(r);
    return { title: 'Little Endian', topic: 'Little Endian', code: `; @setup DS=2000H\nMOV AX, ${hx(v, 4)}H\nMOV [0200H], AX`, ask: [{ target: '[20200]', label: 'البايت [20200H]' }, { target: '[20201]', label: 'البايت [20201H]' }] };
  },
  (r) => {
    const si = Math.floor(r() * 0x100) * 2, d = Math.floor(r() * 0x40);
    return { title: 'LEA', topic: 'LEA', code: `; @setup SI=${hx(si, 4)}H\nLEA BX, [SI+${hx(d, 2)}H]`, ask: [{ target: 'BX' }] };
  },
  (r) => ({ title: 'XCHG', topic: 'XCHG', code: `; @setup AX=${hx(word(r), 4)}H BX=${hx(word(r), 4)}H\nXCHG AX, BX\nADD AL, BL`, ask: [{ target: 'AX' }, { target: 'BX' }] }),
  (r) => {
    const cf = r() < 0.5 ? 1 : 0, zf = r() < 0.5 ? 1 : 0, sf = r() < 0.5 ? 1 : 0;
    return { title: 'LAHF', topic: 'LAHF و SAHF', code: `; @setup CF=${cf} ZF=${zf} SF=${sf}\nLAHF`, ask: [{ target: 'AH' }] };
  },
];

function answerOf(m: Machine, target: string): { answer: number | FlagValue; digits: number } {
  if (target === 'PA') { const rec = m.trace.find((t) => t.ea); return { answer: rec!.ea!.phys, digits: 5 }; }
  if (target.startsWith('[')) return { answer: m.mem.read8(parseInt(target.slice(1, -1), 16)), digits: 2 };
  if (['CF', 'ZF', 'SF', 'OF', 'AF', 'PF'].includes(target)) return { answer: m.flag(target as FlagName), digits: 1 };
  return { answer: m.getReg(target), digits: /^[A-D][LH]$/.test(target) ? 2 : 4 };
}

export function generateExam(seed: number, count = 6): ExamItem[] {
  const r = rng(seed);
  const order = [...TEMPLATES.keys()].sort(() => r() - 0.5);
  const out: ExamItem[] = [];
  for (let k = 0; k < count; k++) {
    const t = TEMPLATES[order[k % order.length]](r);
    const m = new Machine();
    const res = m.load(t.code);
    if (!res.ok) throw new Error('exam template produced invalid code: ' + t.code);
    m.run();
    out.push({
      title: t.title,
      topic: t.topic,
      code: t.code,
      questions: t.ask.map((a) => {
        const { answer, digits } = answerOf(m, a.target);
        return { label: a.label ?? (a.kind === 'flag' ? a.target : `${a.target} = ؟`), kind: a.kind ?? 'val', target: a.target, digits, answer };
      }),
    });
  }
  return out;
}
