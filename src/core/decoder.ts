// Decoder: real 8086 machine code → Instr. Mirrors the encoder exactly.
import type { Instr, MemOperand, Mnemonic, Operand, Size } from './types';
import { REG16, REG8, SREG } from './types';

export class DecodeError extends Error {
  constructor(public bytes: number[]) {
    super('invalid opcode');
  }
}

const ALU_BY_EXT: (Mnemonic | null)[] = ['ADD', null, 'ADC', 'SBB', null, 'SUB', null, 'CMP'];
const GRP3_BY_EXT: (Mnemonic | null)[] = [null, null, null, 'NEG', 'MUL', 'IMUL', 'DIV', 'IDIV'];

/** `fetch(i)` returns the i-th byte of the instruction stream starting at CS:IP. */
export function decode(fetch: (i: number) => number): Instr {
  let p = 0;
  const bytes: number[] = [];
  const next = () => { const b = fetch(p++) & 0xff; bytes.push(b); return b; };
  const next16 = () => { const l = next(); return l | (next() << 8); };

  let segPrefix: number | undefined;
  let op = next();
  while (op === 0x26 || op === 0x2e || op === 0x36 || op === 0x3e) {
    segPrefix = (op >> 3) & 3;
    op = next();
  }

  const reg = (size: Size, idx: number): Operand => ({ kind: 'reg', size, reg: idx });
  const imm = (size: Size, value: number): Operand => ({ kind: 'imm', size, value });

  const memFrom = (mod: number, rm: number, size: MemOperand['size']): MemOperand => {
    let base: MemOperand['base'];
    let index: MemOperand['index'];
    let disp = 0;
    let direct = false;
    if (mod === 0 && rm === 6) { direct = true; disp = next16(); }
    else {
      base = (['BX', 'BX', 'BP', 'BP', undefined, undefined, 'BP', 'BX'] as const)[rm];
      index = (['SI', 'DI', 'SI', 'DI', 'SI', 'DI', undefined, undefined] as const)[rm];
      if (mod === 1) { const d = next(); disp = (d & 0x80 ? d - 0x100 : d) & 0xffff; }
      else if (mod === 2) disp = next16();
    }
    const defaultSeg = base === 'BP' ? 2 : 3;
    return { kind: 'mem', size, base, index, disp, direct, seg: segPrefix ?? defaultSeg, segOverride: segPrefix !== undefined };
  };
  /** Decode ModR/M; returns reg field and the r/m operand. */
  const modRM = (size: Size, memSize: MemOperand['size'] = size) => {
    const m = next();
    const mod = m >> 6, r = (m >> 3) & 7, rm = m & 7;
    const operand: Operand = mod === 3 ? reg(size, rm) : memFrom(mod, rm, memSize);
    return { r, operand, mod };
  };

  const done = (mnemonic: Mnemonic, operands: Operand[], size: Size, extra: Partial<Instr> = {}): Instr => ({
    mnemonic, operands, size, bytes, length: bytes.length, segPrefix, ...extra,
  });

  // ALU block 00-3F (ADD/ADC/SBB/SUB/CMP)
  if (op < 0x40 && (op & 7) < 6) {
    const mn = ALU_BY_EXT[op >> 3];
    if (mn) {
      const w: Size = op & 1 ? 16 : 8;
      switch (op & 7) {
        case 0: case 1: { const { r, operand } = modRM(w); return done(mn, [operand, reg(w, r)], w); }
        case 2: case 3: { const { r, operand } = modRM(w); return done(mn, [reg(w, r), operand], w); }
        case 4: return done(mn, [reg(8, 0), imm(8, next())], 8);
        case 5: return done(mn, [reg(16, 0), imm(16, next16())], 16);
      }
    }
  }
  if ((op & 0xe7) === 0x06) return done('PUSH', [{ kind: 'sreg', reg: (op >> 3) & 3 }], 16);
  if ((op & 0xe7) === 0x07 && op !== 0x0f) return done('POP', [{ kind: 'sreg', reg: (op >> 3) & 3 }], 16);
  if (op >= 0x40 && op <= 0x47) return done('INC', [reg(16, op & 7)], 16);
  if (op >= 0x48 && op <= 0x4f) return done('DEC', [reg(16, op & 7)], 16);
  if (op >= 0x50 && op <= 0x57) return done('PUSH', [reg(16, op & 7)], 16);
  if (op >= 0x58 && op <= 0x5f) return done('POP', [reg(16, op & 7)], 16);

  switch (op) {
    case 0x80: case 0x81: case 0x82: case 0x83: {
      const w: Size = op === 0x81 || op === 0x83 ? 16 : 8;
      const { r, operand } = modRM(w);
      const mn = ALU_BY_EXT[r];
      if (!mn) throw new DecodeError(bytes);
      let v: number;
      if (op === 0x81) v = next16();
      else if (op === 0x83) { const b = next(); v = (b & 0x80 ? b | 0xff00 : b); }
      else v = next();
      return done(mn, [operand, imm(w, v)], w);
    }
    case 0x86: case 0x87: {
      const w: Size = op & 1 ? 16 : 8;
      const { r, operand, mod } = modRM(w);
      return done('XCHG', mod === 3 ? [operand, reg(w, r)] : [reg(w, r), operand], w);
    }
    case 0x88: case 0x89: { const w: Size = op & 1 ? 16 : 8; const { r, operand } = modRM(w); return done('MOV', [operand, reg(w, r)], w); }
    case 0x8a: case 0x8b: { const w: Size = op & 1 ? 16 : 8; const { r, operand } = modRM(w); return done('MOV', [reg(w, r), operand], w); }
    case 0x8c: { const { r, operand } = modRM(16); if (r > 3) throw new DecodeError(bytes); return done('MOV', [operand, { kind: 'sreg', reg: r }], 16); }
    case 0x8e: { const { r, operand } = modRM(16); if (r > 3 || r === 1) throw new DecodeError(bytes); return done('MOV', [{ kind: 'sreg', reg: r }, operand], 16); }
    case 0x8d: case 0xc4: case 0xc5: {
      const { r, operand, mod } = modRM(16, op === 0x8d ? 0 : 32);
      if (mod === 3) throw new DecodeError(bytes);
      return done(op === 0x8d ? 'LEA' : op === 0xc5 ? 'LDS' : 'LES', [reg(16, r), operand], 16);
    }
    case 0x8f: { const { r, operand } = modRM(16); if (r !== 0) throw new DecodeError(bytes); return done('POP', [operand], 16); }
    case 0x90: return done('NOP', [], 16);
    case 0x9c: return done('PUSHF', [], 16);
    case 0x9d: return done('POPF', [], 16);
    case 0x9e: return done('SAHF', [], 8);
    case 0x9f: return done('LAHF', [], 8);
    case 0xa0: case 0xa1: case 0xa2: case 0xa3: {
      const w: Size = op & 1 ? 16 : 8;
      const m: MemOperand = { kind: 'mem', size: w, disp: next16(), direct: true, seg: segPrefix ?? 3, segOverride: segPrefix !== undefined };
      return done('MOV', op < 0xa2 ? [reg(w, 0), m] : [m, reg(w, 0)], w);
    }
    case 0xc6: case 0xc7: {
      const w: Size = op & 1 ? 16 : 8;
      const { r, operand } = modRM(w);
      if (r !== 0) throw new DecodeError(bytes);
      return done('MOV', [operand, imm(w, w === 8 ? next() : next16())], w);
    }
    case 0xd7: return done('XLAT', [], 8);
    case 0xe4: return done('IN', [reg(8, 0), imm(8, next())], 8);
    case 0xe5: return done('IN', [reg(16, 0), imm(8, next())], 16);
    case 0xe6: { const port = next(); return done('OUT', [imm(8, port), reg(8, 0)], 8); }
    case 0xe7: { const port = next(); return done('OUT', [imm(8, port), reg(16, 0)], 16); }
    case 0xec: return done('IN', [reg(8, 0), reg(16, 2)], 8, { portDX: true });
    case 0xed: return done('IN', [reg(16, 0), reg(16, 2)], 16, { portDX: true });
    case 0xee: return done('OUT', [reg(16, 2), reg(8, 0)], 8, { portDX: true });
    case 0xef: return done('OUT', [reg(16, 2), reg(16, 0)], 16, { portDX: true });
    case 0xf4: return done('HLT', [], 8);
    case 0xf6: case 0xf7: {
      const w: Size = op & 1 ? 16 : 8;
      const { r, operand } = modRM(w);
      const mn = GRP3_BY_EXT[r];
      if (!mn) throw new DecodeError(bytes);
      return done(mn, [operand], w);
    }
    case 0xfe: case 0xff: {
      const w: Size = op & 1 ? 16 : 8;
      const { r, operand } = modRM(w);
      if (r === 0) return done('INC', [operand], w);
      if (r === 1) return done('DEC', [operand], w);
      if (r === 6 && w === 16) return done('PUSH', [operand], 16);
      throw new DecodeError(bytes);
    }
  }
  if (op >= 0x91 && op <= 0x97) return done('XCHG', [reg(16, 0), reg(16, op & 7)], 16);
  if (op >= 0xb0 && op <= 0xb7) return done('MOV', [reg(8, op & 7), imm(8, next())], 8);
  if (op >= 0xb8 && op <= 0xbf) return done('MOV', [reg(16, op & 7), imm(16, next16())], 16);
  throw new DecodeError(bytes);
}

