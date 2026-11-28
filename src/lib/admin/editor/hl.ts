// One lowlight instance with a curated set of grammars, shared by the editor and the preview.
import { createLowlight } from 'lowlight';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import lua from 'highlight.js/lib/languages/lua';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

export const lowlight = createLowlight({
  bash, c, cpp, css, diff, dockerfile, go, ini, java, javascript, json, lua, markdown,
  plaintext, python, rust, shell, sql, typescript, xml, yaml,
});

/** [class suffix, label] — the suffix is what lands in `class="language-…"`. */
export const LANGUAGES: [string, string][] = [
  ['text', 'Plain text'], ['bash', 'Bash'], ['shell', 'Shell session'], ['c', 'C'], ['cpp', 'C++'],
  ['css', 'CSS'], ['diff', 'Diff'], ['dockerfile', 'Dockerfile'], ['go', 'Go'], ['html', 'HTML'],
  ['java', 'Java'], ['javascript', 'JavaScript'], ['json', 'JSON'], ['lua', 'Lua'], ['markdown', 'Markdown'],
  ['python', 'Python'], ['rust', 'Rust'], ['sql', 'SQL'], ['toml', 'TOML'], ['typescript', 'TypeScript'],
  ['yaml', 'YAML'], ['', 'No language'],
];

type Hast = { type: string; value?: string; tagName?: string; properties?: { className?: string[] }; children?: Hast[] };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (n: Hast): string =>
  n.type === 'text' ? esc(n.value ?? '')
    : n.type === 'element' ? `<span class="${(n.properties?.className ?? []).join(' ')}">${(n.children ?? []).map(toHtml).join('')}</span>`
      : (n.children ?? []).map(toHtml).join('');

/** highlight.js-style markup (hljs-* classes) for the preview. */
export function highlight(code: string, lang: string): string {
  try {
    const tree = lang && lowlight.registered(lang) ? lowlight.highlight(lang, code) : lowlight.highlightAuto(code);
    return toHtml(tree as unknown as Hast);
  } catch { return esc(code); }
}
