import { useEffect, useState } from 'react';
import { Shield, Ban, Check, KeyRound, Megaphone, Trash2 } from 'lucide-react';
import { useApp } from '../lib/app.tsx';
import { Badge, Button, Empty, Field, Input, PageHeader, Panel, SearchBox, Stat, Tabs, Textarea, bytes, timeAgo, useAction, useConfirm } from '../ui/kit.tsx';

/** Server administration: separate from campaign GM powers; only accounts marked admin on the server see it. */
export default function Admin() {
  const app = useApp();
  const remote = app.remote;
  const [tab, setTab] = useState<'health' | 'users' | 'reports' | 'logs' | 'announce'>('health');
  if (!remote || !app.connection?.user.isAdmin) return <Empty title="Administrators only" icon={<Shield className="size-8" />}>This area manages the whole server and is only for its administrators. Being a campaign's Game Master doesn't grant it.</Empty>;
  return (
    <>
      <PageHeader title="Server administration" icon={<Shield />} subtitle={app.connection.server} />
      <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[{ id: 'health', label: 'Health' }, { id: 'users', label: 'Users' }, { id: 'reports', label: 'Reports' }, { id: 'logs', label: 'Logs' }, { id: 'announce', label: 'Announcements' }]} />
      {tab === 'health' && <Health />}
      {tab === 'users' && <Users />}
      {tab === 'reports' && <Reports />}
      {tab === 'logs' && <Logs />}
      {tab === 'announce' && <Announce />}
    </>
  );
}

function Health() {
  const { remote } = useApp();
  const [h, setH] = useState<any>(null);
  useEffect(() => void remote!.req('GET', '/api/admin/health').then(setH), []);
  if (!h) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Stat label="Version" value={<span className="text-lg">{h.version}</span>} />
      <Stat label="Uptime" value={<span className="text-lg">{Math.floor(h.uptimeSeconds / 3600)}h</span>} />
      <Stat label="Users" value={h.users} /><Stat label="Campaigns" value={h.campaigns} /><Stat label="Online now" value={h.online} /><Stat label="Memory" value={<span className="text-lg">{h.memoryMb} MB</span>} />
      <Stat label="Database" value={<span className="text-lg">{bytes(h.storage.databaseBytes)}</span>} />
      <Stat label="Files" value={<span className="text-lg">{bytes(h.storage.filesBytes)}</span>} />
      <Stat label="Backups" value={<span className="text-lg">{bytes(h.storage.backupsBytes)}</span>} />
      <Stat label="Email" value={<span className="text-lg">{h.mail}</span>} sub={h.requireVerification ? 'verification required' : 'verification optional'} />
    </div>
  );
}

