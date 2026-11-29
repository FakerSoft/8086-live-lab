// Lessons (guided walk through each lecture's examples) and Compare (two programs, same start).
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { lab, useLab } from './store';
import { EXAMPLES, LECTURE_TITLES } from '../lessons/examples';
import { Machine } from '../core/machine';
import { REG16, SREG, F, type FlagName, type CpuSnapshot } from '../core/types';
import { hex } from './ValueTip';

export const LESSON_INTRO: Record<number, string> = {
  1: 'المعالج يعيد دورة واحدة: يجلب التعليمة، يفكّها، ينفّذها، ثم ينتقل للتالية. راقب هذه الدورة في أول برنامج.',
  2: 'المعالج قسمان: BIU يتعامل مع الذاكرة والعناوين، و EU ينفّذ. سترى أيضًا كيف يتكوّن العنوان الفيزيائي: المقطع × 10H + الإزاحة.',
  3: 'كيف تحدد التعليمة مكان المعامل؟ سبعة أنماط عنونة، و Little Endian: البايت الأدنى في العنوان الأصغر.',
  4: 'نقل البيانات: MOV و XCHG والمكدس (PUSH و POP). انتبه: المكدس ينمو نحو العناوين الأصغر.',
  5: 'LEA تأخذ العنوان لا القيمة، و LDS و LES تحمّلان مؤشرًا بعيدًا، و XLAT تترجم عبر جدول، و IN و OUT تتعاملان مع المنافذ، وأخيرًا نقل الفلاكات.',
  6: 'التعليمات الحسابية وأثرها على الفلاكات الستة. افتح «مجهر البتات» بعد كل جمع أو طرح.',
};

export function LessonBar() {
  const L = useLab();
  const ex = L.example;
  const lecture = ex?.lecture ?? 1;
  const list = EXAMPLES.filter((e) => e.lecture === lecture);
  const idx = Math.max(0, list.findIndex((e) => e.id === ex?.id));
  const go = (k: number) => {
    if (k < 0) { if (lecture > 1) { const prev = EXAMPLES.filter((e) => e.lecture === lecture - 1); lab.loadExample(prev[prev.length - 1].id); } return; }
    if (k >= list.length) { if (lecture < 6) lab.loadExample(EXAMPLES.find((e) => e.lecture === lecture + 1)!.id); return; }
    lab.loadExample(list[k].id);
  };
  return (
    <div className="lesson-bar">
      <div className="lesson-lects" role="tablist" aria-label="المحاضرات">
        {[1, 2, 3, 4, 5, 6].map((l) => (
          <button key={l} role="tab" aria-selected={l === lecture} className={`chip ${l === lecture ? 'on' : ''}`} onClick={() => lab.loadExample(EXAMPLES.find((e) => e.lecture === l)!.id)} title={LECTURE_TITLES[l]}>
            {l}
          </button>
        ))}
      </div>
      <div className="lesson-main">
        <b>{LECTURE_TITLES[lecture]}</b>
        <span className="lesson-intro">{idx === 0 ? LESSON_INTRO[lecture] : `المثال ${idx + 1} من ${list.length}: ${ex?.title ?? ''}`}</span>
        <div className="lesson-progress" aria-hidden>{list.map((e, k) => <i key={e.id} className={k < idx ? 'done' : k === idx ? 'cur' : ''} onClick={() => go(k)} />)}</div>
      </div>
      <div className="lesson-nav">
        <button className="btn ghost" onClick={() => go(idx - 1)} disabled={lecture === 1 && idx === 0} aria-label="المثال السابق">→ <span className="lbl">السابق</span></button>
        <button className="btn primary" onClick={() => go(idx + 1)} disabled={lecture === 6 && idx === list.length - 1}><span className="lbl">{idx === list.length - 1 ? 'المحاضرة التالية' : 'التالي'}</span> ←</button>
      </div>
    </div>
  );
}

// ── compare ──────────────────────────────────────────────────
interface Preset { title: string; setup: string; a: string; b: string; note: string }
const PRESETS: Preset[] = [
  { title: 'ADD AL,1 مقابل INC AL', setup: 'AL=FFH CF=0', a: 'ADD AL, 1', b: 'INC AL', note: 'كلتاهما تجعل AL = 00H، لكن INC لا تغيّر CF.' },
  { title: 'SUB مقابل CMP', setup: 'AL=35H BL=35H', a: 'SUB AL, BL', b: 'CMP AL, BL', note: 'نفس الفلاكات، لكن CMP لا تحفظ الناتج.' },
  { title: 'MUL مقابل IMUL', setup: 'AL=FEH BL=03H', a: 'MUL BL', b: 'IMUL BL', note: 'FEH بدون إشارة = 254، وبإشارة = −2.' },
  { title: 'DIV مقابل IDIV', setup: 'AX=00F3H BL=05H', a: 'DIV BL', b: 'IDIV BL', note: 'نفس البتات، والتفسير مختلف.' },
  { title: 'LEA مقابل MOV', setup: 'SI=0100H [DS:0108]=CD,AB', a: 'LEA BX, [SI+08H]', b: 'MOV BX, [SI+08H]', note: 'LEA تأخذ العنوان، و MOV تأخذ القيمة المخزنة فيه.' },
  { title: '[BP] مع SS مقابل DS', setup: 'DS=2000H SS=3000H BP=0010H [DS:0010]=11 [SS:0010]=22', a: 'MOV AL, [BP]', b: 'MOV AL, DS:[BP]', note: 'BP يعمل افتراضيًا مع SS.' },
  { title: 'IN مقابل MOV', setup: 'PORT[60]=1CH [DS:0060]=99H', a: 'IN AL, 60H', b: 'MOV AL, [0060H]', note: 'المنافذ فضاء منفصل عن الذاكرة.' },
  { title: 'ADD مقابل ADC', setup: 'AL=10H BL=20H CF=1', a: 'ADD AL, BL', b: 'ADC AL, BL', note: 'ADC تضيف CF الحالي.' },
];
const FL: FlagName[] = ['CF', 'ZF', 'SF', 'OF', 'AF', 'PF'];
const fv = (c: CpuSnapshot, f: FlagName) => ((c.undef >> F[f]) & 1 ? '?' : String((c.flags >> F[f]) & 1));

