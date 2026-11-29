// Illegal forms must be rejected with an Arabic explanation.
import { describe, it, expect } from 'vitest';
import { assemble } from '../src/core/assembler';

const ILLEGAL: [string, string][] = [
  ['PUSH BL', 'كلمات'],
  ['POP AL', 'كلمات'],
  ['PUSH BYTE PTR [BX]', 'كلمات'],
  ['PUSH 1234H', '80186'],
  ['POP CS', 'CS'],
  ['IN BL, 60H', 'AL أو AX'],
  ['OUT DX, BX', 'AL أو AX'],
  ['IN AL, 300H', 'FFH'],
  ['IN AL, BX', 'DX'],
  ['IN AL, [60H]', 'منافذ'],
  ['MOV [BX], [SI]', 'ذاكرة إلى ذاكرة'],
  ['ADD [BX], [SI]', 'ذاكرة إلى ذاكرة'],
  ['XCHG [BX], [SI]', 'ذاكرة إلى ذاكرة'],
  ['MOV DS, 1234H', 'قيمة فورية'],
  ['MOV ES, DS', 'مسجّل مقطع إلى آخر'],
  ['MOV CS, AX', 'CS'],
  ['MOV AL, BX', 'مختلفان'],
  ['MOV AX, BL', 'مختلفان'],
  ['MOV DS, AL', '16 بت'],
  ['MOV 5, AL', 'الهدف'],
  ['MOV [BX], 5', 'BYTE PTR'],
  ['INC [BX]', 'BYTE PTR'],
  ['MUL 5', 'فورية'],
  ['DIV 3', 'فورية'],
  ['MUL AL, BL', 'معاملًا واحدًا'],
  ['MOV AL, [AX]', 'BX و BP و SI و DI'],
  ['MOV AL, [BX+BP]', 'قاعدة'],
  ['MOV AL, [SI+DI]', 'فهرس'],
  ['MOV AL, [CX]', 'BX و BP و SI و DI'],
  ['LEA AX, BX', 'ذاكرة'],
  ['LEA AL, [BX]', '16 بت'],
  ['LDS SI, BX', 'ذاكرة'],
  ['MOV AL, 300H', 'بايت'],
  ['MOV AX, 10000H', '16 بت'],
  ['ADD DS, AX', 'المقاطع'],
  ['INC CS', 'المقاطع'],
  ['XCHG AX, 5', 'XCHG'],
  ['XCHG DS, AX', 'المقاطع'],
  ['MOV IP, AX', 'IP'],
  ['MOV AX, FLAGS', 'FLAGS'],
  ['MOV EAX, 1', '80386'],
  ['MOV AL, 1A', 'H'],
  ['LAHF AX', 'لا تأخذ'],
  ['MOV AX', 'معاملين'],
  ['FOO AX, BX', 'ليست تعليمة'],
  ['JMP start', 'لاحقًا'],
  ['LOOP x', 'لاحقًا'],
  ['AND AL, 1', 'خارج'],
  ['MOV AL, [BX-SI]', 'طرح'],
  ['MOV AL, [ES:BX]', 'ES:[BX]'],
  ['MOV AX, BYTE PTR [BX]', 'مختلفان'],
  ['MOV AL, [BX', 'متوازنة'],
];

describe('Illegal forms → Arabic diagnostics', () => {
  for (const [src, needle] of ILLEGAL) {
    it(`rejects: ${src}`, () => {
      const r = assemble(src);
      expect(r.ok, src).toBe(false);
      const errs = r.diagnostics.filter((d) => d.severity === 'error');
      expect(errs.length).toBeGreaterThan(0);
      const text = errs.map((e) => e.message + ' ' + (e.hint ?? '')).join(' | ');
      expect(text).toMatch(/[؀-ۿ]/);
      expect(text).toContain(needle);
      for (const e of errs) { expect(e.line).toBe(0); expect(e.endCol).toBeGreaterThan(e.col); }
    });
  }
  it('reports errors on the right lines and keeps going', () => {
    const r = assemble('MOV AX, 1\nPUSH BL\nADD AX, 2\nIN BL, 60H');
    expect(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.line)).toEqual([1, 3]);
    expect(r.lines.length).toBe(2);
  });
  it('warns (but accepts) lecture-style spacing and missing leading zero', () => {
    const r = assemble('MOV CX, 037A H\nMOV AL, FFH');
    expect(r.ok).toBe(true);
    expect(r.diagnostics.filter((d) => d.severity === 'warning').length).toBe(2);
    expect(r.bytes).toEqual([0xb9, 0x7a, 0x03, 0xb0, 0xff]);
  });
  it('rejects bad @setup items in Arabic', () => {
    const r = assemble('; @setup AL=1FFH QQ=1 CF=2\nNOP');
    expect(r.diagnostics.filter((d) => d.code === 'E_SETUP').length).toBe(3);
  });
});