// ── Disassembly text ─────────────────────────────────────────
export function hexStr(v: number, digits: number): string {
  const s = (v >>> 0).toString(16).toUpperCase().padStart(digits, '0');
  return (/^[A-F]/.test(s) ? '0' : '') + s + 'H';
}

export function formatMem(m: MemOperand): string {
  const seg = m.segOverride ? `${SREG[m.seg]}:` : '';
  if (m.direct) return `${seg}[${hexStr(m.disp, 4)}]`;
  const parts: string[] = [];
  if (m.base) parts.push(m.base);
  if (m.index) parts.push(m.index);
  let s = parts.join('+');
  if (m.disp) {
    const sd = m.disp >= 0x8000 ? m.disp - 0x10000 : m.disp;
    if (sd < 0 && sd >= -128) s += `-${hexStr(-sd, 2)}`;
    else s += `+${hexStr(m.disp, m.disp < 0x100 ? 2 : 4)}`;
  }
  return `${seg}[${s}]`;
}

export function formatOperand(o: Operand, needSize = false): string {
  switch (o.kind) {
    case 'reg': return o.size === 8 ? REG8[o.reg] : REG16[o.reg];
    case 'sreg': return SREG[o.reg];
    case 'imm': return hexStr(o.value, o.size === 16 ? 4 : 2);
    case 'mem': {
      const pre = needSize && (o.size === 8 || o.size === 16) ? (o.size === 8 ? 'BYTE PTR ' : 'WORD PTR ') : '';
      return pre + formatMem(o);
    }
  }
}

export function formatInstr(ins: Instr): string {
  const ops = ins.operands;
  const ambiguous = !ops.some((o) => o.kind === 'reg' || o.kind === 'sreg');
  const isPush = ins.mnemonic === 'PUSH' || ins.mnemonic === 'POP';
  const text = ops.map((o) => formatOperand(o, ambiguous && !isPush && ins.mnemonic !== 'LEA')).join(', ');
  return text ? `${ins.mnemonic} ${text}` : ins.mnemonic;
}
