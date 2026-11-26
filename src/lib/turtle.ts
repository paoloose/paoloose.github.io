// The pixel turtle mascot, shared by the dino game, the pet and anything else that draws it.
// Same pixels as scripts/art/make_gifs.py so every turtle on the site is the same turtle.
const BODY = [
  '......KKKKKK........',
  '....KKDSLLSDKK......',
  '...KDSSLLLSSDK......',
  '..KDSLSSDSSLSDK.KKK.',
  '.KSSDSSSDSSSDSSKGGEK',
  '.KDSSDSSSDSSDSDKGGGK',
  'KKKKKKKKKKKKKKKKgGK.',
];
export const TURTLE_FRAMES = {
  walkA: [...BODY, '..KGgK.....KGgK.....', '..KKKK.....KKKK.....'],
  walkB: [...BODY, '...KGgK...KGgK......', '...KKKK...KKKK......'],
  // tucked into the shell: no head, no legs
  shell: [
    '....................', '......KKKKKK........', '....KKDSLLSDKK......', '...KDSSLLLSSDK......',
    '..KDSLSSDSSLSDK.....', '.KSSDSSSDSSSDSSK....', '.KDSSDSSSDSSDSDK....', 'KKKKKKKKKKKKKKKK....', '....................',
  ],
  // closed eye (sleeping / blinking)
  sleep: [...BODY.slice(0, 4), '.KSSDSSSDSSSDSSKGGKK', ...BODY.slice(5), '..KGgK.....KGgK.....', '..KKKK.....KKKK.....'],
};
export type TurtleFrame = keyof typeof TURTLE_FRAMES;

export const TURTLE_COLORS: Record<string, string> = {
  K: '#22261e', D: '#465428', S: '#757f3f', L: '#aab656', G: '#8abf56', g: '#60963c', W: '#ffffff', E: '#141414',
};
export const TURTLE_W = 20;
export const TURTLE_H = 9;

/** Draw a frame at (x, y) with pixel size `px`. `tint` overrides the outline color (for dark themes). */
export function drawTurtle(ctx: CanvasRenderingContext2D, frame: TurtleFrame, x: number, y: number, px = 1, flip = false, colors = TURTLE_COLORS) {
  const rows = TURTLE_FRAMES[frame];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c++) {
      const color = colors[row[c]!];
      if (!color) continue;
      ctx.fillStyle = color;
      const cx = flip ? x + (TURTLE_W - 1 - c) * px : x + c * px;
      ctx.fillRect(cx, y + r * px, px, px);
    }
  }
}

/** Draw arbitrary pixel art rows with a palette. */
export function drawPixels(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number, palette: Record<string, string>, px = 1) {
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const color = palette[ch];
    if (color) { ctx.fillStyle = color; ctx.fillRect(x + c * px, y + r * px, px, px); }
  }));
}
