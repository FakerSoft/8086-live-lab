// Share: the program lives inside the URL (#code=…, lz-string compressed).
import { encodeSource, decodeSource } from './shareCodec';
import { lab } from './store';

export function shareUrl(source: string): string {
  const base = location.href.split('#')[0];
  return `${base}#code=${encodeSource(source)}`;
}

export function sourceFromUrl(): string | null {
  const m = /[#&]code=([^&]+)/.exec(location.hash);
  if (!m) return null;
  return decodeSource(m[1]);
}

export async function shareProgram() {
  const url = shareUrl(lab.source);
  history.replaceState(null, '', url);
  const title = lab.example ? `مختبر 8086 حي · ${lab.example.title}` : 'مختبر 8086 حي · برنامجي';
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return; } catch { /* cancelled */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    lab.notify('نُسخ رابط البرنامج. من يفتحه يرى نفس البرنامج جاهزًا.');
  } catch {
    lab.notify('الرابط في شريط العنوان الآن، انسخه من هناك.');
  }
}
