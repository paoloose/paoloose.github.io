// Raw SVG handling for the "Diagram (SVG)" block.
// The browser's HTML parser re-serializes SVG (`<path/>` becomes `<path></path>`), so before the editor
// parses post HTML we cut every top-level <svg>…</svg> out verbatim and leave a numbered stub behind.

const raws: string[] = [];

/** Replace each top-level `<svg …>…</svg>` with `<svg data-raw="N"></svg>`; the source is kept as is. */
export function extractSvgs(html: string): string {
  let out = '', i = 0;
  const open = /<svg[\s>]/gi;
  while (true) {
    open.lastIndex = i;
    const m = open.exec(html);
    if (!m) break;
    const start = m.index;
    // walk to the matching </svg>, counting nested <svg>
    let depth = 0, end = -1;
    const tag = /<(\/?)svg[\s>]/gi;
    tag.lastIndex = start;
    for (let t = tag.exec(html); t; t = tag.exec(html)) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) { end = html.indexOf('>', t.index) + 1; break; }
    }
    if (end <= 0) break;
    raws.push(html.slice(start, end));
    out += html.slice(i, start) + `<svg data-raw="${raws.length - 1}"></svg>`;
    i = end;
  }
  return out + html.slice(i);
}

/** The verbatim source for an <svg> element produced by extractSvgs (or its serialization). */
export function rawSvgFor(el: Element | null): string {
  if (!el) return '';
  const n = el.getAttribute('data-raw');
  if (n !== null && raws[Number(n)] !== undefined) return raws[Number(n)]!;
  return el.outerHTML;
}

const DROP = new Set(['script', 'foreignobject', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas', 'handler', 'listener']);
const HREF = new Set(['href', 'xlink:href']);
const JS = /^[\s\u0000-\u001f]*(?:j[\s\u0000-\u001f]*a[\s\u0000-\u001f]*v[\s\u0000-\u001f]*a[\s\u0000-\u001f]*s[\s\u0000-\u001f]*c[\s\u0000-\u001f]*r[\s\u0000-\u001f]*i[\s\u0000-\u001f]*p[\s\u0000-\u001f]*t|vbscript|data:(?!image\/(?:png|jpe?g|gif|webp);))[\s\u0000-\u001f]*:?/i;
// url(...) that points anywhere but a same-document fragment
const EXT_URL = /url\(\s*(['"]?)\s*(?!#)[^)]*\)/gi;

export interface SanitizeResult { svg: string; changed: boolean; removed: string[]; error?: string }

/**
 * Strip script, foreignObject, event handlers, javascript: links and external references.
 * Clean input comes back byte for byte; only input that needed changes is re-serialized.
 */
export function sanitizeSvg(raw: string): SanitizeResult {
  const src = raw.trim();
  // DOMParser documents are inert: nothing runs or loads while we inspect them
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${src}`, 'text/html');
  const body = doc.body;
  const svg = body.querySelector('svg');
  if (!svg || svg.parentElement !== body) return { svg: '', changed: true, removed: [], error: 'The source must be a single <svg> element.' };
  const removed: string[] = [];
  // anything around the <svg> is dropped
  for (const n of [...body.childNodes]) {
    if (n === svg) continue;
    if (n.nodeType === 3 && !n.textContent!.trim()) continue;
    removed.push(n.nodeType === 1 ? `<${(n as Element).localName}> outside the svg` : 'text outside the svg');
    n.remove();
  }
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      const name = child.localName.toLowerCase();
      if (DROP.has(name)) { removed.push(`<${child.localName}>`); child.remove(); continue; }
      // animations that rewrite links can smuggle javascript: in
      if ((name === 'set' || name === 'animate') && /href/i.test(child.getAttribute('attributeName') ?? '')) {
        removed.push(`<${child.localName}> on href`); child.remove(); continue;
      }
      walk(child);
    }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value;
      if (n.startsWith('on')) { removed.push(`${a.name} attribute`); el.removeAttribute(a.name); continue; }
      if (JS.test(v) && (HREF.has(n) || /^(?:to|from|values|by|src|action|formaction)$/.test(n))) {
        removed.push(`${a.name}="${v.slice(0, 24)}…"`); el.removeAttribute(a.name); continue;
      }
      if (HREF.has(n) || n === 'src') {
        const local = v.trim().startsWith('#');
        const linkOk = el.localName === 'a' && /^(?:https?:|mailto:|\/|#)/i.test(v.trim());
        const imgOk = el.localName === 'image' && /^data:image\/(?:png|jpe?g|gif|webp);/i.test(v.trim());
        if (!local && !linkOk && !imgOk) { removed.push(`external ${a.name} on <${el.localName}>`); el.removeAttribute(a.name); }
        continue;
      }
      if (n === 'style' && (EXT_URL.test(v) || /@import|expression\s*\(/i.test(v))) {
        EXT_URL.lastIndex = 0;
        el.setAttribute(a.name, v.replace(EXT_URL, 'none').replace(/@import[^;]*;?/gi, '').replace(/expression\s*\(/gi, '('));
        removed.push('external url() in style');
      }
      EXT_URL.lastIndex = 0;
    }
    if (el.localName === 'style') {
      const css = el.textContent ?? '';
      if (/@import|url\(\s*['"]?\s*(?!#)/i.test(css)) {
        el.textContent = css.replace(/@import[^;]*;?/gi, '').replace(EXT_URL, 'none');
        removed.push('external url() in <style>');
      }
    }
  };
  walk(svg);
  if (!removed.length) return { svg: src, changed: false, removed };
  return { svg: svg.outerHTML, changed: true, removed };
}

export const DIAGRAM_TEMPLATE = `<svg viewBox="0 0 480 160" role="img" aria-label="Describe the diagram" font-family="inherit">
  <g fill="none" stroke="currentColor" stroke-width="1.25">
    <rect x="40" y="56" width="140" height="48" rx="6"/>
    <rect x="300" y="56" width="140" height="48" rx="6"/>
    <path d="M180 80 H296"/>
    <path d="M288 74 L296 80 L288 86"/>
  </g>
  <g fill="currentColor" font-size="14" text-anchor="middle">
    <text x="110" y="85">Input</text>
    <text x="370" y="85">Output</text>
  </g>
</svg>`;
