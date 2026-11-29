// The post editor: Tiptap + a toolbar, emitting the canonical post HTML (serialize.ts).
import { Editor, type AnyExtension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Code from '@tiptap/extension-code';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { lowlight } from './hl';
import { CodeBlock, Diagram, FigureImage, FunFact, SideNote } from './nodes';
import { docToHtml } from './serialize';
import { extractSvgs, sanitizeSvg, DIAGRAM_TEMPLATE } from './svg';
import { h, modal, promptDialog, toast, errMsg } from '../ui';
import { isImage } from '../image';

export interface PostEditorOptions {
  onChange?: () => void;
  /** Upload a file and return its public URL. */
  uploadImage?: (file: File) => Promise<string>;
}

async function editSvg(svg: string): Promise<string | null> {
  const ta = h('textarea', { class: 'input input--code', rows: 16, spellcheck: false, 'aria-label': 'SVG source' });
  ta.value = svg || DIAGRAM_TEMPLATE;
  const view = h('div', { class: 'svgdlg__view diagram' });
  const note = h('p', { class: 'hint', role: 'status' });
  const paint = () => {
    const r = sanitizeSvg(ta.value);
    view.innerHTML = r.svg;
    note.textContent = r.error ?? (r.changed ? `Removed on save: ${[...new Set(r.removed)].join(', ')}.` : 'Looks clean. Use currentColor and var(--…) so it follows the theme.');
    note.classList.toggle('is-warn', Boolean(r.error || r.changed));
  };
  ta.addEventListener('input', paint);
  paint();
  const v = await modal({
    title: 'Diagram (SVG)', wide: true,
    body: h('div', { class: 'svgdlg' }, h('div', { class: 'svgdlg__src' }, ta), h('div', { class: 'svgdlg__out' }, view, note)),
    buttons: [{ label: 'Cancel', value: '' }, { label: 'Use this SVG', value: 'ok', kind: 'primary' }],
    validate: () => { const r = sanitizeSvg(ta.value); if (r.error) toast(r.error, 'err'); return !r.error; },
    onOpen: () => ta.focus(),
  });
  return v === 'ok' ? sanitizeSvg(ta.value).svg : null;
}

const editAlt = (alt: string) => promptDialog('Alt text', 'Describe the image for people who can’t see it', alt, { placeholder: 'A turtle on a warm rock' });

export function postExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      codeBlock: false, code: false, hardBreak: false, underline: false,
      link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } },
    }),
    // inline code may sit inside a link or bold text
    Code.extend({ excludes: '' }),
    CodeBlock.configure({ lowlight, defaultLanguage: null, enableTabIndentation: true, tabSize: 2 }),
    Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    FigureImage.configure({ editAlt }),
    Diagram.configure({ editSvg }),
    SideNote,
    FunFact,
    Placeholder.configure({ placeholder: 'Write something good…' }),
  ];
}

/** Parse post HTML and serialize it again, without a visible editor (round-trip checks). */
export function roundTrip(html: string): string {
  const ed = new Editor({ extensions: postExtensions(), content: extractSvgs(html) });
  const out = docToHtml(ed.state.doc);
  ed.destroy();
  return out;
}

type Btn = { label: string; title: string; run: (e: Editor) => void; active?: (e: Editor) => boolean; cls?: string };

