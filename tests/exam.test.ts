import { describe, it, expect } from 'vitest';
import { generateExam } from '../src/lessons/examGen';
import { encodeSource, decodeSource } from '../src/ui/shareCodec';
const shareRoundTrip = (s: string) => decodeSource(encodeSource(s));
import { questionsFor, parseHex } from '../src/ui/predictLogic';
import { Machine } from '../src/core/machine';
import { EXAMPLES } from '../src/lessons/examples';

describe('Exam generator', () => {
  it('produces valid, answerable programs for many seeds', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const exam = generateExam(seed, 6);
      expect(exam).toHaveLength(6);
      for (const item of exam) {
        expect(item.questions.length).toBeGreaterThan(0);
        for (const q of item.questions) {
          expect(q.answer, `${item.code} → ${q.target}`).not.toBeUndefined();
          if (q.kind === 'val') expect(typeof q.answer).toBe('number');
        }
      }
    }
  });
  it('is deterministic per seed and varies across seeds', () => {
    expect(generateExam(42)).toEqual(generateExam(42));
    expect(JSON.stringify(generateExam(1))).not.toBe(JSON.stringify(generateExam(2)));
  });
  it('never produces a divide error', () => {
    for (let seed = 1; seed <= 300; seed++) for (const it of generateExam(seed, 12)) {
      const m = new Machine(); m.load(it.code); m.run();
      expect(m.error).toBeUndefined();
    }
  });
});

describe('Predict-first questions', () => {
  it('asks about written registers, memory bytes and affected flags', () => {
    const m = new Machine();
    m.load('; @setup DS=2000H AL=7FH\nADD AL, 1\nMOV AX, 0529H\nMOV [0200H], AX');
    m.run();
    const q1 = questionsFor(m.trace[0]);
    expect(q1.map((q) => q.label).sort()).toEqual(['AF', 'AL = ؟', 'CF', 'OF', 'PF', 'SF', 'ZF'].sort());
    expect(q1[0]).toMatchObject({ kind: 'val', answer: 0x80 });
    expect(q1.find((q) => q.label === 'OF')).toMatchObject({ answer: 1 });
    const q3 = questionsFor(m.trace[2]);
    expect(q3.map((q) => q.kind === 'val' && q.answer)).toEqual([0x29, 0x05]);
  });
  it('parses hex answers leniently', () => {
    expect(parseHex('38')).toBe(0x38);
    expect(parseHex('38h')).toBe(0x38);
    expect(parseHex('0x1F')).toBe(0x1f);
    expect(parseHex('zz')).toBeNull();
  });
});

describe('Share links', () => {
  it('round-trips every lecture example through the URL', () => {
    for (const ex of EXAMPLES) expect(shareRoundTrip(ex.code)).toBe(ex.code);
  });
});
