// Arabic explanations generated from step traces. The core produces data;
// this module turns it into sentences (kept separate so it can be swapped / voiced).
import type { AluTrace, EAInfo, FlagName, FlagValue, StepRecord, BusOp } from './types';
import { popcount8 } from './alu';

export const h2 = (v: number) => (v & 0xff).toString(16).toUpperCase().padStart(2, '0') + 'H';
export const h4 = (v: number) => (v & 0xffff).toString(16).toUpperCase().padStart(4, '0') + 'H';
export const h5 = (v: number) => (v & 0xfffff).toString(16).toUpperCase().padStart(5, '0') + 'H';
export const hw = (v: number, w: number) => (w === 8 ? h2(v) : h4(v));

const FLAG_AR: Record<FlagName, string> = {
  CF: 'فلاك الحمل', PF: 'فلاك التماثل', AF: 'فلاك الحمل المساعد', ZF: 'فلاك الصفر', SF: 'فلاك الإشارة',
  TF: 'فلاك الخطوة', IF: 'فلاك المقاطعات', DF: 'فلاك الاتجاه', OF: 'فلاك الفيضان',
};
export const flagArabic = (f: FlagName) => FLAG_AR[f];

/** Reason for a status flag after an ALU operation. */
export function aluFlagReason(f: FlagName, v: FlagValue, t: AluTrace): string {
  const w = t.width;
  const top = w - 1;
  if (v === 'U') {
    return `غير معرّف بعد ${t.op}: المعالج لا يضمن قيمته، فلا يجوز أن يعتمد البرنامج عليه.`;
  }
  if (t.mode === 'mul') {
    const hiName = w === 8 ? 'AH' : 'DX';
    if (t.op === 'MUL') {
      return v
        ? `النصف الأعلى ${hiName} = ${hw(t.high!, w)} ليس صفرًا، فالناتج لا يتسع في ${w === 8 ? 'AL' : 'AX'} وحده.`
        : `النصف الأعلى ${hiName} = 0، فالناتج كله يتسع في ${w === 8 ? 'AL' : 'AX'}.`;
    }
    return v
      ? `الناتج بإشارة لا يتسع في ${w} بت، فـ ${hiName} ليس مجرد امتداد لإشارة النصف الأدنى.`
      : `الناتج بإشارة يتسع في ${w} بت، و ${hiName} مجرد امتداد للإشارة (Sign Extension).`;
  }
  const chain = t.chain!;
  const isSub = t.mode === 'sub';
  const word = isSub ? 'Borrow' : 'Carry';
  switch (f) {
    case 'CF':
      if (t.op === 'NEG') return v ? 'المعامل الأصلي ليس صفرًا، و NEG تضع CF = 1 في هذه الحالة.' : 'المعامل الأصلي صفر، فلا استعارة و CF = 0.';
      return v
        ? `خرج ${word} من البت ${top} (أعلى بت)${isSub ? ': المطروح منه أصغر من المطروح كقيمة بدون إشارة.' : ': الناتج بدون إشارة أكبر من ' + (w === 8 ? 'FFH' : 'FFFFH') + '.'}`
        : `لم يخرج ${word} من البت ${top}، فالناتج بدون إشارة صحيح ضمن ${w} بت.`;
    case 'AF':
      return v ? `خرج ${word} من البت 3 إلى البت 4 (بين النصفين الأدنى والأعلى للبايت).` : `لا يوجد ${word} بين البت 3 والبت 4.`;
    case 'OF': {
      const cin = chain[top].cin, cout = chain[top].cout;
      return v
        ? `الـ ${word} الداخل إلى البت ${top} (${cin}) يختلف عن الخارج منه (${cout}): الناتج بإشارة خرج عن المدى.`
        : `الـ ${word} الداخل إلى البت ${top} (${cin}) يساوي الخارج منه (${cout}): الناتج بإشارة صحيح.`;
    }
    case 'SF':
      return `البت ${top} (الأعلى) في الناتج = ${v}، فالناتج ${v ? 'سالب' : 'موجب أو صفر'} كعدد بإشارة.`;
    case 'ZF':
      return v ? 'كل بتات الناتج أصفار.' : 'يوجد بت واحد على الأقل يساوي 1 في الناتج.';
    case 'PF': {
      const n = popcount8(t.result);
      return `عدد الواحدات في البايت الأدنى (${h2(t.result)}) = ${n}، وهو عدد ${n % 2 ? 'فردي فـ PF = 0' : 'زوجي فـ PF = 1'}.`;
    }
  }
  return '';
}

export interface Stage {
  kind: 'fetch' | 'decode' | 'ea' | 'read' | 'alu' | 'write' | 'flags' | 'ip' | 'error';
  title: string;
  text: string;
  /** Optional lines (e.g. physical address computation). */
  detail?: string[];
}

