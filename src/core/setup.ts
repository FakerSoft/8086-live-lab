// "; @setup" lines: initial machine state written next to the program.
//   ; @setup AL=25H CF=1 DS=0100H [01002]=EF,80 [DS:0203]=7A PORT[0300]=5A
// Values are hexadecimal (like DEBUG); the H suffix is optional.
// [xxxxx] = physical address · [SEG:OFF] = logical address (SEG = register name or hex).
import type { Diagnostic, FlagName } from './types';
import { ALL_FLAGS } from './types';
import { REG16_NAMES, REG8_NAMES, SREG_NAMES } from './assembler/lexer';

export interface SetupSpec {
  regs: Record<string, number>;
  flags: Partial<Record<FlagName, 0 | 1>>;
  mem: { seg?: string | number; off: number; phys?: number; bytes: number[] }[];
  ports: { port: number; bytes: number[] }[];
}

export const emptySetup = (): SetupSpec => ({ regs: {}, flags: {}, mem: [], ports: [] });

const SETUP_RE = /^\s*;\s*@setup\b(.*)$/i;
export const isSetupLine = (l: string) => SETUP_RE.test(l);

function hexVal(s: string): number | undefined {
  const t = s.trim().toUpperCase().replace(/H$/, '');
  if (!/^[0-9A-F]+$/.test(t)) return undefined;
  return parseInt(t, 16);
}

export function parseSetupLine(src: string, line: number, spec: SetupSpec, diags: Diagnostic[]): void {
  const m = SETUP_RE.exec(src);
  if (!m) return;
  const body = m[1];
  const offset = src.length - body.length;
  const re = /\S+/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(body))) {
    const item = t[0];
    const col = offset + t.index;
    const err = (msg: string) =>
      diags.push({ line, col, endCol: col + item.length, severity: 'error', code: 'E_SETUP', message: msg });
    const eq = item.indexOf('=');
    if (eq < 0) { err(`في سطر الإعداد: «${item}» يجب أن يكون بالشكل الاسم=القيمة، مثل AX=1234H`); continue; }
    const key = item.slice(0, eq).toUpperCase();
    const vals = item.slice(eq + 1).split(',').map(hexVal);
    if (vals.some((v) => v === undefined)) { err(`القيمة في «${item}» ليست رقمًا ست عشريًا صحيحًا.`); continue; }
    const nums = vals as number[];

    if (REG16_NAMES.includes(key) || SREG_NAMES.includes(key) || key === 'IP' || key === 'FLAGS') {
      if (nums[0] > 0xffff) { err(`${key} مسجّل 16 بت: القيمة أكبر من FFFFH.`); continue; }
      spec.regs[key] = nums[0];
    } else if (REG8_NAMES.includes(key)) {
      if (nums[0] > 0xff) { err(`${key} مسجّل 8 بت: القيمة أكبر من FFH.`); continue; }
      spec.regs[key] = nums[0];
    } else if ((ALL_FLAGS as string[]).includes(key)) {
      if (nums[0] > 1) { err(`قيمة الفلاك ${key} يجب أن تكون 0 أو 1.`); continue; }
      spec.flags[key as FlagName] = nums[0] as 0 | 1;
    } else if (/^PORT\[[0-9A-F]+H?\]$/.test(key)) {
      const p = hexVal(key.slice(5, -1))!;
      if (p > 0xffff || nums.some((v) => v > 0xff)) { err('رقم المنفذ حتى FFFFH، وكل قيمة بايت (حتى FFH).'); continue; }
      spec.ports.push({ port: p, bytes: nums });
    } else if (/^\[[^\]]+\]$/.test(key)) {
      if (nums.some((v) => v > 0xff)) { err('قيم الذاكرة تُكتب بايتًا بايتًا (كل قيمة حتى FFH)، مفصولة بفواصل: [0200]=34,12'); continue; }
      const inner = key.slice(1, -1);
      const parts = inner.split(':');
      if (parts.length === 1) {
        const p = hexVal(parts[0]);
        if (p === undefined || p > 0xfffff) { err('العنوان الفيزيائي يجب أن يكون بين 00000H و FFFFFH.'); continue; }
        spec.mem.push({ phys: p, off: 0, bytes: nums });
      } else if (parts.length === 2) {
        const off = hexVal(parts[1]);
        const segName = SREG_NAMES.includes(parts[0]) ? parts[0] : undefined;
        const segVal = segName ? undefined : hexVal(parts[0]);
        if (off === undefined || off > 0xffff || (!segName && (segVal === undefined || segVal > 0xffff))) {
          err('صيغة العنوان المنطقي: [DS:0200] أو [2000:0200]'); continue;
        }
        spec.mem.push({ seg: segName ?? segVal, off, bytes: nums });
      } else err('صيغة العنوان غير صحيحة.');
    } else err(`«${key}» غير معروف في سطر الإعداد.`);
  }
}
