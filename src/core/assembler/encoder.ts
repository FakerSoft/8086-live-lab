// Encoder: validates a parsed line against the 8086 rules and emits real machine code.
import type { AsmOperand } from './parser';
import { MSG } from './messages';

export class EncodeError extends Error {
  constructor(msg: string, public operand = -1, public hint?: string) {
    super(msg);
  }
}

type Mem = Extract<AsmOperand, { t: 'mem' }>;
type Reg = Extract<AsmOperand, { t: 'reg' }>;

const SEG_PREFIX = [0x26, 0x2e, 0x36, 0x3e];
const ALU_OPS: Record<string, number> = { ADD: 0, ADC: 2, SBB: 3, SUB: 5, CMP: 7 };
const GRP3: Record<string, number> = { NEG: 3, MUL: 4, IMUL: 5, DIV: 6, IDIV: 7 };
const NOARG: Record<string, number> = { LAHF: 0x9f, SAHF: 0x9e, PUSHF: 0x9c, POPF: 0x9d, NOP: 0x90, HLT: 0xf4, XLAT: 0xd7, XLATB: 0xd7 };

export const SUPPORTED = [
  'MOV', 'XCHG', 'LEA', 'LDS', 'LES', 'XLAT', 'XLATB', 'IN', 'OUT', 'LAHF', 'SAHF', 'PUSH', 'POP', 'PUSHF', 'POPF',
  'ADD', 'ADC', 'SUB', 'SBB', 'CMP', 'INC', 'DEC', 'NEG', 'MUL', 'IMUL', 'DIV', 'IDIV', 'NOP', 'HLT',
];
/** Recognised 8086 mnemonics planned for later (control flow). */
export const FUTURE = [
  'JMP', 'JE', 'JZ', 'JNE', 'JNZ', 'JC', 'JNC', 'JB', 'JNB', 'JAE', 'JNAE', 'JA', 'JNBE', 'JBE', 'JNA', 'JG', 'JNLE', 'JGE', 'JNL',
  'JL', 'JNGE', 'JLE', 'JNG', 'JS', 'JNS', 'JO', 'JNO', 'JP', 'JPE', 'JNP', 'JPO', 'JCXZ', 'LOOP', 'LOOPE', 'LOOPZ', 'LOOPNE',
  'LOOPNZ', 'CALL', 'RET', 'RETF', 'INT', 'INTO', 'IRET',
];
/** Real 8086 instructions outside the current course scope. */
export const OUT_OF_SCOPE = [
  'AND', 'OR', 'XOR', 'NOT', 'TEST', 'SHL', 'SAL', 'SHR', 'SAR', 'ROL', 'ROR', 'RCL', 'RCR', 'CBW', 'CWD', 'AAA', 'AAS', 'AAM',
  'AAD', 'DAA', 'DAS', 'MOVSB', 'MOVSW', 'MOVS', 'CMPSB', 'CMPSW', 'SCASB', 'SCASW', 'LODSB', 'LODSW', 'STOSB', 'STOSW', 'REP',
  'REPE', 'REPNE', 'CLC', 'STC', 'CMC', 'CLD', 'STD', 'CLI', 'STI', 'WAIT', 'LOCK', 'ESC',
];
export const isMnemonic = (s: string) => {
  const u = s.toUpperCase();
  return SUPPORTED.includes(u) || FUTURE.includes(u) || OUT_OF_SCOPE.includes(u);
};

const modrm = (mod: number, reg: number, rm: number) => ((mod & 3) << 6) | ((reg & 7) << 3) | (rm & 7);
const lo = (v: number) => v & 0xff;
const hi = (v: number) => (v >> 8) & 0xff;
const w16 = (v: number) => [lo(v), hi(v)];

