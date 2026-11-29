// Machine behaviour: time travel, bus traces, 8086 quirks, explanations.
import { describe, it, expect } from 'vitest';
import { Machine } from '../src/core/machine';
import { explainStep } from '../src/core/explain';

const load = (src: string) => { const m = new Machine(); const r = m.load(src); expect(r.ok, JSON.stringify(r.diagnostics)).toBe(true); return m; };

describe('Machine', () => {
  it('fetches real bytes from CS:IP and advances IP by instruction length', () => {
    const m = load('MOV AX, 1234H\nADD AX, BX\nNOP');
    const r1 = m.step()!;
    expect(r1.fetch.bytes).toEqual([0xb8, 0x34, 0x12]);
    expect(r1.fetch.phys).toBe(0x10100);
    expect(r1.fetch.queue.slice(0, 5)).toEqual([0xb8, 0x34, 0x12, 0x01, 0xd8]);
    expect([r1.ipBefore, r1.ipAfter]).toEqual([0x100, 0x103]);
    expect(m.step()!.ipAfter).toBe(0x105);
    expect(m.step()!.ipAfter).toBe(0x106);
    expect(m.step()).toBeNull();
    expect(m.atEnd).toBe(true);
  });

  it('maps IP to source lines', () => {
    const m = load('; @setup AX=1\n\nMOV BX, AX\n; c\nINC BX');
    expect(m.currentLine()).toBe(2);
    m.step();
    expect(m.currentLine()).toBe(4);
  });

  it('time travel: back / seek restore registers, flags and memory exactly', () => {
    const m = load('; @setup DS=2000H\nMOV AX, 0FFFFH\nMOV [0010H], AX\nADD AX, 1\nPUSH AX\nOUT 70H, AL');
    const snaps: string[] = [];
    const state = () => JSON.stringify([m.snapshot(), m.mem.read8(0x20010), m.mem.read8(0x20011), m.mem.read8(0x300fe), m.io.peek(0x70)]);
    snaps.push(state());
    while (m.step()) snaps.push(state());
    expect(m.cursor).toBe(5);
    for (let k = 5; k >= 0; k--) { m.seek(k); expect(state()).toBe(snaps[k]); }
    m.seek(3); expect(state()).toBe(snaps[3]);
    m.seek(5); expect(state()).toBe(snaps[5]);
    m.back(); m.back(); expect(state()).toBe(snaps[3]);
  });

  it('user edits truncate the redo future', () => {
    const m = load('INC AX\nINC AX\nINC AX');
    m.run(); m.seek(1);
    m.pokeReg('AX', 0x10);
    expect(m.trace.length).toBe(1);
    m.run();
    expect(m.getReg('AX')).toBe(0x12);
  });

  it('records little-endian word writes byte by byte', () => {
    const m = load('; @setup DS=2000H\nMOV AX, 0529H\nMOV [0200H], AX');
    m.step();
    const r = m.step()!;
    const w = r.bus.find((b) => b.kind === 'memWrite')!;
    expect(w.size).toBe(16);
    expect(w.bytes).toEqual([{ addr: 0x20200, value: 0x29 }, { addr: 0x20201, value: 0x05 }]);
    expect(r.memDiff.map((d) => d.after)).toEqual([0x29, 0x05]);
  });

  it('FLAGS reserved bits behave like a real 8086 (F002H)', () => {
    const m = load('; @setup SP=0100H\nPUSHF\nMOV AX, 0\nPUSH AX\nPOPF\nPUSHF\nPOP BX');
    m.run();
    expect(m.readLogical16(0x3000, 0x00fe)).toBe(0xf002);
    expect(m.getReg('BX')).toBe(0xf002);
    expect(m.getReg('FLAGS')).toBe(0xf002);
  });

  it('LAHF puts bit 1 = 1, SAHF ignores OF', () => {
    const m = load('; @setup CF=1 ZF=1 OF=1\nLAHF\nMOV AH, 0\nSAHF');
    m.step();
    expect(m.getReg('AH')).toBe(0x43);
    m.run();
    expect([m.flag('CF'), m.flag('ZF'), m.flag('OF')]).toEqual([0, 0, 1]);
  });

  it('undefined flags become defined again after an arithmetic instruction', () => {
    const m = load('; @setup AL=2 BL=3\nMUL BL\nADD AL, 0');
    m.step();
    expect(m.flag('ZF')).toBe('U');
    m.step();
    expect(m.flag('ZF')).toBe(0);
    expect(m.flag('PF')).toBe(1);
  });

  it('PUSH SP stores the decremented SP (8086 behaviour)', () => {
    const m = load('; @setup SP=0100H\nPUSH SP\nPOP AX');
    m.run();
    expect(m.getReg('AX')).toBe(0x00fe);
  });

  it('BP-based addressing defaults to SS; overrides win', () => {
    const m = load('; @setup BP=0010H SS=3000H DS=2000H [30010]=11 [20010]=22\nMOV AL, [BP]\nMOV BL, DS:[BP]\nMOV CL, SS:[SI+10H]');
    const r1 = m.step()!;
    expect(r1.ea!.segName).toBe('SS');
    expect(r1.ea!.segReason).toBe('bp');
    const r2 = m.step()!;
    expect(r2.ea!.segName).toBe('DS');
    expect(r2.ea!.segReason).toBe('override');
    m.step();
    expect([m.getReg('AL'), m.getReg('BL'), m.getReg('CL')]).toEqual([0x11, 0x22, 0x11]);
  });

  it('effective address wraps at 64K and physical address at 1MB', () => {
    const m = load('; @setup DS=0FFFFH BX=0FFFFH SI=0011H [00000]=77\nMOV AL, [BX+SI]');
    const r = m.step()!;
    expect(r.ea!.ea).toBe(0x0010);
    expect(r.ea!.phys).toBe(0x00000);
    expect(m.getReg('AL')).toBe(0x77);
  });

  it('unwritten I/O ports read FFH', () => {
    const m = load('IN AL, 10H');
    m.run();
    expect(m.getReg('AL')).toBe(0xff);
  });

  it('IN/OUT words use two consecutive ports (little endian)', () => {
    const m = load('; @setup PORT[40]=34,12\nIN AX, 40H\nMOV DX, 0300H\nOUT DX, AX');
    m.run();
    expect(m.getReg('AX')).toBe(0x1234);
    expect([m.io.read8(0x300), m.io.read8(0x301)]).toEqual([0x34, 0x12]);
  });

  it('DIV overflow and IDIV −128 quotient fault like the 8086', () => {
    const a = load('; @setup AX=0FFFH BL=02H\nDIV BL');
    expect(a.step()!.error!.code).toBe('DIVIDE_ERROR');
    expect(a.ip).toBe(0x100);
    const b = load('; @setup AX=0FF00H BL=02H\nIDIV BL'); // −256 / 2 = −128 → fault on 8086
    expect(b.step()!.error!.code).toBe('DIVIDE_ERROR');
    const c = load('; @setup DX=0 AX=0FFFFH BX=1\nDIV BX');
    c.run();
    expect([c.getReg('AX'), c.getReg('DX')]).toEqual([0xffff, 0]);
  });

  it('IDIV word: rounding toward zero, remainder takes dividend sign', () => {
    const m = load('; @setup DX=0FFFFH AX=0FFF9H BX=2\nIDIV BX'); // −7 / 2
    m.run();
    expect([m.getReg('AX'), m.getReg('DX')]).toEqual([0xfffd, 0xffff]); // −3, −1
  });

  it('memory-operand ALU ops read then write the same address', () => {
    const m = load('; @setup DS=2000H BX=0010H [20010]=0FF\nINC BYTE PTR [BX]\nADD WORD PTR [BX], 0100H');
    m.step();
    expect(m.mem.read8(0x20010)).toBe(0);
    expect(m.flag('ZF')).toBe(1);
    const r = m.step()!;
    expect(r.bus.map((b) => b.kind)).toEqual(['memRead', 'memWrite']);
    expect(m.readLogical16(0x2000, 0x10)).toBe(0x0100);
  });

  it('XCHG BX,[BX] uses the old BX for the address', () => {
    const m = load('; @setup DS=2000H BX=0010H [20010]=34,12\nXCHG BX, [BX]');
    m.run();
    expect(m.getReg('BX')).toBe(0x1234);
    expect(m.readLogical16(0x2000, 0x10)).toBe(0x0010);
  });

  it('HLT stops execution', () => {
    const m = load('INC AX\nHLT\nINC AX');
    m.run();
    expect(m.getReg('AX')).toBe(1);
    expect(m.halted).toBe(true);
  });

  it('produces Arabic stage explanations for each step', () => {
    const m = load('; @setup DS=2000H BX=0100H SI=0020H\nMOV AL, [BX+SI+04H]\nADD AL, 13H\nMUL BL');
    for (const r of m.run()) {
      const st = explainStep(r);
      expect(st[0].kind).toBe('fetch');
      expect(st[st.length - 1].kind).toBe('ip');
      for (const s of st) expect(s.text).toMatch(/[؀-ۿ]|[0-9A-F]H/);
    }
    const ea = explainStep(m.trace[0]).find((s) => s.kind === 'ea')!;
    expect(ea.detail!.join('\n')).toContain('20124H');
    const fl = explainStep(m.trace[2]).find((s) => s.kind === 'flags')!;
    expect(fl.text).toContain('غير معرّف');
  });

  it('flag changes carry a reason for every affected flag', () => {
    const m = load('; @setup AL=7FH\nADD AL, 1');
    const r = m.step()!;
    expect(r.flagChanges.map((c) => c.flag).sort()).toEqual(['AF', 'CF', 'OF', 'PF', 'SF', 'ZF']);
    const of = r.flagChanges.find((c) => c.flag === 'OF')!;
    expect(of.after).toBe(1);
    expect(of.reason).toContain('البت 7');
    expect(r.alu!.chain![7]).toMatchObject({ cin: 1, cout: 0 });
  });

  it('invalid opcode in memory stops with an Arabic error', () => {
    const m = load('NOP');
    m.pokeByte(0x10100, 0x0f); // POP CS / invalid on our 8086 model
    const r = m.step()!;
    expect(r.error!.code).toBe('INVALID_OPCODE');
  });
});
