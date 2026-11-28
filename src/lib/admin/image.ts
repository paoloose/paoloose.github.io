// Read image dimensions in the browser and optionally downscale/re-encode before upload.
import { slugify } from './ui';

export type Format = 'keep' | 'image/jpeg' | 'image/webp';
export interface Prepared { blob: Blob; width: number; height: number; filename: string }

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };

async function dims(file: Blob): Promise<{ w: number; h: number; bmp?: ImageBitmap }> {
  if ('createImageBitmap' in window && file.type !== 'image/svg+xml') {
    try { const bmp = await createImageBitmap(file); return { w: bmp.width, h: bmp.height, bmp }; } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight };
  } finally { URL.revokeObjectURL(url); }
}

export function uniqueName(name: string, type: string) {
  const base = slugify(name.replace(/\.[^.]+$/, '')) || 'image';
  return `${Date.now().toString(36)}-${base.slice(0, 48)}.${EXT[type] ?? (name.split('.').pop() || 'bin')}`;
}

/**
 * `max` is the longest side in px (0 = never resize). Animated GIFs and SVGs are never re-encoded.
 * With format 'keep', a resized PNG stays PNG and anything else becomes JPEG.
 */
export async function prepareImage(file: File, max = 2400, format: Format = 'keep', quality = 0.86): Promise<Prepared> {
  const { w, h, bmp } = await dims(file);
  const scale = max && Math.max(w, h) > max ? max / Math.max(w, h) : 1;
  const passthrough = file.type === 'image/gif' || file.type === 'image/svg+xml';
  const reencode = !passthrough && (scale < 1 || format !== 'keep') && Boolean(bmp);
  if (!reencode) { bmp?.close(); return { blob: file, width: w, height: h, filename: uniqueName(file.name, file.type) }; }
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp!, 0, 0, W, H);
  bmp!.close();
  const type = format !== 'keep' ? format : file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image'))), type, quality));
  // keep the original when re-encoding did not help and no resize was needed
  if (scale === 1 && format === 'keep' && blob.size >= file.size) return { blob: file, width: w, height: h, filename: uniqueName(file.name, file.type) };
  return { blob, width: W, height: H, filename: uniqueName(file.name, blob.type || type) };
}

export const isImage = (f: File) => /^image\//.test(f.type);
