// Lab store: owns the Machine, the source, and the instruction-journey animation.
import { useSyncExternalStore } from 'react';
import { Machine } from '../core/machine';
import { explainStep, type Stage } from '../core/explain';
import type { AsmResult } from '../core/assembler';
import type { CpuSnapshot, StepRecord } from '../core/types';
import { EXAMPLES, type Example } from '../lessons/examples';
import { sfx } from './sound';
import { narrator } from './narrator';

export type Mode = 'explore' | 'predict' | 'lessons' | 'exam' | 'compare';

const BASE_STAGE_MS = 900;

class Lab {
  m = new Machine();
  source = '';
  asm: AsmResult | null = null;
  example: Example | undefined;
  /** stage being shown for the current record; -1 = idle (record fully applied) */
  stageIdx = -1;
  playing = false;
  speed = 1;
  fast = false;
  version = 0;
  /** UI: bit microscope open, 3D view, cinematic intro */
  microscope = false;
  /** learning mode */
  mode: Mode = 'explore';
  /** predict-first: the card is open for the next step / the answer was given */
  askPredict = false;
  private predictOk = false;
  predictStats = { right: 0, total: 0 };
  /** presentation */
  present = false;
  laser = false;
  theme: 'dark' | 'light' = (typeof localStorage !== 'undefined' && localStorage.getItem('lab.theme') === 'light') ? 'light' : 'dark';
  narrate = false;
  toast: { text: string; id: number } | null = null;
  view3d = false;
  /** lab-bench view: logic analyzer (and, next, the breadboard) */
  bench = false;
  /** last error-free program actually loaded */
  loadedSource = '';
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stageCache = new WeakMap<StepRecord, Stage[]>();

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getVersion = () => this.version;
  emit() { this.version++; this.listeners.forEach((f) => f()); }

