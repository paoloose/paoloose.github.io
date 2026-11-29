// Custom nodes for the post editor: images in <figure>, raw-SVG diagrams, side notes,
// and a code block with a language picker.
import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { rawSvgFor, sanitizeSvg } from './svg';
import { LANGUAGES } from './hl';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sideNote: { toggleSideNote: () => ReturnType };
    funFact: { toggleFunFact: () => ReturnType };
  }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const btn = (label: string, title?: string) => {
  const b = el('button', 'nv__btn', label);
  b.type = 'button';
  if (title) b.title = title;
  return b;
};

/** Caption-bearing figure views share this: a non-editable "stage" and an editable figcaption. */
function figureView(cls: string, placeholder: string) {
  const dom = el('figure', cls);
  const stage = el('div', 'nv__stage');
  stage.contentEditable = 'false';
  const bar = el('div', 'nv__bar');
  bar.contentEditable = 'false';
  const cap = el('figcaption');
  cap.dataset.placeholder = placeholder;
  dom.append(stage, bar, cap);
  return { dom, stage, bar, cap };
}

const syncEmpty = (cap: HTMLElement, node: PMNode) => cap.classList.toggle('is-empty', node.content.size === 0);

export interface FigureImageOptions { editAlt: (alt: string) => Promise<string | null> }

export const FigureImage = Node.create<FigureImageOptions>({
  name: 'figureImage',
  group: 'block',
  content: 'inline*',
  draggable: true,
  isolating: true,
  addOptions() { return { editAlt: async () => null }; },
  addAttributes() {
    const img = (e: HTMLElement) => (e.localName === 'img' ? e : e.querySelector('img'));
    return {
      src: { default: '', parseHTML: (e) => img(e)?.getAttribute('src') ?? '' },
      alt: { default: '', parseHTML: (e) => img(e)?.getAttribute('alt') ?? '' },
    };
  },
  parseHTML() {
    return [
      {
        tag: 'figure',
        getAttrs: (e) => (!e.classList.contains('diagram') && e.querySelector('img') ? null : false),
        contentElement: (e) => (e as HTMLElement).querySelector('figcaption') ?? document.createElement('figcaption'),
      },
      { tag: 'img[src]' },
    ];
  },
  renderHTML({ node }) {
    return ['figure', ['img', { src: node.attrs.src, alt: node.attrs.alt }], ['figcaption', 0]];
  },
  addNodeView() {
    return ({ node: initial, getPos, editor }) => {
      let node = initial;
      const { dom, stage, bar, cap } = figureView('nv nv--img', 'Caption (optional)');
      const img = el('img');
      img.draggable = false;
      stage.append(img);
      const alt = btn('Alt text', 'Edit the image description');
      const del = btn('Remove', 'Remove the image');
      const altNote = el('span', 'nv__note');
      bar.append(alt, altNote, del);
      const paint = () => {
        img.src = node.attrs.src; img.alt = node.attrs.alt;
        altNote.textContent = node.attrs.alt ? `“${node.attrs.alt}”` : 'No alt text yet';
        altNote.classList.toggle('is-warn', !node.attrs.alt);
        syncEmpty(cap, node);
      };
      paint();
      alt.onclick = async () => {
        const v = await this.options.editAlt(node.attrs.alt);
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (v === null || pos === undefined) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt: v }));
      };
      del.onclick = () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos !== undefined) editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
      };
      return {
        dom, contentDOM: cap,
        update: (n) => { if (n.type !== node.type) return false; node = n; paint(); return true; },
        stopEvent: (e) => bar.contains(e.target as globalThis.Node),
        ignoreMutation: (m) => m.type !== 'selection' && !cap.contains(m.target),
      };
    };
  },
});

export interface DiagramOptions { editSvg: (svg: string) => Promise<string | null> }