/** Pure math lines (rendered LTR). */
export function eaLines(ea: EAInfo): string[] {
  const parts: string[] = [];
  const vals: string[] = [];
  if (ea.base) { parts.push(ea.base.name); vals.push(h4(ea.base.value)); }
  if (ea.index) { parts.push(ea.index.name); vals.push(ea.index.name === 'AL' ? h2(ea.index.value) : h4(ea.index.value)); }
  if (ea.hasDisp || parts.length === 0) { parts.push('disp'); vals.push(h4(ea.disp)); }
  const first = parts.length > 1 || parts[0] !== 'disp'
    ? `EA = ${parts.join(' + ')} = ${vals.join(' + ')} = ${h4(ea.ea)}`
    : `EA = ${h4(ea.ea)}`;
  return [
    first,
    `${ea.segName} × 10H = ${h4(ea.segValue)} × 10H = ${h5(ea.segValue << 4)}`,
    `PA = ${h5(ea.segValue << 4)} + ${h4(ea.ea)} = ${h5(ea.phys)}`,
  ];
}

/** Why this segment (Arabic sentence). */
export function segReasonText(ea: EAInfo): string {
  return {
    override: `المقطع ${ea.segName} مكتوب صراحة في التعليمة (تجاوز المقطع الافتراضي).`,
    bp: 'المقطع SS، لأن العنوان يستخدم BP، و BP يعمل افتراضيًا مع SS.',
    'default-ds': 'المقطع DS، وهو المقطع الافتراضي للبيانات.',
    stack: 'المقطع SS، فالمكدس دائمًا فيه.',
    code: 'المقطع CS، فالتعليمات تُجلب منه.',
    xlat: 'المقطع DS، و XLAT تقرأ الجدول منه عند BX + AL.',
  }[ea.segReason];
}

const busLine = (b: BusOp) => {
  const what = b.kind === 'memRead' ? 'قراءة READ من الذاكرة' : b.kind === 'memWrite' ? 'كتابة WRITE في الذاكرة' : b.kind === 'ioRead' ? 'قراءة من المنفذ' : 'كتابة في المنفذ';
  const where = b.kind.startsWith('mem') ? `${b.segName}:${h4(b.offset!)} = ${h5(b.addr)}` : h4(b.addr);
  const bytes = b.size === 16 ? ` — البايت الأدنى ${h2(b.bytes[0].value)} عند ${b.kind.startsWith('mem') ? h5(b.bytes[0].addr) : h4(b.bytes[0].addr)} والأعلى ${h2(b.bytes[1].value)} عند ${b.kind.startsWith('mem') ? h5(b.bytes[1].addr) : h4(b.bytes[1].addr)} (Little Endian)` : '';
  return `${what} ${where}: ${hw(b.value, b.size)}${bytes}`;
};

const OP_AR: Record<string, string> = {
  MOV: 'نسخ قيمة المصدر إلى الهدف', XCHG: 'تبادل قيمتي المعاملين', LEA: 'حساب العنوان (Offset) نفسه دون قراءة الذاكرة',
  LDS: 'تحميل مؤشر بعيد: Offset إلى المسجّل، و Segment إلى DS', LES: 'تحميل مؤشر بعيد: Offset إلى المسجّل، و Segment إلى ES',
  XLAT: 'ترجمة AL عبر جدول يبدأ عند BX', IN: 'قراءة من منفذ إدخال', OUT: 'كتابة إلى منفذ إخراج',
  LAHF: 'نسخ البايت الأدنى من FLAGS إلى AH', SAHF: 'نسخ AH إلى الفلاكات SF ZF AF PF CF', PUSH: 'دفع كلمة إلى المكدس',
  POP: 'سحب كلمة من المكدس', PUSHF: 'دفع FLAGS إلى المكدس', POPF: 'سحب FLAGS من المكدس',
  ADD: 'الجمع', ADC: 'الجمع مع الحمل CF', SUB: 'الطرح', SBB: 'الطرح مع الاستعارة CF', CMP: 'المقارنة (طرح بدون حفظ الناتج)',
  INC: 'زيادة 1', DEC: 'إنقاص 1', NEG: 'المتمم الثنائي (0 − المعامل)', MUL: 'الضرب بدون إشارة', IMUL: 'الضرب بإشارة',
  DIV: 'القسمة بدون إشارة', IDIV: 'القسمة بإشارة', NOP: 'لا عملية', HLT: 'إيقاف المعالج',
};
export const opArabic = (m: string) => OP_AR[m] ?? m;

