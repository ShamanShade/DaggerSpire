import { useEffect, useState } from 'react';
import { FileImage, Upload, Download, FileText } from 'lucide-react';
import { type HandoutData } from '@daggerspire/core';
import { useApp } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { pickUpload, saveBinaryDialog } from '../../lib/native.ts';
import { Badge, Button, Field, Input, PageHeader, Toggle, bytes, useAction } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { RichText, RichView } from '../../ui/widgets.tsx';

export default function Handouts() {
  const c = useCampaign();
  return (
    <>
      <PageHeader title="Handouts" icon={<FileImage />} subtitle={c.isGm ? 'Images, maps, PDFs and lore. Share with everyone or chosen players; keep the rest GM-only.' : 'What your GM has shared with you.'} />
      <EntityWorkspace kind="handout" groupBy={(r) => r.data.folder || 'Handouts'} listExtra={(r) => r.data.fileName ?? 'Text'} editor={({ data, set, readOnly }) => <HandoutEditor data={data} set={set} readOnly={readOnly} />} />
    </>
  );
}

function HandoutEditor({ data, set, readOnly }: { data: HandoutData; set: (p: Partial<HandoutData>) => void; readOnly: boolean }) {
  const c = useCampaign();
  const app = useApp();
  const { busy, run } = useAction();
  const [size, setSize] = useState<number | null>(null);
  const url = data.fileId && data.mime?.startsWith('image/') ? app.fileUrl(c.origin, data.fileId) : undefined;
  const [pdfUrl, setPdfUrl] = useState<string>();
  useEffect(() => {
    setPdfUrl(undefined);
    if (data.fileId && data.mime === 'application/pdf') void c.backend.fileBytes(data.fileId).then((f) => (setSize(f.bytes.length), setPdfUrl(URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime }))))).catch(() => {});
  }, [data.fileId]);
  const upload = () =>
    run(async () => {
      const f = await pickUpload();
      if (!f) return;
      const up = await c.backend.upload(f, { campaignId: c.origin === 'remote' ? c.campaign.id : undefined });
      set({ fileId: up.id, fileName: f.name, mime: f.mime, title: data.title || f.name.replace(/\.\w+$/, '') });
    });
  const download = () => run(async () => { const f = await c.backend.fileBytes(data.fileId!); await saveBinaryDialog(data.fileName ?? 'handout', f.bytes); });
  return (
    <div className="space-y-4">
      <Input disabled={readOnly} value={data.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" className="font-display text-lg" />
      <div className="flex flex-wrap items-center gap-3">
        {!readOnly && <Button icon={<Upload className="size-4" />} busy={busy} onClick={upload}>{data.fileId ? 'Replace file' : 'Attach a file'}</Button>}
        {data.fileId && (readOnly ? data.downloadable : true) && <Button variant="ghost" icon={<Download className="size-4" />} onClick={download}>Download</Button>}
        {data.fileName && <Badge><FileText className="size-3" /> {data.fileName}{size ? ` · ${bytes(size)}` : ''}</Badge>}
        {!readOnly && <Field label="Folder" className="w-48"><Input value={data.folder} onChange={(e) => set({ folder: e.target.value })} /></Field>}
      </div>
      {!readOnly && <Toggle checked={data.downloadable} onChange={(downloadable) => set({ downloadable })} label="Players may download the file" />}
      {url && <img src={url} alt="" className="max-h-[60vh] rounded-xl border border-line object-contain" />}
      {pdfUrl && <iframe title="PDF" src={pdfUrl} className="h-[70vh] w-full rounded-xl border border-line bg-white" />}
      {readOnly ? <RichView html={data.body} /> : <RichText value={data.body} onChange={(body) => set({ body })} placeholder="Text of the handout, or notes about it…" />}
    </div>
  );
}
