// Subtle UI sound design, synthesized with Web Audio (no files). Can be muted; state persists.
// To use recorded files later, implement `SoundBank` with <audio>/AudioBuffer playback and call setBank().
export type SoundName = 'tick' | 'whoosh' | 'flag' | 'success' | 'error' | 'carry';

export interface SoundBank { play(name: SoundName, opts?: { pitch?: number }): void }

let ctx: AudioContext | null = null;
let enabled = typeof localStorage !== 'undefined' ? localStorage.getItem('lab.sound') !== 'off' : true;
const listeners = new Set<() => void>();

function ac(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, from: number, to: number) {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
}

const synth: SoundBank = {
  play(name, opts) {
    const p = opts?.pitch ?? 1;
    switch (name) {
      case 'tick': tone(1800 * p, 0.035, 'sine', 0.05); break;
      case 'whoosh': noise(0.28, 0.05, 600, 3200); break;
      case 'flag': tone(660 * p, 0.12, 'triangle', 0.06); tone(990 * p, 0.12, 'triangle', 0.035, 0.05); break;
      case 'carry': tone(1200 * p, 0.06, 'sine', 0.04, 0, 1700 * p); break;
      case 'success': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.06, i * 0.08)); break;
      case 'error': tone(220, 0.18, 'sawtooth', 0.03, 0, 160); break;
    }
  },
};
let bank: SoundBank = synth;

export const sfx = {
  get enabled() { return enabled; },
  setEnabled(v: boolean) {
    enabled = v;
    localStorage.setItem('lab.sound', v ? 'on' : 'off');
    listeners.forEach((f) => f());
  },
  subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
  setBank(b: SoundBank) { bank = b; },
  play(name: SoundName, opts?: { pitch?: number }) { if (enabled) try { bank.play(name, opts); } catch { /* audio unavailable */ } },
  tick() { this.play('tick'); },
};