  // ── program ──────────────────────────────────────────────
  setSource(src: string, example?: Example) {
    this.source = src;
    this.example = example ?? (this.example && this.example.code === src ? this.example : undefined);
    this.stop();
    const m = new Machine();
    const res = m.load(src);
    this.asm = res;
    if (res.ok) { this.m = m; this.loadedSource = src; this.stageIdx = -1; this.precompute(); }
    this.emit();
  }
  /** Run the whole program ahead so the time machine can scrub anywhere; keep the cursor. */
  precompute() {
    const k = this.m.cursor;
    this.m.run(5000);
    this.m.seek(k);
  }
  loadExample(id: string) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (ex) this.setSource(ex.code, ex);
  }
  get dirty() { return this.source !== this.loadedSource || !this.asm?.ok; }

  // ── current record / stages ───────────────────────────────
  get record(): StepRecord | undefined { return this.m.cursor > 0 ? this.m.trace[this.m.cursor - 1] : undefined; }
  stagesOf(r: StepRecord): Stage[] {
    let s = this.stageCache.get(r);
    if (!s) { s = explainStep(r); this.stageCache.set(r, s); }
    return this.fast ? s.filter((x) => x.kind !== 'fetch' && x.kind !== 'decode') : s;
  }
  get stages(): Stage[] { return this.record ? this.stagesOf(this.record) : []; }
  get stage(): Stage | undefined {
    const st = this.stages;
    if (!st.length) return undefined;
    return st[this.stageIdx < 0 ? st.length - 1 : this.stageIdx];
  }
  get animating() { return this.stageIdx >= 0; }

  /** Has the animation reached a stage of this kind (or is idle)? */
  reached(kind: Stage['kind']): boolean {
    if (!this.animating) return true;
    const st = this.stages;
    const idx = st.findIndex((s) => s.kind === kind);
    if (idx < 0) {
      // stage absent (e.g. no flags) → treat as reached once we pass the order point
      const order: Stage['kind'][] = ['fetch', 'decode', 'ea', 'read', 'alu', 'write', 'flags', 'ip', 'error'];
      const cur = order.indexOf(st[this.stageIdx].kind);
      return cur >= order.indexOf(kind);
    }
    return this.stageIdx >= idx;
  }

  /** CPU state to display: during the journey, values appear when their stage is reached. */
  viewCpu(): CpuSnapshot {
    const r = this.record;
    const now = this.m.snapshot();
    if (!r || !this.animating) return now;
    const wrote = this.reached('write');
    const flagged = this.reached('flags');
    const ipd = this.reached('ip');
    return {
      regs: wrote ? r.after.regs : r.before.regs,
      sregs: wrote ? r.after.sregs : r.before.sregs,
      ip: ipd ? r.after.ip : r.before.ip,
      flags: flagged ? r.after.flags : r.before.flags,
      undef: flagged ? r.after.undef : r.before.undef,
    };
  }
  /** Memory byte as displayed (before-value until the write stage). */
  viewByte(addr: number): number {
    const r = this.record;
    if (r && this.animating && !this.reached('write')) {
      const d = r.memDiff.find((x) => x.addr === addr);
      if (d) return d.before;
    }
    return this.m.mem.read8(addr);
  }

  // ── controls ─────────────────────────────────────────────
  private stageMs() { return BASE_STAGE_MS / this.speed; }
  private schedule(fn: () => void, ms: number) { clearTimeout(this.timer); this.timer = setTimeout(fn, ms); }

  private onStage() {
    const r = this.record, st = this.stage;
    if (!r || !st || !this.animating) return;
    if (this.narrate) narrator.speak(`${st.title}. ${st.text}`);
    if (st.kind === 'fetch' || (this.fast && this.stageIdx === 0)) sfx.play('tick');
    else if ((st.kind === 'read' || st.kind === 'write') && r.bus.some((b) => b.kind.startsWith('mem') || b.kind.startsWith('io'))) sfx.play('whoosh');
    else if (st.kind === 'flags' && r.flagChanges.some((c) => c.before !== c.after)) sfx.play('flag');
    else if (st.kind === 'error') sfx.play('error');
  }
  private tick = () => {
    const st = this.stages;
    if (this.stageIdx >= 0 && this.stageIdx < st.length - 1) {
      this.stageIdx++;
      this.onStage();
      this.emit();
      this.schedule(this.tick, this.stageMs());
      return;
    }
    // journey finished
    this.stageIdx = -1;
    this.emit();
    if (this.playing) {
      if (this.m.atEnd) { this.playing = false; this.emit(); return; }
      this.schedule(() => this.forward(), this.stageMs() * 0.6);
    }
  };

  /** The record the next step will produce (the program is precomputed). */
  get nextRecord(): StepRecord | undefined { return this.m.trace[this.m.cursor]; }

  forward() {
    if (this.mode === 'predict' && !this.animating && !this.predictOk && !this.dirty && this.nextRecord) {
      this.playing = false;
      this.askPredict = true;
      this.emit();
      return;
    }
    this.predictOk = false;
    if (this.dirty) return;
    if (this.animating) { // finish the current journey instantly
      clearTimeout(this.timer); this.stageIdx = -1; this.emit();
      if (this.playing) this.schedule(() => this.forward(), this.stageMs() * 0.6);
      return;
    }
    const r = this.m.step();
    if (!r) { this.playing = false; this.emit(); return; }
    this.stageIdx = 0;
    this.onStage();
    this.emit();
    this.schedule(this.tick, this.stageMs());
  }
  back() {
    clearTimeout(this.timer);
    this.playing = false;
    if (this.animating) { this.stageIdx = -1; this.m.back(); this.emit(); return; }
    this.m.back();
    this.emit();
  }
  /** Next / previous stage inside the current journey (finer than an instruction). */
  stageForward() {
    if (this.animating) {
      clearTimeout(this.timer);
      if (this.stageIdx < this.stages.length - 1) { this.stageIdx++; this.onStage(); } else this.stageIdx = -1;
      this.emit();
      return;
    }
    if (this.dirty) return;
    const r = this.m.step();
    if (r) { this.stageIdx = 0; this.onStage(); this.emit(); }
  }
  reset() {
    this.stop();
    if (this.dirty) return;
    this.m.seek(0);
    this.stageIdx = -1;
    this.emit();
  }
  seek(n: number) {
    this.stop();
    this.stageIdx = -1;
    this.m.seek(n);
    this.emit();
  }
  play() {
    if (this.dirty) return;
    if (this.m.atEnd) this.m.seek(0);
    this.playing = true;
    this.emit();
    if (!this.animating) this.forward();
  }
  stop() { clearTimeout(this.timer); if (this.playing) { this.playing = false; } if (this.stageIdx >= 0) this.stageIdx = -1; }
  pause() { this.stop(); this.emit(); }
  togglePlay() { if (this.playing) this.pause(); else this.play(); }
  setSpeed(s: number) { this.speed = s; this.emit(); }
  setFast(f: boolean) { this.fast = f; if (this.stageIdx >= this.stages.length) this.stageIdx = this.stages.length - 1; this.emit(); }

  // ── edits from the UI ────────────────────────────────────
  editByte(addr: number, v: number) { this.stop(); this.m.pokeByte(addr, v); this.precompute(); this.emit(); }
  editReg(name: string, v: number) { this.stop(); this.m.pokeReg(name, v); this.precompute(); this.emit(); }
  editFlag(f: Parameters<Machine['pokeFlag']>[0], v: 0 | 1) { this.stop(); this.m.pokeFlag(f, v); this.precompute(); this.emit(); }
  setMicroscope(v: boolean) { this.microscope = v; this.emit(); }
  setView3d(v: boolean) { this.view3d = v; this.bench = false; this.emit(); }
  setBench(v: boolean) { this.bench = v; this.emit(); }
  setMode(m: Mode) { this.stop(); this.mode = m; this.askPredict = false; this.predictOk = false; if (m === 'predict') this.predictStats = { right: 0, total: 0 }; this.emit(); }
  /** called by the predict card after the student answered */
  answerPredict(correct: boolean) { this.predictStats.total++; if (correct) this.predictStats.right++; this.emit(); }
  continueAfterPredict() { this.askPredict = false; this.predictOk = true; this.forward(); }
  cancelPredict() { this.askPredict = false; this.emit(); }
  setPresent(v: boolean) { this.present = v; if (!v) this.laser = false; this.emit(); }
  setLaser(v: boolean) { this.laser = v; this.emit(); }
  setTheme(t: 'dark' | 'light') { this.theme = t; localStorage.setItem('lab.theme', t); document.documentElement.dataset.theme = t; this.emit(); }
  setNarrate(v: boolean) { this.narrate = v; if (!v) narrator.stop(); this.emit(); }
  notify(text: string) { const id = Date.now(); this.toast = { text, id }; this.emit(); setTimeout(() => { if (this.toast?.id === id) { this.toast = null; this.emit(); } }, 2800); }
}

export const lab = new Lab();
(globalThis as { lab?: Lab }).lab = lab; // handy for debugging in the console

export function useLab() {
  useSyncExternalStore(lab.subscribe, lab.getVersion);
  return lab;
}
