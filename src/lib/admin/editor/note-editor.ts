// A one-paragraph Tiptap for notes: bold, italic, inline code and links.
import { Editor, Node, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { noteToHtml } from './serialize';
import { h, promptDialog, toast } from '../ui';

const OneLine = Node.create({ name: 'doc', topNode: true, content: 'paragraph' });

export function createNoteEditor(mount: HTMLElement, opts: { onSubmit: () => void; onChange?: () => void }) {
  const bar = h('div', { class: 'tb tb--small', role: 'toolbar', 'aria-label': 'Formatting' });
  const host = h('div', { class: 'ed ed--note' });
  mount.append(bar, host);
  const Submit = Extension.create({ name: 'submit', addKeyboardShortcuts: () => ({ 'Mod-Enter': () => { opts.onSubmit(); return true; } }) });
  const editor = new Editor({
    element: host,
    extensions: [
      OneLine,
      StarterKit.configure({
        document: false, blockquote: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false,
        codeBlock: false, heading: false, horizontalRule: false, hardBreak: false, strike: false, underline: false,
        dropcursor: false, gapcursor: false, trailingNode: false,
        link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } },
      }),
      Placeholder.configure({ placeholder: 'What’s up? (Ctrl+Enter to post)' }),
      Submit,
    ],
    editorProps: { attributes: { 'aria-label': 'Note', spellcheck: 'true' } },
    onUpdate: () => opts.onChange?.(),
  });
  const link = async () => {
    const prev = String(editor.getAttributes('link').href ?? '');
    const v = await promptDialog(prev ? 'Edit link' : 'Add link', 'URL', prev, { placeholder: 'https://…', hint: 'Leave empty to remove the link.', ok: 'Apply' });
    if (v === null) return;
    const url = v.trim();
    if (!url) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
    if (/^\s*(javascript|data|vbscript):/i.test(url)) { toast('That kind of link is not allowed.', 'err'); return; }
    const href = /^(https?:|mailto:|\/|#)/i.test(url) ? url : `https://${url}`;
    if (editor.state.selection.empty && !prev) editor.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
  };
  const btns: [string, string, string, () => void, string][] = [
    ['B', 'Bold (Ctrl+B)', 'bold', () => editor.chain().focus().toggleBold().run(), 'tb__b'],
    ['I', 'Italic (Ctrl+I)', 'italic', () => editor.chain().focus().toggleItalic().run(), 'tb__i'],
    ['</>', 'Inline code (Ctrl+E)', 'code', () => editor.chain().focus().toggleCode().run(), 'tb__mono'],
    ['Link', 'Link (Ctrl+K)', 'link', link, ''],
  ];
  const els = btns.map(([label, title, mark, run, cls]) => {
    const b = h('button', { type: 'button', class: `tb__btn ${cls}`, title, 'aria-label': title }, label);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', run);
    bar.append(b);
    return [b, mark] as const;
  });
  const sync = () => els.forEach(([b, m]) => b.setAttribute('aria-pressed', String(editor.isActive(m))));
  editor.on('transaction', sync);
  editor.view.dom.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); } });
  return {
    editor,
    getHTML: () => noteToHtml(editor.state.doc),
    setHTML: (html: string) => editor.commands.setContent(`<p>${html}</p>`, { emitUpdate: false }),
    isEmpty: () => editor.state.doc.textContent.trim() === '',
    focus: () => editor.commands.focus('end'),
    destroy: () => editor.destroy(),
  };
}
export type NoteEditor = ReturnType<typeof createNoteEditor>;
