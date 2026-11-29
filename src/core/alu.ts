// ─────────────────────────────────────────────────────────────
// ALU: exact 8086 arithmetic and flag semantics.
// Every function returns the result, the six status flags
// (0 / 1 / 'U' = undefined) and a trace for the UI.
// ─────────────────────────────────────────────────────────────
import type { AluTrace, BitStep, FlagName, FlagValue, Mnemonic, Size } from './types';

export type StatusFlags = Partial<Record<FlagName, FlagValue>>;

export interface AluResult {
  result: number;
  high?: number;
  flags: StatusFlags;
  trace: AluTrace;
  divError?: 'zero' | 'overflow';
}

export const mask = (w: Size) => (w === 8 ? 0xff : 0xffff);
export const signBit = (w: Size) => (w === 8 ? 0x80 : 0x8000);
export const toSigned = (v: number, w: Size) => {
  const m = mask(w);
  v &= m;
  return v & signBit(w) ? v - (m + 1) : v;
};

/** PF = 1 when the low byte of the result has an even number of 1 bits. */
export function parity(v: number): 0 | 1 {
  let x = v & 0xff;
  let n = 0;
  while (x) {
    n += x & 1;
    x >>= 1;
  }
  return n % 2 === 0 ? 1 : 0;
}

export function popcount8(v: number): number {
  let x = v & 0xff, n = 0;
  while (x) { n += x & 1; x >>= 1; }
  return n;
}

/** Ripple chain for the bit microscope. Add: carries. Sub: borrows. */
export function rippleChain(a: number, b: number, cin: number, w: Size, mode: 'add' | 'sub'): BitStep[] {
  const steps: BitStep[] = [];
  let c = cin & 1;
  for (let i = 0; i < w; i++) {
    const ai = (a >> i) & 1;
    const bi = (b >> i) & 1;
    const r = ai ^ bi ^ c;
    let cout: number;
    if (mode === 'add') cout = (ai & bi) | (ai & c) | (bi & c);
    else cout = ((~ai & 1) & bi) | ((~(ai ^ bi) & 1) & c);
    steps.push({ i, a: ai, b: bi, cin: c, r, cout });
    c = cout;
  }
  return steps;
}

function szp(r: number, w: Size): StatusFlags {
  return {
    ZF: (r & mask(w)) === 0 ? 1 : 0,
    SF: r & signBit(w) ? 1 : 0,
    PF: parity(r),
  };
}

/** ADD / ADC / INC (INC keeps CF: caller drops it). */
export function add(op: Mnemonic, a: number, b: number, cin: number, w: Size): AluResult {
  const m = mask(w);
  a &= m; b &= m; cin &= 1;
  const full = a + b + cin;
  const r = full & m;
  const flags: StatusFlags = {
    CF: full > m ? 1 : 0,
    AF: (a ^ b ^ r) & 0x10 ? 1 : 0,
    OF: (a ^ r) & (b ^ r) & signBit(w) ? 1 : 0,
    ...szp(r, w),
  };
  if (op === 'INC') delete flags.CF;
  return {
    result: r,
    flags,
    trace: { op, width: w, mode: 'add', a, b, carryIn: cin, result: r, chain: rippleChain(a, b, cin, w, 'add'), stored: true },
  };
}

/** SUB / SBB / CMP / DEC / NEG. */
export function sub(op: Mnemonic, a: number, b: number, bin: number, w: Size): AluResult {
  const m = mask(w);
  a &= m; b &= m; bin &= 1;
  const full = a - b - bin;
  const r = full & m;
  const flags: StatusFlags = {
    CF: full < 0 ? 1 : 0,
    AF: (a ^ b ^ r) & 0x10 ? 1 : 0,
    OF: (a ^ b) & (a ^ r) & signBit(w) ? 1 : 0,
    ...szp(r, w),
  };
  if (op === 'DEC') delete flags.CF;
  if (op === 'NEG') flags.CF = b !== 0 ? 1 : 0; // identical to borrow of 0 - b, stated explicitly
  return {
    result: r,
    flags,
    trace: { op, width: w, mode: 'sub', a, b, carryIn: bin, result: r, chain: rippleChain(a, b, bin, w, 'sub'), stored: op !== 'CMP' },
  };
}

const U: FlagValue = 'U';

/** MUL / IMUL: byte → AX, word → DX:AX. CF=OF; SF ZF AF PF undefined. */
export function mul(op: 'MUL' | 'IMUL', a: number, b: number, w: Size): AluResult {
  const m = mask(w);
  a &= m; b &= m;
  let lo: number, hi: number, overflow: boolean;
  if (op === 'MUL') {
    const p = a * b; // ≤ 0xFFFE0001, exact in double
    lo = p & m;
    hi = Math.floor(p / (m + 1)) & m;
    overflow = hi !== 0;
  } else {
    const p = toSigned(a, w) * toSigned(b, w);
    const fullMask = w === 8 ? 0xffff : 0xffffffff;
    const up = p < 0 ? (p + fullMask + 1) : p; // two's complement of double width
    lo = up % (m + 1);
    hi = Math.floor(up / (m + 1)) & m;
    overflow = p < toSigned(signBit(w), w) || p > (signBit(w) - 1);
  }
  const f: FlagValue = overflow ? 1 : 0;
  return {
    result: lo,
    high: hi,
    flags: { CF: f, OF: f, SF: U, ZF: U, AF: U, PF: U },
    trace: { op, width: w, mode: 'mul', a, b, carryIn: 0, result: lo, high: hi, stored: true },
  };
}

/**
 * DIV / IDIV. Dividend is double width (AX for byte, DX:AX for word).
 * Quotient → AL/AX, remainder → AH/DX. All six status flags undefined.
 * 8086 raises a divide error (INT 0) when the divisor is 0 or the quotient
 * doesn't fit; for IDIV the 8086 accepts quotients −127…+127 (bytes) and
 * −32767…+32767 (words) — the most-negative value also faults on the 8086.
 */
export function div(op: 'DIV' | 'IDIV', dividend: number, divisor: number, w: Size): AluResult {
  const m = mask(w);
  const dm = w === 8 ? 0xffff : 0xffffffff;
  dividend = dividend >>> 0;
  dividend = w === 8 ? dividend & dm : dividend;
  divisor &= m;
  const flags: StatusFlags = { CF: U, OF: U, SF: U, ZF: U, AF: U, PF: U };
  const base: AluTrace = { op, width: w, mode: 'div', a: dividend, b: divisor, carryIn: 0, result: 0, stored: true };
  if (divisor === 0) {
    return { result: 0, high: 0, flags: {}, divError: 'zero', trace: { ...base, divError: 'zero' } };
  }
  let q: number, r: number;
  if (op === 'DIV') {
    q = Math.floor(dividend / divisor);
    r = dividend % divisor;
    if (q > m) return { result: 0, high: 0, flags: {}, divError: 'overflow', trace: { ...base, divError: 'overflow' } };
  } else {
    const sd = dividend > dm / 2 ? dividend - (dm + 1) : dividend;
    const sv = toSigned(divisor, w);
    q = Math.trunc(sd / sv);
    r = sd - q * sv; // same sign as dividend
    const lim = signBit(w) - 1; // 127 / 32767
    if (q > lim || q < -lim) {
      return { result: 0, high: 0, flags: {}, divError: 'overflow', trace: { ...base, divError: 'overflow' } };
    }
    q &= m;
    r &= m;
  }
  return { result: q, high: r, flags, trace: { ...base, result: q, high: r } };
}
