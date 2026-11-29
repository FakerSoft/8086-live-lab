// Tokenizer for one line of 8086 assembly (MASM-like syntax).
import type { Diagnostic } from '../types';
import { MSG } from './messages';

export type TokKind = 'ident' | 'number' | 'comma' | 'lbrack' | 'rbrack' | 'plus' | 'minus' | 'colon' | 'star';

export interface Token {
  kind: TokKind;
  text: string;
  col: number;
  end: number;
  value?: number; // for numbers
}

export const REG8_NAMES = ['AL', 'CL', 'DL', 'BL', 'AH', 'CH', 'DH', 'BH'];
export const REG16_NAMES = ['AX', 'CX', 'DX', 'BX', 'SP', 'BP', 'SI', 'DI'];
export const SREG_NAMES = ['ES', 'CS', 'SS', 'DS'];
export const isRegisterName = (s: string) => {
  const u = s.toUpperCase();
  return REG8_NAMES.includes(u) || REG16_NAMES.includes(u) || SREG_NAMES.includes(u);
};

/**
 * Parse a numeric literal. Rules follow MASM:
 *   123 / 123D → decimal · 0FFH → hex · 1010B → binary · 'A' → char.
 * Returns undefined when the text isn't a number at all.
 */
export function parseNumber(raw: string): { value?: number; error?: string; hint?: string; warn?: string } | undefined {
  const t = raw.toUpperCase();
  if (/^'.'$/.test(raw)) return { value: raw.charCodeAt(1) };
  if (/^0X[0-9A-F]+$/.test(t)) return { value: parseInt(t.slice(2), 16) };
  if (/^[0-9][0-9A-F]*H$/.test(t)) return { value: parseInt(t.slice(0, -1), 16) };
  if (/^[01]+B$/.test(t)) return { value: parseInt(t.slice(0, -1), 2) };
  if (/^[0-9]+D?$/.test(t)) return { value: parseInt(t.replace(/D$/, ''), 10) };
  if (/^[0-9][0-9A-F]*$/.test(t)) {
    return { error: MSG.hexNeedsH(raw), hint: MSG.hexNeedsHHint(raw) };
  }
  if (/^[A-F][0-9A-F]*H$/.test(t) && !isRegisterName(t)) {
    return { value: parseInt(t.slice(0, -1), 16), warn: MSG.hexLeadingZero(raw) };
  }
  return undefined;
}

export function tokenize(src: string, line: number, diags: Diagnostic[]): Token[] {
  const toks: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === ';') break;
    const single: Record<string, TokKind> = { ',': 'comma', '[': 'lbrack', ']': 'rbrack', '+': 'plus', '-': 'minus', ':': 'colon', '*': 'star' };
    if (single[c]) { toks.push({ kind: single[c], text: c, col: i, end: i + 1 }); i++; continue; }
    if (c === "'" && src[i + 2] === "'") {
      toks.push({ kind: 'number', text: src.slice(i, i + 3), col: i, end: i + 3, value: src.charCodeAt(i + 1) });
      i += 3; continue;
    }
    if (/[A-Za-z0-9_.@?$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_.@?$]/.test(src[j])) j++;
      let text = src.slice(i, j);
      let end = j;
      // Lecture-style "037A H": a number followed by a separate H.
      if (/^[0-9][0-9A-Fa-f]*$/.test(text)) {
        const m = /^\s+[Hh](?![A-Za-z0-9_])/.exec(src.slice(j));
        if (m) {
          diags.push({ line, col: i, endCol: j + m[0].length, severity: 'warning', code: 'W_SPACE_H', message: MSG.spaceBeforeH(text) });
          text = text + 'H';
          end = j + m[0].length;
        }
      }
      const num = /^[0-9']/.test(text) || /^[A-Fa-f][0-9A-Fa-f]*[Hh]$/.test(text) || /^0[xX]/.test(text) ? parseNumber(text) : undefined;
      if (num) {
        if (num.error) {
          diags.push({ line, col: i, endCol: end, severity: 'error', code: 'E_NUMBER', message: num.error, hint: num.hint });
          toks.push({ kind: 'number', text, col: i, end, value: 0 });
        } else {
          if (num.warn) diags.push({ line, col: i, endCol: end, severity: 'warning', code: 'W_HEX_ZERO', message: num.warn });
          toks.push({ kind: 'number', text, col: i, end, value: num.value });
        }
      } else if (/^[0-9]/.test(text)) {
        diags.push({ line, col: i, endCol: end, severity: 'error', code: 'E_NUMBER', message: MSG.badNumber(text) });
        toks.push({ kind: 'number', text, col: i, end, value: 0 });
      } else {
        toks.push({ kind: 'ident', text, col: i, end });
      }
      i = end;
      continue;
    }
    diags.push({ line, col: i, endCol: i + 1, severity: 'error', code: 'E_CHAR', message: MSG.badChar(c) });
    i++;
  }
  return toks;
}
