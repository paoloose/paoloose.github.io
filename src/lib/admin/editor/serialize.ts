// ProseMirror doc -> note HTML (docs/LIVE.md): inline formatting and links only.
// Hand-written instead of editor.getHTML() so the output has no editor attributes.
import type { Node as PMNode, Mark } from '@tiptap/pm/model';

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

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
function inline(node: PMNode): string {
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

/** A note is a single paragraph of inline content. */
export function noteToHtml(doc: PMNode): string {
  const parts: string[] = [];
  doc.forEach((p) => { const s = inline(p); if (s) parts.push(s); });
  return parts.join(' ');
}
