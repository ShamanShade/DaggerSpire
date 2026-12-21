import { useEffect, useState } from 'react';
import { Settings as SettingsIcon, LogOut, RefreshCw, FolderOpen, DatabaseBackup, RotateCcw, Trash2, Download, ShieldCheck, Undo2 } from 'lucide-react';
import QRCode from 'qrcode';
import { KIND_INFO, recordTitle, type CampaignRecord } from '@daggerspire/core';
import { useApp, navigate } from '../lib/app.tsx';
import { call, isMobile, isTauri, openExternal, revealPath, type BackupMeta } from '../lib/native.ts';
import { DEFAULT_MODELS, askAi } from '../lib/ai.ts';
import { Avatar, Badge, Button, Field, Input, PageHeader, Panel, Select, Tabs, Textarea, Toggle, bytes, timeAgo, useAction, useConfirm, useToast } from '../ui/kit.tsx';
import { SignInForm } from './Welcome.tsx';
import { diceSound } from './Dice.tsx';
import { pickUpload } from '../lib/native.ts';

type Tab = 'profile' | 'appearance' | 'notifications' | 'audio' | 'privacy' | 'app';
// Read from package.json at build time so the About box can't drift from the release.
import { version as APP_VERSION } from '../../package.json';
const REPO = 'ShamanShade/daggerspire';

export default function SettingsPage({ tab = 'profile' }: { tab?: string }) {
  return (
    <>
      <PageHeader title="Settings" icon={<SettingsIcon />} />
      <Tabs className="mb-5" value={tab as Tab} onChange={(t) => navigate(`/settings/${t}`)} tabs={[
        { id: 'profile', label: 'Profile' }, { id: 'appearance', label: 'Appearance' }, { id: 'notifications', label: 'Notifications' },
        { id: 'audio', label: 'Audio & voice' }, { id: 'privacy', label: 'Privacy & security' }, { id: 'app', label: 'Application' },
      ]} />
      {tab === 'profile' && <Profile />}
      {tab === 'appearance' && <Appearance />}
      {tab === 'notifications' && <Notifications />}
      {tab === 'audio' && <Audio />}
      {tab === 'privacy' && <Privacy />}
      {tab === 'app' && <AppSettings />}
    </>
  );
}

function Profile() {
  const app = useApp();
  const [name, setName] = useState(app.profile.name);
  const u = app.connection?.user;
  const [sName, setSName] = useState(u?.name ?? '');
  const [bio, setBio] = useState(u?.bio ?? '');
  const { busy, run } = useAction();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="On this computer">
        <Field label="Your name" hint="Used for local campaigns and rolls."><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Button className="mt-3" variant="primary" onClick={() => app.setProfileName(name.trim() || 'Game Master')}>Save</Button>
      </Panel>
      {u && app.remote ? (
        <Panel title={`On ${app.connection!.server}`}>
          <div className="flex items-start gap-4">
            <div className="space-y-2 text-center">
              <Avatar name={u.name} url={app.fileUrl('remote', u.avatarFileId)} size={80} />
              <Button size="sm" busy={busy} onClick={() => run(async () => {
                const f = await pickUpload('image');
                if (!f) return;
                const up = await app.remote!.upload(f);
                const r = await app.remote!.req('PATCH', '/api/me', { avatarFileId: up.id });
                app.updateUser(r.user);
              }, 'Picture updated.')}>Change picture</Button>
            </div>
            <div className="flex-1 space-y-3">
              <Field label="Display name"><Input value={sName} onChange={(e) => setSName(e.target.value)} /></Field>
              <Field label="About you"><Textarea value={bio} onChange={(e) => setBio(e.target.value)} /></Field>
              <div className="text-xs text-muted">{u.email} {u.verified ? <Badge tone="ok">verified</Badge> : <Badge tone="danger">not verified</Badge>}</div>
              <Button variant="primary" busy={busy} onClick={() => run(async () => app.updateUser((await app.remote!.req('PATCH', '/api/me', { name: sName, bio })).user), 'Profile saved.')}>Save</Button>
            </div>
          </div>
        </Panel>
      ) : <Panel title="Online profile"><p className="text-sm text-muted">Sign in to a server (Settings → Application) to set a picture and display name your friends see.</p></Panel>}
    </div>
  );
}

