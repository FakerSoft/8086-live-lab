// Record the program's execution as a WebM video (screen capture of this tab).
// Falls back to the 3D canvas stream when screen capture isn't available.
import { useSyncExternalStore } from 'react';
import { lab } from './store';

type State = { recording: boolean; startedAt: number };
let state: State = { recording: false, startedAt: 0 };
const subs = new Set<() => void>();
const set = (s: State) => { state = s; subs.forEach((f) => f()); };
let rec: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let watch: ReturnType<typeof setInterval> | undefined;

export const canScreenRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== 'undefined';

export function useRecorder() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
}

function pickMime() {
  for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']) if (MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

/** Start recording; if `autoRun`, rewind and play the whole program, then stop by itself. */
export async function startRecording(autoRun = true) {
  if (state.recording) return;
  try {
    if (canScreenRecord()) {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 60 },
        audio: false,
        // Chrome: offer this tab first
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      } as DisplayMediaStreamOptions);
    } else {
      const canvas = document.querySelector('.scene3d canvas') as HTMLCanvasElement | null;
      if (!canvas || typeof MediaRecorder === 'undefined') {
        lab.notify('التسجيل غير مدعوم في متصفح هذا الجهاز. استخدم تسجيل الشاشة المدمج في جوالك.');
        return;
      }
      stream = canvas.captureStream(60);
      lab.notify('يُسجَّل المشهد ثلاثي الأبعاد فقط، لأن تسجيل الشاشة غير مدعوم هنا.');
    }
  } catch {
    lab.notify('أُلغي التسجيل.');
    return;
  }
  const mime = pickMime();
  const chunks: Blob[] = [];
  rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mime || 'video/webm' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `8086-lab-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${mime.includes('mp4') ? 'mp4' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    lab.notify('حُفظ الفيديو في التنزيلات.');
    set({ recording: false, startedAt: 0 });
  };
  stream.getVideoTracks()[0]?.addEventListener('ended', stopRecording);
  rec.start(250);
  set({ recording: true, startedAt: Date.now() });
  if (autoRun && !lab.dirty) {
    lab.seek(0);
    setTimeout(() => lab.play(), 600);
    clearInterval(watch);
    watch = setInterval(() => {
      if (!lab.playing && !lab.animating && lab.m.atEnd) { clearInterval(watch); setTimeout(stopRecording, 1500); }
    }, 300);
  }
}

export function stopRecording() {
  clearInterval(watch);
  if (rec && rec.state !== 'inactive') rec.stop();
}
