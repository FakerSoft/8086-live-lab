// Assembler: source text → machine code + line map + diagnostics + setup.
import type { Diagnostic } from '../types';
import { tokenize } from './lexer';
import { parseLine } from './parser';
import { encode, EncodeError, isMnemonic } from './encoder';
import { MSG } from './messages';
import { emptySetup, isSetupLine, parseSetupLine, type SetupSpec } from '../setup';

export interface AsmLine {
  line: number;       // 0-based source line
  offset: number;     // offset inside the code segment
  bytes: number[];
  source: string;
}

export interface AsmResult {
  ok: boolean;
  origin: number;
  lines: AsmLine[];
  bytes: number[];
  diagnostics: Diagnostic[];
  labels: Record<string, number>;
  setup: SetupSpec;
}

export const DEFAULT_ORIGIN = 0x0100;

export function assemble(source: string, originOverride?: number): AsmResult {
  const diagnostics: Diagnostic[] = [];
  const setup = emptySetup();
  const srcLines = source.replace(/\r\n?/g, '\n').split('\n');

  srcLines.forEach((l, i) => { if (isSetupLine(l)) parseSetupLine(l, i, setup, diagnostics); });
  const origin = originOverride ?? setup.regs.IP ?? DEFAULT_ORIGIN;

  const lines: AsmLine[] = [];
  const labels: Record<string, number> = {};
  let offset = origin;
  srcLines.forEach((text, i) => {
    if (isSetupLine(text)) return;
    const toks = tokenize(text, i, diagnostics);
    if (!toks.length) return;
    const p = parseLine(toks, i, diagnostics, isMnemonic);
    if (p.label) {
      const k = p.label.name.toUpperCase();
      if (k in labels) diagnostics.push({ line: i, col: p.label.col, endCol: p.label.col + k.length, severity: 'error', code: 'E_LABEL', message: MSG.dupLabel(p.label.name) });
      else labels[k] = offset;
    }
    if (!p.mnemonic) return;
    try {
      const bytes = encode(p.mnemonic.name, p.operands);
      if (!bytes.length) return; // operand already reported
      lines.push({ line: i, offset, bytes, source: text.replace(/;.*$/, '').trim() });
      offset += bytes.length;
      if (offset > 0x10000) diagnostics.push({ line: i, col: 0, endCol: text.length, severity: 'error', code: 'E_OVERFLOW', message: MSG.programOverflow });
    } catch (e) {
      if (!(e instanceof EncodeError)) throw e;
      const op = e.operand >= 0 ? p.operands[e.operand] : undefined;
      const col = op ? op.col : p.mnemonic.col;
      const end = op ? op.end : (p.operands.length ? p.operands[p.operands.length - 1].end : p.mnemonic.end);
      diagnostics.push({ line: i, col, endCol: end, severity: 'error', code: 'E_RULE', message: e.message, hint: e.hint });
    }
  });

  return {
    ok: !diagnostics.some((d) => d.severity === 'error'),
    origin,
    lines,
    bytes: lines.flatMap((l) => l.bytes),
    diagnostics,
    labels,
    setup,
  };
}
