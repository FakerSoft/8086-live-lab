// ─────────────────────────────────────────────────────────────
// 8086 minimum-mode bus cycles, derived from the simulator trace.
// Follows the Intel 8086 data sheet (read / write cycle timing, minimum mode):
//   T1  address on AD0–AD15 + A16–A19, BHE, ALE pulse, M/IO and DT/R valid
//   T2  AD floats (read) or carries data (write); A16–A19 become status S3–S6;
//       RD or WR goes low; DEN goes low
//   T3  data valid on AD0–AD15 (read: sampled at the end of T3)
//   T4  RD/WR and DEN return high; cycle ends
// Simplifications (shown in the UI with «تبسيط»):
//   • prefetch is shown as separate fetch cycles just before the instruction
//     (on a real chip the BIU fetches whenever 2 bytes of the 6-byte queue are free,
//     overlapping the execution of earlier instructions);
//   • internal EU clocks are drawn as a few idle Ti states, not the exact count;
//   • no wait states (READY always high); edge positions inside a T state are approximate.
// ─────────────────────────────────────────────────────────────
import type { StepRecord, SRegName } from './types';
import { F } from './types';

export type CycleKind = 'fetch' | 'memRead' | 'memWrite' | 'ioRead' | 'ioWrite' | 'idle';

export interface BusCycle {
  kind: CycleKind;
  /** first T state (index on the timeline) */
  start: number;
  /** number of T states (4 for bus cycles) */
  len: number;
  /** 20-bit physical address, or port number for I/O */
  addr: number;
  /** BHE̅ level in T1 (0 = high byte lane enabled) */
  bhe: 0 | 1;
  /** bytes on the bus: lo = AD0–AD7, hi = AD8–AD15 */
  lo?: number;
  hi?: number;
  /** segment reported by status S4/S3 */
  seg: SRegName | 'none';
  /** S5 = IF */
  s5: 0 | 1;
  /** byte addresses transferred, low first */
  bytes: { addr: number; value: number }[];
  /** idle reason: what the EU does meanwhile */
  idle?: 'ea' | 'exec' | 'alu';
}

export interface BusTimeline { cycles: BusCycle[]; totalT: number }

/** S4 S3 encoding: 00 ES · 01 SS · 10 CS or none · 11 DS */
export function s4s3(seg: BusCycle['seg']): number {
  return seg === 'ES' ? 0 : seg === 'SS' ? 1 : seg === 'DS' ? 3 : 2;
}

/** Split a transfer into bus cycles by the 8086 alignment rule. */
function splitTransfer(bytes: { addr: number; value: number }[]) {
  const out: { addr: number; bhe: 0 | 1; lo?: number; hi?: number; bytes: { addr: number; value: number }[] }[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const next = bytes[i + 1];
    if ((b.addr & 1) === 0 && next && next.addr === ((b.addr + 1) & 0xfffff)) {
      out.push({ addr: b.addr, bhe: 0, lo: b.value, hi: next.value, bytes: [b, next] });
      i += 2;
    } else if ((b.addr & 1) === 0) {
      out.push({ addr: b.addr, bhe: 1, lo: b.value, bytes: [b] });
      i += 1;
    } else {
      out.push({ addr: b.addr, bhe: 0, hi: b.value, bytes: [b] });
      i += 1;
    }
  }
  return out;
}

