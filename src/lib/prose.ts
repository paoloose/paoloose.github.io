// Build-time polish for post HTML from the admin editor (docs/LIVE.md, "Post HTML"):
// syntax highlighting with highlight.js class names, heading anchors, scrollable tables, lazy images.
// Highlighting uses Shiki (it ships with Astro) and maps its TextMate scopes to hljs-* classes,
// so the same CSS styles build-time output and highlight.js in the client-side fallback.
import { createHighlighter, bundledLanguages, type BundledLanguage } from 'shiki';
import { esc, slugify } from './format';

const PLAIN = new Set(['text', 'txt', 'plain', 'plaintext', 'none', 'output', 'console']);

// first match wins; checked from the innermost scope outwards
const MAP: [string, string][] = [
  ['comment', 'hljs-comment'],
  ['punctuation.definition.comment', 'hljs-comment'],
  ['string.regexp', 'hljs-regexp'],
  ['constant.character.escape', 'hljs-char escape_'],
  ['string.unquoted', ''], // YAML plain scalars stay plain, like highlight.js does
  ['string', 'hljs-string'],
  ['constant.numeric', 'hljs-number'],
  ['constant.language', 'hljs-literal'],
  ['entity.name.function.decorator', 'hljs-meta'],
  ['meta.decorator', 'hljs-meta'],
  ['entity.name.function', 'hljs-title function_'],
  ['support.function', 'hljs-built_in'],
  ['entity.name.type', 'hljs-type'],
  ['entity.name.class', 'hljs-title class_'],
  ['support.class', 'hljs-type'],
  ['support.type', 'hljs-type'],
  ['storage.type', 'hljs-keyword'],
  ['storage.modifier', 'hljs-keyword'],
  ['keyword.operator', 'hljs-operator'],
  ['keyword', 'hljs-keyword'],
  ['entity.name.tag', 'hljs-attr'],
  ['entity.other.attribute-name', 'hljs-attr'],
  ['support.type.property-name', 'hljs-attr'],
  ['variable.parameter', 'hljs-params'],
  ['variable.language', 'hljs-variable language_'],
  ['variable.other.constant', 'hljs-variable constant_'],
  ['markup.heading', 'hljs-section'],
  ['markup.bold', 'hljs-strong'],
  ['markup.italic', 'hljs-emphasis'],
  ['markup.inserted', 'hljs-addition'],
  ['markup.deleted', 'hljs-deletion'],
];

const classOf = (scopes: string[]) => {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const s = scopes[i]!;
    const hit = MAP.find(([p]) => s === p || s.startsWith(p + '.'));
    if (hit) return hit[1];
  }
  return '';
};

const ALIAS: Record<string, string> = { sh: 'bash', shell: 'bash', zsh: 'bash', yml: 'yaml', js: 'javascript', ts: 'typescript', py: 'python', rs: 'rust', golang: 'go', dockerfile: 'docker' };
const langOf = (l: string) => {
  const k = l.toLowerCase();
  const name = ALIAS[k] ?? k;
  return name in bundledLanguages ? (name as BundledLanguage) : null;
};

// one highlighter, each language loaded once (blocks are highlighted concurrently)
let hlP: ReturnType<typeof createHighlighter> | undefined;
const loading = new Map<string, Promise<void>>();
async function highlight(code: string, lang: BundledLanguage): Promise<string> {
  const hl = await (hlP ??= createHighlighter({ themes: ['github-light'], langs: [] }));
  if (!loading.has(lang)) loading.set(lang, hl.loadLanguage(lang));
  await loading.get(lang);
  const { tokens } = hl.codeToTokens(code, { lang, theme: 'github-light', includeExplanation: 'scopeName' });
  return tokens.map((line) => {
    let out = '', cls = '', buf = '';
    const flush = () => { if (buf) out += cls ? `<span class="${cls}">${esc(buf)}</span>` : esc(buf); buf = ''; };
    for (const t of line) {
      for (const part of t.explanation ?? [{ content: t.content, scopes: [] }]) {
        const c = classOf(part.scopes.map((s) => s.scopeName));
        if (c !== cls) { flush(); cls = c; }
        buf += part.content;
      }
    }
    flush();
    return out;
  }).join('\n');
}

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

async function replaceAsync(s: string, re: RegExp, f: (...m: string[]) => Promise<string>) {
  const parts: Promise<string>[] = [];
  s.replace(re, (...m) => { parts.push(f(...(m as string[]))); return ''; });
  const done = await Promise.all(parts);
  let i = 0;
  return s.replace(re, () => done[i++]!);
}

/** Post HTML ready to print: highlighted code, ids on h2/h3, tables wrapped for scrolling, lazy images. */
export async function polish(html: string): Promise<string> {
  let out = await replaceAsync(html, /<pre>\s*<code class="language-([\w+#.-]+)"[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/g, async (_, lang, body) => {
    const l = PLAIN.has(lang.toLowerCase()) ? null : langOf(lang);
    let inner = body;
    if (l) { try { inner = await highlight(decode(body).replace(/\n$/, ''), l); } catch (err) { console.warn(`[prose] ${lang}: ${(err as Error).message}`); inner = body; } }
    return `<pre><code class="hljs language-${esc(lang)}">${inner}</code></pre>`;
  });

  const seen = new Map<string, number>();
  out = out.replace(/<(h[23])(\s[^>]*)?>([\s\S]*?)<\/\1>/g, (m, tag, attrs = '', inner) => {
    const text = inner.replace(/<[^>]+>/g, '').trim();
    if (!/\sid="/.test(attrs)) {
      const base = slugify(decode(text));
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      attrs += ` id="${n ? `${base}-${n + 1}` : base}"`;
    }
    return `<${tag}${attrs}>${inner}</${tag}>`;
  });

  out = out.replace(/<table[\s\S]*?<\/table>/g, (t) => `<div class="prose__table" role="region" aria-label="Table" tabindex="0">${t}</div>`);
  out = out.replace(/<img(?![^>]*\sloading=)/g, '<img loading="lazy" decoding="async"');

  // side notes: an <aside> right after a paragraph moves in front of it, so on wide screens
  // its float starts level with that paragraph (styles in prose.css)
  const re = /<\/p>(\s*)(<aside[\s>][\s\S]*?<\/aside>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(out))) {
    const end = m.index + 4;
    const start = Math.max(out.lastIndexOf('<p>', m.index), out.lastIndexOf('<p ', m.index));
    if (start < 0) continue;
    out = out.slice(0, start) + m[2] + out.slice(start, end) + m[1] + out.slice(m.index + m[0].length);
    re.lastIndex = m.index + m[0].length;
  }
  return out;
}
