// ─────────────────────────────────────────────────────────────
// Machine: CPU + memory + I/O + executor + time-travel history.
// ─────────────────────────────────────────────────────────────
import { Memory, IOSpace, physAddr } from './memory';
import {
  F, FLAGS_FIXED_ONE, FLAGS_WRITABLE, R, REG16, REG8, S, SREG, STATUS_FLAGS,
  type AluTrace, type BusOp, type CpuSnapshot, type EAInfo, type FlagChange, type FlagName, type FlagValue,
  type Instr, type MemOperand, type Operand, type RegWrite, type Size, type StepRecord,
} from './types';
import { add, div, mul, sub, type AluResult } from './alu';
import { decode, DecodeError, formatInstr } from './decoder';
import { assemble, type AsmResult } from './assembler';
import { aluFlagReason, h2, h4 } from './explain';

export const DEFAULT_STATE = {
  CS: 0x1000, DS: 0x2000, ES: 0x2000, SS: 0x3000, SP: 0x0100, IP: 0x0100, FLAGS: FLAGS_FIXED_ONE,
};

const bit = (flags: number, f: FlagName) => ((flags >> F[f]) & 1) as 0 | 1;

export class Machine {
  mem = new Memory();
  io = new IOSpace();
  regs = new Uint16Array(8);
  sregs = new Uint16Array(4);
  ip = 0;
  flags = FLAGS_FIXED_ONE;
  undef = 0;

  program: AsmResult | null = null;
  codeSeg = DEFAULT_STATE.CS;
  codeEnd = 0;
  lineByOffset = new Map<number, number>();
  halted = false;
  error: StepRecord['error'] | undefined;

  /** All records ever computed for this run; `cursor` = how many are applied. */
  trace: StepRecord[] = [];
  cursor = 0;

  // ── register access ────────────────────────────────────────
  get8(i: number): number { return i < 4 ? this.regs[i] & 0xff : this.regs[i - 4] >> 8; }
  set8(i: number, v: number) {
    if (i < 4) this.regs[i] = (this.regs[i] & 0xff00) | (v & 0xff);
    else this.regs[i - 4] = (this.regs[i - 4] & 0x00ff) | ((v & 0xff) << 8);
  }
  getReg(name: string): number {
    const u = name.toUpperCase();
    if ((REG16 as readonly string[]).includes(u)) return this.regs[REG16.indexOf(u as never)];
    if ((REG8 as readonly string[]).includes(u)) return this.get8(REG8.indexOf(u as never));
    if ((SREG as readonly string[]).includes(u)) return this.sregs[SREG.indexOf(u as never)];
    if (u === 'IP') return this.ip;
    if (u === 'FLAGS') return this.flags;
    throw new Error('unknown register ' + name);
  }
  setReg(name: string, v: number) {
    const u = name.toUpperCase();
    if ((REG16 as readonly string[]).includes(u)) this.regs[REG16.indexOf(u as never)] = v;
    else if ((REG8 as readonly string[]).includes(u)) this.set8(REG8.indexOf(u as never), v);
    else if ((SREG as readonly string[]).includes(u)) this.sregs[SREG.indexOf(u as never)] = v;
    else if (u === 'IP') this.ip = v & 0xffff;
    else if (u === 'FLAGS') { this.flags = (v & FLAGS_WRITABLE) | FLAGS_FIXED_ONE; this.undef = 0; }
    else throw new Error('unknown register ' + name);
  }
  flag(f: FlagName): FlagValue { return (this.undef >> F[f]) & 1 ? 'U' : bit(this.flags, f); }
  setFlag(f: FlagName, v: FlagValue) {
    if (v === 'U') { this.undef |= 1 << F[f]; return; } // raw bit kept, value marked undefined
    this.undef &= ~(1 << F[f]);
    this.flags = v ? this.flags | (1 << F[f]) : this.flags & ~(1 << F[f]);
  }
  read16(addr: number) { return this.mem.read8(addr) | (this.mem.read8(addr + 1) << 8); }
  readLogical16(seg: number, off: number) { return this.mem.read8(physAddr(seg, off)) | (this.mem.read8(physAddr(seg, off + 1)) << 8); }

