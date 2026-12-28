import { useMemo, useState, type ReactNode } from 'react';
import { BookOpen, Bookmark, BookmarkCheck, Clock } from 'lucide-react';
import { SRD, REST_MOVES, CONDITION_TEXT, SCENE_FEAR, FEAR_SPENDS, BP_COST, type Srd } from '@daggerspire/core';
import { useApp } from '../lib/app.tsx';
import { useMaybeCampaign } from '../lib/campaign.tsx';
import { Badge, Button, Empty, PageHeader, Panel, SearchBox, Select, cx } from '../ui/kit.tsx';
import { Md } from '../ui/widgets.tsx';
import { AdversaryBlock, EnvironmentBlock } from './campaign/Encounters.tsx';

type Cat = keyof Srd | 'quick';
const CATS: { id: Cat; label: string }[] = [
  { id: 'quick', label: 'Quick reference' }, { id: 'classes', label: 'Classes' }, { id: 'subclasses', label: 'Subclasses' }, { id: 'ancestries', label: 'Ancestries' },
  { id: 'communities', label: 'Communities' }, { id: 'abilities', label: 'Domain cards' }, { id: 'domains', label: 'Domains' }, { id: 'weapons', label: 'Weapons' },
  { id: 'armor', label: 'Armor' }, { id: 'items', label: 'Loot' }, { id: 'consumables', label: 'Consumables' }, { id: 'adversaries', label: 'Adversaries' },
  { id: 'environments', label: 'Environments' }, { id: 'beastforms', label: 'Beastforms' }, { id: 'transformations', label: 'Transformations' },
];
type Entry = { cat: keyof Srd; id: string; name: string; tier?: number; level?: number; domain?: string; classId?: string; source?: string; homebrew?: boolean; text: string; raw: any };

function entries(data: Srd): Entry[] {
  const out: Entry[] = [];
  for (const cat of Object.keys(data) as (keyof Srd)[]) {
    for (const x of data[cat] as any[]) {
      const text = [x.description, x.text, x.body, x.feature?.text, ...(x.features ?? []).map((f: any) => `${f.name} ${f.text}`), ...(x.classFeatures ?? []).map((f: any) => `${f.name} ${f.text}`)].filter(Boolean).join(' ');
      out.push({ cat, id: x.id, name: x.name, tier: x.tier, level: x.level, domain: x.domain ?? x.domains?.join(' '), classId: x.classId, source: x.source, homebrew: x.homebrew, text, raw: x });
    }
  }
  return out;
}

