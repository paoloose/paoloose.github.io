// ProseMirror doc -> the canonical post HTML of docs/LIVE.md ("Post HTML").
// Hand-written instead of editor.getHTML() so the output has no editor attributes, no <p> inside
// <li>/<td>, thead/tbody in tables, blank lines between blocks, and diagram SVG kept verbatim.
import type { Node as PMNode, Mark } from '@tiptap/pm/model';
import { sanitizeSvg } from './svg';

export const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const SAFE_URL = /^(?:https?:|mailto:|\/|#|\.{0,2}\/|[^:]*$)/i;

function markOpen(m: Mark): string {
  switch (m.type.name) {
    case 'bold': return '<strong>';
    case 'italic': return '<em>';
    case 'strike': return '<s>';
    case 'code': return '<code>';
    case 'link': {
      const href = String(m.attrs.href ?? '');
      return `<a href="${escAttr(SAFE_URL.test(href.trim()) ? href : '#')}">`;
    }
    default: return '';
  }
}
const markClose = (m: Mark) => ({ bold: '</strong>', italic: '</em>', strike: '</s>', code: '</code>', link: '</a>' } as Record<string, string>)[m.type.name] ?? '';

/** Inline content of a textblock, with marks nested in schema order. */
export function inline(node: PMNode): string {
  let out = '';
  let open: readonly Mark[] = [];
  const closeTo = (n: number) => { while (open.length > n) { out += markClose(open[open.length - 1]!); open = open.slice(0, -1); } };
  node.forEach((child) => {
    const marks = child.marks;
    let keep = 0;
    while (keep < open.length && keep < marks.length && open[keep]!.eq(marks[keep]!)) keep++;
    closeTo(keep);
    for (let i = keep; i < marks.length; i++) { out += markOpen(marks[i]!); open = [...open, marks[i]!]; }
    if (child.isText) out += escText(child.text ?? '');
    else if (child.type.name === 'hardBreak') out += '<br>';
  });
  closeTo(0);
  return out;
}

const isEmptyPara = (n: PMNode) => n.type.name === 'paragraph' && n.content.size === 0;

/** Children of a container that may hold "just text": a lone paragraph is unwrapped. */
function flow(node: PMNode, sep: string): string {
  const kids: PMNode[] = [];
  node.forEach((c) => kids.push(c));
  if (kids.length === 1 && kids[0]!.type.name === 'paragraph') return inline(kids[0]!);
  // first paragraph followed only by lists: keep it bare (li text + nested list)
  if (kids[0]?.type.name === 'paragraph' && kids.slice(1).every((k) => /List$/.test(k.type.name))) {
    return inline(kids[0]) + kids.slice(1).map((k) => sep + block(k)).join('') + sep;
  }
  return kids.filter((k) => !isEmptyPara(k)).map(block).join(sep);
}

function cell(c: PMNode): string {
  const tag = c.type.name === 'tableHeader' ? 'th' : 'td';
  let attrs = '';
  if ((c.attrs.colspan ?? 1) > 1) attrs += ` colspan="${c.attrs.colspan}"`;
  if ((c.attrs.rowspan ?? 1) > 1) attrs += ` rowspan="${c.attrs.rowspan}"`;
  return `<${tag}${attrs}>${flow(c, '')}</${tag}>`;
}

export function block(n: PMNode): string {
  switch (n.type.name) {
    case 'paragraph': return `<p>${inline(n)}</p>`;
    case 'heading': { const l = Math.min(4, Math.max(2, n.attrs.level ?? 2)); return `<h${l}>${inline(n)}</h${l}>`; }
    case 'bulletList':
    case 'orderedList': {
      const tag = n.type.name === 'bulletList' ? 'ul' : 'ol';
      const start = tag === 'ol' && n.attrs.start && n.attrs.start !== 1 ? ` start="${Number(n.attrs.start)}"` : '';
      const items: string[] = [];
      n.forEach((li) => items.push(`<li>${flow(li, '\n')}</li>`));
      return `<${tag}${start}>\n${items.join('\n')}\n</${tag}>`;
    }
    case 'blockquote': {
      const kids: string[] = [];
      n.forEach((k) => { if (!isEmptyPara(k)) kids.push(block(k)); });
      return `<blockquote>\n${kids.join('\n')}\n</blockquote>`;
    }
    case 'sideNote': { const s = inline(n); return s ? `<aside>${s}</aside>` : ''; }
    case 'funFact': { const s = inline(n); return s ? `<div class="fact">${s}</div>` : ''; }
    case 'horizontalRule': return '<hr>';
    case 'codeBlock': {
      const lang = String(n.attrs.language ?? '').trim().replace(/[^\w+#.-]/g, '');
      return `<pre><code${lang ? ` class="language-${lang}"` : ''}>${escText(n.textContent)}</code></pre>`;
    }
    case 'table': {
      const rows: PMNode[] = [];
      n.forEach((r) => rows.push(r));
      let h = 0;
      while (h < rows.length && rows[h]!.childCount > 0 && everyCell(rows[h]!, (c) => c.type.name === 'tableHeader')) h++;
      const tr = (r: PMNode) => { let s = ''; r.forEach((c) => { s += cell(c); }); return `<tr>${s}</tr>`; };
      const parts = ['<table>'];
      if (h) parts.push(`<thead>${rows.slice(0, h).map(tr).join('\n')}</thead>`);
      if (rows.length > h) parts.push('<tbody>', ...rows.slice(h).map(tr), '</tbody>');
      parts.push('</table>');
      return parts.join('\n');
    }
    case 'figureImage': {
      const cap = inline(n);
      return `<figure>\n<img src="${escAttr(n.attrs.src ?? '')}" alt="${escAttr(n.attrs.alt ?? '')}">${cap ? `\n<figcaption>${cap}</figcaption>` : ''}\n</figure>`;
    }
    case 'diagram': {
      const { svg } = sanitizeSvg(String(n.attrs.svg ?? ''));
      if (!svg) return '';
      const cap = inline(n);
      return `<figure class="diagram">\n${svg}${cap ? `\n<figcaption>${cap}</figcaption>` : ''}\n</figure>`;
    }
    default: return n.isTextblock ? `<p>${inline(n)}</p>` : '';
  }
}

function everyCell(row: PMNode, f: (c: PMNode) => boolean) {
  let ok = true;
  row.forEach((c) => { if (!f(c)) ok = false; });
  return ok;
}

/** Whole document: top-level blocks separated by a blank line, empty paragraphs dropped. */
export function docToHtml(doc: PMNode): string {
  const out: string[] = [];
  doc.forEach((n) => { if (!isEmptyPara(n)) { const s = block(n); if (s) out.push(s); } });
  return out.join('\n\n');
}

/** A note is a single paragraph of inline content. */
export function noteToHtml(doc: PMNode): string {
  const parts: string[] = [];
  doc.forEach((p) => { const s = inline(p); if (s) parts.push(s); });
  return parts.join(' ');
}