  snapshot(): CpuSnapshot {
    return { regs: [...this.regs], sregs: [...this.sregs], ip: this.ip, flags: this.flags, undef: this.undef };
  }
  restore(s: CpuSnapshot) {
    this.regs.set(s.regs); this.sregs.set(s.sregs); this.ip = s.ip; this.flags = s.flags; this.undef = s.undef;
  }

  // ── loading ────────────────────────────────────────────────
  /** Assemble and load a program. Returns the assembler result (check `.ok`). */
  load(source: string): AsmResult {
    const res = assemble(source);
    this.program = res;
    this.resetState();
    return res;
  }

  /** Reset to the program's initial state (setup applied, code in memory). */
  resetState() {
    this.mem.clear(); this.io.clear();
    this.regs.fill(0); this.sregs.fill(0);
    this.sregs[S.CS] = DEFAULT_STATE.CS; this.sregs[S.DS] = DEFAULT_STATE.DS;
    this.sregs[S.ES] = DEFAULT_STATE.ES; this.sregs[S.SS] = DEFAULT_STATE.SS;
    this.regs[R.SP] = DEFAULT_STATE.SP;
    this.ip = DEFAULT_STATE.IP;
    this.flags = DEFAULT_STATE.FLAGS; this.undef = 0;
    this.trace = []; this.cursor = 0; this.halted = false; this.error = undefined;
    this.lineByOffset.clear();
    const p = this.program;
    if (!p) return;
    const su = p.setup;
    // 16-bit and segment registers first, then 8-bit halves (so AL=.. after AX=.. works)
    for (const [k, v] of Object.entries(su.regs)) if (k.length === 2 && !k.endsWith('L') && !k.endsWith('H')) this.setReg(k, v);
    for (const [k, v] of Object.entries(su.regs)) if (k === 'FLAGS') this.setReg(k, v);
    for (const [k, v] of Object.entries(su.regs)) if ((REG8 as readonly string[]).includes(k)) this.setReg(k, v);
    for (const [f, v] of Object.entries(su.flags)) this.setFlag(f as FlagName, v!);
    for (const m of su.mem) {
      let base: number;
      if (m.phys !== undefined) base = m.phys;
      else {
        const seg = typeof m.seg === 'string' ? this.sregs[SREG.indexOf(m.seg as never)] : m.seg!;
        base = physAddr(seg, m.off);
      }
      m.bytes.forEach((b, i) => this.mem.write8(base + i, b));
    }
    for (const pt of su.ports) pt.bytes.forEach((b, i) => this.io.write8(pt.port + i, b));
    this.ip = p.origin;
    this.codeSeg = this.sregs[S.CS];
    for (const l of p.lines) {
      l.bytes.forEach((b, i) => this.mem.write8(physAddr(this.codeSeg, l.offset + i), b));
      this.lineByOffset.set(l.offset, l.line);
    }
    this.codeEnd = p.origin + p.bytes.length;
  }

  /** Initial snapshot (before any step). */
  get atEnd(): boolean {
    return this.halted || !!this.error || this.sregs[S.CS] !== this.codeSeg || this.ip >= this.codeEnd || this.ip < (this.program?.origin ?? 0);
  }
  currentLine(): number { return this.lineByOffset.get(this.ip) ?? -1; }

  // ── user edits (truncate the redo future) ──────────────────
  pokeByte(addr: number, v: number) { this.mem.write8(addr, v); this.trace.length = this.cursor; }
  pokeReg(name: string, v: number) { this.setReg(name, v); this.trace.length = this.cursor; }
  pokeFlag(f: FlagName, v: 0 | 1) { this.setFlag(f, v); this.trace.length = this.cursor; }
  pokePort(p: number, v: number) { this.io.write8(p, v); this.trace.length = this.cursor; }