export default function Rules() {
  const c = useMaybeCampaign();
  const app = useApp();
  const data = c?.content ?? SRD;
  const all = useMemo(() => entries(data), [data]);
  const [cat, setCat] = useState<Cat>('quick');
  const [q, setQ] = useState('');
  const [tier, setTier] = useState(0);
  const [domain, setDomain] = useState('');
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState<Entry | null>(null);
  const bm = app.settings.rulesBookmarks;
  const recent = app.settings.rulesRecent;
  const key = (e: Entry) => `${e.cat}:${e.id}`;
  const show = (e: Entry) => {
    setOpen(e);
    app.setSettings({ rulesRecent: [key(e), ...recent.filter((k) => k !== key(e))].slice(0, 12) });
  };
  const term = q.trim().toLowerCase();
  const list = all.filter((e) =>
    (term ? true : cat !== 'quick' && e.cat === cat) &&
    (!term || e.name.toLowerCase().includes(term) || e.text.toLowerCase().includes(term)) &&
    (!tier || e.tier === tier || e.level === tier) &&
    (!domain || (e.domain ?? '').includes(domain)) &&
    (!cls || e.classId === cls || e.raw.id === cls || (e.cat === 'abilities' && data.classes.find((x) => x.id === cls)?.domains.includes(e.raw.domain))),
  ).slice(0, 300);
  const domains = data.domains.map((d) => d.id);
  const byKey = (k: string) => all.find((e) => key(e) === k);
  return (
    <>
      <PageHeader title="Rules Reference" icon={<BookOpen />} subtitle="Daggerheart SRD content and your enabled homebrew. Open it beside the tabletop any time." />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-4">
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:block lg:space-y-0.5">
            {CATS.map((x) => <button key={x.id} onClick={() => (setCat(x.id), setQ(''), setOpen(null))} className={cx('block shrink-0 rounded-lg px-3 py-1.5 text-left text-sm lg:w-full', cat === x.id && !term ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-panel2')}>{x.label}</button>)}
          </div>
          {bm.length > 0 && <div><div className="mb-1 flex items-center gap-1 px-2 text-[10px] font-bold uppercase tracking-widest text-faint"><Bookmark className="size-3" />Bookmarks</div>{bm.map((k) => byKey(k)).filter(Boolean).map((e) => <button key={key(e!)} onClick={() => show(e!)} className="block w-full truncate rounded px-3 py-1 text-left text-xs text-muted hover:text-ink">{e!.name}</button>)}</div>}
          {recent.length > 0 && <div className="max-lg:hidden"><div className="mb-1 flex items-center gap-1 px-2 text-[10px] font-bold uppercase tracking-widest text-faint"><Clock className="size-3" />Recent</div>{recent.map((k) => byKey(k)).filter(Boolean).map((e) => <button key={key(e!)} onClick={() => show(e!)} className="block w-full truncate rounded px-3 py-1 text-left text-xs text-muted hover:text-ink">{e!.name}</button>)}</div>}
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-2">
            <SearchBox value={q} onChange={setQ} placeholder="Search everything: names, abilities, keywords…" className="min-w-full flex-1 sm:min-w-72" />
            <Select value={String(tier)} onChange={(e) => setTier(Number(e.target.value))} className="flex-1 sm:w-32 sm:flex-none"><option value="0">Any tier/level</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) => <option key={t} value={t}>{t}</option>)}</Select>
            <Select value={domain} onChange={(e) => setDomain(e.target.value)} className="flex-1 sm:w-36 sm:flex-none"><option value="">Any domain</option>{domains.map((d) => <option key={d}>{d}</option>)}</Select>
            <Select value={cls} onChange={(e) => setCls(e.target.value)} className="flex-1 sm:w-36 sm:flex-none"><option value="">Any class</option>{data.classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
          </div>
          {open ? (
            <div>
              <Button variant="ghost" size="sm" className="mb-2" onClick={() => setOpen(null)}>← Back to results</Button>
              <EntryView e={open} data={data} bookmarked={bm.includes(key(open))} toggle={() => app.setSettings({ rulesBookmarks: bm.includes(key(open)) ? bm.filter((k) => k !== key(open)) : [...bm, key(open)] })} />
            </div>
          ) : cat === 'quick' && !term ? <QuickReference /> : list.length ? (
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {list.map((e) => (
                <button key={key(e)} onClick={() => show(e)} className="rounded-xl border border-line bg-panel p-3 text-left hover:border-accent">
                  <div className="flex items-start justify-between gap-2"><span className="font-semibold">{e.name}</span>{e.homebrew ? <Badge tone="accent">Homebrew</Badge> : e.source ? <Badge>{e.source}</Badge> : null}</div>
                  <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-muted">{CATS.find((x) => x.id === e.cat)?.label}{e.tier ? ` · Tier ${e.tier}` : ''}{e.level ? ` · Level ${e.level}` : ''}{e.domain && e.cat === 'abilities' ? ` · ${e.domain}` : ''}</div>
                  <p className="mt-1 line-clamp-2 text-xs text-faint">{e.text.replace(/[*_#]/g, '')}</p>
                </button>
              ))}
            </div>
          ) : <Empty title="Nothing matches" />}
        </div>
      </div>
      <p className="mt-8 text-xs text-faint">This product includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC, under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com/. There are minor modifications to format and structure. Entries marked Homebrew were made by users and are not official.</p>
    </>
  );
}

function EntryView({ e, data, bookmarked, toggle }: { e: Entry; data: Srd; bookmarked: boolean; toggle: () => void }) {
  const x = e.raw;
  const head = (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="font-display text-2xl">{x.name}</h2>
      {e.homebrew ? <Badge tone="accent">Homebrew</Badge> : <Badge>{e.source ?? 'Daggerheart SRD'}</Badge>}
      <Button size="sm" variant="ghost" className="ml-auto" icon={bookmarked ? <BookmarkCheck className="size-4 text-accent" /> : <Bookmark className="size-4" />} onClick={toggle}>{bookmarked ? 'Bookmarked' : 'Bookmark'}</Button>
    </div>
  );
  if (e.cat === 'adversaries') return <div>{head}<AdversaryBlock a={x} /></div>;
  if (e.cat === 'environments') return <div>{head}<EnvironmentBlock e={x} /></div>;
  const feats = (list?: { name: string; text: string }[], title?: string): ReactNode => list?.length ? <div className="space-y-1">{title && <div className="mt-3 text-xs font-semibold uppercase text-muted">{title}</div>}{list.map((f) => <Md key={f.name} text={`**${f.name}:** ${f.text}`} />)}</div> : null;
  return (
    <Panel>
      {head}
      {e.cat === 'classes' && (
        <>
          <p className="text-sm text-muted">{x.description}</p>
          <div className="mt-2 flex flex-wrap gap-1">{x.domains.map((d: string) => <Badge key={d} tone="accent">{d}</Badge>)}<Badge>Evasion {x.evasion}</Badge><Badge>HP {x.hp}</Badge></div>
          {x.hopeFeature && feats([x.hopeFeature], 'Hope feature')}
          {feats(x.classFeatures, 'Class features')}
          <div className="mt-3 text-xs font-semibold uppercase text-muted">Subclasses</div>
          <div className="flex gap-1">{data.subclasses.filter((s) => s.classId === x.id).map((s) => <Badge key={s.id}>{s.name}</Badge>)}</div>
        </>
      )}
      {e.cat === 'subclasses' && (<><p className="text-sm text-muted">{x.description}</p>{feats(x.foundation, 'Foundation')}{feats(x.specialization, 'Specialization')}{feats(x.mastery, 'Mastery')}</>)}
      {(e.cat === 'ancestries' || e.cat === 'communities' || e.cat === 'transformations') && (<><p className="text-sm text-muted">{x.description}</p>{feats(x.features)}</>)}
      {e.cat === 'abilities' && (<><div className="mb-2 flex gap-1"><Badge tone="accent">{x.domain}</Badge><Badge>Level {x.level}</Badge><Badge>{x.type}</Badge><Badge>Recall cost {x.recallCost}</Badge></div><Md text={x.text} /></>)}
      {e.cat === 'domains' && (<><p className="text-sm">{x.description}</p><div className="mt-2 text-xs text-muted">{data.abilities.filter((a) => a.domain === x.id).length} cards</div></>)}
      {e.cat === 'weapons' && (<><div className="flex flex-wrap gap-1"><Badge>Tier {x.tier}</Badge><Badge>{x.category}</Badge><Badge>{x.trait}</Badge><Badge>{x.range}</Badge><Badge>{x.damage}</Badge><Badge>{x.burden}</Badge></div>{x.feature && feats([x.feature])}</>)}
      {e.cat === 'armor' && (<><div className="flex flex-wrap gap-1"><Badge>Tier {x.tier}</Badge><Badge>Thresholds {x.thresholds.join('/')}</Badge><Badge>Score {x.score}</Badge></div>{x.feature && feats([x.feature])}</>)}
      {(e.cat === 'items' || e.cat === 'consumables') && <Md text={x.text} />}
      {e.cat === 'beastforms' && <Md text={x.body} />}
    </Panel>
  );
}

export function QuickReference({ compact }: { compact?: boolean }) {
  const card = (title: string, body: ReactNode) => <Panel title={title} bodyClass={compact ? 'p-3 text-xs' : 'text-sm'}>{body}</Panel>;
  return (
    <div className={cx('grid gap-4', compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3')}>
      {card('Action rolls', <ul className="space-y-1"><li>Roll the <b className="text-hope">Hope</b> and <b className="text-fear">Fear</b> d12s, add a trait and any Experiences (1 Hope each).</li><li>Meet or beat the Difficulty to succeed. Higher die names the result: with Hope (you gain a Hope) or with Fear (the GM gains a Fear).</li><li>Matching dice: <b>critical success</b>; gain a Hope and clear a Stress.</li><li>Advantage adds a d6; disadvantage subtracts one.</li></ul>)}
      {card('Damage & thresholds', <ul className="space-y-1"><li>Below Major threshold: mark 1 HP.</li><li>Major or more: mark 2 HP. Severe or more: mark 3 HP.</li><li>Mark an Armor Slot to reduce the damage one step.</li><li>Critical damage adds the maximum value of the dice.</li></ul>)}
      {card('Range', <ul className="space-y-1"><li><b>Melee</b>: within reach</li><li><b>Very Close</b>: a few steps</li><li><b>Close</b>: a short run</li><li><b>Far</b>: across a large room</li><li><b>Very Far</b>: as far as you can see clearly</li></ul>)}
      {card('Conditions', <ul className="space-y-1">{Object.entries(CONDITION_TEXT).map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul>)}
      {card('Rests', <div className="space-y-2"><div><b>Short rest</b> — pick two:<ul className="ml-4 list-disc">{REST_MOVES.short.map((m) => <li key={m.id}>{m.label}: {m.text}</li>)}</ul></div><div><b>Long rest</b> — pick two:<ul className="ml-4 list-disc">{REST_MOVES.long.map((m) => <li key={m.id}>{m.label}</li>)}</ul></div></div>)}
      {card('Death moves', <ul className="space-y-1"><li><b>Blaze of Glory</b>: one last critical action, then death.</li><li><b>Avoid Death</b>: fall unconscious; Hope Die at or under your level gives a scar.</li><li><b>Risk It All</b>: Duality roll; Hope higher clears HP/Stress, Fear higher means death.</li></ul>)}
      {card('Spending Fear (GM)', <><ul className="ml-4 list-disc">{FEAR_SPENDS.map((f) => <li key={f}>{f}</li>)}</ul><div className="mt-2 grid grid-cols-2 gap-x-2 text-xs">{SCENE_FEAR.map((s) => <div key={s.label}>{s.label}: {s.fear}</div>)}</div></>)}
      {card('Battle Points (GM)', <><p>Budget: 3 × PCs + 2.</p><div className="mt-1 grid grid-cols-2 gap-x-2 text-xs">{Object.entries(BP_COST).map(([k, v]) => <div key={k}>{k}: {v}</div>)}</div></>)}
      {card('Spotlight', <p>No turn order: the spotlight moves to whoever the fiction calls for. When a player rolls with Fear or fails, the GM may take the spotlight and make a move.</p>)}
    </div>
  );
}