/** Validates the registers inside [ ] and returns the r/m code (or 6 + direct). */
function memRM(m: Mem, opIdx: number): { rm: number; direct: boolean; hasBP: boolean } {
  let base: string | undefined, index: string | undefined;
  for (const r of m.regs) {
    if (r === 'BX' || r === 'BP') {
      if (base) throw new EncodeError(MSG.twoBases(base, r), opIdx, MSG.twoBasesHint);
      base = r;
    } else if (r === 'SI' || r === 'DI') {
      if (index) throw new EncodeError(MSG.twoIndexes(index, r), opIdx, MSG.twoIndexesHint);
      index = r;
    } else throw new EncodeError(MSG.badEAReg(r), opIdx, MSG.badEARegHint);
  }
  if (!base && !index) return { rm: 6, direct: true, hasBP: false };
  const table: Record<string, number> = { 'BX+SI': 0, 'BX+DI': 1, 'BP+SI': 2, 'BP+DI': 3, '+SI': 4, '+DI': 5, 'BP+': 6, 'BX+': 7 };
  return { rm: table[`${base ?? ''}+${index ?? ''}`], direct: false, hasBP: base === 'BP' };
}

/** ModR/M + displacement bytes for operand `op` with the given reg field. */
function rmBytes(op: Reg | Mem, reg: number, opIdx: number): number[] {
  if (op.t === 'reg') return [modrm(3, reg, op.idx)];
  const { rm, direct } = memRM(op, opIdx);
  if (direct) return [modrm(0, reg, 6), ...w16(op.disp)];
  const sd = op.disp >= 0x8000 ? op.disp - 0x10000 : op.disp;
  if (sd === 0 && rm !== 6) return [modrm(0, reg, rm)];
  if (sd >= -128 && sd <= 127) return [modrm(1, reg, rm), sd & 0xff];
  return [modrm(2, reg, rm), ...w16(op.disp)];
}

const prefix = (op: AsmOperand): number[] => (op.t === 'mem' && op.seg !== undefined ? [SEG_PREFIX[op.seg]] : []);

function checkImm(v: number, size: 8 | 16, opIdx: number): number {
  if (size === 8 && (v < -128 || v > 255)) throw new EncodeError(MSG.immTooBig8(v), opIdx, MSG.immTooBig8Hint);
  if (size === 16 && (v < -32768 || v > 65535)) throw new EncodeError(MSG.immTooBig16(v), opIdx);
  return v & (size === 8 ? 0xff : 0xffff);
}

function memSize(m: Mem, opIdx: number, mnemonic: string): 8 | 16 {
  if (m.size === undefined) throw new EncodeError(MSG.sizeUnknown(mnemonic), opIdx, MSG.sizeUnknownHint);
  if (m.size === 32) throw new EncodeError(MSG.dwordNotAllowed(mnemonic), opIdx);
  return m.size;
}

/** Size of a reg/mem pair, checking for mismatches. */
function pairSize(a: AsmOperand, b: AsmOperand): 8 | 16 {
  const sa = a.t === 'reg' ? a.size : a.t === 'mem' ? a.size : a.t === 'sreg' ? 16 : undefined;
  const sb = b.t === 'reg' ? b.size : b.t === 'mem' ? b.size : b.t === 'sreg' ? 16 : undefined;
  if (sa === 32 || sb === 32) throw new EncodeError(MSG.dwordNotAllowed(''), sa === 32 ? 0 : 1);
  if (sa && sb && sa !== sb) {
    throw new EncodeError(MSG.sizeMismatch(describe(a), sa, describe(b), sb), 1, MSG.sizeMismatchHint);
  }
  return (sa ?? sb) as 8 | 16;
}

function describe(o: AsmOperand): string {
  if (o.t === 'reg' || o.t === 'sreg') return o.name;
  if (o.t === 'mem') return 'الذاكرة';
  if (o.t === 'imm') return o.text;
  return '?';
}

function need(ops: AsmOperand[], n: number, mnem: string) {
  if (ops.length !== n) throw new EncodeError(MSG.operandCount(mnem, n, ops.length));
  ops.forEach((o, i) => {
    if (o.t === 'label') throw new EncodeError(MSG.unknownSymbol(o.name), i);
  });
}