/** Bus timelines for every record of a trace (prefetch is a continuous stream across records). */
export function busTimelines(trace: StepRecord[], readCode: (phys: number) => number): BusTimeline[] {
  const res: BusTimeline[] = [];
  let fetchedTo = -1;
  for (const r of trace) {
    const cycles: BusCycle[] = [];
    let t = 0;
    const s5 = ((r.before.flags >> F.IF) & 1) as 0 | 1;
    const push = (c: Omit<BusCycle, 'start' | 's5'>) => { cycles.push({ ...c, start: t, s5 }); t += c.len; };

    // ── prefetch: whole words from even addresses, each byte fetched once ──
    const begin = r.fetch.phys;
    const end = begin + r.instr.length;
    if (fetchedTo < begin || fetchedTo > end + 6) fetchedTo = begin; // first record or a jump: queue flushed
    while (fetchedTo < end) {
      const a = fetchedTo;
      const bytes = (a & 1)
        ? [{ addr: a, value: readCode(a) }]
        : [{ addr: a, value: readCode(a) }, { addr: a + 1, value: readCode(a + 1) }];
      const [c] = splitTransfer(bytes);
      push({ kind: 'fetch', len: 4, addr: a, bhe: c.bhe, lo: c.lo, hi: c.hi, seg: 'CS', bytes });
      fetchedTo += bytes.length;
    }

    // ── execution ──
    const idle = (n: number, why: BusCycle['idle']) => push({ kind: 'idle', len: n, addr: 0, bhe: 1, seg: 'none', bytes: [], idle: why });
    if (r.ea) idle(2, 'ea');
    if (!r.bus.length) idle(2, 'exec');
    let aluDone = !r.alu;
    for (const op of r.bus) {
      if (!aluDone && (op.kind === 'memWrite' || op.kind === 'ioWrite')) { idle(1, 'alu'); aluDone = true; }
      const io = op.kind === 'ioRead' || op.kind === 'ioWrite';
      for (const p of splitTransfer(op.bytes)) {
        push({ kind: op.kind, len: 4, addr: io ? p.addr & 0xffff : p.addr, bhe: p.bhe, lo: p.lo, hi: p.hi, seg: io ? 'none' : (op.segName ?? 'DS'), bytes: p.bytes });
      }
    }
    if (!aluDone) idle(1, 'alu');
    res.push({ cycles, totalT: t });
  }
  return res;
}

// ── waveforms ───────────────────────────────────────────────
export type SigId = 'CLK' | 'ALE' | 'AD' | 'AH' | 'BHE' | 'MIO' | 'RD' | 'WR' | 'DTR' | 'DEN';
/** A level (0/1), high impedance ('Z'), don't-care ('X'), or a bus value (text). */
export type Level = 0 | 1 | 'Z' | 'X' | { text: string; tone?: 'addr' | 'data' | 'code' | 'status' };
export interface Seg { t0: number; t1: number; v: Level }

export const SIGNALS: { id: SigId; name: string; pin: string; bus?: boolean }[] = [
  { id: 'CLK', name: 'CLK', pin: '19' },
  { id: 'ALE', name: 'ALE', pin: '25' },
  { id: 'AD', name: 'AD15–AD0', pin: '39, 2–16', bus: true },
  { id: 'AH', name: 'A19–A16 / S6–S3', pin: '35–38', bus: true },
  { id: 'BHE', name: 'BHE̅ / S7', pin: '34' },
  { id: 'MIO', name: 'M/IO̅', pin: '28' },
  { id: 'RD', name: 'RD̅', pin: '32' },
  { id: 'WR', name: 'WR̅', pin: '29' },
  { id: 'DTR', name: 'DT/R̅', pin: '27' },
  { id: 'DEN', name: 'DEN̅', pin: '26' },
];

const hx = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');
export const busText = (c: BusCycle) => (c.hi === undefined ? '--' : hx(c.hi, 2)) + (c.lo === undefined ? '--' : hx(c.lo, 2));

const isRead = (k: CycleKind) => k === 'fetch' || k === 'memRead' || k === 'ioRead';
const isBus = (k: CycleKind) => k !== 'idle';

/** Edge positions inside a T state (fractions), approximating the data-sheet timing. */
export const EDGE = { aleUp: 0.12, aleDown: 0.8, strobe: 0.2, denRead: 0.5, denWrite: 0.1, dataRead: 0.4, release: 0.05, ctl: 0.5 };