function run(setup: string, code: string) {
  const m = new Machine();
  const res = m.load(`; @setup ${setup}\n${code}`);
  m.run();
  return { m, res };
}

export function CompareView({ onClose }: { onClose: () => void }) {
  const L = useLab();
  const initial = useMemo<Preset>(() => {
    const ex = L.example;
    if (ex?.compare) {
      const setupOf = (c: string) => /;\s*@setup(.*)/i.exec(c)?.[1].trim() ?? '';
      const body = (c: string) => c.split('\n').filter((l) => !/;\s*@setup/i.test(l)).join('\n');
      return { title: ex.title, setup: setupOf(ex.code), a: body(ex.code), b: body(ex.compare.code), note: ex.summary };
    }
    return PRESETS[0];
  }, [L.example]);
  const [p, setP] = useState<Preset>(initial);
  const A = useMemo(() => run(p.setup, p.a), [p.setup, p.a]);
  const B = useMemo(() => run(p.setup, p.b), [p.setup, p.b]);
  const ca = A.m.snapshot(), cb = B.m.snapshot();
  const ia = A.m.trace[0]?.before ?? ca;
  const regs: [string, number, number, number][] = [
    ...REG16.map((r, i) => [r, ia.regs[i], ca.regs[i], cb.regs[i]] as [string, number, number, number]),
    ...SREG.map((r, i) => [r, ia.sregs[i], ca.sregs[i], cb.sregs[i]] as [string, number, number, number]),
  ].filter(([, i0, a, b]) => a !== i0 || b !== i0 || a !== b);
  const memAddrs = [...new Set([...A.m.trace, ...B.m.trace].flatMap((r) => r.memDiff.map((d) => d.addr)))].sort((x, y) => x - y);
  const errs = [...A.res.diagnostics, ...B.res.diagnostics].filter((d) => d.severity === 'error');

  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="modal compare-mode sheet" role="dialog" aria-label="المقارنة" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>⚖️ المقارنة: تعليمتان من نفس البداية</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <div className="cmp-presets">
          {PRESETS.map((x) => <button key={x.title} className={`chip ${p.title === x.title ? 'on' : ''}`} onClick={() => setP(x)}>{x.title}</button>)}
        </div>
        <label className="cmp-setup">
          <span>الحالة الابتدائية المشتركة</span>
          <input className="mono" dir="ltr" value={p.setup} onChange={(e) => setP({ ...p, setup: e.target.value, title: '' })} spellCheck={false} autoCapitalize="characters" />
        </label>
        <div className="cmp-cols">
          {([['A', 'a', A], ['B', 'b', B]] as const).map(([name, k, R]) => (
            <div key={name} className={`cmp-col ${name}`}>
              <b className="mono">{name}</b>
              <textarea className="mono" dir="ltr" rows={2} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value, title: '' })} spellCheck={false} autoCapitalize="characters" />
              <div className="cmp-flags-row mono" dir="ltr">
                {FL.map((f) => {
                  const x = fv(name === 'A' ? ca : cb, f), y = fv(name === 'A' ? cb : ca, f);
                  return <span key={f} className={`${x !== y ? 'diff' : ''} ${x === '1' ? 'on' : ''}`}><i>{f}</i>{x}</span>;
                })}
              </div>
              {R.m.error && <p className="err-text">{R.m.error.message}</p>}
            </div>
          ))}
        </div>
        {errs.length > 0 && <p className="err-text">⚠️ {errs[0].message}</p>}
        {p.note && <p className="cmp-note">💡 {p.note}</p>}
        <table className="cmp-table mono" dir="ltr">
          <thead><tr><th /><th>قبل</th><th>A</th><th>B</th></tr></thead>
          <tbody>
            {regs.map(([n, i0, a, b]) => <tr key={n} className={a !== b ? 'diff' : ''}><td>{n}</td><td>{hex(i0)}</td><td>{hex(a)}</td><td>{hex(b)}</td></tr>)}
            {memAddrs.map((ad) => {
              const a = A.m.mem.read8(ad), b = B.m.mem.read8(ad);
              const i0 = [...A.m.trace, ...B.m.trace].flatMap((r) => r.memDiff).find((d) => d.addr === ad)?.before ?? 0;
              return <tr key={ad} className={a !== b ? 'diff' : ''}><td>[{hex(ad, 20)}]</td><td>{hex(i0, 8)}</td><td>{hex(a, 8)}</td><td>{hex(b, 8)}</td></tr>;
            })}
            {regs.length === 0 && memAddrs.length === 0 && <tr><td colSpan={4} className="muted">لا تغيير في المسجّلات أو الذاكرة.</td></tr>}
          </tbody>
        </table>
        <footer className="modal-foot">
          <button className="btn ghost" onClick={() => { lab.setSource(`; @setup ${p.setup}\n${p.a}`); onClose(); }}>شغّل A في المختبر</button>
          <button className="btn ghost" onClick={() => { lab.setSource(`; @setup ${p.setup}\n${p.b}`); onClose(); }}>شغّل B في المختبر</button>
        </footer>
      </motion.div>
    </motion.div>
  );
}