export function encode(mnem: string, ops: AsmOperand[]): number[] {
  if (ops.some((o) => o.t === 'bad')) return [];
  if (FUTURE.includes(mnem)) throw new EncodeError(MSG.notYet(mnem), -1, MSG.notYetHint);
  if (OUT_OF_SCOPE.includes(mnem)) throw new EncodeError(MSG.outOfScope(mnem));
  if (!SUPPORTED.includes(mnem)) throw new EncodeError(MSG.unknownMnemonic(mnem), -1, MSG.unknownMnemonicHint);

  if (mnem in NOARG) {
    if ((mnem === 'XLAT' || mnem === 'XLATB') && ops.length === 1 && ops[0].t === 'mem') return [...prefix(ops[0]), 0xd7];
    if (ops.length) throw new EncodeError(MSG.noOperands(mnem));
    return [NOARG[mnem]];
  }

  if (mnem === 'MOV') return encMov(ops);
  if (mnem in ALU_OPS) return encAlu(mnem, ALU_OPS[mnem], ops);
  if (mnem === 'INC' || mnem === 'DEC') return encIncDec(mnem, ops);
  if (mnem in GRP3) return encGrp3(mnem, GRP3[mnem], ops);
  if (mnem === 'XCHG') return encXchg(ops);
  if (mnem === 'LEA' || mnem === 'LDS' || mnem === 'LES') return encLea(mnem, ops);
  if (mnem === 'IN' || mnem === 'OUT') return encInOut(mnem, ops);
  if (mnem === 'PUSH' || mnem === 'POP') return encStack(mnem, ops);
  throw new EncodeError(MSG.unknownMnemonic(mnem));
}

function encMov(ops: AsmOperand[]): number[] {
  need(ops, 2, 'MOV');
  const [d, s] = ops;
  if (d.t === 'imm') throw new EncodeError(MSG.immDest('MOV'), 0, MSG.immDestHint);
  if (d.t === 'mem' && s.t === 'mem') throw new EncodeError(MSG.memToMem('MOV'), 1, MSG.memToMemHint);
  if (d.t === 'sreg') {
    if (d.idx === 1) throw new EncodeError(MSG.movToCS, 0, MSG.movToCSHint);
    if (s.t === 'imm') throw new EncodeError(MSG.immToSreg(d.name), 1, MSG.immToSregHint(d.name));
    if (s.t === 'sreg') throw new EncodeError(MSG.sregToSreg(d.name, s.name), 1, MSG.sregToSregHint(d.name, s.name));
    if (s.t === 'reg' && s.size === 8) throw new EncodeError(MSG.sregNeeds16(d.name, s.name), 1);
    if (s.t === 'mem' && s.size === 8) throw new EncodeError(MSG.sregNeeds16(d.name, 'BYTE'), 1);
    return [...prefix(s), 0x8e, ...rmBytes(s as Reg | Mem, d.idx, 1)];
  }
  if (s.t === 'sreg') {
    if (d.t === 'reg' && d.size === 8) throw new EncodeError(MSG.sregNeeds16(s.name, d.name), 0);
    if (d.t === 'mem' && d.size === 8) throw new EncodeError(MSG.sregNeeds16(s.name, 'BYTE'), 0);
    return [...prefix(d), 0x8c, ...rmBytes(d as Reg | Mem, s.idx, 0)];
  }
  if (s.t === 'imm') {
    if (d.t === 'reg') {
      const v = checkImm(s.value, d.size, 1);
      return d.size === 8 ? [0xb0 + d.idx, v] : [0xb8 + d.idx, ...w16(v)];
    }
    const m = d as Mem;
    const sz = memSize(m, 0, 'MOV');
    const v = checkImm(s.value, sz, 1);
    return [...prefix(m), sz === 8 ? 0xc6 : 0xc7, ...rmBytes(m, 0, 0), ...(sz === 8 ? [v] : w16(v))];
  }
  const size = pairSize(d, s);
  if (d.t === 'reg' && s.t === 'reg') return [size === 8 ? 0x88 : 0x89, modrm(3, s.idx, d.idx)];
  if (d.t === 'reg' && s.t === 'mem') {
    if (d.idx === 0 && s.regs.length === 0) return [...prefix(s), size === 8 ? 0xa0 : 0xa1, ...w16(s.disp)];
    return [...prefix(s), size === 8 ? 0x8a : 0x8b, ...rmBytes(s, d.idx, 1)];
  }
  if (d.t === 'mem' && s.t === 'reg') {
    if (s.idx === 0 && d.regs.length === 0) return [...prefix(d), size === 8 ? 0xa2 : 0xa3, ...w16(d.disp)];
    return [...prefix(d), size === 8 ? 0x88 : 0x89, ...rmBytes(d, s.idx, 0)];
  }
  throw new EncodeError(MSG.badOperand(''));
}