/** Waveform segments for one signal over a whole timeline. Time unit = one T state; a T state starts at a CLK falling edge. */
export function waveform(tl: BusTimeline, id: SigId, prevDTR: 0 | 1 = 1): Seg[] {
  const out: Seg[] = [];
  const add = (t0: number, t1: number, v: Level) => {
    if (t1 <= t0) return;
    const last = out[out.length - 1];
    if (last && sameLevel(last.v, v) && Math.abs(last.t1 - t0) < 1e-9) last.t1 = t1;
    else out.push({ t0, t1, v });
  };
  if (id === 'CLK') {
    // 8284A clock: 33% duty cycle — low for 2/3 of the period, high for 1/3
    for (let k = 0; k < tl.totalT; k++) { add(k, k + 2 / 3, 0); add(k + 2 / 3, k + 1, 1); }
    return out;
  }
  // M/IO and DT/R: valid from the middle of the previous T4 (or idle state) through the cycle
  if (id === 'MIO' || id === 'DTR') {
    const lv = (c: BusCycle): 0 | 1 => id === 'MIO' ? (c.kind === 'ioRead' || c.kind === 'ioWrite' ? 0 : 1) : (isRead(c.kind) ? 0 : 1);
    const bus = tl.cycles.filter((c) => isBus(c.kind));
    let cur: 0 | 1 = id === 'DTR' ? prevDTR : (bus[0] ? lv(bus[0]) : 1);
    let t = 0;
    for (const c of bus) {
      const at = Math.max(t, c.start - (c.start > 0 ? 1 - EDGE.ctl : 0));
      add(t, at, cur);
      cur = lv(c);
      t = at;
    }
    add(t, tl.totalT, cur);
    return out;
  }
  for (const c of tl.cycles) {
    const s = c.start, e = c.start + c.len;
    if (!isBus(c.kind)) {
      add(s, e, id === 'AD' || id === 'AH' || id === 'BHE' ? 'Z' : id === 'ALE' ? 0 : 1);
      continue;
    }
    const read = isRead(c.kind);
    const io = c.kind === 'ioRead' || c.kind === 'ioWrite';
    switch (id) {
      case 'ALE': add(s, s + EDGE.aleUp, 0); add(s + EDGE.aleUp, s + EDGE.aleDown, 1); add(s + EDGE.aleDown, e, 0); break;
      case 'AD': {
        add(s, s + EDGE.release, 'Z');
        add(s + EDGE.release, s + 1, { text: hx(c.addr & 0xffff, 4), tone: 'addr' });
        if (read) {
          add(s + 1, s + 2 + EDGE.dataRead, 'Z');
          add(s + 2 + EDGE.dataRead, s + 3 + EDGE.strobe, { text: busText(c), tone: c.kind === 'fetch' ? 'code' : 'data' });
          add(s + 3 + EDGE.strobe, e, 'Z');
        } else {
          add(s + 1, s + 1 + EDGE.release, 'Z');
          add(s + 1 + EDGE.release, e - EDGE.release, { text: busText(c), tone: 'data' });
          add(e - EDGE.release, e, 'Z');
        }
        break;
      }
      case 'AH':
        add(s, s + EDGE.release, 'Z');
        add(s + EDGE.release, s + 1, { text: io ? '0' : hx(c.addr >> 16, 1), tone: 'addr' });
        add(s + 1, e - EDGE.release, { text: `S·${c.seg === 'none' ? (io ? 'I/O' : 'CS') : c.seg}`, tone: 'status' });
        add(e - EDGE.release, e, 'Z');
        break;
      case 'BHE':
        add(s, s + EDGE.release, 'Z');
        add(s + EDGE.release, s + 1, c.bhe);
        add(s + 1, e - EDGE.release, 'X');
        add(e - EDGE.release, e, 'Z');
        break;
      case 'RD':
        if (read) { add(s, s + 1 + EDGE.strobe, 1); add(s + 1 + EDGE.strobe, s + 3, 0); add(s + 3, e, 1); }
        else add(s, e, 1);
        break;
      case 'WR':
        if (!read) { add(s, s + 1 + EDGE.strobe, 1); add(s + 1 + EDGE.strobe, s + 3, 0); add(s + 3, e, 1); }
        else add(s, e, 1);
        break;
      case 'DEN': {
        const on = s + 1 + (read ? EDGE.denRead : EDGE.denWrite);
        add(s, on, 1); add(on, s + 3 + EDGE.ctl, 0); add(s + 3 + EDGE.ctl, e, 1);
        break;
      }
    }
  }
  return out;
}

function sameLevel(a: Level, b: Level) {
  if (typeof a === 'object' && typeof b === 'object') return a.text === b.text && a.tone === b.tone;
  return a === b;
}

export function levelAt(segs: Seg[], t: number): Level | undefined {
  for (const s of segs) if (t >= s.t0 && t < s.t1) return s.v;
  return segs.length && t >= segs[segs.length - 1].t1 - 1e-9 ? segs[segs.length - 1].v : undefined;
}