  // ── time travel ────────────────────────────────────────────
  back(): boolean {
    if (this.cursor === 0) return false;
    const r = this.trace[--this.cursor];
    for (let i = r.memDiff.length - 1; i >= 0; i--) this.mem.write8(r.memDiff[i].addr, r.memDiff[i].before);
    for (let i = r.ioDiff.length - 1; i >= 0; i--) this.io.restore(r.ioDiff[i].port, r.ioDiff[i].before);
    this.restore(r.before);
    this.halted = false; this.error = undefined;
    return true;
  }
  private redo(r: StepRecord) {
    for (const d of r.memDiff) this.mem.write8(d.addr, d.after);
    for (const d of r.ioDiff) this.io.write8(d.port, d.after);
    this.restore(r.after);
    this.halted = !!r.halted; this.error = r.error;
    this.cursor++;
  }
  seek(n: number) {
    n = Math.max(0, n);
    while (this.cursor > n) this.back();
    while (this.cursor < n && this.step()) { /* advance */ }
  }

  /** Execute one instruction (or replay it from the trace). Returns the record, or null at the end. */
  step(): StepRecord | null {
    if (this.cursor < this.trace.length) {
      const r = this.trace[this.cursor];
      this.redo(r);
      return r;
    }
    if (this.atEnd) return null;
    const rec = this.execute();
    this.trace.push(rec);
    this.cursor++;
    return rec;
  }

  run(max = 100000): StepRecord[] {
    const out: StepRecord[] = [];
    let r: StepRecord | null;
    while (out.length < max && (r = this.step())) out.push(r);
    return out;
  }

