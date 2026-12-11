import { useEffect, useRef, useState } from 'react';
import { makeBundle, type CampaignRecord, type CharacterData } from '@daggerspire/core';
import type { Backend } from '../../lib/backend.ts';
import { saveFileDialog } from '../../lib/native.ts';
import { Button, Panel, timeAgo, useConfirm, useToast } from '../../ui/kit.tsx';

/** Holds a character record, applies edits immediately and saves them shortly after (autosave). */
export function useCharacterRecord(backend: Backend, initial: CampaignRecord<'character'> | null) {
  const [rec, setRec] = useState(initial);
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved');
  const pending = useRef<CampaignRecord<'character'> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    // Live updates from elsewhere (GM marks damage, roll adds Hope) win unless we have unsaved edits.
    if (initial && !pending.current) setRec(initial);
  }, [initial]);
  const flush = async () => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setState('saving');
    try {
      const saved = (await backend.saveRecord(next, { isNew: false })) as CampaignRecord<'character'>;
      if (!pending.current) setRec(saved);
      setState('saved');
    } catch {
      setState('error');
    }
  };
  useEffect(() => () => void flush(), []);
  const change = (data: CharacterData) => {
    if (!rec) return;
    const next = { ...rec, data };
    setRec(next);
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 500);
  };
  return { rec, change, state };
}

export function exportCharacter(rec: CampaignRecord) {
  const bundle = makeBundle('character', [{ ...rec, campaignId: null }], { app: 'DaggerSpire desktop' });
  return saveFileDialog(`${((rec.data as CharacterData).name || 'character').replace(/[^\w -]/g, '')}.dspire`, JSON.stringify(bundle, null, 1));
}

export function VersionHistory({ backend, id, onRestored }: { backend: Backend; id: string; onRestored: (r: CampaignRecord) => void }) {
  const [list, setList] = useState<{ rev: number; created: number; user_name?: string; data: any }[]>([]);
  const ask = useConfirm();
  const toast = useToast();
  useEffect(() => void backend.versions(id).then(setList).catch(() => setList([])), [id]);
  return (
    <Panel title="Version history" bodyClass="p-0">
      {list.length === 0 && <p className="p-4 text-sm text-muted">Earlier versions appear here as you make changes.</p>}
      {list.map((v) => (
        <div key={v.rev} className="flex items-center gap-3 border-b border-line/50 px-4 py-2 text-sm">
          <span className="w-16 text-muted">v{v.rev}</span>
          <span className="flex-1">{new Date(v.created).toLocaleString()} {v.user_name ? `· ${v.user_name}` : ''} <span className="text-faint">({timeAgo(v.created)})</span></span>
          <Button size="sm" variant="ghost" onClick={async () => {
            if (!(await ask({ title: `Restore version ${v.rev}?`, body: 'The current version stays in the history, so you can switch back.' }))) return;
            const r = await backend.restoreVersion(id, v.rev);
            toast('Restored.', 'ok');
            onRestored(r);
          }}>Restore</Button>
        </div>
      ))}
    </Panel>
  );
}
