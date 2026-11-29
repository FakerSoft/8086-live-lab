// Parser: tokens of one line → label / mnemonic / operands.
import type { Diagnostic } from '../types';
import { REG16_NAMES, REG8_NAMES, SREG_NAMES, type Token } from './lexer';
import { MSG } from './messages';

export type AsmOperand =
  | { t: 'reg'; name: string; size: 8 | 16; idx: number; col: number; end: number }
  | { t: 'sreg'; name: string; idx: number; col: number; end: number }
  | { t: 'imm'; value: number; col: number; end: number; text: string }
  | {
      t: 'mem';
      size?: 8 | 16 | 32;
      seg?: number;
      regs: string[];
      disp: number;
      hasDisp: boolean;
      col: number;
      end: number;
    }
  | { t: 'label'; name: string; col: number; end: number }
  | { t: 'bad'; col: number; end: number };

export interface ParsedLine {
  line: number;
  label?: { name: string; col: number };
  mnemonic?: { name: string; col: number; end: number };
  operands: AsmOperand[];
}

class LineError extends Error {
  constructor(public col: number, public end: number, msg: string, public hint?: string) {
    super(msg);
  }
}

const SPECIAL_REGS = ['IP', 'FLAGS', 'FL', 'EAX', 'EBX', 'ECX', 'EDX', 'ESI', 'EDI', 'EBP', 'ESP'];

function parseOperand(toks: Token[]): AsmOperand {
  if (toks.length === 0) throw new LineError(0, 0, MSG.emptyOperand);
  const col = toks[0].col;
  const end = toks[toks.length - 1].end;
  let i = 0;
  let size: 8 | 16 | 32 | undefined;
  const up = (k: number) => toks[k]?.text.toUpperCase();

  // size specifier: BYTE PTR / WORD PTR / DWORD PTR
  if (toks[i].kind === 'ident' && ['BYTE', 'WORD', 'DWORD'].includes(up(i)!)) {
    size = up(i) === 'BYTE' ? 8 : up(i) === 'WORD' ? 16 : 32;
    i++;
    if (up(i) === 'PTR') i++;
    if (i >= toks.length) throw new LineError(col, end, MSG.sizeWithoutOperand);
  }
  const rest = toks.slice(i);
  const hasBracket = rest.some((t) => t.kind === 'lbrack');

  // segment override "ES:" before memory operand
  let seg: number | undefined;
  if (rest.length >= 2 && rest[0].kind === 'ident' && SREG_NAMES.includes(rest[0].text.toUpperCase()) && rest[1].kind === 'colon') {
    seg = SREG_NAMES.indexOf(rest[0].text.toUpperCase());
    rest.splice(0, 2);
    if (!rest.some((t) => t.kind === 'lbrack')) {
      // "DS:1234H" — direct address
      if (rest.length === 1 && (rest[0] as Token).kind === 'number') {
        return { t: 'mem', size, seg, regs: [], disp: rest[0].value! & 0xffff, hasDisp: true, col, end };
      }
      throw new LineError(col, end, MSG.badMemory);
    }
  }

  if (!hasBracket && seg === undefined) {
    if (size !== undefined) throw new LineError(col, end, MSG.ptrOnNonMemory);
    if (rest.length === 1 && rest[0].kind === 'ident') {
      const u = rest[0].text.toUpperCase();
      if (REG8_NAMES.includes(u)) return { t: 'reg', name: u, size: 8, idx: REG8_NAMES.indexOf(u), col, end };
      if (REG16_NAMES.includes(u)) return { t: 'reg', name: u, size: 16, idx: REG16_NAMES.indexOf(u), col, end };
      if (SREG_NAMES.includes(u)) return { t: 'sreg', name: u, idx: SREG_NAMES.indexOf(u), col, end };
      if (u === 'IP') throw new LineError(col, end, MSG.ipNotAccessible);
      if (u === 'FLAGS' || u === 'FL') throw new LineError(col, end, MSG.flagsNotAccessible);
      if (SPECIAL_REGS.includes(u)) throw new LineError(col, end, MSG.reg32(u));
      return { t: 'label', name: rest[0].text, col, end };
    }
    // constant expression: [+|-] num (+|- num)*
    const v = evalConst(rest);
    return { t: 'imm', value: v, col, end, text: rest.map((t) => t.text).join('') };
  }

  // memory: any mix of numbers and [ ... ] groups joined by + / -
  const regs: string[] = [];
  let disp = 0;
  let hasDisp = false;
  let depth = 0;
  let sign = 1;
  for (const t of rest) {
    switch (t.kind) {
      case 'lbrack': if (depth) throw new LineError(t.col, t.end, MSG.nestedBrackets); depth++; sign = 1; break;
      case 'rbrack': if (!depth) throw new LineError(t.col, t.end, MSG.unbalanced); depth--; sign = 1; break;
      case 'plus': sign = 1; break;
      case 'minus': sign = -1; break;
      case 'number': disp += sign * t.value!; hasDisp = true; sign = 1; break;
      case 'ident': {
        const u = t.text.toUpperCase();
        if (sign < 0) throw new LineError(t.col, t.end, MSG.negativeRegister(u));
        if (REG16_NAMES.includes(u) || REG8_NAMES.includes(u) || SREG_NAMES.includes(u) || SPECIAL_REGS.includes(u)) {
          if (depth === 0) throw new LineError(t.col, t.end, MSG.regOutsideBrackets(u));
          regs.push(u);
        } else throw new LineError(t.col, t.end, MSG.unknownInMemory(t.text));
        break;
      }
      case 'colon': throw new LineError(t.col, t.end, MSG.segInsideBrackets);
      default: throw new LineError(t.col, t.end, MSG.badMemory);
    }
  }
  if (depth) throw new LineError(col, end, MSG.unbalanced);
  return { t: 'mem', size, seg, regs, disp: disp & 0xffff, hasDisp, col, end };
}