const ACCENTS = ['#d4a446', '#c2335a', '#7b4fd6', '#3e8ed0', '#3fa37a', '#e07a3c', '#a8a29e'];
function Appearance() {
  const { settings, setSettings } = useApp();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Theme">
        <div className="grid grid-cols-2 gap-3">
          {(['dark', 'light'] as const).map((t) => (
            <button key={t} onClick={() => setSettings({ theme: t })} className={`rounded-xl border p-4 text-left ${settings.theme === t ? 'border-accent' : 'border-line'}`}>
              <div className={`mb-2 h-16 rounded-lg ${t === 'dark' ? 'bg-[#18151d]' : 'bg-[#efe5cf]'} flex items-end p-2`}><div className="h-2 w-10 rounded" style={{ background: settings.accent }} /></div>
              <div className="font-semibold">{t === 'dark' ? 'Dark fantasy' : 'Light parchment'}</div>
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Accent colour">
        <div className="flex flex-wrap items-center gap-2">
          {ACCENTS.map((a) => <button key={a} aria-label={a} onClick={() => setSettings({ accent: a })} className={`size-9 rounded-full border-2 ${settings.accent === a ? 'border-ink' : 'border-transparent'}`} style={{ background: a }} />)}
          <input type="color" value={settings.accent} onChange={(e) => setSettings({ accent: e.target.value })} className="h-9 w-14 cursor-pointer rounded border border-line bg-transparent" title="Custom" />
        </div>
        <div className="mt-4"><Toggle checked={settings.reduceMotion} onChange={(reduceMotion) => setSettings({ reduceMotion })} label="Reduce motion" hint="Turns off dice tumbling and other animations." /></div>
      </Panel>
    </div>
  );
}

function Notifications() {
  const app = useApp();
  const [types, setTypes] = useState<Record<string, string>>({});
  const prefs = (app.connection?.user.prefs?.notifications ?? {}) as Record<string, boolean>;
  useEffect(() => void app.remote?.req('GET', '/api/me').then((r) => setTypes(r.notificationTypes)).catch(() => {}), [app.remote]);
  const set = async (k: string, v: boolean) => {
    const r = await app.remote!.req('PATCH', '/api/me', { prefs: { notifications: { ...prefs, [k]: v } } });
    app.updateUser(r.user);
  };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="What you hear about">
        {!app.remote ? <p className="text-sm text-muted">Notifications come from your server. Sign in to choose them.</p> : (
          <div className="space-y-3">{Object.entries(types).map(([k, label]) => <Toggle key={k} checked={prefs[k] !== false} onChange={(v) => void set(k, v)} label={label} />)}</div>
        )}
      </Panel>
      <Panel title="On this computer">
        <Toggle checked={app.settings.desktopNotifications} onChange={(desktopNotifications) => app.setSettings({ desktopNotifications })} label="Show notifications while the window is in the background" />
      </Panel>
    </div>
  );
}

function Audio() {
  const { settings, setSettings } = useApp();
  const [ice, setIce] = useState(localStorage.getItem('ds-ice') ?? '');
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Dice">
        <div className="space-y-4">
          <Toggle checked={settings.diceSound} onChange={(diceSound) => setSettings({ diceSound })} label="Dice sounds" />
          <Field label={`Volume ${Math.round(settings.volume * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => setSettings({ volume: Number(e.target.value) })} className="w-full" /></Field>
          <Button size="sm" onClick={() => diceSound(settings.volume)}>Test</Button>
        </div>
      </Panel>
      <Panel title="Voice chat">
        <div className="space-y-4">
          <Toggle checked={settings.pushToTalk} onChange={(pushToTalk) => setSettings({ pushToTalk })} label="Push to talk" hint="Your microphone is only live while you hold the key." />
          <Field label="Push-to-talk key"><Select value={settings.pttKey} onChange={(e) => setSettings({ pttKey: e.target.value })}>{['Space', 'KeyV', 'KeyT', 'Backquote', 'ControlLeft', 'AltLeft', 'ShiftLeft'].map((k) => <option key={k} value={k}>{k}</option>)}</Select></Field>
          <Field label="Relay (TURN) servers" hint='Only if voice fails on strict networks. JSON, e.g. [{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"}]'>
            <Textarea value={ice} onChange={(e) => setIce(e.target.value)} onBlur={() => localStorage.setItem('ds-ice', ice)} className="font-mono text-xs" />
          </Field>
        </div>
      </Panel>
    </div>
  );
}

function Privacy() {
  const app = useApp();
  const ask = useConfirm();
  const toast = useToast();
  const remote = app.remote;
  const u = app.connection?.user;
  const [code, setCode] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [sessions, setSessions] = useState<any[]>([]);
  const [setup, setSetup] = useState<{ secret: string; otpauth: string; qr: string } | null>(null);
  const [totp, setTotp] = useState('');
  const { busy, run } = useAction();
  const loadSessions = () => remote?.req('GET', '/api/auth/sessions').then(setSessions).catch(() => {});
  useEffect(() => void loadSessions(), [remote]);
  if (!remote || !u) {
    return <Panel title="Privacy"><p className="text-sm text-muted">Campaigns on this computer never leave it unless you export them or copy them to a server. Private notes are visible only to you, even to GMs, on servers too.</p></Panel>;
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {!u.verified && (
        <Panel title="Verify your email">
          <p className="mb-3 text-sm text-muted">We sent a code to {u.email}. (On self-hosted servers without email, the admin can find it in the server log.)</p>
          <div className="flex gap-2"><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CODE1234" /><Button variant="primary" busy={busy} onClick={() => run(async () => { await remote.req('POST', '/api/auth/verify', { code }); app.updateUser({ verified: true }); }, 'Email verified.')}>Verify</Button></div>
          <button className="mt-2 text-xs text-accent" onClick={() => run(() => remote.req('POST', '/api/auth/resend-verification', {}), 'Sent a new code.')}>Send a new code</button>
        </Panel>
      )}
      <Panel title="Password">
        <div className="space-y-3">
          <Field label="Current password"><Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="New password" hint="At least 8 characters. Other devices will be signed out."><Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Button variant="primary" busy={busy} disabled={!pw.current || pw.next.length < 8} onClick={() => run(async () => { await remote.req('POST', '/api/auth/password', pw); setPw({ current: '', next: '' }); void loadSessions(); }, 'Password changed.')}>Change password</Button>
        </div>
      </Panel>
      <Panel title={<span className="flex items-center gap-2"><ShieldCheck className="size-4" /> Two-factor sign-in</span>}>
        {u.totpEnabled ? (
          <div className="space-y-3">
            <Badge tone="ok">On</Badge>
            <Field label="Password to turn it off"><Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Button variant="danger" busy={busy} onClick={() => run(async () => { await remote.req('POST', '/api/auth/2fa/disable', { password: pw.current }); app.updateUser({ totpEnabled: false }); }, 'Two-factor sign-in is off.')}>Turn off</Button>
          </div>
        ) : setup ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">Scan this with an authenticator app (or type the key), then enter the 6-digit code it shows.</p>
            <img src={setup.qr} alt="QR code" className="rounded-lg bg-white p-2" width={180} />
            <code className="selectable block break-all text-xs text-muted">{setup.secret}</code>
            <div className="flex gap-2"><Input inputMode="numeric" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} placeholder="123456" /><Button variant="primary" busy={busy} onClick={() => run(async () => { await remote.req('POST', '/api/auth/2fa/enable', { code: totp }); app.updateUser({ totpEnabled: true }); setSetup(null); }, 'Two-factor sign-in is on.')}>Turn on</Button></div>
          </div>
        ) : (
          <Button busy={busy} onClick={() => run(async () => { const r = await remote.req('POST', '/api/auth/2fa/setup', {}); setSetup({ ...r, qr: await QRCode.toDataURL(r.otpauth) }); })}>Set up two-factor sign-in</Button>
        )}
      </Panel>
      <Panel title="Where you're signed in" bodyClass="p-0">
        {sessions.map((s) => (
          <div key={s.id} className="flex items-center gap-2 border-b border-line/50 px-4 py-2 text-sm">
            <div className="flex-1"><div>{s.device || 'Unknown device'} {s.current && <Badge tone="accent">this device</Badge>}</div><div className="text-xs text-muted">Last used {timeAgo(s.last_used)} · expires {new Date(s.expires).toLocaleDateString()}</div></div>
            {!s.current && <Button size="sm" variant="ghost" onClick={() => run(() => remote.req('DELETE', `/api/auth/sessions/${s.id}`).then(loadSessions))}>Sign out</Button>}
          </div>
        ))}
      </Panel>
      <Panel title="Delete account">
        <p className="mb-3 text-sm text-muted">Removes your account and everything you own on this server. Export your campaigns and characters first.</p>
        <Button variant="danger" onClick={async () => {
          const password = prompt('Enter your password to delete your account:');
          if (!password || !(await ask({ title: 'Delete your account?', danger: true, body: 'This cannot be undone.', typeToConfirm: u.email }))) return;
          await run(async () => { await remote.req('DELETE', '/api/me', { password }); await app.signOut(); toast('Account deleted.'); });
        }}>Delete my account</Button>
      </Panel>
    </div>
  );
}

function AppSettings() {
  const app = useApp();
  const ask = useConfirm();
  const [info, setInfo] = useState<{ dataDir: string; backupsDir: string; version: string; os: string } | null>(null);
  const [backups, setBackups] = useState<BackupMeta[]>([]);
  const [trash, setTrash] = useState<CampaignRecord[]>([]);
  const [update, setUpdate] = useState<{ tag: string; url: string; newer: boolean } | null>(null);
  const { busy, run } = useAction();
  const s = app.settings;
  const load = async () => {
    setInfo(await call('store_info'));
    setBackups(await call('backups_list'));
    setTrash(await app.local.trash(null));
  };
  useEffect(() => void load(), []);
  const checkUpdates = () =>
    run(async () => {
      const { httpFetch } = await import('../lib/net.ts');
      const res = await httpFetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error('No releases published yet.');
      const r = await res.json();
      const newer = String(r.tag_name).replace(/^v/, '').localeCompare(APP_VERSION, undefined, { numeric: true }) > 0;
      setUpdate({ tag: r.tag_name, url: r.html_url, newer });
    });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Online server" actions={app.connection && <Button size="sm" variant="ghost" icon={<LogOut className="size-3.5" />} onClick={() => void app.signOut()}>Sign out</Button>}>
        {app.connection ? (
          <div className="space-y-2 text-sm">
            <div>Signed in to <b>{app.connection.server}</b> as <b>{app.connection.user.name}</b> ({app.connection.user.email}).</div>
            <div>Status: {app.online ? <Badge tone="ok">connected</Badge> : <Badge tone="danger">offline — reconnecting</Badge>}</div>
            <p className="text-xs text-muted">While offline you can keep reading online campaigns from the last copy on this computer; your edits are queued and sent when the connection returns.</p>
          </div>
        ) : <SignInForm />}
      </Panel>
      <Panel title="AI assistant (optional)">
        <div className="space-y-3">
          <Field label="Provider">
            <Select value={s.aiProvider} onChange={(e) => app.setSettings({ aiProvider: e.target.value as typeof s.aiProvider })}>
              <option value="none">Off</option><option value="anthropic">Anthropic (Claude)</option><option value="gemini">Google Gemini</option><option value="openai">OpenAI-compatible (OpenAI, Ollama, LM Studio…)</option>
            </Select>
          </Field>
          {s.aiProvider !== 'none' && (
            <>
              {s.aiProvider === 'openai' && <Field label="Base URL" hint="Leave empty for OpenAI. Ollama: http://localhost:11434/v1"><Input value={s.aiBaseUrl} onChange={(e) => app.setSettings({ aiBaseUrl: e.target.value })} /></Field>}
              <Field label="API key" hint="Stored only on this computer and sent only to the provider you chose."><Input type="password" value={s.aiKey} onChange={(e) => app.setSettings({ aiKey: e.target.value })} /></Field>
              <Field label="Model" hint={`Default: ${DEFAULT_MODELS[s.aiProvider]}`}><Input value={s.aiModel} onChange={(e) => app.setSettings({ aiModel: e.target.value })} /></Field>
              <Button size="sm" busy={busy} onClick={() => run(async () => askAi('Reply with the single word: ready'), 'The AI assistant is working.')}>Test</Button>
            </>
          )}
        </div>
      </Panel>
      <Panel title={<span className="flex items-center gap-2"><DatabaseBackup className="size-4" /> Backups on this computer</span>} actions={<Button size="sm" variant="primary" busy={busy} onClick={() => run(async () => { await call('backup_snapshot', { reason: 'manual' }); await load(); }, 'Backup saved.')}>Back up now</Button>} className="lg:col-span-2">
        <p className="mb-2 text-sm text-muted">A full copy of your local data is saved when the app starts and every 15 minutes while anything changes; the 20 newest automatic copies are kept, manual ones until you delete them.{info && <> Folder: <code className="selectable text-xs">{info.backupsDir}</code></>}</p>
        {isTauri && !isMobile && info && <Button size="sm" variant="ghost" icon={<FolderOpen className="size-3.5" />} onClick={() => void revealPath(info.backupsDir)}>Show in folder</Button>}
        <div className="mt-2 max-h-72 overflow-y-auto">
          {backups.map((b) => (
            <div key={b.name} className="flex items-center gap-2 border-b border-line/50 py-1.5 text-sm">
              <Badge>{b.kind === 'database' ? 'Everything' : 'Campaign'}</Badge>
              <span className="flex-1">{new Date(b.created).toLocaleString()} · {b.reason}</span>
              <span className="text-xs text-faint">{bytes(b.size)}</span>
              {b.kind === 'database' && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={async () => {
                if (!(await ask({ title: 'Restore everything to this backup?', body: 'All local campaigns, characters and homebrew go back to how they were then. A safety backup of the current state is made first.', confirm: 'Restore' }))) return;
                await run(async () => { await call('backup_restore_snapshot', { name: b.name }); location.reload(); });
              }}>Restore</Button>}
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={async () => (await ask({ title: 'Delete this backup?', danger: true })) && run(async () => { await call('backup_delete', { name: b.name }); await load(); })} />
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Library trash">
        {trash.length === 0 && <p className="text-sm text-muted">Deleted characters and homebrew from your library appear here.</p>}
        {trash.map((r) => (
          <div key={r.id} className="flex items-center gap-2 py-1 text-sm">
            <Badge>{KIND_INFO[r.kind].label}</Badge><span className="flex-1">{recordTitle(r)}</span>
            <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} onClick={() => run(async () => { await app.local.undelete(r.id); await load(); }, 'Restored.')}>Restore</Button>
            <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={async () => (await ask({ title: 'Delete forever?', body: 'This cannot be undone.', danger: true })) && run(async () => { await call('record_purge', { id: r.id }); await load(); })} />
          </div>
        ))}
      </Panel>
      <Panel title="About">
        <div className="space-y-2 text-sm">
          <div>DaggerSpire {APP_VERSION}{info ? ` · ${info.os}` : ''}</div>
          {info && <div className="text-xs text-muted">Data folder: <code className="selectable">{info.dataDir}</code></div>}
          <div className="flex gap-2">
            <Button size="sm" icon={<RefreshCw className="size-3.5" />} busy={busy} onClick={checkUpdates}>Check for updates</Button>
            {update && (update.newer ? <Button size="sm" variant="primary" icon={<Download className="size-3.5" />} onClick={() => void openExternal(update.url)}>Get {update.tag}</Button> : <span className="self-center text-xs text-ok">You're up to date.</span>)}
          </div>
          <p className="pt-2 text-xs text-faint">DaggerSpire is an independent product. It includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC, under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com/. Daggerheart and all related marks are trademarks of Critical Role, LLC. This product is not affiliated with, endorsed, or sponsored by Critical Role or Darrington Press.</p>
        </div>
      </Panel>
    </div>
  );
}
