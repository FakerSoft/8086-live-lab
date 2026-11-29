import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Header } from './ui/Header';
import { Editor } from './ui/Editor';
import { Diagram, flowsFor } from './ui/Diagram';
import { MemoryPanel, StackTower } from './ui/MemoryPanel';
import { FlagsPanel, ExplainPanel, Controls } from './ui/Panels';
import { ValueTipProvider } from './ui/ValueTip';
import { lab, useLab } from './ui/store';
import { ErrorBoundary as EB } from './ui/ErrorBoundary';
import { useCompact } from './ui/useMedia';
import { PanZoom } from './ui/PanZoom';
import { Microscope, canMicroscope } from './ui/Microscope';
import { PredictCard } from './ui/Predict';
import { ExamView } from './ui/Exam';
import { LessonBar, CompareView } from './ui/Modes';
import { LaserPointer, Toast, exitPresent, enterPresent } from './ui/Present';
import { useRecorder, stopRecording } from './ui/recorder';

const Scene3D = lazy(() => import('./three/Scene3D'));
const Intro = lazy(() => import('./three/Intro'));

type Tab = 'code' | 'diagram' | 'memory' | 'flags';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'code', label: 'الكود', icon: 'M8 6l-6 6 6 6M16 6l6 6-6 6' },
  { id: 'diagram', label: 'المخطط', icon: 'M4 4h7v7H4zM13 13h7v7h-7zM11 7.5h4.5V13' },
  { id: 'memory', label: 'الذاكرة', icon: 'M4 6h16v12H4zM8 6v12M12 6v12M16 6v12' },
  { id: 'flags', label: 'الفلاكات', icon: 'M5 21V4M5 4h11l-2 4 2 4H5' },
];

function DiagramArea({ compact }: { compact: boolean }) {
  const L = useLab();
  const body = L.view3d ? (
    <Suspense fallback={<div className="scene-loading"><span className="spinner" /> يجري تحميل المشهد ثلاثي الأبعاد…</div>}>
      <Scene3D />
    </Suspense>
  ) : compact ? <PanZoom focusX={focusX(L)}><Diagram /></PanZoom> : <Diagram />;
  return (
    <section className={`panel diagram-panel ${L.view3d ? 'is-3d' : ''}`}>
      <div className="active-glow" aria-hidden />
      {L.dirty && <div className="dirty-note">صحّح الأخطاء في المحرر لتشغيل البرنامج.</div>}
      <ViewToolbar />
      <EB label="المخطط">{body}</EB>
    </section>
  );
}

/** x-center (0..1) of the units active in the current journey stage, for auto-pan on phones. */
const UNIT_X: Record<string, number> = { mem: 91, io: 91, bcu: 337, sigma: 330, queue: 790, decoder: 930, alu: 785, flags: 832 };
function focusX(L: ReturnType<typeof useLab>): number | undefined {
  if (!L.record || !L.stage || !L.animating) return undefined;
  const xs = [...flowsFor(L.record, L.stage).units].map((u) => {
    if (UNIT_X[u] !== undefined) return UNIT_X[u];
    if (u.startsWith('seg:') || u === 'reg:IP') return 500;
    if (/^reg:(SP|BP|SI|DI)$/.test(u)) return 580;
    if (u.startsWith('reg:')) return 390;
    return undefined;
  }).filter((x): x is number => x !== undefined);
  if (!xs.length) return undefined;
  return Math.round(((Math.min(...xs) + Math.max(...xs)) / 2) / 50) * 50 / 1000;
}

function ViewToolbar() {
  const L = useLab();
  const can = canMicroscope(L.record);
  return (
    <div className="view-toolbar">
      <div className="seg" role="radiogroup" aria-label="طريقة العرض">
        <button role="radio" aria-checked={!L.view3d} className={!L.view3d ? 'on' : ''} onClick={() => lab.setView3d(false)} title="مخطط ثنائي الأبعاد (D)">2D</button>
        <button role="radio" aria-checked={L.view3d} className={L.view3d ? 'on' : ''} onClick={() => lab.setView3d(true)} title="مجسّم ثلاثي الأبعاد (D)">3D</button>
      </div>
      <button className={`btn ghost micro-btn ${can ? 'ready' : ''}`} disabled={!can} onClick={() => lab.setMicroscope(true)}
        title={can ? 'افتح مجهر البتات (M)' : 'المجهر متاح بعد ADD و ADC و SUB و SBB و CMP و INC و DEC و NEG'}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="6" /><path d="M14.5 14.5L20 20M10 7v6M7 10h6" /></svg>
        <span>مجهر البتات</span>
      </button>
    </div>
  );
}

