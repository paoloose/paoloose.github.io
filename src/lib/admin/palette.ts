// Photo palettes for the gallery: a few dominant colors per photo, and where a new photo belongs
// in the current order so the gallery keeps flowing by color.

type Lab = [number, number, number];
type RGB = [number, number, number];

const hex = ([r, g, b]: RGB) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgbOf = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function lab([r, g, b]: RGB): Lab {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Up to `k` dominant colors (#rrggbb), most common first. */
export function palette(src: CanvasImageSource & { width: number; height: number }, k = 6): string[] {
  const scale = Math.min(1, 96 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale)), h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const px: RGB[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 128) px.push([d[i]!, d[i + 1]!, d[i + 2]!]);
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

/** How different two palettes look: each color's distance to the closest color on the other side, weighted by rank. */
export function distance(a: string[], b: string[]): number {
  if (!a.length || !b.length) return Infinity;
  const A = a.map((h) => lab(rgbOf(h))), B = b.map((h) => lab(rgbOf(h)));
  const side = (X: Lab[], Y: Lab[]) => {
    let tot = 0, wsum = 0;
    X.forEach((x, i) => { const w = X.length - i; tot += w * Math.min(...Y.map((y) => dE(x, y))); wsum += w; });
    return tot / wsum;
  };
  return (side(A, B) + side(B, A)) / 2;
}

/** Where a photo with palette `p` goes in `list`: right next to its closest match, on the side that fits better. */
export function placeFor(p: string[], list: { palette?: string[] }[]): number {
  if (!p.length) return list.length;
  let best = -1, bd = Infinity;
  list.forEach((x, i) => { const v = distance(p, x.palette ?? []); if (v < bd) { bd = v; best = i; } });
  if (best < 0) return list.length;
  const left = best > 0 ? distance(p, list[best - 1]!.palette ?? []) : Infinity;
  const right = best < list.length - 1 ? distance(p, list[best + 1]!.palette ?? []) : Infinity;
  return left < right ? best : best + 1;
}
