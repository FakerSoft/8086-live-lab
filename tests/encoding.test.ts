// Machine-code encodings checked against the Intel 8086 opcode map, plus decode round-trips.
import { describe, it, expect } from 'vitest';
import { assemble } from '../src/core/assembler';
import { decode, formatInstr } from '../src/core/decoder';

const hex = (b: number[]) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const enc = (src: string) => {
  const r = assemble(src);
  expect(r.diagnostics.filter((d) => d.severity === 'error'), src).toEqual([]);
  return hex(r.bytes);
};

const TABLE: [string, string][] = [
  ['MOV AX, BX', '89 D8'],
  ['MOV CX, 037AH', 'B9 7A 03'],
  ['MOV CX, 037A H', 'B9 7A 03'],
  ['MOV DL, [BX]', '8A 17'],
  ['MOV AL, [0124H]', 'A0 24 01'],
  ['MOV AL, [BX+SI]', '8A 00'],
  ['MOV AL, [BX+04H]', '8A 47 04'],
  ['MOV AL, [BX+SI+04H]', '8A 40 04'],
  ['MOV AL, [BX][SI]+4', '8A 40 04'],
  ['MOV AL, 4[BX+SI]', '8A 40 04'],
  ['MOV AL, 3CH', 'B0 3C'],
  ['MOV AL, BL', '88 D8'],
  ['MOV AX, 126FH', 'B8 6F 12'],
  ['MOV AX, 5', 'B8 05 00'],
  ['MOV [0200H], AX', 'A3 00 02'],
  ['MOV BX, [0200H]', '8B 1E 00 02'],
  ['MOV AL, [BP]', '8A 46 00'],
  ['MOV AL, [BX-2]', '8A 47 FE'],
  ['MOV AX, [SI+1234H]', '8B 84 34 12'],
  ['MOV AX, ES:[BX]', '26 8B 07'],
  ['MOV BL, ES:[0010H]', '26 8A 1E 10 00'],
  ['MOV DS, AX', '8E D8'],
  ['MOV AX, DS', '8C D8'],
  ['MOV [BX], ES', '8C 07'],
  ['MOV BYTE PTR [BX], 5', 'C6 07 05'],
  ['MOV WORD PTR [BX+SI], 1234H', 'C7 00 34 12'],
  ['ADD AL, 13H', '04 13'],
  ['ADD AX, BX', '01 D8'],
  ['ADD AL, 01H', '04 01'],
  ['ADD BX, 5', '83 C3 05'],
  ['ADD BX, 1234H', '81 C3 34 12'],
  ['ADD BL, 5', '80 C3 05'],
  ['ADD WORD PTR [BX], 5', '83 07 05'],
  ['ADD [BX], AL', '00 07'],
  ['ADD AL, [BX]', '02 07'],
  ['ADC AX, 0000H', '15 00 00'],
  ['SUB AL, 08H', '2C 08'],
  ['SBB AX, 0002H', '1D 02 00'],
  ['CMP AL, 35H', '3C 35'],
  ['CMP BX, -1', '83 FB FF'],
  ['INC AL', 'FE C0'],
  ['INC AX', '40'],
  ['DEC AX', '48'],
  ['INC BYTE PTR [BX]', 'FE 07'],
  ['DEC WORD PTR [SI]', 'FF 0C'],
  ['NEG AL', 'F6 D8'],
  ['MUL BL', 'F6 E3'],
  ['MUL BX', 'F7 E3'],
  ['IMUL BL', 'F6 EB'],
  ['DIV BL', 'F6 F3'],
  ['IDIV BL', 'F6 FB'],
  ['MUL BYTE PTR [SI]', 'F6 24'],
  ['LEA BX, [SI+08]', '8D 5C 08'],
  ['LES DI, [0200H]', 'C4 3E 00 02'],
  ['LDS SI, [0200H]', 'C5 36 00 02'],
  ['XLAT', 'D7'],
  ['XLATB', 'D7'],
  ['IN AL, DX', 'EC'],
  ['IN AX, DX', 'ED'],
  ['IN AL, 60H', 'E4 60'],
  ['IN AX, 60H', 'E5 60'],
  ['OUT 61H, AL', 'E6 61'],
  ['OUT DX, AX', 'EF'],
  ['OUT DX, AL', 'EE'],
  ['LAHF', '9F'], ['SAHF', '9E'], ['PUSHF', '9C'], ['POPF', '9D'], ['NOP', '90'], ['HLT', 'F4'],
  ['PUSH AX', '50'], ['PUSH BX', '53'], ['PUSH DS', '1E'], ['PUSH ES', '06'], ['PUSH CS', '0E'], ['PUSH SS', '16'],
  ['POP DX', '5A'], ['POP DS', '1F'], ['POP ES', '07'], ['POP SS', '17'],
  ['PUSH [BX]', 'FF 37'], ['POP [BX]', '8F 07'], ['PUSH WORD PTR [0200H]', 'FF 36 00 02'],
  ['XCHG AX, [0002H]', '87 06 02 00'],
  ['XCHG CX, [037AH]', '87 0E 7A 03'],
  ['XCHG AX, [BX]', '87 07'],
  ['XCHG CX, [BP+200H]', '87 8E 00 02'],
  ['XCHG CX, DS:[BP+200H]', '3E 87 8E 00 02'],
  ['XCHG AX, BX', '93'],
  ['XCHG BX, AX', '93'],
  ['XCHG BL, CL', '86 CB'],
  ["MOV AL, 'A'", 'B0 41'],
  ['MOV AL, 1010B', 'B0 0A'],
  ['MOV AL, -1', 'B0 FF'],
];

