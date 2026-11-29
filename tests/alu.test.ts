// Exhaustive flag verification against independent reference formulas.
import { describe, it, expect } from 'vitest';
import { add, sub, mul, div, parity, toSigned } from '../src/core/alu';
import type { Size } from '../src/core/types';

const pf = (r: number) => { let n = 0; for (let i = 0; i < 8; i++) n += (r >> i) & 1; return n % 2 === 0 ? 1 : 0; };
const range = (w: Size) => (w === 8 ? [-128, 127] : [-32768, 32767]);

function refAdd(a: number, b: number, c: number, w: Size) {
  const m = w === 8 ? 0xff : 0xffff;
  const u = a + b + c;
  const s = toSigned(a, w) + toSigned(b, w) + c;
  const r = u & m;
  const [lo, hi] = range(w);
  return { r, CF: u > m ? 1 : 0, OF: s < lo || s > hi ? 1 : 0, AF: (a & 0xf) + (b & 0xf) + c > 0xf ? 1 : 0, ZF: r === 0 ? 1 : 0, SF: r >> (w - 1), PF: pf(r) };
}
function refSub(a: number, b: number, c: number, w: Size) {
  const m = w === 8 ? 0xff : 0xffff;
  const s = toSigned(a, w) - toSigned(b, w) - c;
  const r = (a - b - c) & m;
  const [lo, hi] = range(w);
  return { r, CF: a < b + c ? 1 : 0, OF: s < lo || s > hi ? 1 : 0, AF: (a & 0xf) < (b & 0xf) + c ? 1 : 0, ZF: r === 0 ? 1 : 0, SF: r >> (w - 1), PF: pf(r) };
}

/** Flags re-derived from the microscope's bit chain must equal the ALU flags. */
function chainFlags(res: ReturnType<typeof add>, w: Size) {
  const ch = res.trace.chain!;
  const r = ch.reduce((acc, s) => acc | (s.r << s.i), 0);
  return { r, CF: ch[w - 1].cout, AF: ch[3].cout, OF: ch[w - 1].cin ^ ch[w - 1].cout, SF: ch[w - 1].r, ZF: ch.every((s) => s.r === 0) ? 1 : 0, PF: pf(r) };
}

function check(res: ReturnType<typeof add>, ref: ReturnType<typeof refAdd>, w: Size, skipCF = false) {
  const f = res.flags;
  const got = { r: res.result, CF: skipCF ? undefined : f.CF, OF: f.OF, AF: f.AF, ZF: f.ZF, SF: f.SF, PF: f.PF };
  const exp = { ...ref, CF: skipCF ? undefined : ref.CF };
  if (JSON.stringify(got) !== JSON.stringify(exp)) expect(got).toEqual(exp);
  const cf = chainFlags(res, w);
  const want = { r: res.result, CF: skipCF ? cf.CF : f.CF, AF: f.AF, OF: f.OF, SF: f.SF, ZF: f.ZF, PF: f.PF };
  if (JSON.stringify(cf) !== JSON.stringify(want)) expect(cf).toEqual(want);
}

