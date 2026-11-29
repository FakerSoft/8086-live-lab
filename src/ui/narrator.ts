// Reads explanations aloud. Default: the browser's Web Speech API (Arabic voice if available).
// To switch to pre-recorded audio later, implement `Narrator` and call setNarrator().
export interface Narrator {
  readonly available: boolean;
  speak(text: string): void;
  stop(): void;
}

/** Make symbols speakable: "0124H" → "0124 هيكس", "AL ← 38H" etc. */
export function speakable(text: string): string {
  return text
    .replace(/\b([0-9A-F]+)H\b/g, (_, h: string) => `${h.split('').join(' ')} هيكس`)
    .replace(/←/g, ' تصبح ')
    .replace(/×/g, ' ضرب ')
    .replace(/[=]/g, ' يساوي ')
    .replace(/\s+/g, ' ');
}

class WebSpeechNarrator implements Narrator {
  private voice: SpeechSynthesisVoice | null = null;
  get available() { return typeof window !== 'undefined' && 'speechSynthesis' in window; }
  constructor() {
    if (!this.available) return;
    const pick = () => {
      const vs = speechSynthesis.getVoices();
      this.voice = vs.find((v) => v.lang === 'ar-SA') ?? vs.find((v) => v.lang.startsWith('ar')) ?? null;
    };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
  }
  speak(text: string) {
    if (!this.available) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    u.lang = this.voice?.lang ?? 'ar-SA';
    if (this.voice) u.voice = this.voice;
    u.rate = 1;
    speechSynthesis.speak(u);
  }
  stop() { if (this.available) speechSynthesis.cancel(); }
}

let current: Narrator = new WebSpeechNarrator();
export const narrator: Narrator = {
  get available() { return current.available; },
  speak: (t) => current.speak(t),
  stop: () => current.stop(),
};
export function setNarrator(n: Narrator) { current.stop(); current = n; }