describe('Encoder: Intel opcode map', () => {
  for (const [src, bytes] of TABLE) it(`${src} → ${bytes}`, () => expect(enc(src)).toBe(bytes));
});

describe('Decoder round-trip', () => {
  for (const [src] of TABLE) {
    it(`decode(encode("${src}")) re-encodes identically`, () => {
      const r = assemble(src);
      const ins = decode((i) => r.bytes[i] ?? 0);
      expect(ins.length).toBe(r.bytes.length);
      const text = formatInstr(ins);
      const again = assemble(text);
      expect(again.diagnostics.filter((d) => d.severity === 'error'), text).toEqual([]);
      expect(hex(again.bytes)).toBe(hex(r.bytes));
    });
  }
  it('formats instructions readably', () => {
    const f = (s: string) => { const r = assemble(s); return formatInstr(decode((i) => r.bytes[i] ?? 0)); };
    expect(f('MOV AL,[BX+SI+4]')).toBe('MOV AL, [BX+SI+04H]');
    expect(f('mov byte ptr [bx],5')).toBe('MOV BYTE PTR [BX], 05H');
    expect(f('add ax, 0ffffh')).toBe('ADD AX, 0FFFFH');
    expect(f('XCHG CX, DS:[BP+200H]')).toBe('XCHG CX, DS:[BP+0200H]');
    expect(f('in al, dx')).toBe('IN AL, DX');
  });
});

describe('Assembler: program layout', () => {
  it('places code at IP and maps lines', () => {
    const r = assemble('; @setup IP=0200H\nMOV AX,1\n\n; comment\nADD AX,2');
    expect(r.origin).toBe(0x200);
    expect(r.lines.map((l) => [l.line, l.offset])).toEqual([[1, 0x200], [4, 0x203]]);
  });
  it('is case-insensitive and tolerates spacing', () => {
    expect(enc('mov   ax ,  bx')).toBe('89 D8');
    expect(enc('Mov Al,[ bx + si + 4 ]')).toBe('8A 40 04');
  });
  it('records labels (ready for future jumps)', () => {
    const r = assemble('start: MOV AX,1\nnext:\nINC AX');
    expect(r.labels).toEqual({ START: 0x100, NEXT: 0x103 });
  });
});
