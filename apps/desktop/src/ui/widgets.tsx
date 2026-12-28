import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Bold, Italic, Heading1, Heading2, List, ListOrdered, Quote, Link2, ImagePlus, Undo2, Redo2, Eye, EyeOff, Users, Lock, ImageIcon, X } from 'lucide-react';
import { KIND_INFO, VISIBILITY_LABELS, recordTitle, type CampaignRecord, type RecordKind, type Visibility } from '@daggerspire/core';
import { Button, IconButton, Modal, SearchBox, Select, cx, useAction } from './kit.tsx';
import { useApp, navigate } from '../lib/app.tsx';
import { useMaybeCampaign } from '../lib/campaign.tsx';
import { pickUpload } from '../lib/native.ts';
import { Autosaver, type SaveStatus } from '../lib/autosave.ts';
import type { Origin } from '../lib/backend.ts';

// ------------------------------------------------------------------ links between records

/** Internal links look like ds://<kind>/<id>; clicking one opens that record. */
export const recordHref = (kind: RecordKind, id: string) => `ds://${kind}/${id}`;
const KIND_PAGE: Partial<Record<RecordKind, string>> = {
  npc: 'npcs', quest: 'quests', location: 'world', faction: 'world', lore: 'world', event: 'world', note: 'journal', handout: 'handouts',
  session: 'sessions', encounter: 'encounters', scene: 'tabletop', character: 'characters', homebrew: 'homebrew', story: 'story',
};
export function openRecordLink(campaignKey: string, kind: RecordKind, id: string) {
  const page = KIND_PAGE[kind] ?? 'overview';
  navigate(`/c/${campaignKey}/${page}?id=${id}${['location', 'faction', 'lore', 'event'].includes(kind) ? `&tab=${kind}` : ''}`);
}
function handleLinkClick(e: React.MouseEvent, campaignKey?: string) {
  const a = (e.target as HTMLElement).closest('a');
  if (!a) return;
  const href = a.getAttribute('href') ?? '';
  e.preventDefault();
  const m = href.match(/^ds:\/\/(\w+)\/(.+)$/);
  if (m && campaignKey) openRecordLink(campaignKey, m[1] as RecordKind, m[2]);
  else if (/^https?:/.test(href)) void import('../lib/native.ts').then((n) => n.openExternal(href));
}

// ------------------------------------------------------------------ rich text

