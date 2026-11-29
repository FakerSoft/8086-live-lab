import LZ from 'lz-string';
export const encodeSource = (s: string) => LZ.compressToEncodedURIComponent(s);
export const decodeSource = (s: string): string | null => { try { return LZ.decompressFromEncodedURIComponent(s) || null; } catch { return null; } };