function encAlu(mnem: string, n: number, ops: AsmOperand[]): number[] {
  need(ops, 2, mnem);
  const [d, s] = ops;
  if (d.t === 'sreg' || s.t === 'sreg') throw new EncodeError(MSG.sregArith(mnem), d.t === 'sreg' ? 0 : 1, MSG.sregArithHint);
  if (d.t === 'imm') throw new EncodeError(MSG.immDest(mnem), 0, MSG.immDestHint);
  if (d.t === 'mem' && s.t === 'mem') throw new EncodeError(MSG.memToMem(mnem), 1, MSG.memToMemHint);
  if (s.t === 'imm') {
    const dst = d as Reg | Mem;
    const sz = dst.t === 'reg' ? dst.size : memSize(dst, 0, mnem);
    const v = checkImm(s.value, sz, 1);
    if (dst.t === 'reg' && dst.idx === 0) return sz === 8 ? [n * 8 + 4, v] : [n * 8 + 5, ...w16(v)];
    if (sz === 8) return [...prefix(dst), 0x80, ...rmBytes(dst, n, 0), v];
    const sv = v >= 0x8000 ? v - 0x10000 : v;
    if (sv >= -128 && sv <= 127) return [...prefix(dst), 0x83, ...rmBytes(dst, n, 0), sv & 0xff];
    return [...prefix(dst), 0x81, ...rmBytes(dst, n, 0), ...w16(v)];
  }
  const size = pairSize(d, s);
  const wbit = size === 16 ? 1 : 0;
  if (s.t === 'reg') return [...prefix(d), n * 8 + wbit, ...rmBytes(d as Reg | Mem, s.idx, 0)];
  if (d.t === 'reg' && s.t === 'mem') return [...prefix(s), n * 8 + 2 + wbit, ...rmBytes(s, d.idx, 1)];
  throw new EncodeError(MSG.badOperand(''));
}

function encIncDec(mnem: string, ops: AsmOperand[]): number[] {
  need(ops, 1, mnem);
  const [d] = ops;
  const ext = mnem === 'INC' ? 0 : 1;
  if (d.t === 'imm') throw new EncodeError(MSG.immDest(mnem), 0, MSG.immDestHint);
  if (d.t === 'sreg') throw new EncodeError(MSG.sregArith(mnem), 0, MSG.sregArithHint);
  if (d.t === 'reg') return d.size === 16 ? [(mnem === 'INC' ? 0x40 : 0x48) + d.idx] : [0xfe, modrm(3, ext, d.idx)];
  const m = d as Mem;
  const sz = memSize(m, 0, mnem);
  return [...prefix(m), sz === 8 ? 0xfe : 0xff, ...rmBytes(m, ext, 0)];
}

function encGrp3(mnem: string, n: number, ops: AsmOperand[]): number[] {
  if (ops.length === 2 && (mnem === 'MUL' || mnem === 'IMUL' || mnem === 'DIV' || mnem === 'IDIV')) {
    throw new EncodeError(MSG.mulDivOneOperand(mnem), 1, MSG.mulDivOneOperandHint(mnem));
  }
  need(ops, 1, mnem);
  const [d] = ops;
  if (d.t === 'imm') {
    if (mnem === 'NEG') throw new EncodeError(MSG.immDest(mnem), 0, MSG.immDestHint);
    throw new EncodeError(MSG.immMulDiv(mnem), 0, MSG.immMulDivHint(mnem));
  }
  if (d.t === 'sreg') throw new EncodeError(MSG.sregArith(mnem), 0, MSG.sregArithHint);
  if (d.t === 'reg') return [d.size === 8 ? 0xf6 : 0xf7, modrm(3, n, d.idx)];
  const m = d as Mem;
  const sz = memSize(m, 0, mnem);
  return [...prefix(m), sz === 8 ? 0xf6 : 0xf7, ...rmBytes(m, n, 0)];
}