function evalConst(toks: Token[]): number {
  let v = 0;
  let sign = 1;
  let expectNum = true;
  for (const t of toks) {
    if (t.kind === 'plus' && expectNum) continue;
    if (t.kind === 'minus' && expectNum) { sign = -sign; continue; }
    if (t.kind === 'number' && expectNum) { v += sign * t.value!; sign = 1; expectNum = false; continue; }
    if ((t.kind === 'plus' || t.kind === 'minus') && !expectNum) { sign = t.kind === 'minus' ? -1 : 1; expectNum = true; continue; }
    if (t.kind === 'ident') {
      const u = t.text.toUpperCase();
      if ([...REG16_NAMES, ...REG8_NAMES, ...SREG_NAMES].includes(u)) throw new LineError(t.col, t.end, MSG.regNeedsBrackets(u));
    }
    throw new LineError(t.col, t.end, MSG.badOperand(toks.map((x) => x.text).join(' ')));
  }
  if (expectNum) throw new LineError(toks[0].col, toks[toks.length - 1].end, MSG.badOperand(toks.map((x) => x.text).join(' ')));
  return v;
}

export function parseLine(toks: Token[], line: number, diags: Diagnostic[], isMnemonic: (s: string) => boolean): ParsedLine {
  const out: ParsedLine = { line, operands: [] };
  let i = 0;
  // label:
  if (toks.length >= 2 && toks[0].kind === 'ident' && toks[1].kind === 'colon' && !isMnemonic(toks[0].text)) {
    out.label = { name: toks[0].text, col: toks[0].col };
    i = 2;
  }
  if (i >= toks.length) return out;
  const m = toks[i];
  if (m.kind !== 'ident') {
    diags.push({ line, col: m.col, endCol: m.end, severity: 'error', code: 'E_SYNTAX', message: MSG.expectedMnemonic });
    return out;
  }
  out.mnemonic = { name: m.text.toUpperCase(), col: m.col, end: m.end };
  i++;
  // split by top-level commas
  const groups: Token[][] = [];
  let cur: Token[] = [];
  let depth = 0;
  for (; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'lbrack') depth++;
    if (t.kind === 'rbrack') depth--;
    if (t.kind === 'comma' && depth === 0) { groups.push(cur); cur = []; continue; }
    cur.push(t);
  }
  if (cur.length || groups.length) groups.push(cur);
  for (const g of groups) {
    try {
      out.operands.push(parseOperand(g));
    } catch (e) {
      if (e instanceof LineError) {
        const c = g.length ? g[0].col : m.end;
        const en = g.length ? g[g.length - 1].end : m.end + 1;
        diags.push({ line, col: e.col || c, endCol: e.end || en, severity: 'error', code: 'E_OPERAND', message: e.message, hint: e.hint });
        out.operands.push({ t: 'bad', col: c, end: en });
      } else throw e;
    }
  }
  return out;
}