export default function App() {
  const L = useLab();
  const compact = useCompact();
  const [tab, setTab] = useState<Tab>('diagram');
  const [intro, setIntro] = useState(() => !new URLSearchParams(location.search).has('nointro'));
  const [arrive, setArrive] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.cm-editor') || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || intro || lab.askPredict || lab.mode === 'exam' || lab.mode === 'compare') return;
      const k = e.key.toLowerCase();
      if (e.key === ' ' || e.key === 'ArrowLeft') { e.preventDefault(); lab.forward(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); lab.back(); }
      else if (e.key === 'Escape') { if (lab.microscope) lab.setMicroscope(false); else if (lab.present) void exitPresent(); }
      else if (k === 'l') lab.setLaser(!lab.laser);
      else if (k === 't') lab.setTheme(lab.theme === 'dark' ? 'light' : 'dark');
      else if (k === 'f') { if (lab.present) void exitPresent(); else void enterPresent(); }
      else if (k === 's') lab.stageForward();
      else if (k === 'p') lab.togglePlay();
      else if (k === 'r') lab.reset();
      else if (k === 'd') lab.setView3d(!lab.view3d);
      else if (k === 'm') { if (lab.microscope) lab.setMicroscope(false); else if (canMicroscope(lab.record)) lab.setMicroscope(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [intro]);

  // badges on tabs: what changed in the current step
  const rec = L.record;
  const recorder = useRecorder();
  const badges: Partial<Record<Tab, string>> = {};
  if (L.dirty) badges.code = 'err';
  if (rec && !L.animating && rec.memDiff.length) badges.memory = 'mem';
  if (rec && !L.animating && rec.flagChanges.some((c) => c.before !== c.after)) badges.flags = 'flag';

  return (
    <ValueTipProvider>
      <div className={`app ${compact ? 'compact' : 'wide'} ${L.animating ? 'is-animating' : ''} ${L.dirty ? 'is-dirty' : ''} ${L.present ? 'present' : ''} ${arrive ? 'arrive' : ''} ${L.laser ? 'laser-on' : ''} mode-${L.mode}`}>
        <div className="bg-grid" aria-hidden />
        {!L.present && <Header compact={compact} />}
        {L.mode === 'lessons' && <LessonBar />}
        {L.mode === 'predict' && <PredictStrip />}
        {compact ? (
          <>
            <nav className="tabbar" role="tablist" aria-label="اللوحات">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
                  <span>{t.label}</span>
                  {badges[t.id] && <i className={`tab-badge ${badges[t.id]}`} />}
                  {tab === t.id && <motion.span layoutId="tab-ink" className="tab-ink" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                </button>
              ))}
            </nav>
            <main className="tabs-body">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab} className="tab-pane" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
                  {tab === 'code' && (
                    <section className="panel editor-panel">
                      <EB label="المحرر"><Editor /></EB>
                    </section>
                  )}
                  {tab === 'diagram' && <DiagramArea compact />}
                  {tab === 'memory' && (
                    <div className="side-col">
                      <EB label="الذاكرة"><MemoryPanel /></EB>
                      <EB label="المكدس"><StackTower /></EB>
                    </div>
                  )}
                  {tab === 'flags' && <EB label="الفلاكات"><FlagsPanel /></EB>}
                </motion.div>
              </AnimatePresence>
            </main>
            <EB label="الشرح"><ExplainPanel compact /></EB>
          </>
        ) : (
          <main className="layout">
            <section className="panel editor-panel">
              <header className="panel-head"><h2>البرنامج <small>Assembly</small></h2></header>
              <EB label="المحرر"><Editor /></EB>
            </section>
            <DiagramArea compact={false} />
            <div className="side-col">
              <EB label="الذاكرة"><MemoryPanel /></EB>
              <EB label="المكدس"><StackTower /></EB>
            </div>
            <EB label="الشرح"><ExplainPanel /></EB>
            <EB label="الفلاكات"><FlagsPanel /></EB>
          </main>
        )}
        <Controls compact={compact} />
        <PredictCard />
        {createPortal(<AnimatePresence>{L.mode === 'exam' && <ExamView key="exam" onClose={() => lab.setMode('explore')} />}</AnimatePresence>, document.body)}
        {createPortal(<AnimatePresence>{L.mode === 'compare' && <CompareView key="cmp" onClose={() => lab.setMode('explore')} />}</AnimatePresence>, document.body)}
        <LaserPointer />
        <Toast />
        {L.present && (
          <div className="present-bar">
            <button className="btn ghost" onClick={() => void exitPresent()}>✕ خروج من العرض</button>
            <button className={`btn ${L.laser ? 'on' : 'ghost'}`} onClick={() => lab.setLaser(!L.laser)}>🔴 الليزر (L)</button>
            <button className="btn ghost" onClick={() => lab.setTheme(L.theme === 'dark' ? 'light' : 'dark')}>{L.theme === 'dark' ? '☀️ فاتح' : '🌙 داكن'} (T)</button>
            <span className="present-keys">المسافة: التالي · ←/→ · D: 2D/3D · M: المجهر</span>
          </div>
        )}
        {recorder.recording && (
          <button className="rec-badge" onClick={stopRecording} aria-label="إيقاف التسجيل"><i /> REC <RecTimer since={recorder.startedAt} /> · إيقاف</button>
        )}
        {createPortal(<AnimatePresence>{L.microscope && L.record && <Microscope key="mic" rec={L.record} onClose={() => lab.setMicroscope(false)} />}</AnimatePresence>, document.body)}
        {intro && createPortal(
          <Suspense fallback={<div className="intro" />}>
            <Intro onDone={() => { setIntro(false); setArrive(true); setTimeout(() => setArrive(false), 1600); }} />
          </Suspense>,
          document.body,
        )}
      </div>
    </ValueTipProvider>
  );
}

function RecTimer({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(id); }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  return <span className="mono">{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>;
}

function PredictStrip() {
  const L = useLab();
  return (
    <div className="mode-strip predict-strip">
      <span>🔮 <b>توقّع أولًا:</b> قبل كل تعليمة ستتوقع القيم والفلاكات الجديدة، ثم تشاهد التنفيذ وتقارن.</span>
      <span className="mono score">{L.predictStats.right}/{L.predictStats.total}</span>
    </div>
  );
}