export function createPostEditor(mount: HTMLElement, opts: PostEditorOptions = {}) {
  const bar = h('div', { class: 'tb', role: 'toolbar', 'aria-label': 'Formatting' });
  const tableBar = h('div', { class: 'tb tb--table', role: 'toolbar', 'aria-label': 'Table', hidden: true });
  const host = h('div', { class: 'ed prose' });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  mount.append(bar, tableBar, host, file);

  const insertImages = async (files: File[], pos?: number) => {
    if (!opts.uploadImage) return;
    for (const f of files.filter(isImage)) {
      toast(`Uploading ${f.name}…`, 'info');
      try {
        const src = await opts.uploadImage(f);
        const node = { type: 'figureImage', attrs: { src, alt: '' } };
        if (pos !== undefined) editor.chain().focus().insertContentAt(pos, node).run();
        else editor.chain().focus().insertContent(node).run();
        toast('Image added. Give it alt text.');
      } catch (e) { toast(`Upload failed: ${errMsg(e)}`, 'err'); }
    }
  };

  const editor: Editor = new Editor({
    element: host,
    extensions: postExtensions(),
    editorProps: {
      attributes: { 'aria-label': 'Post body', spellcheck: 'true' },
      transformPastedHTML: (html) => extractSvgs(html),
      handlePaste: (_v, e) => {
        const files = [...(e.clipboardData?.files ?? [])].filter(isImage);
        if (!files.length) return false;
        insertImages(files);
        return true;
      },
      handleDrop: (view, e, _slice, moved) => {
        const files = [...((e as DragEvent).dataTransfer?.files ?? [])].filter(isImage);
        if (moved || !files.length) return false;
        const at = view.posAtCoords({ left: (e as DragEvent).clientX, top: (e as DragEvent).clientY });
        e.preventDefault();
        insertImages(files, at?.pos);
        return true;
      },
    },
    onUpdate: () => opts.onChange?.(),
  });

  const link = async (e: Editor) => {
    const prev = String(e.getAttributes('link').href ?? '');
    const v = await promptDialog(prev ? 'Edit link' : 'Add link', 'URL', prev, { placeholder: 'https://…', hint: 'Leave empty to remove the link.', ok: 'Apply' });
    if (v === null) return e.commands.focus();
    const url = v.trim();
    if (!url) return e.chain().focus().extendMarkRange('link').unsetLink().run();
    if (/^\s*(javascript|data|vbscript):/i.test(url)) return toast('That kind of link is not allowed.', 'err');
    const href = /^(https?:|mailto:|\/|#)/i.test(url) ? url : `https://${url}`;
    if (e.state.selection.empty && !prev) e.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run();
    else e.chain().focus().extendMarkRange('link').setLink({ href }).run();
  };

  const groups: Btn[][] = [
    [
      { label: 'B', title: 'Bold (Ctrl+B)', cls: 'tb__b', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
      { label: 'I', title: 'Italic (Ctrl+I)', cls: 'tb__i', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
      { label: 'S', title: 'Strikethrough (Ctrl+Shift+S)', cls: 'tb__s', run: (e) => e.chain().focus().toggleStrike().run(), active: (e) => e.isActive('strike') },
      { label: '</>', title: 'Inline code (Ctrl+E)', cls: 'tb__mono', run: (e) => e.chain().focus().toggleCode().run(), active: (e) => e.isActive('code') },
      { label: 'Link', title: 'Link (Ctrl+K)', run: link, active: (e) => e.isActive('link') },
    ],
    [
      { label: '• List', title: 'Bullet list (Ctrl+Shift+8)', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
      { label: '1. List', title: 'Numbered list (Ctrl+Shift+7)', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
      { label: 'Quote', title: 'Blockquote (Ctrl+Shift+B)', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
      { label: 'Side note', title: 'Side note, shown in the margin (Ctrl+Alt+N)', run: (e) => e.chain().focus().toggleSideNote().run(), active: (e) => e.isActive('sideNote') },
      { label: 'Fun fact', title: 'Fun fact, shown with the turtle', run: (e) => e.chain().focus().toggleFunFact().run(), active: (e) => e.isActive('funFact') },
    ],
    [
      { label: 'Code', title: 'Code block (Ctrl+Alt+C)', cls: 'tb__mono', run: (e) => e.chain().focus().toggleCodeBlock({ language: 'text' }).run(), active: (e) => e.isActive('codeBlock') },
      { label: 'Table', title: 'Insert a table', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run() },
      { label: 'Image', title: 'Upload an image (or paste / drop one)', run: () => file.click() },
      { label: 'Diagram', title: 'Insert a diagram (SVG)', run: async (e) => {
        const svg = await editSvg('');
        if (svg) e.chain().focus().insertContent({ type: 'diagram', attrs: { svg } }).run();
      } },
      { label: '—', title: 'Horizontal rule', run: (e) => e.chain().focus().setHorizontalRule().run() },
    ],
    [
      { label: '↶', title: 'Undo (Ctrl+Z)', run: (e) => e.chain().focus().undo().run() },
      { label: '↷', title: 'Redo (Ctrl+Shift+Z)', run: (e) => e.chain().focus().redo().run() },
    ],
  ];
  const tableBtns: Btn[] = [
    { label: '+ Row', title: 'Add a row below', run: (e) => e.chain().focus().addRowAfter().run() },
    { label: '+ Column', title: 'Add a column to the right', run: (e) => e.chain().focus().addColumnAfter().run() },
    { label: '− Row', title: 'Delete this row', run: (e) => e.chain().focus().deleteRow().run() },
    { label: '− Column', title: 'Delete this column', run: (e) => e.chain().focus().deleteColumn().run() },
    { label: 'Header row', title: 'Toggle the header row', run: (e) => e.chain().focus().toggleHeaderRow().run() },
    { label: 'Delete table', title: 'Delete the table', cls: 'tb__danger', run: (e) => e.chain().focus().deleteTable().run() },
  ];

  const block = h('select', { class: 'tb__select', 'aria-label': 'Text style' },
    new Option('Paragraph', 'p'), new Option('Heading 2', '2'), new Option('Heading 3', '3'), new Option('Heading 4', '4'));
  block.addEventListener('change', () => {
    const v = block.value;
    if (v === 'p') editor.chain().focus().setParagraph().run();
    else editor.chain().focus().setHeading({ level: Number(v) as 2 | 3 | 4 }).run();
  });
  bar.append(block);

  const made: [HTMLButtonElement, Btn][] = [];
  const mk = (b: Btn) => {
    const el = h('button', { type: 'button', class: `tb__btn ${b.cls ?? ''}`, title: b.title, 'aria-label': b.title }, b.label);
    el.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the selection
    el.addEventListener('click', () => b.run(editor));
    made.push([el, b]);
    return el;
  };
  for (const g of groups) bar.append(h('span', { class: 'tb__group' }, ...g.map(mk)));
  tableBar.append(h('span', { class: 'tb__label' }, 'Table'), ...tableBtns.map(mk));

  const sync = () => {
    for (const [el, b] of made) if (b.active) el.setAttribute('aria-pressed', String(b.active(editor)));
    const lvl = [2, 3, 4].find((l) => editor.isActive('heading', { level: l }));
    block.value = lvl ? String(lvl) : 'p';
    block.disabled = !(editor.isActive('paragraph') || lvl);
    tableBar.hidden = !editor.isActive('table');
  };
  editor.on('selectionUpdate', sync);
  editor.on('transaction', sync);
  sync();

  file.addEventListener('change', () => { insertImages([...(file.files ?? [])]); file.value = ''; });
  editor.view.dom.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(editor); }
  });

  return {
    editor,
    getHTML: () => docToHtml(editor.state.doc),
    setHTML: (html: string) => { editor.commands.setContent(extractSvgs(html), { emitUpdate: false }); sync(); },
    focus: () => editor.commands.focus('start'),
    destroy: () => editor.destroy(),
  };
}
export type PostEditor = ReturnType<typeof createPostEditor>;