function aluSentence(t: AluTrace): string {
  const w = t.width;
  const H = (v: number) => hw(v, w);
  switch (t.op) {
    case 'ADD': return `${H(t.a)} + ${H(t.b)} = ${H(t.result)}`;
    case 'ADC': return `${H(t.a)} + ${H(t.b)} + CF(${t.carryIn}) = ${H(t.result)}`;
    case 'SUB': return `${H(t.a)} − ${H(t.b)} = ${H(t.result)}`;
    case 'SBB': return `${H(t.a)} − ${H(t.b)} − CF(${t.carryIn}) = ${H(t.result)}`;
    case 'CMP': return `${H(t.a)} − ${H(t.b)} = ${H(t.result)} (الناتج لا يُحفظ، والمعاملان لا يتغيران)`;
    case 'INC': return `${H(t.a)} + 1 = ${H(t.result)}`;
    case 'DEC': return `${H(t.a)} − 1 = ${H(t.result)}`;
    case 'NEG': return `0 − ${H(t.b)} = ${H(t.result)}`;
    case 'MUL': case 'IMUL':
      return `${H(t.a)} × ${H(t.b)} = ${w === 8 ? h4((t.high! << 8) | t.result) : h4(t.high!) + ':' + h4(t.result)}${t.op === 'IMUL' ? ' (بإشارة)' : ''}`;
    case 'DIV': case 'IDIV':
      if (t.divError) return t.divError === 'zero' ? 'القسمة على صفر!' : 'خارج القسمة لا يتسع في المسجّل!';
      return `${w === 8 ? h4(t.a) : h4(t.a >>> 16) + ':' + h4(t.a & 0xffff)} ÷ ${H(t.b)} = ${H(t.result)}، والباقي ${H(t.high!)}`;
  }
  return '';
}

export function explainStep(r: StepRecord): Stage[] {
  const st: Stage[] = [];
  st.push({
    kind: 'fetch',
    title: 'الجلب Fetch',
    text: `وحدة BIU تجلب ${r.fetch.bytes.length} بايت من CS:IP = ${h4(r.fetch.cs)}:${h4(r.fetch.ip)}، أي العنوان الفيزيائي ${h5(r.fetch.phys)}.`,
    detail: [
      `PA = CS × 10H + IP`,
      `   = ${h4(r.fetch.cs)} × 10H + ${h4(r.fetch.ip)} = ${h5(r.fetch.phys)}`,
      `bytes: ${r.fetch.bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`,
    ],
  });
  st.push({ kind: 'decode', title: 'الفك Decode', text: `وحدة EU تفك البايتات إلى التعليمة ${r.text}: ${opArabic(r.instr.mnemonic)}.` });
  if (r.ea) {
    st.push({ kind: 'ea', title: 'حساب العنوان', text: `نحسب أولًا العنوان الفعّال EA (الإزاحة داخل المقطع)، ثم العنوان الفيزيائي PA. ${segReasonText(r.ea)}${r.instr.mnemonic === 'LEA' ? ' LEA تكتفي بالـ EA ولا تقرأ الذاكرة.' : ''}`, detail: eaLines(r.ea) });
  }
  const reads = r.bus.filter((b) => b.kind === 'memRead' || b.kind === 'ioRead');
  if (reads.length) st.push({ kind: 'read', title: 'الوصول READ', text: reads.map(busLine).join('\n') });
  if (r.alu) st.push({ kind: 'alu', title: 'التنفيذ في ALU', text: `${opArabic(r.alu.op)}: ${aluSentence(r.alu)}` });
  if (r.error) {
    st.push({ kind: 'error', title: 'خطأ', text: r.error.message });
    return st;
  }
  const writes = r.bus.filter((b) => b.kind === 'memWrite' || b.kind === 'ioWrite');
  const regLines = r.regWrites.map((w) => `${w.name} = ${w.size === 8 ? h2(w.after) : h4(w.after)} (كان ${w.size === 8 ? h2(w.before) : h4(w.before)})`);
  if (writes.length || regLines.length) {
    st.push({ kind: 'write', title: 'الكتابة Write', text: [...regLines, ...writes.map(busLine)].join('\n') || 'لا كتابة' });
  } else if (r.instr.mnemonic === 'CMP') {
    st.push({ kind: 'write', title: 'الكتابة Write', text: 'CMP لا تكتب الناتج، فتتغير الفلاكات فقط.' });
  }
  if (r.flagChanges.length) {
    st.push({
      kind: 'flags',
      title: 'تحديث الفلاكات',
      text: r.flagChanges.map((c) => `${c.flag} = ${c.after === 'U' ? '؟' : c.after}${c.before !== c.after ? ` (كان ${c.before === 'U' ? '؟' : c.before})` : ''}: ${c.reason}`).join('\n'),
    });
  } else {
    st.push({ kind: 'flags', title: 'تحديث الفلاكات', text: `${r.instr.mnemonic} لا تغيّر الفلاكات.` });
  }
  st.push({
    kind: 'ip',
    title: 'تحديث IP',
    text: r.halted ? 'HLT: توقف المعالج.' : `IP = ${h4(r.ipBefore)} + ${r.instr.length} (طول التعليمة) = ${h4(r.ipAfter)}`,
  });
  return st;
}