/** Which cycle and T state (1..4, or 0 for Ti) is at time t. */
export function cycleAt(tl: BusTimeline, t: number): { cycle: BusCycle; tState: number } | undefined {
  const c = tl.cycles.find((x) => t >= x.start && t < x.start + x.len) ?? tl.cycles[tl.cycles.length - 1];
  if (!c) return undefined;
  return { cycle: c, tState: c.kind === 'idle' ? 0 : Math.min(4, Math.floor(t - c.start) + 1) };
}

// ── Arabic text ─────────────────────────────────────────────
export const CYCLE_LABEL: Record<CycleKind, string> = {
  fetch: 'جلب مسبق',
  memRead: 'قراءة ذاكرة',
  memWrite: 'كتابة ذاكرة',
  ioRead: 'قراءة منفذ I/O',
  ioWrite: 'كتابة منفذ I/O',
  idle: 'داخلي (Ti)',
};

export function laneText(c: BusCycle): string {
  if (c.lo !== undefined && c.hi !== undefined) return 'كلمة كاملة في دورة واحدة (العنوان زوجي): BHE̅=0 و A0=0';
  if (c.lo !== undefined) return 'بايت على النصف المنخفض AD0–AD7 (العنوان زوجي): A0=0 و BHE̅=1';
  return 'بايت على النصف العالي AD8–AD15 (العنوان فردي): A0=1 و BHE̅=0';
}

export function addrText(c: BusCycle): string {
  return c.kind === 'ioRead' || c.kind === 'ioWrite' ? `${hx(c.addr, 4)}H` : `${hx(c.addr, 5)}H`;
}

/** Arabic explanation of what happens in a T state. */
export function explainT(c: BusCycle, tState: number): string {
  if (c.kind === 'idle') {
    return c.idle === 'ea' ? 'Ti: لا توجد دورة ناقل. وحدة التنفيذ (EU) تحسب العنوان الفعّال EA داخليًا، والخطوط عائمة.'
      : c.idle === 'alu' ? 'Ti: لا توجد دورة ناقل. الـ ALU ينفّذ العملية داخل المعالج.'
      : 'Ti: لا توجد دورة ناقل بيانات: التعليمة تُنفَّذ داخل المعالج فقط (بين المسجّلات)، فلا حاجة للذاكرة.';
  }
  const io = c.kind === 'ioRead' || c.kind === 'ioWrite';
  const read = isRead(c.kind);
  const where = io ? `رقم المنفذ ${addrText(c)}` : `العنوان ${addrText(c)}`;
  const data = busText(c).replace(/-/g, '');
  switch (tState) {
    case 1:
      return `T1: المعالج يضع ${where} على AD0–AD15${io ? '، و A16–A19 = 0' : ' و A16–A19'}. ALE ينبض ليحفظ المزلاج 8282 العنوان. M/IO̅ = ${io ? '0 (منفذ)' : '1 (ذاكرة)'}، و DT/R̅ = ${read ? '0 (استقبال)' : '1 (إرسال)'}.`;
    case 2:
      return read
        ? `T2: خطوط AD تتحرر (عائمة) لتستعد لاستقبال البيانات، و A16–A19 تحمل الحالة S3–S6 (المقطع ${c.seg === 'none' ? '—' : c.seg}). RD̅ ينخفض ليطلب القراءة، ثم DEN̅ ينخفض ليفتح مخازن البيانات 8286.`
        : `T2: المعالج يضع البيانات ${data}H على خطوط AD مباشرة، و WR̅ ينخفض ليطلب الكتابة، و DEN̅ منخفض لتمر البيانات عبر المخازن 8286.`;
    case 3:
      return read
        ? `T3: ${c.kind === 'fetch' ? 'الذاكرة تضع بايتات التعليمة' : io ? 'المنفذ يضع البيانات' : 'الذاكرة تضع البيانات'} ${data}H على خطوط AD، والمعالج يلتقطها في نهاية T3.${c.kind === 'fetch' ? ' البايتات تدخل طابور التعليمات (6 بايتات).' : ''}`
        : `T3: البيانات ${data}H ثابتة على الخطوط، و${io ? 'المنفذ' : 'الذاكرة'} ${io ? 'يحفظها' : 'تحفظها'}.`;
    default:
      return `T4: ${read ? 'RD̅' : 'WR̅'} يرتفع، ثم DEN̅، وتنتهي الدورة. الخطوط تعود عائمة استعدادًا للدورة التالية.`;
  }
}