function Users() {
  const app = useApp();
  const remote = app.remote!;
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  const ask = useConfirm();
  const { run } = useAction();
  const load = () => remote.req('GET', `/api/admin/users?q=${encodeURIComponent(q)}`).then(setList);
  useEffect(() => void load(), [q]);
  const patch = (id: string, body: object) => run(() => remote.req('PATCH', `/api/admin/users/${id}`, body).then(load));
  const resetPassword = async (u: any) => {
    if (!(await ask({ title: `Reset ${u.name}'s password?`, body: 'Their current password stops working and they are signed out everywhere. You get a temporary password to give them.', confirm: 'Reset', danger: true }))) return;
    await run(async () => {
      const { password } = await remote.req('POST', `/api/admin/users/${u.id}/password`, {});
      await ask({ title: `New password for ${u.name}`, body: <><p>Give them this password; they can change it in their account settings after signing in. It won't be shown again.</p><p className="selectable mt-3 rounded bg-black/20 px-3 py-2 font-mono text-lg">{password}</p></>, confirm: 'Done' });
    });
  };
  return (
    <Panel title="Accounts" actions={<SearchBox value={q} onChange={setQ} className="w-64" />} bodyClass="p-0">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-muted"><tr><th className="px-4 py-2">User</th><th>Joined</th><th>Last seen</th><th>Storage</th><th>Status</th><th /></tr></thead>
        <tbody>
          {list.map((u) => (
            <tr key={u.id} className="border-t border-line/50">
              <td className="px-4 py-2"><div className="font-medium">{u.name}</div><div className="text-xs text-muted">{u.email}</div></td>
              <td>{new Date(u.created).toLocaleDateString()}</td>
              <td>{u.last_seen ? timeAgo(u.last_seen) : '—'}</td>
              <td>{bytes(u.storage)}</td>
              <td className="space-x-1">{u.is_admin ? <Badge tone="accent">admin</Badge> : null}{u.banned ? <Badge tone="danger">suspended</Badge> : null}{u.verified ? <Badge tone="ok">verified</Badge> : <Badge>unverified</Badge>}{u.totp_enabled ? <Badge>2FA</Badge> : null}</td>
              <td className="space-x-1 pr-4 text-right">
                {!u.verified && <Button size="sm" variant="ghost" icon={<Check className="size-3.5" />} onClick={() => patch(u.id, { verified: true })}>Verify</Button>}
                <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => resetPassword(u)}>Reset password</Button>
                <Button size="sm" variant="ghost" onClick={() => patch(u.id, { isAdmin: !u.is_admin })}>{u.is_admin ? 'Remove admin' : 'Make admin'}</Button>
                <Button size="sm" variant={u.banned ? 'subtle' : 'ghost'} icon={<Ban className="size-3.5" />} onClick={async () => (u.banned || (await ask({ title: `Suspend ${u.name}?`, body: 'They are signed out everywhere and cannot sign in.', danger: true }))) && patch(u.id, { banned: !u.banned })}>{u.banned ? 'Unsuspend' : 'Suspend'}</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function Reports() {
  const remote = useApp().remote!;
  const [list, setList] = useState<any[]>([]);
  const { run } = useAction();
  const load = () => remote.req('GET', '/api/admin/reports').then(setList);
  useEffect(() => void load(), []);
  return (
    <div className="space-y-3">
      {list.length === 0 && <Empty title="No reports" />}
      {list.map((r) => (
        <Panel key={r.id} title={<span>{r.reporter_name} reported {r.target_name ?? 'something'} <Badge tone={r.status === 'open' ? 'danger' : 'neutral'}>{r.status}</Badge></span>}>
          <p className="selectable text-sm">{r.reason}</p>
          <div className="mt-2 flex gap-2"><Input defaultValue={r.resolution} placeholder="Resolution notes" id={`res-${r.id}`} /><Button onClick={() => run(() => remote.req('PATCH', `/api/admin/reports/${r.id}`, { status: r.status === 'open' ? 'closed' : 'open', resolution: (document.getElementById(`res-${r.id}`) as HTMLInputElement).value }).then(load))}>{r.status === 'open' ? 'Close' : 'Reopen'}</Button></div>
        </Panel>
      ))}
    </div>
  );
}

function Logs() {
  const remote = useApp().remote!;
  const [list, setList] = useState<any[]>([]);
  useEffect(() => void remote.req('GET', '/api/admin/logs').then(setList), []);
  return (
    <Panel bodyClass="p-0 max-h-[70vh] overflow-y-auto">
      {list.map((l) => <div key={l.id} className="selectable border-b border-line/40 px-4 py-1.5 font-mono text-xs"><span className="text-faint">{new Date(l.created).toLocaleString()}</span> <b>{l.action}</b> {l.user_name ?? ''} <span className="whitespace-pre-wrap text-muted">{l.detail}</span></div>)}
    </Panel>
  );
}

function Announce() {
  const remote = useApp().remote!;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [list, setList] = useState<any[]>([]);
  const { busy, run } = useAction();
  const load = () => remote.req('GET', '/api/announcements').then(setList);
  useEffect(() => void load(), []);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="New maintenance announcement">
        <div className="space-y-3">
          <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Server maintenance Saturday" /></Field>
          <Field label="Message"><Textarea value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <Button variant="primary" busy={busy} icon={<Megaphone className="size-4" />} onClick={() => run(async () => { await remote.req('POST', '/api/admin/announcements', { title, body }); setTitle(''); setBody(''); await load(); }, 'Announced to everyone online.')}>Announce</Button>
        </div>
      </Panel>
      <Panel title="Active">
        {list.map((a) => <div key={a.id} className="flex items-start gap-2 border-b border-line/50 py-2 text-sm"><div className="flex-1"><b>{a.title}</b><div className="text-muted">{a.body}</div></div><Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => run(() => remote.req('DELETE', `/api/admin/announcements/${a.id}`).then(load))} /></div>)}
      </Panel>
    </div>
  );
}
