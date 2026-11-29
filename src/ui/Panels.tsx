// Flags panel, explanation panel, controls, lecture-note card.
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Timeline } from './Timeline';
import { sfx } from './sound';
import { AnimatePresence, motion } from 'framer-motion';
import { useLab, lab } from './store';
import { hex, Val } from './ValueTip';
import { F, type FlagName } from '../core/types';
import { flagArabic } from '../core/explain';
import { Machine } from '../core/machine';
import type { Example } from '../lessons/examples';
import type { StepRecord } from '../core/types';

const BITS: (FlagName | null)[] = [null, null, null, null, 'OF', 'DF', 'IF', 'TF', 'SF', 'ZF', null, 'AF', null, 'PF', null, 'CF']; // bit 15 → 0
const DEBUG_SYM: Record<string, [string, string]> = {
  OF: ['NV', 'OV'], DF: ['UP', 'DN'], IF: ['DI', 'EI'], SF: ['PL', 'NG'], ZF: ['NZ', 'ZR'], AF: ['NA', 'AC'], PF: ['PO', 'PE'], CF: ['NC', 'CY'],
};
const FIXED: Record<number, number> = { 15: 1, 14: 1, 13: 1, 12: 1, 5: 0, 3: 0, 1: 1 };

export function FlagsPanel() {
  const L = useLab();
  const cpu = L.viewCpu();
  const rec = L.record;
  const showChange = rec && L.reached('flags');
  const changes = new Map(showChange ? rec!.flagChanges.map((c) => [c.flag, c]) : []);
  return (
    <section className="panel flags-panel">
      <header className="panel-head">
        <h2>FLAGS <small>مسجّل الفلاكات</small></h2>
        <Val v={cpu.flags} w={16} label="FLAGS" className="muted">{hex(cpu.flags)}H</Val>
      </header>
      <div className="flag-bits" dir="ltr">
        {BITS.map((f, i) => {
          const bit = 15 - i;
          if (!f) {
            return (
              <div key={bit} className="fbit reserved" title={`البت ${bit} محجوز: قيمته دائمًا ${FIXED[bit] ?? 0} في 8086`}>
                <span className="fnum mono">{bit}</span>
                <span className="fval mono">{FIXED[bit] ?? 0}</span>
                <span className="fname">—</span>
              </div>
            );
          }
          const u = (cpu.undef >> F[f]) & 1;
          const v = (cpu.flags >> F[f]) & 1;
          const ch = changes.get(f);
          const flipped = ch && ch.before !== ch.after;
          return (
            <div key={bit} className={`fbit ${u ? 'u' : v ? 'on' : ''} ${ch ? 'affected' : ''} ${flipped ? 'flipped' : ''}`}
              title={`${f}: ${flagArabic(f)}${ch ? '\n' + ch.reason : ''}`}
              onClick={() => !u && lab.editFlag(f, v ? 0 : 1)}>
              <span className="fnum mono">{bit}</span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={u ? 'u' : v} className="fval mono"
                  initial={{ rotateX: -90, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} exit={{ rotateX: 90, opacity: 0 }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}>
                  {u ? '?' : v}
                </motion.span>
              </AnimatePresence>
              <span className="fname">{f}</span>
              {DEBUG_SYM[f] && <span className="fsym mono">{u ? '??' : DEBUG_SYM[f][v]}</span>}
            </div>
          );
        })}
      </div>
      <div className="flag-reasons">
        {showChange && rec!.flagChanges.length ? (
          rec!.flagChanges.filter((c) => ['CF', 'ZF', 'SF', 'OF', 'AF', 'PF'].includes(c.flag) || c.before !== c.after).slice(0, 6).map((c) => (
            <div key={c.flag} className={`reason ${c.before !== c.after ? 'chg' : ''}`}>
              <b className="mono">{c.flag}={c.after === 'U' ? '?' : c.after}</b>
              <span>{c.reason}</span>
            </div>
          ))
        ) : (
          <div className="reason muted">{rec ? `${rec.instr.mnemonic} لا تغيّر الفلاكات.` : 'انقر على أي فلاك لتغييره يدويًا.'}</div>
        )}
      </div>
    </section>
  );
}

const STAGE_ORDER = ['fetch', 'decode', 'ea', 'read', 'alu', 'write', 'flags', 'ip'] as const;
const STAGE_AR: Record<string, string> = { fetch: 'الجلب', decode: 'الفك', ea: 'العنوان', read: 'القراءة', alu: 'التنفيذ', write: 'الكتابة', flags: 'الفلاكات', ip: 'IP', error: 'خطأ' };

export function ExplainPanel({ compact }: { compact?: boolean }) {
  const L = useLab();
  const [open, setOpen] = useState(false);
  const rec = L.record;
  const stages = L.stages;
  const cur = L.stage;
  const ex = L.example;
  return (
    <section className={`panel explain-panel ${compact ? 'compact' : ''} ${open ? 'open' : ''}`} onClick={compact ? () => setOpen(!open) : undefined}>
      <div className="journey" role="list">
        {STAGE_ORDER.filter((k) => !(L.fast && (k === 'fetch' || k === 'decode'))).map((k) => {
          const present = stages.some((s) => s.kind === k);
          const isCur = cur?.kind === k && L.animating;
          const done = rec && present && (!L.animating || L.reached(k)) && !isCur;
          return (
            <button key={k} role="listitem" className={`jstep ${present ? '' : 'absent'} ${isCur ? 'cur' : ''} ${done ? 'done' : ''}`}
              onClick={() => { if (!rec || !present) return; const i = stages.findIndex((s) => s.kind === k); lab.stageIdx = i; lab.emit(); }}>
              <span className="jdot" />{STAGE_AR[k]}
            </button>
          );
        })}
      </div>
      <div className="explain-body">
        <AnimatePresence mode="wait">
          {rec && cur ? (
            <motion.div key={`${rec.index}-${cur.kind}-${L.animating}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22 }}>
              {L.animating ? (
                <>
                  <div className="ex-main">
                    <div className="ex-txt">
                      <h3><span className="mono instr-chip">{rec.text}</span> {cur.title}</h3>
                      <p className="explain-text">{cur.text}</p>
                    </div>
                    {cur.detail && <div className="calc mono" dir="ltr">{cur.detail.map((d, i) => <div key={i}>{d}</div>)}</div>}
                  </div>
                </>
              ) : (
                <Summary rec={rec} />
              )}
            </motion.div>
          ) : (
            <motion.div key="intro" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <h3>{ex ? ex.title : 'جاهز للتنفيذ'}</h3>
              <p className="explain-text">{ex ? ex.summary : 'اكتب برنامجك أو اختر مثالًا من المحاضرات، ثم اضغط «خطوة» أو المسافة.'}</p>
              {ex?.illustrative && <p className="illustrative"><b>قيم توضيحية:</b> {ex.illustrative}</p>}
            </motion.div>
          )}
        </AnimatePresence>
        {ex?.lectureNote && <LectureNote ex={ex} />}
      </div>
    </section>
  );
}

function Summary({ rec }: { rec: StepRecord }) {
  const L = useLab();
  const stages = L.stagesOf(rec);
  const key = stages.filter((s) => s.kind === 'alu' || s.kind === 'write' || s.kind === 'ea' || s.kind === 'error');
  return (
    <>
      <div className="ex-main"><div className="ex-txt">
      <h3><span className="mono instr-chip">{rec.text}</span> {rec.error ? 'توقف التنفيذ' : 'اكتملت التعليمة'}</h3>
      {key.map((s, i) => (
        <p key={i} className={`explain-text ${s.kind === 'error' ? 'err' : ''}`}><b>{STAGE_AR[s.kind] ?? s.title}:</b> {s.text.split('\n').join(' · ')}</p>
      ))}
      {L.example?.illustrative && <p className="illustrative"><b>قيم توضيحية:</b> {L.example.illustrative}</p>}
      </div>
      {rec.ea && !L.example?.lectureNote && <div className="calc mono" dir="ltr">{stages.find((s) => s.kind === 'ea')?.detail?.map((d, i) => <div key={i}>{d}</div>)}</div>}
      </div>
    </>
  );
}

function runToEnd(code: string) {
  const m = new Machine();
  m.load(code);
  m.run();
  return m;
}

function LectureNote({ ex }: { ex: Example }) {
  const note = ex.lectureNote!;
  const [real, lect] = useMemo(() => [runToEnd(ex.code), runToEnd(note.lectureCode)], [ex.code, note.lectureCode]);
  const col = (m: Machine, label: string, cls: string) => {
    const r = m.trace[0];
    return (
      <div className={`ln-col ${cls}`}>
        <h4>{label}</h4>
        <div className="ln-vals mono" dir="ltr">
          {r?.ea && <span>PA = <b>{hex(r.ea.phys, 20)}H</b></span>}
          {r?.regWrites.map((w) => <span key={w.name}>{w.name} = <b>{hex(w.after)}H</b></span>)}
        </div>
      </div>
    );
  };
  return (
    <motion.div className="lecture-note" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <p className="ln-text" title={note.text}>⚠️ {note.text}</p>
      <div className="ln-cols">
        {col(lect, note.lectureLabel, 'lecture')}
        {col(real, note.realLabel, 'real')}
      </div>
      <p className="ln-hint">في الامتحان: إن طُلب «حسب المحاضرة» فاكتب نتيجة DS. والصحيح تقنيًا SS.</p>
    </motion.div>
  );
}

// ── controls ────────────────────────────────────────────────
const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
export const ICONS = {
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  // RTL: "forward" points left
  fwd: 'M15 18l-6-6 6-6',
  back: 'M9 18l6-6-6-6',
  stage: 'M13 17l-5-5 5-5M19 17l-5-5 5-5',
  play: 'M7 4v16l13-8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  sound: 'M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  mute: 'M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};

export function Controls({ compact }: { compact?: boolean }) {
  const L = useLab();
  const [menu, setMenu] = useState(false);
  const soundOn = useSyncExternalStore(sfx.subscribe, () => sfx.enabled);
  const total = L.m.trace.length;
  const end = L.m.atEnd && !L.animating;
  const status = L.dirty ? <span className="bad">صحّح الأخطاء أولًا</span> : (
    <>خطوة <b>{L.m.cursor}</b> / {total} {end && <span className="done-tag">{L.m.error ? 'توقف بخطأ' : L.m.halted ? 'HLT' : 'انتهى'}</span>}</>
  );
  const settings = (
    <>
      <label className="speed">
        <span>السرعة</span>
        <input type="range" min={0.25} max={4} step={0.25} value={L.speed} onChange={(e) => lab.setSpeed(Number(e.target.value))} aria-label="السرعة" />
        <b className="mono">{L.speed}×</b>
      </label>
      <button className={`btn toggle ${L.fast ? 'on' : 'ghost'}`} onClick={() => lab.setFast(!L.fast)} title="عرض سريع: يتخطى الجلب والفك">
        <Icon d={ICONS.bolt} /> <span>عرض سريع</span>
      </button>
      <button className={`btn toggle ${soundOn ? 'on' : 'ghost'}`} onClick={() => sfx.setEnabled(!soundOn)} title="الأصوات" aria-pressed={soundOn}>
        <Icon d={soundOn ? ICONS.sound : ICONS.mute} /> <span>{soundOn ? 'الصوت' : 'صامت'}</span>
      </button>
    </>
  );
  const main = (
    <>
      <button className="btn ghost" onClick={() => lab.reset()} title="إعادة (R)" disabled={L.dirty} aria-label="إعادة"><Icon d={ICONS.reset} /> <span className="lbl">إعادة</span></button>
      <button className="btn ghost" onClick={() => lab.back()} disabled={L.m.cursor === 0 && !L.animating} title="خطوة للخلف (→)" aria-label="للخلف"><Icon d={ICONS.back} /> <span className="lbl">للخلف</span></button>
      <button className="btn primary step-btn" onClick={() => lab.forward()} disabled={L.dirty || (end && !L.animating)} title="خطوة للأمام (المسافة أو ←)">
        <span>خطوة</span> <Icon d={ICONS.fwd} />
      </button>
      <button className="btn ghost" onClick={() => lab.stageForward()} disabled={L.dirty || (end && !L.animating)} title="المرحلة التالية داخل التعليمة (S)" aria-label="مرحلة">
        <span className="lbl">مرحلة</span> <Icon d={ICONS.stage} />
      </button>
      <button className={`btn ${L.playing ? 'on' : 'ghost'}`} onClick={() => lab.togglePlay()} disabled={L.dirty} title="تشغيل تلقائي (P)" aria-label={L.playing ? 'إيقاف' : 'تشغيل'}>
        <Icon d={L.playing ? ICONS.pause : ICONS.play} /> <span className="lbl">{L.playing ? 'إيقاف' : 'تشغيل'}</span>
      </button>
    </>
  );
  if (compact) {
    return (
      <div className="controls compact">
        <div className="ctl-row tl-row"><Timeline compact /><span className="ctl-status mono">{status}</span></div>
        <div className="ctl-row">
          {main}
          <button className={`btn ghost ${menu ? 'on' : ''}`} onClick={() => setMenu(!menu)} aria-label="الإعدادات" aria-expanded={menu}><Icon d={ICONS.gear} /></button>
        </div>
        <AnimatePresence>
          {menu && (
            <motion.div className="ctl-sheet" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>
              {settings}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }
  return (
    <div className="controls">
      <div className="ctl-group">{main}</div>
      <Timeline />
      <div className="ctl-group ctl-settings">{settings}</div>
      <div className="ctl-status mono">{status}</div>
    </div>
  );
}