function encXchg(ops: AsmOperand[]): number[] {
  need(ops, 2, 'XCHG');
  const [d, s] = ops;
  if (d.t === 'sreg' || s.t === 'sreg') throw new EncodeError(MSG.xchgSreg, d.t === 'sreg' ? 0 : 1);
  if (d.t === 'imm' || s.t === 'imm') throw new EncodeError(MSG.xchgImm, d.t === 'imm' ? 0 : 1, MSG.xchgImmHint);
  if (d.t === 'mem' && s.t === 'mem') throw new EncodeError(MSG.memToMem('XCHG'), 1, MSG.memToMemHint);
  const size = pairSize(d, s);
  if (d.t === 'reg' && s.t === 'reg') {
    if (size === 16 && d.idx === 0) return [0x90 + s.idx];
    if (size === 16 && s.idx === 0) return [0x90 + d.idx];
    return [size === 8 ? 0x86 : 0x87, modrm(3, s.idx, d.idx)];
  }
  const reg = (d.t === 'reg' ? d : s) as Reg;
  const mem = (d.t === 'mem' ? d : s) as Mem;
  return [...prefix(mem), size === 8 ? 0x86 : 0x87, ...rmBytes(mem, reg.idx, d.t === 'mem' ? 0 : 1)];
}

function encLea(mnem: string, ops: AsmOperand[]): number[] {
  need(ops, 2, mnem);
  const [d, s] = ops;
  if (d.t !== 'reg' || d.size !== 16) throw new EncodeError(MSG.leaDest(mnem), 0, MSG.leaDestHint(mnem));
  if (s.t !== 'mem') throw new EncodeError(MSG.leaSrc(mnem), 1, MSG.leaSrcHint(mnem));
  if (mnem !== 'LEA' && (s.size === 8 || s.size === 16)) throw new EncodeError(MSG.ldsSize(mnem), 1);
  const op = mnem === 'LEA' ? 0x8d : mnem === 'LDS' ? 0xc5 : 0xc4;
  return [...prefix(s), op, ...rmBytes(s, d.idx, 1)];
}

function encInOut(mnem: string, ops: AsmOperand[]): number[] {
  need(ops, 2, mnem);
  const acc = mnem === 'IN' ? ops[0] : ops[1];
  const port = mnem === 'IN' ? ops[1] : ops[0];
  const ai = mnem === 'IN' ? 0 : 1;
  const pi = 1 - ai;
  if (acc.t !== 'reg' || acc.idx !== 0) throw new EncodeError(MSG.inOutAcc(mnem, describe(acc)), ai, MSG.inOutAccHint(mnem));
  const w = acc.size === 16 ? 1 : 0;
  if (port.t === 'imm') {
    if (port.value < 0 || port.value > 0xff) throw new EncodeError(MSG.portRange(port.value), pi, MSG.portRangeHint(mnem, acc.name));
    return [(mnem === 'IN' ? 0xe4 : 0xe6) + w, port.value];
  }
  if (port.t === 'reg' && port.size === 16 && port.idx === 2) return [(mnem === 'IN' ? 0xec : 0xee) + w];
  if (port.t === 'mem') throw new EncodeError(MSG.portMem(mnem), pi, MSG.portMemHint);
  throw new EncodeError(MSG.portReg(mnem, describe(port)), pi, MSG.portRegHint);
}

function encStack(mnem: string, ops: AsmOperand[]): number[] {
  need(ops, 1, mnem);
  const [o] = ops;
  if (o.t === 'imm') throw new EncodeError(mnem === 'PUSH' ? MSG.pushImm : MSG.immDest('POP'), 0, mnem === 'PUSH' ? MSG.pushImmHint : undefined);
  if (o.t === 'reg') {
    if (o.size === 8) throw new EncodeError(MSG.stack8(mnem, o.name), 0, MSG.stack8Hint(mnem, o.name));
    return [(mnem === 'PUSH' ? 0x50 : 0x58) + o.idx];
  }
  if (o.t === 'sreg') {
    if (mnem === 'POP' && o.idx === 1) throw new EncodeError(MSG.popCS, 0, MSG.popCSHint);
    return [(mnem === 'PUSH' ? 0x06 : 0x07) | (o.idx << 3)];
  }
  const m = o as Mem;
  if (m.size === 8) throw new EncodeError(MSG.stack8(mnem, 'BYTE PTR'), 0, MSG.stack8Hint(mnem, 'BYTE'));
  if (m.size === 32) throw new EncodeError(MSG.dwordNotAllowed(mnem), 0);
  return mnem === 'PUSH' ? [...prefix(m), 0xff, ...rmBytes(m, 6, 0)] : [...prefix(m), 0x8f, ...rmBytes(m, 0, 0)];
}
