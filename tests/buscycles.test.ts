import { describe, it, expect } from 'vitest';
import { Machine } from '../src/core/machine';
import { busTimelines, waveform, levelAt, s4s3, type BusTimeline, type SigId } from '../src/core/buscycles';

function timelines(code: string) {
  const m = new Machine();
  const res = m.load(code);
  expect(res.ok).toBe(true);
  m.run();
  return busTimelines(m.trace, (a) => m.mem.read8(a));
}
const data = (tl: BusTimeline) => tl.cycles.filter((c) => c.kind !== 'fetch' && c.kind !== 'idle');
const at = (tl: BusTimeline, id: SigId, t: number) => levelAt(waveform(tl, id), t);

describe('bus cycles (8086 minimum mode)', () => {
  it('MOV AX,[BX] at an even address: one word read cycle, DS status', () => {
    const [, tl] = timelines('; @setup BX=0010 [2000:0010]=34 [2000:0011]=12\nNOP\nMOV AX,[BX]\nHLT');
    const d = data(tl);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: 'memRead', addr: 0x20010, bhe: 0, lo: 0x34, hi: 0x12, seg: 'DS' });
    expect(s4s3('DS')).toBe(3);
  });

  it('word at an odd address needs two bus cycles (odd byte first on AD8–AD15)', () => {
    const [tl] = timelines('; @setup BX=0011\nMOV AX,[BX]\nHLT');
    const d = data(tl);
    expect(d.map((c) => [c.addr, c.bhe, c.lo === undefined, c.hi === undefined])).toEqual([
      [0x20011, 0, true, false],
      [0x20012, 1, false, true],
    ]);
  });

  it('register-only instructions and LEA have no data bus cycle', () => {
    const tls = timelines('MOV AX,BX\nLEA BX,[SI+08]\nADD AX,CX\nHLT');
    for (const tl of tls.slice(0, 3)) expect(data(tl)).toEqual([]);
  });

  it('[BP+disp] uses SS in the status lines; MOV [BX],AL is a byte write', () => {
    const [a, b] = timelines('MOV AX,[BP+4]\nMOV [BX],AL\nHLT');
    expect(data(a).every((c) => c.seg === 'SS')).toBe(true);
    expect(data(b)).toMatchObject([{ kind: 'memWrite', addr: 0x20000, bhe: 1 }]);
  });

  it('I/O cycle: M/IO low, A16–A19 = 0', () => {
    const [tl] = timelines('IN AL,60H\nHLT');
    const c = data(tl)[0];
    expect(c).toMatchObject({ kind: 'ioRead', addr: 0x60 });
    expect(at(tl, 'MIO', c.start + 0.5)).toBe(0);
    expect(at(tl, 'AH', c.start + 0.5)).toEqual({ text: '0', tone: 'addr' });
  });

  it('prefetch: every code byte is fetched exactly once, as aligned words', () => {
    const tls = timelines('MOV AX,1234H\nMOV BX,AX\nINC BX\nNOP\nHLT');
    const fetched = tls.flatMap((tl) => tl.cycles.filter((c) => c.kind === 'fetch').flatMap((c) => c.bytes.map((b) => b.addr)));
    expect(new Set(fetched).size).toBe(fetched.length);
    expect(fetched[0]).toBe(0x10100);
    for (const tl of tls) for (const c of tl.cycles) if (c.kind === 'fetch' && c.bytes.length === 2) expect(c.addr % 2).toBe(0);
  });

  it('signal sequence follows the data sheet: ALE only in T1, RD low in T2–T3, AD = address then data', () => {
    const [, tl] = timelines('; @setup [2000:0010]=CD [2000:0011]=AB BX=0010\nNOP\nMOV AX,[BX]\nHLT');
    const c = data(tl)[0];
    const s = c.start;
    expect(at(tl, 'ALE', s + 0.5)).toBe(1);
    for (const t of [1.5, 2.5, 3.5]) expect(at(tl, 'ALE', s + t)).toBe(0);
    expect(at(tl, 'RD', s + 0.5)).toBe(1);
    expect(at(tl, 'RD', s + 1.5)).toBe(0);
    expect(at(tl, 'RD', s + 2.5)).toBe(0);
    expect(at(tl, 'RD', s + 3.5)).toBe(1);
    expect(at(tl, 'WR', s + 2)).toBe(1);
    expect(at(tl, 'DTR', s + 2)).toBe(0);
    expect(at(tl, 'DEN', s + 2.5)).toBe(0);
    expect(at(tl, 'AD', s + 0.5)).toEqual({ text: '0010', tone: 'addr' });
    expect(at(tl, 'AD', s + 1.5)).toBe('Z');
    expect(at(tl, 'AD', s + 2.9)).toEqual({ text: 'ABCD', tone: 'data' });
    expect(at(tl, 'AH', s + 0.5)).toEqual({ text: '2', tone: 'addr' });
    expect(at(tl, 'AH', s + 2)).toEqual({ text: 'S·DS', tone: 'status' });
  });

  it('write cycle: DT/R high, WR low in T2–T3, data on AD from T2', () => {
    const [, tl] = timelines('; @setup AX=BEEF\nNOP\nMOV [0020H],AX\nHLT');
    const c = data(tl)[0];
    expect(c.kind).toBe('memWrite');
    expect(at(tl, 'DTR', c.start + 2)).toBe(1);
    expect(at(tl, 'WR', c.start + 2)).toBe(0);
    expect(at(tl, 'RD', c.start + 2)).toBe(1);
    expect(at(tl, 'AD', c.start + 1.5)).toEqual({ text: 'BEEF', tone: 'data' });
  });

  it('CLK has a 33% duty cycle and a T state starts on a falling edge', () => {
    const [tl] = timelines('NOP\nHLT');
    expect(at(tl, 'CLK', 0.1)).toBe(0);
    expect(at(tl, 'CLK', 0.6)).toBe(0);
    expect(at(tl, 'CLK', 0.7)).toBe(1);
  });
});
