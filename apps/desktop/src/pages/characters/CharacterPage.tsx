import { useEffect, useState } from 'react';
import { Download, Trash2, ArrowRightLeft } from 'lucide-react';
import { SRD, type CampaignRecord, type CharacterData } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import type { Origin } from '../../lib/backend.ts';
import { Button, Empty, Field, Modal, useAction, useConfirm } from '../../ui/kit.tsx';
import { CharacterSheet } from './Sheet.tsx';
import { useCharacterRecord, exportCharacter, VersionHistory } from './useCharacter.tsx';
import { SaveTarget } from './Creator.tsx';

/** A character outside any open campaign: /character/<origin>/<id>. */
export default function CharacterPage() {
  const app = useApp();
  const [, origin, id] = app.route.parts as [string, Origin, string];
  const [initial, setInitial] = useState<CampaignRecord<'character'> | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    try {
      void app.backend(origin).listRecords(null, 'character').then((list) => setInitial((list.find((r) => r.id === id) as CampaignRecord<'character'>) ?? null)).catch(() => setInitial(null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [origin, id]);
  if (error) return <Empty title="Not available">{error}</Empty>;
  if (initial === undefined) return null;
  if (!initial) return <Empty title="Character not found" action={<Button onClick={() => navigate('/characters')}>My characters</Button>} />;
  if (initial.campaignId) {
    navigate(`/c/${origin}:${initial.campaignId}/characters?id=${id}`);
    return null;
  }
  return <Standalone backendOrigin={origin} initial={initial} />;
}

function Standalone({ backendOrigin, initial }: { backendOrigin: Origin; initial: CampaignRecord<'character'> }) {
  const app = useApp();
  const backend = app.backend(backendOrigin);
  const { rec, change } = useCharacterRecord(backend, initial);
  const ask = useConfirm();
  const [moving, setMoving] = useState(false);
  if (!rec) return null;
  return (
    <>
      <CharacterSheet
        ch={rec.data as CharacterData}
        onChange={change}
        content={SRD}
        header={
          <>
            <Button icon={<ArrowRightLeft className="size-4" />} onClick={() => setMoving(true)}>Bring to a campaign</Button>
            <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => void exportCharacter(rec)}>Export</Button>
            <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={async () => {
              if (!(await ask({ title: `Delete ${rec.data.name || 'this character'}?`, body: 'It moves to the trash; you can restore it from Settings → Application.', danger: true, confirm: 'Delete' }))) return;
              await backend.deleteRecord(rec);
              navigate('/characters');
            }} />
          </>
        }
        history={<VersionHistory backend={backend} id={rec.id} onRestored={() => location.reload()} />}
      />
      <MoveDialog open={moving} onClose={() => setMoving(false)} rec={rec} origin={backendOrigin} />
    </>
  );
}

export function MoveDialog({ open, onClose, rec, origin }: { open: boolean; onClose: () => void; rec: CampaignRecord; origin: Origin }) {
  const app = useApp();
  const [target, setTarget] = useState(`${origin}|`);
  const { busy, run } = useAction();
  const move = () =>
    run(async () => {
      const [to, campaignId] = target.split('|') as [Origin, string];
      if (to === origin) {
        await app.backend(origin).saveRecord({ ...rec, campaignId: campaignId || null }, { isNew: false });
      } else {
        // Different place (this computer ↔ server): copy it there; the original stays where it was.
        await app.backend(to).saveRecord({ ...rec, id: crypto.randomUUID(), campaignId: campaignId || null, rev: 0, visibility: campaignId ? 'party' : 'private' }, { isNew: true });
      }
      onClose();
      navigate(campaignId ? `/c/${to}:${campaignId}/characters` : '/characters');
    }, 'Character moved.');
  return (
    <Modal open={open} onClose={onClose} title="Bring this character somewhere" footer={<Button variant="primary" busy={busy} onClick={move}>Move</Button>}>
      <Field label="Destination" hint="Moving between this computer and a server makes a copy.">
        <SaveTarget value={target} onChange={setTarget} />
      </Field>
    </Modal>
  );
}
