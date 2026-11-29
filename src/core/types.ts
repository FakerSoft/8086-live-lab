// ─────────────────────────────────────────────────────────────
// Core types for the 8086 simulator. Pure TypeScript, no UI.
// ─────────────────────────────────────────────────────────────

export type Size = 8 | 16;

/** 16-bit register order follows the 8086 encoding (reg field). */
export const REG16 = ['AX', 'CX', 'DX', 'BX', 'SP', 'BP', 'SI', 'DI'] as const;
export const REG8 = ['AL', 'CL', 'DL', 'BL', 'AH', 'CH', 'DH', 'BH'] as const;
export const SREG = ['ES', 'CS', 'SS', 'DS'] as const;

export type Reg16Name = (typeof REG16)[number];
export type Reg8Name = (typeof REG8)[number];
export type SRegName = (typeof SREG)[number];

export const R = { AX: 0, CX: 1, DX: 2, BX: 3, SP: 4, BP: 5, SI: 6, DI: 7 } as const;
export const S = { ES: 0, CS: 1, SS: 2, DS: 3 } as const;

/** FLAGS bit positions. */
export const F = {
  CF: 0, PF: 2, AF: 4, ZF: 6, SF: 7, TF: 8, IF: 9, DF: 10, OF: 11,
} as const;
export type FlagName = keyof typeof F;
export const STATUS_FLAGS: FlagName[] = ['CF', 'PF', 'AF', 'ZF', 'SF', 'OF'];
export const ALL_FLAGS: FlagName[] = ['CF', 'PF', 'AF', 'ZF', 'SF', 'TF', 'IF', 'DF', 'OF'];

/** On a real 8086, bits 12-15 and bit 1 always read as 1, bits 3 and 5 as 0. */
export const FLAGS_FIXED_ONE = 0xf002;
export const FLAGS_WRITABLE = 0x0fd5;

export type FlagValue = 0 | 1 | 'U';

export interface CpuSnapshot {
  regs: number[];   // 8 × 16-bit, REG16 order
  sregs: number[];  // 4 × 16-bit, SREG order
  ip: number;
  flags: number;    // raw 16-bit FLAGS
  undef: number;    // mask of FLAGS bits whose value is architecturally undefined
}

// ── Operands ────────────────────────────────────────────────
export type BaseReg = 'BX' | 'BP';
export type IndexReg = 'SI' | 'DI';

export interface MemOperand {
  kind: 'mem';
  size: 8 | 16 | 32 | 0;      // 0 = not specified (only valid where the instruction implies it)
  base?: BaseReg;
  index?: IndexReg;
  disp: number;                // 16-bit unsigned
  direct: boolean;             // [disp16] only
  seg: number;                 // effective segment register index
  segOverride: boolean;
}
export interface RegOperand { kind: 'reg'; size: Size; reg: number }
export interface SRegOperand { kind: 'sreg'; reg: number }
export interface ImmOperand { kind: 'imm'; value: number; size: Size | 0 }

export type Operand = MemOperand | RegOperand | SRegOperand | ImmOperand;

export type Mnemonic =
  | 'MOV' | 'XCHG' | 'LEA' | 'LDS' | 'LES' | 'XLAT' | 'IN' | 'OUT'
  | 'LAHF' | 'SAHF' | 'PUSH' | 'POP' | 'PUSHF' | 'POPF'
  | 'ADD' | 'ADC' | 'SUB' | 'SBB' | 'CMP' | 'INC' | 'DEC' | 'NEG'
  | 'MUL' | 'IMUL' | 'DIV' | 'IDIV' | 'NOP' | 'HLT';

/** A decoded machine instruction (output of the decoder, input of the executor). */
export interface Instr {
  mnemonic: Mnemonic;
  operands: Operand[];
  /** Operation size for instructions whose operands don't carry it (e.g. IN AL,DX = 8). */
  size: Size;
  bytes: number[];
  length: number;
  segPrefix?: number;
  /** IN/OUT using DX as port. */
  portDX?: boolean;
}

// ── Traces (consumed by the UI) ─────────────────────────────
export interface EAInfo {
  segName: SRegName;
  segValue: number;
  segOverride: boolean;
  /** Why this segment was chosen (default rule). */
  segReason: 'override' | 'bp' | 'default-ds' | 'stack' | 'code' | 'xlat';
  base?: { name: string; value: number };
  index?: { name: string; value: number };
  disp: number;
  hasDisp: boolean;
  ea: number;
  phys: number;
}

export type BusKind = 'memRead' | 'memWrite' | 'ioRead' | 'ioWrite';
export interface BusOp {
  kind: BusKind;
  /** Physical address (memory) or port number (I/O). */
  addr: number;
  seg?: number;
  segName?: SRegName;
  offset?: number;
  size: Size;
  value: number;
  /** Byte-level breakdown, low byte first (little endian), with each byte's address. */
  bytes: { addr: number; value: number }[];
  purpose?: 'operand' | 'stack' | 'pointer' | 'table';
}

export interface BitStep {
  i: number;
  a: number;
  b: number;
  cin: number;   // carry in (add) / borrow in (sub)
  r: number;
  cout: number;  // carry out (add) / borrow out (sub)
}

export interface AluTrace {
  op: Mnemonic;
  width: Size;
  /** 'add' / 'sub' families get a bit-by-bit chain for the microscope. */
  mode: 'add' | 'sub' | 'mul' | 'div' | 'none';
  a: number;
  b: number;
  carryIn: number;
  result: number;
  /** High part (MUL/IMUL/DIV remainder etc.). */
  high?: number;
  chain?: BitStep[];
  /** Whether the result is stored (CMP: false). */
  stored: boolean;
  divError?: string;
}

export interface FlagChange {
  flag: FlagName;
  before: FlagValue;
  after: FlagValue;
  reason: string; // Arabic explanation
}

export interface RegWrite { name: string; size: Size | 'seg' | 'ip' | 'flags'; before: number; after: number }

export interface StepRecord {
  index: number;
  line: number;           // 0-based source line, -1 if unknown
  instr: Instr;
  text: string;
  fetch: { cs: number; ip: number; phys: number; bytes: number[]; queue: number[] };
  ea?: EAInfo;
  ea2?: EAInfo;
  bus: BusOp[];
  alu?: AluTrace;
  regWrites: RegWrite[];
  flagChanges: FlagChange[];
  /** Every defined/undefined flag status after the step, for convenience. */
  flagsDefinedBy?: FlagName[];
  ipBefore: number;
  ipAfter: number;
  before: CpuSnapshot;
  after: CpuSnapshot;
  memDiff: { addr: number; before: number; after: number }[];
  ioDiff: { port: number; before: number | undefined; after: number }[];
  error?: RuntimeError;
  halted?: boolean;
}

export interface RuntimeError {
  code: 'DIVIDE_ERROR' | 'INVALID_OPCODE' | 'HALT' | 'END';
  message: string; // Arabic
}

export interface Diagnostic {
  line: number;       // 0-based
  col: number;        // 0-based
  endCol: number;
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;    // Arabic
  hint?: string;      // Arabic suggestion
}
