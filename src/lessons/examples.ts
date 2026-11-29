// أمثلة المحاضرات — تُستخدم في الواجهة (قائمة الأمثلة والدروس) وفي الاختبارات الآلية.
import type { FlagName, FlagValue } from '../core/types';

export interface Check {
  /** Check after this many steps (1-based). Omitted = after running to the end. */
  step?: number;
  regs?: Record<string, number>;
  flags?: Partial<Record<FlagName, FlagValue>>;
  /** physical address → byte */
  mem?: Record<number, number>;
  ports?: Record<number, number>;
  /** expected physical address of the memory operand in this step */
  eaPhys?: number;
  eaOffset?: number;
  fetchPhys?: number;
  /** this step must not read memory (e.g. LEA) */
  noMemRead?: boolean;
  runtimeError?: 'DIVIDE_ERROR';
}

export interface Example {
  id: string;
  lecture: 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  summary: string;
  code: string;
  /** Values not given by the lecture and chosen for illustration (shown as «قيم توضيحية»). */
  illustrative?: string;
  checks?: Check[];
  /** Expected assembler error (illegal-form demos). */
  expectError?: { line: number; contains: string }[];
  /** Lecture computes differently from the real CPU: show both. */
  lectureNote?: { text: string; lectureCode: string; lectureLabel: string; realLabel: string; lectureChecks: Check[] };
  /** Side-by-side comparison (same initial state). */
  compare?: { code: string; title: string; checks?: Check[] };
}

export const LECTURE_TITLES: Record<number, string> = {
  1: 'المحاضرة 1: مقدمة المعالجات',
  2: 'المحاضرة 2: معمارية 8086',
  3: 'المحاضرة 3: الذاكرة وأنماط العنونة',
  4: 'المحاضرة 4: تعليمات النقل (1)',
  5: 'المحاضرة 5: تعليمات النقل (2)',
  6: 'المحاضرة 6: التعليمات الحسابية',
};