describe('ALU — exhaustive 8-bit', () => {
  it('ADD / ADC: all 2×65536 cases', () => {
    for (let c = 0; c <= 1; c++) for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) check(add(c ? 'ADC' : 'ADD', a, b, c, 8), refAdd(a, b, c, 8), 8);
  });
  it('SUB / SBB / CMP: all 2×65536 cases', () => {
    for (let c = 0; c <= 1; c++) for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
      check(sub(c ? 'SBB' : 'SUB', a, b, c, 8), refSub(a, b, c, 8), 8);
    }
    const r = sub('CMP', 0x35, 0x35, 0, 8);
    expect(r.trace.stored).toBe(false);
  });
  it('INC / DEC: CF never reported, others exact', () => {
    for (let a = 0; a < 256; a++) {
      const i = add('INC', a, 1, 0, 8); expect('CF' in i.flags).toBe(false); check(i, refAdd(a, 1, 0, 8), 8, true);
      const d = sub('DEC', a, 1, 0, 8); expect('CF' in d.flags).toBe(false); check(d, refSub(a, 1, 0, 8), 8, true);
    }
  });
  it('NEG: 0 − x, CF = (x ≠ 0)', () => {
    for (let a = 0; a < 256; a++) {
      const n = sub('NEG', 0, a, 0, 8);
      check(n, refSub(0, a, 0, 8), 8);
      expect(n.flags.CF).toBe(a !== 0 ? 1 : 0);
    }
    expect(sub('NEG', 0, 0x80, 0, 8).flags.OF).toBe(1);
  });
  it('MUL / IMUL byte: all 65536 cases', () => {
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
      const m = mul('MUL', a, b, 8);
      const p = a * b;
      expect(((m.high! << 8) | m.result)).toBe(p);
      expect(m.flags.CF).toBe(p > 0xff ? 1 : 0);
      expect(m.flags.OF).toBe(m.flags.CF);
      expect([m.flags.SF, m.flags.ZF, m.flags.AF, m.flags.PF]).toEqual(['U', 'U', 'U', 'U']);
      const im = mul('IMUL', a, b, 8);
      const sp = toSigned(a, 8) * toSigned(b, 8);
      expect(((im.high! << 8) | im.result)).toBe(sp & 0xffff);
      expect(im.flags.CF).toBe(sp < -128 || sp > 127 ? 1 : 0);
    }
  });
  it('DIV / IDIV byte: all divisors × sampled dividends', () => {
    for (let d = 0; d < 256; d++) for (let n = 0; n < 65536; n += 37) {
      const r = div('DIV', n, d, 8);
      if (d === 0) { expect(r.divError).toBe('zero'); continue; }
      const q = Math.floor(n / d);
      if (q > 0xff) { expect(r.divError).toBe('overflow'); continue; }
      expect([r.result, r.high]).toEqual([q, n % d]);
      expect(Object.values(r.flags).every((v) => v === 'U')).toBe(true);
      const sn = toSigned(n, 16), sd = toSigned(d, 8);
      const ri = div('IDIV', n, d, 8);
      const qi = Math.trunc(sn / sd);
      if (qi > 127 || qi < -127) { expect(ri.divError).toBe('overflow'); continue; }
      expect(ri.divError).toBeUndefined();
      expect(toSigned(ri.result, 8)).toBe(qi + 0);
      expect(toSigned(ri.high!, 8)).toBe(sn - qi * sd + 0);
    }
  });
});

describe('ALU — 16-bit (random + edge cases)', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed & 0xffff; };
  const edges = [0, 1, 0x7f, 0x80, 0xff, 0x100, 0x7fff, 0x8000, 0x8001, 0xfffe, 0xffff, 0x0f0f, 0xf0f0];
  const pairs: [number, number][] = [];
  for (const a of edges) for (const b of edges) pairs.push([a, b]);
  for (let i = 0; i < 40000; i++) pairs.push([rnd(), rnd()]);

  it('ADD/ADC/SUB/SBB match reference', () => {
    for (const [a, b] of pairs) for (let c = 0; c <= 1; c++) {
      check(add('ADC', a, b, c, 16), refAdd(a, b, c, 16), 16);
      check(sub('SBB', a, b, c, 16), refSub(a, b, c, 16), 16);
    }
  });
  it('MUL/IMUL word', () => {
    for (const [a, b] of pairs) {
      const m = mul('MUL', a, b, 16);
      const p = BigInt(a) * BigInt(b);
      expect(BigInt(m.high!) * 65536n + BigInt(m.result)).toBe(p);
      expect(m.flags.CF).toBe(m.high !== 0 ? 1 : 0);
      const im = mul('IMUL', a, b, 16);
      const sp = BigInt(toSigned(a, 16)) * BigInt(toSigned(b, 16));
      expect((BigInt(im.high!) << 16n) | BigInt(im.result)).toBe(BigInt.asUintN(32, sp));
      expect(im.flags.OF).toBe(sp < -32768n || sp > 32767n ? 1 : 0);
    }
  });
  it('DIV/IDIV word', () => {
    for (const [a, b] of pairs) {
      const hiw = rnd() & 0x00ff;
      const n = hiw * 65536 + a;
      const r = div('DIV', n, b, 16);
      if (b === 0) { expect(r.divError).toBe('zero'); continue; }
      const q = Math.floor(n / b);
      if (q > 0xffff) expect(r.divError).toBe('overflow');
      else expect([r.result, r.high]).toEqual([q, n % b]);
    }
  });
  it('parity helper', () => {
    expect(parity(0x00)).toBe(1); expect(parity(0x01)).toBe(0); expect(parity(0x03)).toBe(1); expect(parity(0x1ff)).toBe(1); expect(parity(0x07)).toBe(0);
  });
});
