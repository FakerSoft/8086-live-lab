import { expect } from 'vitest';
import { Machine } from '../src/core/machine';
import type { Check } from '../src/lessons/examples';
import type { StepRecord } from '../src/core/types';

export function runChecks(code: string, checks: Check[] = [], label = '') {
  const m = new Machine();
  const res = m.load(code);
  expect(res.diagnostics.filter((d) => d.severity === 'error'), `${label}: assembler errors`).toEqual([]);
  const sorted = [...checks].sort((a, b) => (a.step ?? 1e9) - (b.step ?? 1e9));
  for (const c of sorted) {
    let rec: StepRecord | undefined;
    if (c.step !== undefined) {
      m.seek(c.step);
      expect(m.cursor, `${label}: reached step ${c.step}`).toBe(c.step);
      rec = m.trace[c.step - 1];
    } else {
      m.run();
      rec = m.trace[m.cursor - 1];
    }
    const at = `${label} @${c.step ?? 'end'}`;
    for (const [r, v] of Object.entries(c.regs ?? {})) expect(m.getReg(r), `${at} ${r}`).toBe(v);
    for (const [f, v] of Object.entries(c.flags ?? {})) expect(m.flag(f as never), `${at} ${f}`).toBe(v);
    for (const [a, v] of Object.entries(c.mem ?? {})) expect(m.mem.read8(Number(a)), `${at} [${Number(a).toString(16)}]`).toBe(v);
    for (const [p, v] of Object.entries(c.ports ?? {})) expect(m.io.read8(Number(p)), `${at} port ${p}`).toBe(v);
    if (c.eaPhys !== undefined) expect(rec?.ea?.phys, `${at} eaPhys`).toBe(c.eaPhys);
    if (c.eaOffset !== undefined) expect(rec?.ea?.ea, `${at} eaOffset`).toBe(c.eaOffset);
    if (c.fetchPhys !== undefined) expect(rec?.fetch.phys, `${at} fetchPhys`).toBe(c.fetchPhys);
    if (c.noMemRead) expect(rec?.bus.filter((b) => b.kind === 'memRead'), `${at} no memory read`).toEqual([]);
    if (c.runtimeError) expect(rec?.error?.code, `${at} runtime error`).toBe(c.runtimeError);
  }
  return m;
}
