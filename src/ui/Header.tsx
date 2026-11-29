import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLab, lab } from './store';
import { EXAMPLES, LECTURE_TITLES } from '../lessons/examples';
import type { Mode } from './store';
import { shareProgram } from './share';
import { startRecording, stopRecording, useRecorder } from './recorder';
import { enterPresent } from './Present';
import { narrator } from './narrator';
import { About } from './About';

export const MODES: { id: Mode; label: string; icon: string }[] = [
  { id: 'explore', label: 'استكشاف', icon: '🧭' },
  { id: 'predict', label: 'توقّع أولًا', icon: '🔮' },
  { id: 'lessons', label: 'الدروس', icon: '📘' },
  { id: 'exam', label: 'الامتحان', icon: '📝' },
  { id: 'compare', label: 'المقارنة', icon: '⚖️' },
];

const I = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const IC = {
  share: 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13',
  rec: 'M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
  present: 'M3 4h18v12H3zM8 20h8M12 16v4',
  sun: 'M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  voice: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
};

function Actions({ inSheet, onDone }: { inSheet?: boolean; onDone?: () => void }) {
  const L = useLab();
  const rec = useRecorder();
  const [about, setAbout] = useState(false);
  const act = (f: () => void) => () => { f(); onDone?.(); };
  return (
    <div className={`hdr-actions ${inSheet ? 'in-sheet' : ''}`}>
      <button className="btn ghost" onClick={act(() => void shareProgram())} title="مشاركة البرنامج كرابط"><I d={IC.share} /><span>مشاركة</span></button>
      <button className={`btn ghost ${rec.recording ? 'rec-on' : ''}`} onClick={act(() => (rec.recording ? stopRecording() : void startRecording(true)))} title="سجّل التنفيذ كفيديو WebM">
        <I d={IC.rec} /><span>{rec.recording ? 'إيقاف التسجيل' : 'تسجيل'}</span>
      </button>
      {narrator.available && (
        <button className={`btn ${L.narrate ? 'on' : 'ghost'}`} onClick={act(() => lab.setNarrate(!L.narrate))} title="قراءة الشرح بصوت عربي" aria-pressed={L.narrate}><I d={IC.voice} /><span>القراءة الصوتية</span></button>
      )}
      <button className="btn ghost" onClick={act(() => lab.setTheme(L.theme === 'dark' ? 'light' : 'dark'))} title="ثيم فاتح أو داكن (T)"><I d={L.theme === 'dark' ? IC.sun : IC.moon} /><span>{L.theme === 'dark' ? 'ثيم فاتح' : 'ثيم داكن'}</span></button>
      <button className="btn ghost" onClick={act(() => void enterPresent())} title="وضع العرض للبروجكتر"><I d={IC.present} /><span>وضع العرض</span></button>
      <button className="btn ghost" onClick={() => setAbout(true)} title="حول المشروع والمصادر"><I d={IC.info} /><span>حول</span></button>
      <AnimatePresence>{about && <About onClose={() => { setAbout(false); onDone?.(); }} />}</AnimatePresence>
    </div>
  );
}

function ModeBar({ onPick }: { onPick?: () => void }) {
  const L = useLab();
  return (
    <div className="mode-bar" role="radiogroup" aria-label="وضع التعلّم">
      {MODES.map((m) => (
        <button key={m.id} role="radio" aria-checked={L.mode === m.id} className={`mode ${L.mode === m.id ? 'on' : ''}`} onClick={() => { lab.setMode(m.id); onPick?.(); }}>
          <span aria-hidden>{m.icon}</span> {m.label}
          {L.mode === m.id && <motion.span layoutId="mode-ink" className="mode-ink" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
        </button>
      ))}
    </div>
  );
}


export function Header({ compact }: { compact?: boolean }) {
  const L = useLab();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, []);
  return (
    <header className={`app-header ${compact ? "compact" : ""}`}>
      <div className="brand">
        <ChipLogo />
        <div>
          <h1>مختبر 8086 حي</h1>
          <span className="tagline">8086 Live Lab · المعالج من الداخل</span>
        </div>
      </div>
      <div className="examples" ref={ref}>
        <button className={`btn ghost ex-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="ex-label">أمثلة المحاضرات</span>
          <span className="ex-current">{L.example ? L.example.title : 'برنامجك'}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <AnimatePresence>
          {open && (
            <motion.div className="ex-menu" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
              {[1, 2, 3, 4, 5, 6].map((l) => (
                <div key={l} className="ex-group">
                  <h4>{LECTURE_TITLES[l]}</h4>
                  {EXAMPLES.filter((e) => e.lecture === l).map((e) => (
                    <button key={e.id} className={`ex-item ${L.example?.id === e.id ? 'on' : ''}`} onClick={() => { lab.loadExample(e.id); setOpen(false); }}>
                      <span className="ex-title">{e.title}</span>
                      <span className="ex-tags">
                        {e.expectError && <i className="tag err">صيغة ممنوعة</i>}
                        {e.lectureNote && <i className="tag warn">ملاحظة</i>}
                        {e.illustrative && <i className="tag">قيم توضيحية</i>}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {!compact && <ModeBar />}
      {!compact && <Actions />}
      {compact && (
        <button className={`btn ghost more-btn ${sheet ? 'on' : ''}`} onClick={() => setSheet(!sheet)} aria-label="القائمة" aria-expanded={sheet}><I d={IC.more} /></button>
      )}
      <AnimatePresence>
        {compact && sheet && (
          <motion.div className="hdr-sheet" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
            <h4>وضع التعلّم</h4>
            <ModeBar onPick={() => setSheet(false)} />
            <h4>أدوات</h4>
            <Actions inSheet onDone={() => setSheet(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function ChipLogo() {
  return (
    <svg width="38" height="38" viewBox="0 0 40 40" className="logo" aria-hidden>
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38BDF8" /><stop offset="1" stopColor="#818CF8" /></linearGradient></defs>
      {Array.from({ length: 5 }, (_, i) => (
        <g key={i}>
          <rect x={9 + i * 5} y={2} width={2} height={5} rx={1} fill="#64748B" />
          <rect x={9 + i * 5} y={33} width={2} height={5} rx={1} fill="#64748B" />
        </g>
      ))}
      <rect x={5} y={7} width={30} height={26} rx={5} fill="#111827" stroke="url(#lg)" strokeWidth={1.5} />
      <text x={20} y={24.5} textAnchor="middle" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700" fill="url(#lg)">8086</text>
    </svg>
  );
}