export function RichText({ value, onChange, placeholder, minHeight = 160, origin }: { value: string; onChange: (html: string) => void; placeholder?: string; minHeight?: number; origin?: Origin }) {
  const c = useMaybeCampaign();
  const app = useApp();
  const [linkOpen, setLinkOpen] = useState(false);
  const editor = useEditor({
    extensions: [StarterKit, Link.configure({ openOnClick: false, autolink: true }), Image.configure({ allowBase64: true })],
    content: value || '',
    editorProps: { attributes: { class: 'prose-ds ProseMirror selectable px-3 py-2', 'data-placeholder': placeholder ?? '' } },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });
  useEffect(() => {
    // Leaving for a page that is still loading re-runs this after the editor is gone.
    if (editor && !editor.isDestroyed && value !== editor.getHTML() && !editor.isFocused) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value, editor]);
  if (!editor) return null;
  const b = (label: string, icon: ReactNode, run: () => void, active?: boolean) => (
    <IconButton label={label} onClick={run} className={cx('size-7', active && 'bg-panel2 text-accent')}>
      {icon}
    </IconButton>
  );
  const addImage = async () => {
    const f = await pickUpload('image');
    if (!f) return;
    const backend = c?.backend ?? app.backend(origin ?? 'local');
    const up = await backend.upload(f, { campaignId: c?.origin === 'remote' ? c.campaign.id : undefined });
    // Images are stored as files; embed as a data URL so notes stay readable offline and in exports.
    const { bytes, mime } = await backend.fileBytes(up.id);
    const { toBase64 } = await import('../lib/native.ts');
    editor.chain().focus().setImage({ src: `data:${mime};base64,${toBase64(bytes)}`, alt: f.name }).run();
  };
  return (
    <div className="rounded-lg border border-line bg-bg2 focus-within:border-accent">
      <div className="flex items-center gap-0.5 overflow-x-auto border-b border-line px-1 py-1 [scrollbar-width:none] sm:flex-wrap">
        {b('Bold', <Bold className="size-4" />, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
        {b('Italic', <Italic className="size-4" />, () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
        {b('Heading', <Heading1 className="size-4" />, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 }))}
        {b('Subheading', <Heading2 className="size-4" />, () => editor.chain().focus().toggleHeading({ level: 3 }).run(), editor.isActive('heading', { level: 3 }))}
        {b('Bullet list', <List className="size-4" />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'))}
        {b('Numbered list', <ListOrdered className="size-4" />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList'))}
        {b('Quote', <Quote className="size-4" />, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive('blockquote'))}
        {b('Link', <Link2 className="size-4" />, () => setLinkOpen(true), editor.isActive('link'))}
        {b('Image', <ImagePlus className="size-4" />, () => void addImage())}
        <span className="mx-1 h-4 w-px bg-line" />
        {b('Undo', <Undo2 className="size-4" />, () => editor.chain().focus().undo().run())}
        {b('Redo', <Redo2 className="size-4" />, () => editor.chain().focus().redo().run())}
      </div>
      <div style={{ minHeight }} onClick={(e) => (e.ctrlKey || e.metaKey) && handleLinkClick(e, c?.key)}>
        <EditorContent editor={editor} />
      </div>
      <LinkDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        onPick={(href, text) => {
          const { from, to } = editor.state.selection;
          if (from === to) editor.chain().focus().insertContent(`<a href="${href}">${text.replace(/</g, '&lt;')}</a> `).run();
          else editor.chain().focus().setLink({ href }).run();
          setLinkOpen(false);
        }}
      />
    </div>
  );
}

function LinkDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (href: string, text: string) => void }) {
  const c = useMaybeCampaign();
  const [q, setQ] = useState('');
  const [url, setUrl] = useState('');
  const results = useMemo(() => {
    if (!c) return [];
    const kinds: RecordKind[] = ['story', 'npc', 'quest', 'location', 'faction', 'lore', 'event', 'character', 'note', 'handout', 'session'];
    return kinds.flatMap((k) => c.list(k)).filter((r) => recordTitle(r).toLowerCase().includes(q.toLowerCase())).slice(0, 30);
  }, [c, q]);
  return (
    <Modal open={open} onClose={onClose} title="Insert link">
      <div className="space-y-4">
        {c && (
          <div className="space-y-2">
            <SearchBox value={q} onChange={setQ} placeholder="Link to an NPC, quest, location, character…" />
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {results.map((r) => (
                <button key={r.id} onClick={() => onPick(recordHref(r.kind, r.id), recordTitle(r))} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-panel2">
                  <span>{recordTitle(r)}</span>
                  <span className="text-xs text-muted">{KIND_INFO[r.kind].label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex gap-2">
          <input className="h-9 flex-1 rounded-lg border border-line bg-bg2 px-3 text-sm" placeholder="or a web address: https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button variant="primary" disabled={!/^https?:\/\//.test(url)} onClick={() => onPick(url, url)}>
            Add
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Read-only rich text. HTML comes from our own editor; scripts/handlers are stripped before display. */
export function RichView({ html, className }: { html: string; className?: string }) {
  const c = useMaybeCampaign();
  const clean = useMemo(() => sanitize(html), [html]);
  if (!clean.trim() || clean === '<p></p>') return null;
  return <div className={cx('prose-ds selectable', className)} onClick={(e) => handleLinkClick(e, c?.key)} dangerouslySetInnerHTML={{ __html: clean }} />;
}
export function sanitize(html: string) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,form,input,button').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const v = a.value.trim().toLowerCase();
      if (a.name.startsWith('on') || ((a.name === 'href' || a.name === 'src') && (v.startsWith('javascript:') || v.startsWith('vbscript:')))) el.removeAttribute(a.name);
      if (a.name === 'src' && !/^(data:image\/|blob:|https?:)/.test(v)) el.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}
export const htmlToText = (html: string) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent ?? '';

// ------------------------------------------------------------------ SRD markdown

/** Renders the SRD's light markdown (**bold**, _italic_, lists, tables, headings). */
export function Md({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => mdToHtml(text ?? ''), [text]);
  return <div className={cx('prose-ds selectable text-sm', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
export function mdToHtml(md: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w])_(.+?)_(?=[^\w]|$)/g, '$1<em>$2</em>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let table: string[][] | null = null;
  const flush = () => {
    if (list) out.push(`</${list}>`), (list = null);
    if (table) {
      const [head, , ...rows] = table;
      out.push(`<table class="my-2 w-full text-xs"><thead><tr>${head.map((h) => `<th class="border-b border-line p-1 text-left">${inline(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td class="border-b border-line/50 p-1">${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      table = null;
    }
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    if (/^\|.*\|$/.test(line.trim())) {
      if (list) out.push(`</${list}>`), (list = null);
      (table ??= []).push(line.trim().slice(1, -1).split('|').map((c) => c.trim()));
      continue;
    }
    if (table) flush();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      if (list !== 'ul') flush(), out.push('<ul>'), (list = 'ul');
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+\.\s+(.*)/))) {
      if (list !== 'ol') flush(), out.push('<ol>'), (list = 'ol');
      out.push(`<li>${inline(m[1])}</li>`);
    } else {
      flush();
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) out.push(`<h${Math.min(3, m[1].length + 1)}>${inline(m[2])}</h${Math.min(3, m[1].length + 1)}>`);
      else if (line.startsWith('>')) out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join('');
}

// ------------------------------------------------------------------ pickers

export function VisibilityPicker({ value, onChange, allowGm = true, sharedWith, onShared }: { value: Visibility; onChange: (v: Visibility) => void; allowGm?: boolean; sharedWith?: string[]; onShared?: (ids: string[]) => void }) {
  const c = useMaybeCampaign();
  const icons: Record<Visibility, ReactNode> = { gm: <EyeOff className="size-3.5" />, party: <Eye className="size-3.5" />, private: <Lock className="size-3.5" />, users: <Users className="size-3.5" /> };
  const opts = (Object.keys(VISIBILITY_LABELS) as Visibility[]).filter((v) => allowGm || v !== 'gm');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {opts.map((v) => (
          <button key={v} onClick={() => onChange(v)} className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs pointer-coarse:py-2', value === v ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:text-ink')}>
            {icons[v]} {VISIBILITY_LABELS[v]}
          </button>
        ))}
      </div>
      {value === 'users' && c && onShared && (
        <div className="flex flex-wrap gap-1">
          {c.members.filter((m) => m.id !== c.me.id && (m.role === 'player' || m.role === 'observer')).map((m) => {
            const on = sharedWith?.includes(m.id);
            return (
              <button key={m.id} onClick={() => onShared(on ? sharedWith!.filter((x) => x !== m.id) : [...(sharedWith ?? []), m.id])} className={cx('rounded-full border px-2 py-0.5 text-xs', on ? 'border-accent text-ink' : 'border-line text-muted')}>
                {m.name}
              </button>
            );
          })}
          {c.members.length <= 1 && <span className="text-xs text-faint">No players in this campaign yet.</span>}
        </div>
      )}
    </div>
  );
}

export function VisibilityBadge({ v }: { v: Visibility }) {
  if (v === 'party') return null;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold', v === 'gm' ? 'bg-fear/15 text-fear' : 'bg-panel2 text-muted')}>
      {v === 'gm' ? <EyeOff className="size-3" /> : v === 'private' ? <Lock className="size-3" /> : <Users className="size-3" />}
      {v === 'gm' ? 'GM only' : v === 'private' ? 'Private' : 'Shared'}
    </span>
  );
}

export function RecordSelect({ kind, value, onChange, placeholder = 'None', className }: { kind: RecordKind; value?: string; onChange: (id: string | undefined) => void; placeholder?: string; className?: string }) {
  const c = useMaybeCampaign();
  const list = c?.list(kind) ?? [];
  return (
    <Select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} className={className}>
      <option value="">{placeholder}</option>
      {list.map((r) => (
        <option key={r.id} value={r.id}>
          {recordTitle(r)}
        </option>
      ))}
    </Select>
  );
}

export function RecordChip({ rec, onClick }: { rec?: CampaignRecord; onClick?: () => void }) {
  const c = useMaybeCampaign();
  if (!rec) return null;
  return (
    <button onClick={onClick ?? (() => c && openRecordLink(c.key, rec.kind, rec.id))} className="inline-flex items-center gap-1 rounded-full border border-line bg-panel2 px-2 py-0.5 text-xs text-ink hover:border-accent">
      {recordTitle(rec)}
    </button>
  );
}

/** Upload or choose an image; stores the file id. */
export function ImagePicker({ value, onChange, label = 'Image', gmOnly, className, round }: { value?: string | null; onChange: (id: string | undefined) => void; label?: string; gmOnly?: boolean; className?: string; round?: boolean }) {
  const app = useApp();
  const c = useMaybeCampaign();
  const origin: Origin = c?.origin ?? 'local';
  const url = app.fileUrl(origin, value);
  const { busy, run } = useAction();
  const pick = () =>
    run(async () => {
      const f = await pickUpload('image');
      if (!f) return;
      const backend = c?.backend ?? app.local;
      const up = await backend.upload(f, { campaignId: c?.origin === 'remote' ? c.campaign.id : undefined, gmOnly });
      onChange(up.id);
    });
  return (
    <div className={cx('group relative overflow-hidden border border-line bg-bg2', round ? 'rounded-full' : 'rounded-xl', className ?? 'size-28')}>
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <div className="flex size-full flex-col items-center justify-center gap-1 text-faint"><ImageIcon className="size-6" /><span className="text-[10px]">{label}</span></div>}
      <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:flex-wrap pointer-coarse:content-end pointer-coarse:pb-1 pointer-coarse:bg-black/20 pointer-coarse:opacity-100">
        <Button size="sm" variant="primary" busy={busy} onClick={pick}>
          {value ? 'Change' : 'Upload'}
        </Button>
        {value && (
          <IconButton label="Remove image" className="text-white" onClick={() => onChange(undefined)}>
            <X className="size-4" />
          </IconButton>
        )}
      </div>
    </div>
  );
}

export function TagInput({ value, onChange, placeholder = 'Add tag…' }: { value: string[]; onChange: (t: string[]) => void; placeholder?: string }) {
  const [t, setT] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-bg2 px-2 py-1.5">
      {value.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">
          {tag}
          <button onClick={() => onChange(value.filter((x) => x !== tag))} aria-label={`Remove ${tag}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={t}
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && t.trim()) {
            e.preventDefault();
            if (!value.includes(t.trim())) onChange([...value, t.trim()]);
            setT('');
          } else if (e.key === 'Backspace' && !t && value.length) onChange(value.slice(0, -1));
        }}
        placeholder={placeholder}
        className="min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
      />
    </div>
  );
}

/** Autosave for editors. Leaving the page saves whatever is still waiting. */
export function useAutosaver<T>(value: T, save: (v: T) => Promise<unknown> | void, delay = 700) {
  const [state, setState] = useState<SaveStatus>('saved');
  const [saver] = useState(() => new Autosaver(value));
  saver.save = save;
  saver.onState = setState;
  useEffect(() => saver.edit(value, delay), [JSON.stringify(value)]);
  useEffect(() => () => void saver.flush(), []);
  return [state, saver] as const;
}
export const useAutosave = <T,>(...args: Parameters<typeof useAutosaver<T>>) => useAutosaver(...args)[0];
export function SaveState({ state }: { state: SaveStatus }) {
  return <span className={cx('text-xs', state === 'error' ? 'text-danger' : 'text-faint')}>{state === 'saved' ? 'All changes saved' : state === 'error' ? 'Not saved — check your connection' : 'Saving…'}</span>;
}
