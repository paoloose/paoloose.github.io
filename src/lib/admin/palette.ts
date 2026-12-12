// Color for the gallery: a few dominant colors per photo (stored with it), a "signature" of how the
// whole photo reads, and where a new photo belongs so the gallery keeps flowing by color.

type RGB = [number, number, number];

const hex = ([r, g, b]: RGB) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgbOf = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

type Source = CanvasImageSource & { width: number; height: number };

/** The pixels of a photo, shrunk to at most 96 px a side. */
export function pixels(src: Source): RGB[] {
  const scale = Math.min(1, 96 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale)), h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const px: RGB[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 128) px.push([d[i]!, d[i + 1]!, d[i + 2]!]);
  return px;
}

/** Up to `k` dominant colors (#rrggbb), most common first. */
export function palette(px: RGB[], k = 6): string[] {
  if (!px.length) return [];

  // k-means, seeded with the farthest-point rule so it is deterministic
  const cent: RGB[] = [px[Math.floor(px.length / 2)]!];
  const d2 = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  while (cent.length < Math.min(k, px.length)) {
    let best = px[0]!, bd = -1;
    for (const p of px) { const m = Math.min(...cent.map((q) => d2(p, q))); if (m > bd) { bd = m; best = p; } }
    cent.push([...best]);
  }
  const assign = new Array<number>(px.length).fill(0);
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => {
      let bi = 0, bd = Infinity;
      cent.forEach((q, j) => { const v = d2(p, q); if (v < bd) { bd = v; bi = j; } });
      assign[i] = bi;
      const s = sum[bi]!; s[0]! += p[0]; s[1]! += p[1]; s[2]! += p[2]; s[3]! += 1;
    });
    sum.forEach((s, j) => { if (s[3]) cent[j] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!]; });
  }
  const counts = cent.map((_, j) => assign.filter((a) => a === j).length);
  return cent.map((q, j) => ({ q, n: counts[j]! })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => hex(x.q));
}

function oklab(rgb: RGB): [number, number, number] {
  const [r, g, b] = rgb.map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as RGB;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459085 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Bump when `signature` changes, so cached ones are recomputed. */
export const SIGNATURE_VERSION = 1;
export type Signature = number[];

// How much each trait counts. Tuned on the hand-made order of Nov 2026: each of those photos was taken
// out and placed again, and these weights put most of them back within two spots.
const W = { light: 0.6, spread: 0.5, cast: 4, tone: 0.3, hue: 2.5 };
const HUES = 8;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * How a photo reads at a glance, as a point in space: close points look alike. Every trait is averaged
 * over the whole photo, so a big blue sky counts as much as it takes up, unlike in a list of colors.
 */
export function signature(px: RGB[]): Signature {
  if (!px.length) return [];
  let L = 0, A = 0, B = 0, warm = 0, cool = 0, red = 0, green = 0;
  const hue = new Array<number>(HUES).fill(0), lights: number[] = [];
  for (const p of px) {
    const [l, a, b] = oklab(p);
    lights.push(l);
    L += l; A += a; B += b;
    warm += clamp(b / 0.06); cool += clamp(-b / 0.04); red += clamp(a / 0.06); green += clamp(-a / 0.05);
    // only colors one can actually see have a hue: grays and near-blacks don't count
    const seen = clamp((Math.hypot(a, b) - 0.03) / 0.05) * clamp((l - 0.2) / 0.15);
    if (!seen) continue;
    const angle = Math.atan2(b, a);
    for (let i = 0; i < HUES; i++) hue[i]! += seen * Math.max(0, Math.cos(angle - (i * 2 * Math.PI) / HUES)) ** 3;
  }
  lights.sort((x, y) => x - y);
  const at = (q: number) => lights[Math.round(q * (lights.length - 1))]!;
  const n = px.length;
  return [
    W.light * L / n,
    ...[0.1, 0.5, 0.9].map((q) => W.spread * at(q)),
    W.cast * A / n, W.cast * B / n,
    ...[warm, cool, red, green].map((v) => W.tone * v / n),
    ...hue.map((v) => W.hue * v / n),
  ].map((v) => Math.round(v * 1e4) / 1e4);
}

/** A rough signature from a stored palette, for a photo whose file can't be read. */
export const paletteSignature = (colors: string[]): Signature => signature(colors.map(rgbOf));

/**
 * Where a photo goes in `list` (signatures in gallery order; empty = unknown): the gap whose neighbors,
 * on both sides, look most like it. The photos right beside the gap decide, the next ones break ties.
 * Looking at gaps rather than at the single closest photo keeps one odd lookalike from pulling it away.
 */
export function placeFor(s: Signature, list: Signature[]): number {
  if (!s.length) return list.length;
  const dist = list.map((x) => (x.length ? Math.hypot(...x.map((v, i) => v - s[i]!)) : NaN));
  let best = list.length, low = Infinity;
  for (let gap = 0; gap <= list.length; gap++) {
    let sum = 0, weight = 0;
    for (let i = Math.max(0, gap - 3); i < Math.min(list.length, gap + 3); i++) {
      if (Number.isNaN(dist[i]!)) continue;
      const w = Math.exp(-0.5 * ((i + 0.5 - gap) / 0.6) ** 2);
      sum += w * dist[i]!; weight += w;
    }
    if (weight && sum / weight < low) { low = sum / weight; best = gap; }
  }
  return best;
}