const RAW_EXAMPLES: Example[] = [
  // ───────────── Lecture 1 ─────────────
  {
    id: 'l1-first', lecture: 1, title: 'أول برنامج: MOV ثم ADD',
    summary: 'نضع 5 في AX، ثم نضيف إليه 3.',
    code: `MOV AX, 5      ; AX ← 5\nADD AX, 3      ; AX ← AX + 3`,
    checks: [{ step: 1, regs: { AX: 5 } }, { regs: { AX: 8 }, flags: { ZF: 0, CF: 0 } }],
  },

  // ───────────── Lecture 2 ─────────────
  {
    id: 'l2-add-ax-bx', lecture: 2, title: 'تتبّع ADD AX, BX',
    summary: 'BIU تجلب، EU تفك، ALU تجمع، والناتج يُكتب في AX. لا حاجة للذاكرة.',
    code: `; @setup AX=1234H BX=0111H\nADD AX, BX`,
    illustrative: 'قيمتا AX و BX توضيحيتان (المحاضرة لم تحددهما).',
    checks: [{ regs: { AX: 0x1345, BX: 0x0111 } }],
  },
  {
    id: 'l2-mov-126f', lecture: 2, title: 'الوصول إلى AH و AL',
    summary: 'MOV AX, 126FH تجعل AH = 12H و AL = 6FH، فهما جزءان من نفس المسجّل.',
    code: `MOV AX, 126FH`,
    checks: [{ regs: { AX: 0x126f, AH: 0x12, AL: 0x6f } }],
  },
  {
    id: 'l2-cs-ip', lecture: 2, title: 'العنوان الفيزيائي لـ CS:IP',
    summary: 'CS = 1234H و IP = 0010H، فتُجلب التعليمة من 12340H + 0010H = 12350H.',
    code: `; @setup CS=1234H IP=0010H\nNOP`,
    checks: [{ step: 1, fetchPhys: 0x12350 }],
  },
  {
    id: 'l2-ds-offset', lecture: 2, title: 'جرّب: DS = 2000H والإزاحة 0030H',
    summary: 'العنوان الفيزيائي = 20000H + 0030H = 20030H.',
    code: `; @setup DS=2000H [DS:0030]=4BH\nMOV AL, [0030H]`,
    illustrative: 'البايت 4BH في الذاكرة قيمة توضيحية.',
    checks: [{ step: 1, eaPhys: 0x20030, regs: { AL: 0x4b } }],
  },

  // ───────────── Lecture 3 ─────────────
  {
    id: 'l3-alias', lecture: 3, title: 'عنوانان منطقيان لنفس البايت',
    summary: '1000H:0020H و 1001H:0010H كلاهما يشير إلى 10020H.',
    code: `; @setup DS=1000H ES=1001H [10020]=5AH\nMOV AL, [0020H]      ; DS:0020 → 10020H\nMOV BL, ES:[0010H]   ; ES:0010 → 10020H`,
    illustrative: 'البايت 5AH قيمة توضيحية.',
    checks: [{ step: 1, eaPhys: 0x10020 }, { step: 2, eaPhys: 0x10020 }, { regs: { AL: 0x5a, BL: 0x5a } }],
  },
  {
    id: 'l3-little-endian', lecture: 3, title: 'Little Endian: الكلمة 0529H',
    summary: 'البايت الأدنى 29H في العنوان الأصغر 20200H، والأعلى 05H في 20201H.',
    code: `; @setup DS=2000H\nMOV AX, 0529H\nMOV [0200H], AX     ; اكتب الكلمة\nMOV BX, [0200H]     ; اقرأها من جديد`,
    checks: [{ step: 2, mem: { 0x20200: 0x29, 0x20201: 0x05 } }, { regs: { BX: 0x0529 } }],
  },
  {
    id: 'l3-modes', lecture: 3, title: 'أنماط العنونة السبعة',
    summary: 'نفس الحالة DS = 2000H و BX = 0100H و SI = 0020H، ويتغير فقط ما داخل الأقواس.',
    code: `; @setup DS=2000H BX=0100H SI=0020H [20100]=A1 [20104]=B4 [20120]=C2 [20124]=D4
MOV AL, BL          ; Register
MOV AL, 3CH         ; Immediate
MOV AL, [0124H]     ; Direct
MOV AL, [BX]        ; Indirect
MOV AL, [BX+SI]     ; Base+Index
MOV AL, [BX+04H]    ; Relative
MOV AL, [BX+SI+04H] ; B+I+disp`,
    illustrative: 'محتويات الذاكرة (A1 و B4 و C2 و D4) قيم توضيحية لنرى أي بايت وصل إلى AL.',
    checks: [
      { step: 1, regs: { AL: 0x00 } },
      { step: 2, regs: { AL: 0x3c } },
      { step: 3, eaPhys: 0x20124, eaOffset: 0x0124, regs: { AL: 0xd4 } },
      { step: 4, eaPhys: 0x20100, eaOffset: 0x0100, regs: { AL: 0xa1 } },
      { step: 5, eaPhys: 0x20120, eaOffset: 0x0120, regs: { AL: 0xc2 } },
      { step: 6, eaPhys: 0x20104, eaOffset: 0x0104, regs: { AL: 0xb4 } },
      { step: 7, eaPhys: 0x20124, eaOffset: 0x0124, regs: { AL: 0xd4 } },
    ],
  },
  {
    id: 'l3-imm-vs-mem', lecture: 3, title: 'MOV AL,3CH مقابل MOV AL,[003CH]',
    summary: 'بدون أقواس نأخذ الثابت نفسه، ومع الأقواس نأخذ البايت المخزن عند الإزاحة 003CH.',
    code: `; @setup DS=2000H [DS:003C]=99H\nMOV AL, 3CH\nMOV BL, [003CH]`,
    illustrative: 'البايت 99H قيمة توضيحية.',
    checks: [{ regs: { AL: 0x3c, BL: 0x99 } }],
  },

  // ───────────── Lecture 4 ─────────────
  {
    id: 'l4-mov', lecture: 4, title: 'أمثلة MOV',
    summary: 'ثابت إلى مسجّل، ثم مسجّل إلى مسجّل، ثم ذاكرة إلى مسجّل. MOV لا تغيّر الفلاكات.',
    code: `; @setup BX=0200H [DS:0200]=7FH\nMOV CX, 037AH   ; 037AH → CX\nMOV AX, BX      ; BX → AX\nMOV DL, [BX]    ; DS×10+BX → DL`,
    illustrative: 'BX = 0200H والبايت 7FH قيمتان توضيحيتان.',
    checks: [{ regs: { CX: 0x037a, AX: 0x0200, DL: 0x7f } }],
  },
  {
    id: 'l4-xchg-ex4', lecture: 4, title: 'المثال 4: XCHG AX, [0002]',
    summary: 'AX = 3074H و DS = 0100H، والبايتان [01002] = EFH و [01003] = 80H.',
    code: `; @setup AX=3074H DS=0100H [01002]=EF,80\nXCHG AX, [0002H]`,
    checks: [{ regs: { AX: 0x80ef }, mem: { 0x01002: 0x74, 0x01003: 0x30 }, eaPhys: 0x01002, step: 1 }],
  },
  {
    id: 'l4-xchg-more', lecture: 4, title: 'XCHG مع الذاكرة',
    summary: 'XCHG CX, [037AH] و XCHG AX, [BX]. أحد المعاملين يجب أن يكون مسجّلًا.',
    code: `; @setup CX=1111H AX=2222H BX=0400H [DS:037A]=CD,AB [DS:0400]=34,12\nXCHG CX, [037AH]\nXCHG AX, [BX]`,
    illustrative: 'كل القيم توضيحية.',
    checks: [{ regs: { CX: 0xabcd, AX: 0x1234 }, mem: { 0x2037a: 0x11, 0x2037b: 0x11, 0x20400: 0x22, 0x20401: 0x22 } }],
  },
  {
    id: 'l4-xchg-bp', lecture: 4, title: 'XCHG CX, [BP+200H]: أي مقطع؟',
    summary: 'أي عنوان فيه BP يُحسب من SS افتراضيًا. المحاضرة 4 حسبته من DS.',
    code: `; @setup DS=2000H SS=3000H BP=0010H CX=1234H [DS:0210]=11,22 [SS:0210]=33,44\nXCHG CX, [BP+200H]`,
    illustrative: 'كل القيم توضيحية لنرى الفرق بين المقطعين.',
    checks: [{ step: 1, eaPhys: 0x30210, regs: { CX: 0x4433 }, mem: { 0x30210: 0x34, 0x30211: 0x12, 0x20210: 0x11, 0x20211: 0x22 } }],
    lectureNote: {
      text: 'المحاضرة 4 حسبت العنوان من DS، لكن المعالج الحقيقي يستخدم SS مع BP، كما في المحاضرة 3.',
      lectureCode: `; @setup DS=2000H SS=3000H BP=0010H CX=1234H [DS:0210]=11,22 [SS:0210]=33,44\nXCHG CX, DS:[BP+200H]`,
      lectureLabel: 'حسب المحاضرة 4 · DS',
      realLabel: 'المعالج الحقيقي · SS',
      lectureChecks: [{ step: 1, eaPhys: 0x20210, regs: { CX: 0x2211 }, mem: { 0x20210: 0x34, 0x20211: 0x12 } }],
    },
  },
  {
    id: 'l4-stack', lecture: 4, title: 'المكدس: PUSH AX ثم POP BX ثم POP AX',
    summary: 'AX = 1234H و SS = 0105H و SP = 0006H. PUSH تنقص SP بمقدار 2، و POP تزيده 2.',
    code: `; @setup AX=1234H SS=0105H SP=0006H [01054]=00,00 [01056]=CD,AB\nPUSH AX\nPOP BX\nPOP AX`,
    illustrative: 'الكلمة ABCDH عند 01056H قيمة توضيحية، لأن قيمتها الأصلية موجودة في رسم المحاضرة.',
    checks: [
      { step: 1, regs: { SP: 0x0004 }, mem: { 0x01054: 0x34, 0x01055: 0x12 } },
      { step: 2, regs: { BX: 0x1234, SP: 0x0006 } },
      { step: 3, regs: { AX: 0xabcd, SP: 0x0008 } },
    ],
  },
  {
    id: 'l4-push-pop-seg', lecture: 4, title: 'PUSH و POP مع المسجّلات',
    summary: 'PUSH BX و PUSH DS، ثم POP DX و POP DS. المكدس يعمل بنظام آخر داخل أول خارج (LIFO).',
    code: `; @setup BX=0BBBH DS=2000H\nPUSH BX\nPUSH DS\nPOP DX     ; يأخذ DS (آخر ما دُفع)\nPOP DS     ; يأخذ BX`,
    illustrative: 'القيم توضيحية.',
    checks: [{ regs: { DX: 0x2000, DS: 0x0bbb, SP: 0x0100 } }],
  },
  {
    id: 'l4-push-bl', lecture: 4, title: 'PUSH BL صيغة ممنوعة',
    summary: 'المكدس يتعامل مع كلمات (16 بت) فقط.',
    code: `PUSH BL`,
    expectError: [{ line: 0, contains: 'كلمات' }],
  },

  // ───────────── Lecture 5 ─────────────
  {
    id: 'l5-lea', lecture: 5, title: 'المثال 1: LEA BX, [SI+08]',
    summary: 'LEA تحسب العنوان 0108H ولا تقرأ الذاكرة. أما MOV فتقرأ الكلمة المخزنة عند هذا العنوان.',
    code: `; @setup SI=0100H [DS:0108]=CD,AB\nLEA BX, [SI+08]\nMOV CX, [SI+08H]`,
    illustrative: 'الكلمة ABCDH عند DS:0108H قيمة توضيحية للمقارنة مع MOV.',
    checks: [{ step: 1, regs: { BX: 0x0108 }, noMemRead: true }, { regs: { CX: 0xabcd } }],
  },
  {
    id: 'l5-les', lecture: 5, title: 'المثال 2: LES DI, [0200H]',
    summary: 'البايتات 34 و 12 و 78 و 56 عند DS:0200H تعطي DI = 1234H و ES = 5678H، أي ES:DI = 579B4H.',
    code: `; @setup [DS:0200]=34,12,78,56\nLES DI, [0200H]`,
    checks: [{ regs: { DI: 0x1234, ES: 0x5678 } }],
  },
  {
    id: 'l5-lds', lecture: 5, title: 'LDS SI, [0200H]',
    summary: 'نفس البايتات، لكن المقطع يذهب إلى DS: فيصبح SI = 1234H و DS = 5678H.',
    code: `; @setup [DS:0200]=34,12,78,56\nLDS SI, [0200H]`,
    checks: [{ regs: { SI: 0x1234, DS: 0x5678 } }],
  },
  {
    id: 'l5-xlat', lecture: 5, title: 'المثال 3: XLAT',
    summary: 'BX = 0200H و AL = 03H، فتُقرأ DS:0203H = 7AH وتوضع في AL.',
    code: `; @setup BX=0200H AL=03H [DS:0203]=7AH\nXLAT`,
    checks: [{ step: 1, eaPhys: 0x20203, regs: { AL: 0x7a, BX: 0x0200 } }],
  },
  {
    id: 'l5-in-out', lecture: 5, title: 'المثال 4: IN و OUT',
    summary: 'نقرأ المنفذ 0300H عبر DX، ثم نرسل نفس البايت إلى المنفذ 61H.',
    code: `; @setup PORT[0300]=5AH\nMOV DX, 0300H\nIN  AL, DX\nOUT 61H, AL`,
    illustrative: 'قيمة المنفذ 0300H (5AH) توضيحية.',
    checks: [{ regs: { AL: 0x5a }, ports: { 0x61: 0x5a } }],
  },
  {
    id: 'l5-in-vs-mov', lecture: 5, title: 'IN AL,60H مقابل MOV AL,[0060H]',
    summary: 'الأولى تقرأ منفذ I/O، والثانية تقرأ الذاكرة. هما فضاءان منفصلان.',
    code: `; @setup PORT[60]=1CH [DS:0060]=99H\nIN  AL, 60H\nMOV BL, [0060H]`,
    illustrative: 'القيمتان توضيحيتان.',
    checks: [{ regs: { AL: 0x1c, BL: 0x99 } }],
  },
  {
    id: 'l5-io-illegal', lecture: 5, title: 'صيغ IN / OUT ممنوعة',
    summary: 'IN BL, 60H و OUT DX, BX ليستا صيغتين صحيحتين، فالبيانات تمر عبر AL أو AX فقط.',
    code: `IN BL, 60H\nOUT DX, BX`,
    expectError: [{ line: 0, contains: 'AL أو AX' }, { line: 1, contains: 'AL أو AX' }],
  },
  {
    id: 'l5-lahf-sahf', lecture: 5, title: 'المثال 5: LAHF و SAHF',
    summary: 'نحفظ البايت الأدنى من FLAGS، ثم ADD تغيّر الفلاكات، ثم SAHF تسترجع الخمسة: SF و ZF و AF و PF و CF. OF لا يُسترجع.',
    code: `; @setup AL=7FH CF=1\nLAHF\nMOV BL, AH\nADD AL, 01H     ; 7F + 1 = 80: OF = 1\nMOV AH, BL\nSAHF            ; تُسترجع SF ZF AF PF CF فقط`,
    illustrative: 'AL = 7FH و CF = 1 قيمتان توضيحيتان، اخترناهما ليظهر أن OF لا يُسترجع.',
    checks: [
      { step: 1, regs: { AH: 0x03 } },
      { step: 3, regs: { AL: 0x80 }, flags: { CF: 0, OF: 1, SF: 1, AF: 1, ZF: 0, PF: 0 } },
      { flags: { CF: 1, SF: 0, AF: 0, ZF: 0, PF: 0, OF: 1 }, regs: { AL: 0x80 } },
    ],
  },
  {
    id: 'l5-pushf-popf', lecture: 5, title: 'المثال 6: PUSHF و POPF',
    summary: 'POPF تسترجع FLAGS كلها، وتبقى القيمة الجديدة في AX. صافي تغيّر SP صفر.',
    code: `; @setup AX=FFFFH BX=0001H\nPUSHF\nADD AX, BX\nPOPF`,
    illustrative: 'قيمتا AX و BX توضيحيتان.',
    checks: [
      { step: 2, regs: { AX: 0x0000 }, flags: { CF: 1, ZF: 1 } },
      { regs: { AX: 0x0000, SP: 0x0100 }, flags: { CF: 0, ZF: 0 } },
    ],
  },

  // ───────────── Lecture 6 ─────────────
  {
    id: 'l6-add', lecture: 6, title: 'المثال 1: ADD AL, 13H',
    summary: '25H + 13H = 38H، والناتج يتسع بإشارة وبدون إشارة.',
    code: `; @setup AL=25H\nADD AL, 13H`,
    checks: [{ regs: { AL: 0x38 }, flags: { CF: 0, OF: 0, ZF: 0, SF: 0, AF: 0, PF: 0 } }],
  },
  {
    id: 'l6-adc', lecture: 6, title: 'المثال 2: ADC AX, 0000H',
    summary: 'FFFFH + 0000H + CF(1) = 10000H، ويبقى في AX = 0000H. لذلك CF = 1 و ZF = 1.',
    code: `; @setup AX=FFFFH CF=1\nADC AX, 0000H`,
    checks: [{ regs: { AX: 0x0000 }, flags: { CF: 1, ZF: 1, OF: 0, SF: 0, AF: 1, PF: 1 } }],
  },
  {
    id: 'l6-sub', lecture: 6, title: 'المثال 3: SUB AL, 08H',
    summary: '05H − 08H = FDH، وهي −3 بالمتمم الثنائي. احتجنا استعارة، فـ CF = 1.',
    code: `; @setup AL=05H\nSUB AL, 08H`,
    checks: [{ regs: { AL: 0xfd }, flags: { CF: 1, SF: 1, OF: 0, ZF: 0, AF: 1, PF: 0 } }],
  },
  {
    id: 'l6-sbb', lecture: 6, title: 'المثال 4: SBB AX, 0002H',
    summary: '0005H − 0002H − CF(1) = 0002H، والـ CF الجديد = 0.',
    code: `; @setup AX=0005H CF=1\nSBB AX, 0002H`,
    checks: [{ regs: { AX: 0x0002 }, flags: { CF: 0, ZF: 0, AF: 0, PF: 0, SF: 0, OF: 0 } }],
  },
  {
    id: 'l6-inc', lecture: 6, title: 'المثال 5: INC AL (لا يغيّر CF)',
    summary: 'FFH + 1 = 00H و ZF = 1، لكن CF يبقى كما كان.',
    code: `; @setup AL=FFH CF=0\nINC AL`,
    checks: [{ regs: { AL: 0x00 }, flags: { ZF: 1, CF: 0, AF: 1, PF: 1, SF: 0, OF: 0 } }],
    compare: { title: 'لو كان CF = 1 قبل INC', code: `; @setup AL=FFH CF=1\nINC AL`, checks: [{ regs: { AL: 0 }, flags: { CF: 1, ZF: 1 } }] },
  },
  {
    id: 'l6-dec', lecture: 6, title: 'المثال 6: DEC AX',
    summary: '0001H − 1 = 0000H و ZF = 1، و CF يبقى 1 لأن DEC لا تغيّره.',
    code: `; @setup AX=0001H CF=1\nDEC AX`,
    checks: [{ regs: { AX: 0 }, flags: { ZF: 1, CF: 1 } }],
  },
  {
    id: 'l6-cmp', lecture: 6, title: 'المثال 7: CMP AL, 35H',
    summary: '35H − 35H = 00H، فيصبح ZF = 1، ويبقى AL = 35H.',
    code: `; @setup AL=35H\nCMP AL, 35H`,
    checks: [{ regs: { AL: 0x35 }, flags: { ZF: 1, CF: 0, SF: 0, OF: 0 } }],
  },
  {
    id: 'l6-neg', lecture: 6, title: 'المثال 8: NEG AL',
    summary: '0 − 5 = FBH (−5)، و CF = 1 لأن المعامل ليس صفرًا.',
    code: `; @setup AL=05H\nNEG AL`,
    checks: [{ regs: { AL: 0xfb }, flags: { CF: 1, OF: 0, SF: 1, ZF: 0, AF: 1, PF: 0 } }],
  },
  {
    id: 'l6-neg-80', lecture: 6, title: 'NEG AL حين AL = 80H',
    summary: '−128 ليس لها موجب في بايت بإشارة، فيبقى AL = 80H ويصبح OF = 1.',
    code: `; @setup AL=80H\nNEG AL`,
    checks: [{ regs: { AL: 0x80 }, flags: { OF: 1, CF: 1, SF: 1 } }],
  },
  {
    id: 'l6-mul-byte', lecture: 6, title: 'المثال 10: MUL BL',
    summary: '12H × 10H = 0120H. النصف الأعلى AH ليس صفرًا، فـ CF = OF = 1، والفلاكات الأخرى غير معرّفة.',
    code: `; @setup AL=12H BL=10H\nMUL BL`,
    checks: [{ regs: { AX: 0x0120, AH: 0x01, AL: 0x20 }, flags: { CF: 1, OF: 1, SF: 'U', ZF: 'U', AF: 'U', PF: 'U' } }],
  },
  {
    id: 'l6-mul-word', lecture: 6, title: 'المثال 11: MUL BX',
    summary: '1000H × 0010H = 00010000H، فيصبح DX = 0001H و AX = 0000H.',
    code: `; @setup AX=1000H BX=0010H\nMUL BX`,
    checks: [{ regs: { DX: 0x0001, AX: 0x0000 }, flags: { CF: 1, OF: 1 } }],
  },
  {
    id: 'l6-imul', lecture: 6, title: 'المثال 12: IMUL BL',
    summary: '−2 × 3 = −6، أي AX = FFFAH. الناتج يتسع في بايت بإشارة، فـ CF = OF = 0.',
    code: `; @setup AL=FEH BL=03H\nIMUL BL`,
    checks: [{ regs: { AX: 0xfffa }, flags: { CF: 0, OF: 0, SF: 'U', ZF: 'U' } }],
  },
  {
    id: 'l6-div', lecture: 6, title: 'المثال 13: DIV BL',
    summary: '55 ÷ 6 = 9 والباقي 1، فيصبح AL = 09H و AH = 01H. الفلاكات الستة غير معرّفة.',
    code: `; @setup AX=0037H BL=06H\nDIV BL`,
    checks: [{ regs: { AL: 0x09, AH: 0x01, AX: 0x0109 }, flags: { CF: 'U', PF: 'U', AF: 'U', ZF: 'U', SF: 'U', OF: 'U' } }],
  },
  {
    id: 'l6-idiv', lecture: 6, title: 'المثال 14: IDIV BL',
    summary: '−13 ÷ 5 = −2 والباقي −3. القسمة تُقرّب نحو الصفر، والباقي يأخذ إشارة المقسوم.',
    code: `; @setup AX=FFF3H BL=05H\nIDIV BL`,
    checks: [{ regs: { AL: 0xfe, AH: 0xfd, AX: 0xfdfe } }],
  },
  {
    id: 'l6-div-zero', lecture: 6, title: 'خطأ القسمة: DIV على صفر',
    summary: 'القسمة على صفر، أو خارج قسمة لا يتسع، تولّد خطأ القسمة (INT 0).',
    code: `; @setup AX=0100H BL=00H\nDIV BL`,
    checks: [{ step: 1, runtimeError: 'DIVIDE_ERROR', regs: { AX: 0x0100 } }],
  },
  {
    id: 'l6-add-vs-inc', lecture: 6, title: 'مقارنة: ADD AL,1 مقابل INC AL',
    summary: 'كلتاهما تجعل AL = 00H حين AL = FFH، لكن ADD تضع CF = 1، و INC لا تلمس CF.',
    code: `; @setup AL=FFH CF=0\nADD AL, 1`,
    checks: [{ regs: { AL: 0 }, flags: { CF: 1, ZF: 1 } }],
    compare: { title: 'INC AL', code: `; @setup AL=FFH CF=0\nINC AL`, checks: [{ regs: { AL: 0 }, flags: { CF: 0, ZF: 1 } }] },
  },
];

/** Single space before comments so lines fit the narrow editor without wrapping. */
const tidy = (code: string) => code.replace(/[ \t]{2,};/g, ' ;');
export const EXAMPLES: Example[] = RAW_EXAMPLES.map((e) => ({
  ...e,
  code: tidy(e.code),
  lectureNote: e.lectureNote && { ...e.lectureNote, lectureCode: tidy(e.lectureNote.lectureCode) },
  compare: e.compare && { ...e.compare, code: tidy(e.compare.code) },
}));
