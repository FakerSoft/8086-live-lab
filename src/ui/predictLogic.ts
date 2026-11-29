// Pure logic for «توقّع أولًا» (testable).
import type { FlagValue, StepRecord } from '../core/types';
import { explainStep, h2, h4, h5 } from '../core/explain';

export type Q =
  | { kind: 'val'; id: string; label: string; size: 8 | 16; answer: number; why: string }
  | { kind: 'flag'; id: string; label: string; answer: FlagValue; why: string }
  | { kind: 'err'; id: string; label: string; answer: 'yes'; why: string };

export function parseHex(s: string): number | null {
  const t = s.trim().toUpperCase().replace(/^0X/, '').replace(/H$/, '');
  if (!/^[0-9A-F]{1,4}$/.test(t)) return null;
  return parseInt(t, 16);
}

export function questionsFor(r: StepRecord): Q[] {
  const qs: Q[] = [];
  const st = explainStep(r);
  const aluLine = st.find((s) => s.kind === 'alu')?.text ?? st.find((s) => s.kind === 'write')?.text ?? '';
  if (r.error) {
    qs.push({ kind: 'err', id: 'err', label: 'هل تنفَّذ هذه التعليمة بنجاح؟', answer: 'yes', why: r.error.message });
    return qs;
  }
  for (const w of r.regWrites.filter((x) => x.name !== 'FLAGS').slice(0, 3)) {
    const size = w.size === 8 ? 8 : 16;
    qs.push({ kind: 'val', id: 'r' + w.name, label: `${w.name} = ؟`, size, answer: w.after, why: aluLine || `${w.name} يصبح ${size === 8 ? h2(w.after) : h4(w.after)}.` });
  }
  for (const d of r.memDiff.slice(0, 2)) {
    qs.push({ kind: 'val', id: 'm' + d.addr, label: `البايت [${h5(d.addr)}] = ؟`, size: 8, answer: d.after,
      why: r.memDiff.length === 2 ? 'Little Endian: البايت الأدنى يُكتب في العنوان الأصغر، والأعلى في العنوان التالي.' : `يُكتب ${h2(d.after)} في ${h5(d.addr)}.` });
  }
  for (const c of r.flagChanges.filter((x) => ['CF', 'ZF', 'SF', 'OF', 'AF', 'PF'].includes(x.flag))) {
    qs.push({ kind: 'flag', id: 'f' + c.flag, label: c.flag, answer: c.after, why: c.reason });
  }
  return qs;
}

