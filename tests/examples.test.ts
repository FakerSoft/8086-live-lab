import { describe, it, expect } from 'vitest';
import { EXAMPLES } from '../src/lessons/examples';
import { assemble } from '../src/core/assembler';
import { physAddr } from '../src/core/memory';
import { runChecks } from './helpers';

describe('Lecture examples', () => {
  for (const ex of EXAMPLES) {
    it(`[L${ex.lecture}] ${ex.id}: ${ex.title}`, () => {
      if (ex.expectError) {
        const res = assemble(ex.code);
        expect(res.ok).toBe(false);
        for (const e of ex.expectError) {
          const d = res.diagnostics.find((x) => x.line === e.line && x.severity === 'error');
          expect(d, `error on line ${e.line}`).toBeDefined();
          expect(d!.message + (d!.hint ?? '')).toContain(e.contains);
        }
        return;
      }
      expect(ex.checks?.length, 'example must have checks').toBeGreaterThan(0);
      runChecks(ex.code, ex.checks, ex.id);
      if (ex.lectureNote) runChecks(ex.lectureNote.lectureCode, ex.lectureNote.lectureChecks, ex.id + ' (lecture)');
      if (ex.compare) runChecks(ex.compare.code, ex.compare.checks ?? [], ex.id + ' (compare)');
    });
  }

  it('L2: physical-address worked examples', () => {
    expect(physAddr(0x1234, 0x0010)).toBe(0x12350);
    expect(physAddr(0x2000, 0x0030)).toBe(0x20030);
  });
  it('L3: 1000:0020 and 1001:0010 name the same byte', () => {
    expect(physAddr(0x1000, 0x0020)).toBe(physAddr(0x1001, 0x0010));
  });
  it('L5: ES:DI = 5678:1234 → 579B4H', () => {
    expect(physAddr(0x5678, 0x1234)).toBe(0x579b4);
  });
  it('every lecture has examples', () => {
    for (const l of [1, 2, 3, 4, 5, 6]) expect(EXAMPLES.some((e) => e.lecture === l)).toBe(true);
  });
});
