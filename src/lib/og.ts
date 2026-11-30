// Social preview cards (1200x630 PNG) drawn at build time: satori lays out the card, sharp rasterizes it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

// paths from the project root: this module is bundled elsewhere at build time
const font = (name: string) => readFile(join(process.cwd(), 'src/assets/fonts', name));
const asset = (path: string) => readFile(join(process.cwd(), 'public', path));

type El = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown>, ...children: unknown[]): El =>
  ({ type, props: { style, children: children.length === 1 ? children[0] : children } });

export async function card({ title, kicker, footer }: { title: string; kicker: string; footer: string }) {
  // the turtle faces left; flipped, it looks at the title
  const turtlePng = await sharp(await asset('mascot/turtle.svg'), { density: 200 }).flop().resize(168, 168).png().toBuffer();
  const turtle = `data:image/png;base64,${turtlePng.toString('base64')}`;
  const tree = h('div', {
    // satori sizes boxes without the padding (content-box), so the padding comes off the canvas size
    width: 1200 - 160, height: 630 - 144, display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    padding: '72px 80px', boxSizing: 'content-box', background: '#141414', color: '#e5e3e0', fontFamily: 'Liberation Serif',
  },
    h('div', { display: 'flex', fontSize: 30, color: '#a9a196', letterSpacing: 1 }, kicker),
    h('div', { display: 'flex', width: 1040, fontSize: title.length > 60 ? 62 : 74, fontWeight: 700, lineHeight: 1.1 }, title),
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 30, color: '#a9a196' },
      h('div', { display: 'flex' }, footer),
      { type: 'img', props: { src: turtle, width: 84, height: 84 } }),
  );
  const svg = await satori(tree as never, {
    width: 1200, height: 630,
    fonts: [
      { name: 'Liberation Serif', data: await font('LiberationSerif-Regular.ttf'), weight: 400, style: 'normal' },
      { name: 'Liberation Serif', data: await font('LiberationSerif-Bold.ttf'), weight: 700, style: 'normal' },
    ],
  });
  return sharp(Buffer.from(svg)).png().toBuffer();
}