  // ── execution ──────────────────────────────────────────────
  private execute(): StepRecord {
    const before = this.snapshot();
    const cs = this.sregs[S.CS], ip = this.ip;
    const bus: BusOp[] = [];
    const regWrites: RegWrite[] = [];
    const memDiff: StepRecord['memDiff'] = [];
    const ioDiff: StepRecord['ioDiff'] = [];
    const flagChanges: FlagChange[] = [];
    let ea: EAInfo | undefined, ea2: EAInfo | undefined;
    let alu: AluTrace | undefined;
    const queue = Array.from({ length: 6 }, (_, i) => this.mem.read8(physAddr(cs, ip + i)));

    let instr: Instr;
    try {
      instr = decode((i) => this.mem.read8(physAddr(cs, ip + i)));
    } catch (e) {
      if (!(e instanceof DecodeError)) throw e;
      const bytes = e.bytes;
      this.error = { code: 'INVALID_OPCODE', message: `البايتات ${bytes.map((b) => h2(b)).join(' ')} لا تمثل تعليمة مدعومة.` };
      return {
        index: this.cursor, line: this.currentLine(), instr: { mnemonic: 'NOP', operands: [], size: 8, bytes, length: bytes.length },
        text: '???', fetch: { cs, ip, phys: physAddr(cs, ip), bytes, queue }, bus, regWrites, flagChanges,
        ipBefore: ip, ipAfter: ip, before, after: before, memDiff, ioDiff, error: this.error,
      };
    }
    const line = this.currentLine();
    this.ip = (ip + instr.length) & 0xffff; // IP already points to the next instruction during execution

    // helpers -------------------------------------------------
    const regName = (size: Size, i: number) => (size === 8 ? REG8[i] : REG16[i]);
    const writeReg = (size: Size, i: number, v: number) => {
      const b = size === 8 ? this.get8(i) : this.regs[i];
      if (size === 8) this.set8(i, v); else this.regs[i] = v;
      regWrites.push({ name: regName(size, i), size, before: b, after: v & (size === 8 ? 0xff : 0xffff) });
    };
    const writeSreg = (i: number, v: number) => {
      regWrites.push({ name: SREG[i], size: 'seg', before: this.sregs[i], after: v & 0xffff });
      this.sregs[i] = v;
    };
    const computeEA = (m: MemOperand): EAInfo => {
      const bv = m.base ? this.regs[R[m.base]] : 0;
      const iv = m.index ? this.regs[R[m.index]] : 0;
      const off = (bv + iv + m.disp) & 0xffff;
      const segValue = this.sregs[m.seg];
      return {
        segName: SREG[m.seg], segValue, segOverride: m.segOverride,
        segReason: m.segOverride ? 'override' : m.base === 'BP' ? 'bp' : 'default-ds',
        base: m.base ? { name: m.base, value: bv } : undefined,
        index: m.index ? { name: m.index, value: iv } : undefined,
        disp: m.disp, hasDisp: m.direct || m.disp !== 0, ea: off, phys: physAddr(segValue, off),
      };
    };
    const memRead = (seg: number, off: number, size: Size, purpose: BusOp['purpose'] = 'operand'): number => {
      const segV = this.sregs[seg];
      const bytes = [];
      for (let k = 0; k < size / 8; k++) {
        const a = physAddr(segV, off + k);
        bytes.push({ addr: a, value: this.mem.read8(a) });
      }
      const value = size === 8 ? bytes[0].value : bytes[0].value | (bytes[1].value << 8);
      bus.push({ kind: 'memRead', addr: bytes[0].addr, seg: segV, segName: SREG[seg], offset: off & 0xffff, size, value, bytes, purpose });
      return value;
    };
    const memWrite = (seg: number, off: number, size: Size, value: number, purpose: BusOp['purpose'] = 'operand') => {
      const segV = this.sregs[seg];
      const bytes = [];
      for (let k = 0; k < size / 8; k++) {
        const a = physAddr(segV, off + k);
        const v = (value >> (8 * k)) & 0xff;
        memDiff.push({ addr: a, before: this.mem.read8(a), after: v });
        this.mem.write8(a, v);
        bytes.push({ addr: a, value: v });
      }
      bus.push({ kind: 'memWrite', addr: bytes[0].addr, seg: segV, segName: SREG[seg], offset: off & 0xffff, size, value: value & (size === 8 ? 0xff : 0xffff), bytes, purpose });
    };
    const memEA = (m: MemOperand) => {
      const info = computeEA(m);
      if (!ea) ea = info; else ea2 = info;
      return info;
    };
    const read = (o: Operand, size: Size): number => {
      switch (o.kind) {
        case 'reg': return o.size === 8 ? this.get8(o.reg) : this.regs[o.reg];
        case 'sreg': return this.sregs[o.reg];
        case 'imm': return o.value & (size === 8 ? 0xff : 0xffff);
        case 'mem': { const e = ea ?? memEA(o); return memRead(o.seg, e.ea, size); }
      }
    };
    const write = (o: Operand, size: Size, v: number) => {
      switch (o.kind) {
        case 'reg': writeReg(o.size, o.reg, v); return;
        case 'sreg': writeSreg(o.reg, v); return;
        case 'mem': { const e = ea ?? memEA(o); memWrite(o.seg, e.ea, size, v); return; }
        case 'imm': throw new Error('write to immediate');
      }
    };
    const push = (v: number) => {
      const sp = (this.regs[R.SP] - 2) & 0xffff;
      writeReg(16, R.SP, sp);
      memWrite(S.SS, sp, 16, v, 'stack');
    };
    const pop = (): number => {
      const sp = this.regs[R.SP];
      const v = memRead(S.SS, sp, 16, 'stack');
      writeReg(16, R.SP, (sp + 2) & 0xffff);
      return v;
    };
    const applyAlu = (res: AluResult) => {
      alu = res.trace;
      for (const f of STATUS_FLAGS) {
        const v = res.flags[f];
        if (v === undefined) continue;
        const b = this.flag(f);
        this.setFlag(f, v);
        flagChanges.push({ flag: f, before: b, after: v, reason: aluFlagReason(f, v, res.trace) });
      }
    };
    const setFlagsWord = (newFlags: number, mask: number, reasonOf: (f: FlagName, v: 0 | 1) => string) => {
      const beforeVals = Object.fromEntries((['CF', 'PF', 'AF', 'ZF', 'SF', 'TF', 'IF', 'DF', 'OF'] as FlagName[]).map((f) => [f, this.flag(f)]));
      const fb = this.flags;
      this.flags = ((this.flags & ~mask) | (newFlags & mask)) & 0xffff;
      this.flags = (this.flags & FLAGS_WRITABLE) | FLAGS_FIXED_ONE;
      this.undef &= ~mask;
      regWrites.push({ name: 'FLAGS', size: 'flags', before: fb, after: this.flags });
      for (const f of Object.keys(beforeVals) as FlagName[]) {
        if (!((mask >> F[f]) & 1)) continue;
        const v = bit(this.flags, f);
        flagChanges.push({ flag: f, before: beforeVals[f] as FlagValue, after: v, reason: reasonOf(f, v) });
      }
    };

    // semantics -----------------------------------------------
    const [d, s] = instr.operands;
    const w = instr.size;
    let halted = false;
    let error: StepRecord['error'];
    switch (instr.mnemonic) {
      case 'MOV': write(d, w, read(s, w)); break;
      case 'XCHG': {
        const a = read(d, w), b = read(s, w);
        write(d, w, b);
        write(s, w, a);
        break;
      }
      case 'LEA': {
        const e = memEA(s as MemOperand);
        writeReg(16, (d as { reg: number }).reg, e.ea);
        break;
      }
      case 'LDS': case 'LES': {
        const m = s as MemOperand;
        const e = memEA(m);
        const off = memRead(m.seg, e.ea, 16, 'pointer');
        const seg = memRead(m.seg, e.ea + 2, 16, 'pointer');
        writeReg(16, (d as { reg: number }).reg, off);
        writeSreg(instr.mnemonic === 'LDS' ? S.DS : S.ES, seg);
        break;
      }
      case 'XLAT': {
        const seg = instr.segPrefix ?? S.DS;
        const bx = this.regs[R.BX], al = this.get8(0);
        const off = (bx + al) & 0xffff;
        ea = {
          segName: SREG[seg], segValue: this.sregs[seg], segOverride: instr.segPrefix !== undefined,
          segReason: instr.segPrefix !== undefined ? 'override' : 'xlat', base: { name: 'BX', value: bx }, index: { name: 'AL', value: al },
          disp: 0, hasDisp: false, ea: off, phys: physAddr(this.sregs[seg], off),
        };
        writeReg(8, 0, memRead(seg, off, 8, 'table'));
        break;
      }
      case 'IN': case 'OUT': {
        const port = instr.portDX ? this.regs[R.DX] : (instr.mnemonic === 'IN' ? (s as { value: number }).value : (d as { value: number }).value);
        if (instr.mnemonic === 'IN') {
          const bytes = [];
          for (let k = 0; k < w / 8; k++) bytes.push({ addr: (port + k) & 0xffff, value: this.io.read8(port + k) });
          const v = w === 8 ? bytes[0].value : bytes[0].value | (bytes[1].value << 8);
          bus.push({ kind: 'ioRead', addr: port, size: w, value: v, bytes });
          writeReg(w, 0, v);
        } else {
          const v = w === 8 ? this.get8(0) : this.regs[R.AX];
          const bytes = [];
          for (let k = 0; k < w / 8; k++) {
            const p = (port + k) & 0xffff, bv = (v >> (8 * k)) & 0xff;
            ioDiff.push({ port: p, before: this.io.peek(p), after: bv });
            this.io.write8(p, bv);
            bytes.push({ addr: p, value: bv });
          }
          bus.push({ kind: 'ioWrite', addr: port, size: w, value: v, bytes });
        }
        break;
      }
      case 'LAHF': writeReg(8, 4, (this.flags & 0xd5) | 0x02); break;
      case 'SAHF': {
        const ah = this.get8(4);
        setFlagsWord(ah, 0xd5, (f, v) => `نُسخ من البت ${F[f]} في AH (${h2(ah)}) = ${v}`);
        break;
      }
      case 'PUSHF': push(this.flags); break;
      case 'POPF': {
        const v = pop();
        setFlagsWord(v, FLAGS_WRITABLE, (f, b) => `استُرجع من المكدس: البت ${F[f]} في الكلمة ${h4(v)} = ${b}`);
        break;
      }
      case 'PUSH': {
        if (d.kind === 'reg' && d.reg === R.SP) {
          // 8086 quirk: PUSH SP stores the already-decremented SP
          const sp = (this.regs[R.SP] - 2) & 0xffff;
          writeReg(16, R.SP, sp);
          memWrite(S.SS, sp, 16, sp, 'stack');
        } else push(read(d, 16));
        break;
      }
      case 'POP': {
        if (d.kind === 'mem') { const v = pop(); memEA(d); write(d, 16, v); }
        else write(d, 16, pop());
        break;
      }
      case 'ADD': case 'ADC': {
        const cin = instr.mnemonic === 'ADC' ? bit(this.flags, 'CF') : 0;
        const r = add(instr.mnemonic, read(d, w), read(s, w), cin, w);
        applyAlu(r);
        write(d, w, r.result);
        break;
      }
      case 'SUB': case 'SBB': case 'CMP': {
        const bin = instr.mnemonic === 'SBB' ? bit(this.flags, 'CF') : 0;
        const r = sub(instr.mnemonic, read(d, w), read(s, w), bin, w);
        applyAlu(r);
        if (instr.mnemonic !== 'CMP') write(d, w, r.result);
        break;
      }
      case 'INC': { const r = add('INC', read(d, w), 1, 0, w); applyAlu(r); write(d, w, r.result); break; }
      case 'DEC': { const r = sub('DEC', read(d, w), 1, 0, w); applyAlu(r); write(d, w, r.result); break; }
      case 'NEG': { const r = sub('NEG', 0, read(d, w), 0, w); applyAlu(r); write(d, w, r.result); break; }
      case 'MUL': case 'IMUL': {
        const a = w === 8 ? this.get8(0) : this.regs[R.AX];
        const r = mul(instr.mnemonic, a, read(d, w), w);
        applyAlu(r);
        if (w === 8) writeReg(16, R.AX, (r.high! << 8) | r.result);
        else { writeReg(16, R.DX, r.high!); writeReg(16, R.AX, r.result); }
        break;
      }
      case 'DIV': case 'IDIV': {
        const dividend = w === 8 ? this.regs[R.AX] : this.regs[R.DX] * 0x10000 + this.regs[R.AX];
        const r = div(instr.mnemonic, dividend, read(d, w), w);
        alu = r.trace;
        if (r.divError) {
          error = {
            code: 'DIVIDE_ERROR',
            message: r.divError === 'zero'
              ? `خطأ قسمة (Divide Error): القسمة على صفر. المعالج الحقيقي يولّد المقاطعة INT 0 هنا، والتنفيذ توقف.`
              : `خطأ قسمة (Divide Error): خارج القسمة لا يتسع في ${w === 8 ? 'AL' : 'AX'}${instr.mnemonic === 'IDIV' ? ` (المدى المسموح في 8086: ${w === 8 ? '−127…+127' : '−32767…+32767'})` : ` (أكبر من ${w === 8 ? 'FFH' : 'FFFFH'})`}. المعالج الحقيقي يولّد المقاطعة INT 0 هنا.`,
          };
          this.restore(before); // nothing changes; IP stays on the faulting instruction
          this.error = error;
          return {
            index: this.cursor, line, instr, text: formatInstr(instr), fetch: { cs, ip, phys: physAddr(cs, ip), bytes: instr.bytes, queue },
            ea, bus, alu, regWrites: [], flagChanges: [], ipBefore: ip, ipAfter: ip, before, after: before, memDiff, ioDiff, error,
          };
        }
        applyAlu(r);
        if (w === 8) writeReg(16, R.AX, (r.high! << 8) | r.result);
        else { writeReg(16, R.AX, r.result); writeReg(16, R.DX, r.high!); }
        break;
      }
      case 'NOP': break;
      case 'HLT': halted = true; this.halted = true; break;
    }

    return {
      index: this.cursor, line, instr, text: formatInstr(instr),
      fetch: { cs, ip, phys: physAddr(cs, ip), bytes: instr.bytes, queue },
      ea, ea2, bus, alu, regWrites, flagChanges, ipBefore: ip, ipAfter: this.ip,
      before, after: this.snapshot(), memDiff, ioDiff, halted, error,
    };
  }
}