export const Diagram = Node.create<DiagramOptions>({
  name: 'diagram',
  group: 'block',
  content: 'inline*',
  draggable: true,
  isolating: true,
  priority: 120,
  addOptions() { return { editSvg: async () => null }; },
  addAttributes() {
    return { svg: { default: '', parseHTML: (e) => rawSvgFor(e.querySelector('svg')), rendered: false } };
  },
  parseHTML() {
    return [{
      tag: 'figure.diagram',
      contentElement: (e) => (e as HTMLElement).querySelector('figcaption') ?? document.createElement('figcaption'),
    }];
  },
  renderHTML({ node }) {
    // used for copy/paste only; the saved HTML comes from serialize.ts
    const tpl = document.createElement('template');
    tpl.innerHTML = sanitizeSvg(node.attrs.svg).svg;
    return ['figure', { class: 'diagram' }, tpl.content.firstElementChild ?? ['span'], ['figcaption', 0]];
  },
  addNodeView() {
    return ({ node: initial, getPos, editor }) => {
      let node = initial;
      const { dom, stage, bar, cap } = figureView('nv nv--diagram diagram', 'Caption (optional)');
      const edit = btn('Edit SVG', 'Edit the diagram source');
      const del = btn('Remove', 'Remove the diagram');
      const note = el('span', 'nv__note');
      bar.append(edit, note, del);
      let shown = '';
      const paint = () => {
        if (node.attrs.svg !== shown) {
          shown = node.attrs.svg;
          const r = sanitizeSvg(shown);
          stage.innerHTML = r.svg || '<p class="nv__empty">Empty diagram</p>';
          note.textContent = r.error ?? (r.changed ? 'Unsafe parts will be removed on save' : 'Diagram (SVG)');
          note.classList.toggle('is-warn', Boolean(r.error || r.changed));
        }
        syncEmpty(cap, node);
      };
      paint();
      const open = async () => {
        const v = await this.options.editSvg(node.attrs.svg);
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (v === null || pos === undefined) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, svg: v }));
      };
      edit.onclick = open;
      stage.ondblclick = open;
      del.onclick = () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos !== undefined) editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
      };
      return {
        dom, contentDOM: cap,
        update: (n) => { if (n.type !== node.type) return false; node = n; paint(); return true; },
        stopEvent: (e) => bar.contains(e.target as globalThis.Node) || (e.type === 'dblclick' && stage.contains(e.target as globalThis.Node)),
        ignoreMutation: (m) => m.type !== 'selection' && !cap.contains(m.target),
      };
    };
  },
});

/** A margin note: `<aside>` with inline content only. */
export const SideNote = Node.create({
  name: 'sideNote',
  group: 'block',
  content: 'inline*',
  defining: true,
  parseHTML() { return [{ tag: 'aside' }]; },
  renderHTML({ HTMLAttributes }) { return ['aside', mergeAttributes(HTMLAttributes), 0]; },
  addCommands() {
    return { toggleSideNote: () => ({ commands }) => commands.toggleNode(this.name, 'paragraph') };
  },
  addKeyboardShortcuts() { return { 'Mod-Alt-n': () => this.editor.commands.toggleSideNote() }; },
});

/** A fun fact: `<div class="fact">` with inline content; the public page draws the turtle next to it. */
export const FunFact = Node.create({
  name: 'funFact',
  group: 'block',
  content: 'inline*',
  defining: true,
  parseHTML() { return [{ tag: 'div.fact', priority: 60 }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { class: 'fact' }), 0]; },
  addCommands() {
    return { toggleFunFact: () => ({ commands }) => commands.toggleNode(this.name, 'paragraph') };
  },
});

/** Code block with a language <select> above the code. */
export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node: initial, getPos, editor }) => {
      let node = initial;
      const dom = el('div', 'nv nv--code');
      const head = el('div', 'nv__bar');
      head.contentEditable = 'false';
      const sel = el('select', 'nv__lang');
      sel.setAttribute('aria-label', 'Code language');
      const pre = el('pre');
      const code = el('code');
      pre.append(code);
      dom.append(head, pre);
      head.append(sel);
      const fill = () => {
        const cur = String(node.attrs.language ?? '');
        sel.replaceChildren(...LANGUAGES.map(([v, l]) => new Option(l, v)));
        if (!LANGUAGES.some(([v]) => v === cur)) sel.prepend(new Option(cur, cur));
        sel.value = cur;
      };
      fill();
      sel.onchange = () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos === undefined) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: sel.value || null }));
      };
      return {
        dom, contentDOM: code,
        update: (n) => {
          if (n.type !== node.type) return false;
          const changed = n.attrs.language !== node.attrs.language;
          node = n;
          if (changed) fill();
          return true;
        },
        stopEvent: (e) => head.contains(e.target as globalThis.Node),
        ignoreMutation: (m) => m.type !== 'selection' && !code.contains(m.target),
      };
    };
  },
});
