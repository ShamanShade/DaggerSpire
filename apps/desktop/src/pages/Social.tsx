import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Check, UserPlus, UserMinus, MessageSquare, Send, Users, Flag, Trash2, Plus, ChevronLeft } from 'lucide-react';
import { useApp, navigate, desktopNotify } from '../lib/app.tsx';
import { Avatar, Badge, Button, Empty, Field, Input, Modal, PageHeader, Panel, Textarea, cx, timeAgo, useAction, useToast, IconButton } from '../ui/kit.tsx';
import type { RemoteBackend } from '../lib/backend.ts';

type Notification = { id: string; type: string; title: string; body: string; link: any; read: boolean; created: number };
type Ctx = { items: Notification[]; unread: number; unreadMessages: number; refresh: () => void; markRead: (ids?: string[]) => void; announcement: { title: string; body: string } | null };
const NCtx = createContext<Ctx>({ items: [], unread: 0, unreadMessages: 0, refresh: () => {}, markRead: () => {}, announcement: null });
export const useNotifications = () => useContext(NCtx);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { remote, settings } = useApp();
  const [items, setItems] = useState<Notification[]>([]);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [announcement, setAnnouncement] = useState<Ctx['announcement']>(null);
  const toast = useToast();
  const refresh = () => {
    if (!remote) return setItems([]);
    remote.req<Notification[]>('GET', '/api/notifications').then(setItems).catch(() => {});
    remote.req<any[]>('GET', '/api/conversations').then((c) => setUnreadMessages(c.reduce((s, x) => s + Number(x.unread || 0), 0))).catch(() => {});
    remote.req<any[]>('GET', '/api/announcements').then((a) => setAnnouncement(a[0] ?? null)).catch(() => {});
  };
  useEffect(() => {
    refresh();
    if (!remote) return;
    return remote.onGlobal((e) => {
      if (e.type === 'notification') {
        setItems((x) => [e.notification, ...x]);
        if (settings.desktopNotifications) void desktopNotify(e.notification.title, e.notification.body);
      }
      if (e.type === 'message' && e.message.user_id !== remote.me.id) setUnreadMessages((n) => n + 1);
      if (e.type === 'maintenance') {
        setAnnouncement(e.announcement);
        toast(`📢 ${e.announcement.title}`);
      }
      if (e.type === 'outboxFlushed') toast(`Synced ${e.count} change${e.count === 1 ? '' : 's'} made while offline.`, 'ok');
      if (e.type === 'outboxRejected') toast(`A change made offline was refused by the server: ${e.error}`, 'error');
    });
  }, [remote]);
  const markRead = (ids?: string[]) => {
    if (!remote) return;
    setItems((x) => x.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
    void remote.req('POST', '/api/notifications/read', ids ? { ids } : {});
  };
  return (
    <NCtx.Provider value={{ items, unread: items.filter((n) => !n.read).length, unreadMessages, refresh, markRead, announcement }}>
      {announcement && (
        <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-center gap-3 bg-accent px-4 py-1 text-xs font-medium text-accent-ink">
          <span><b>{announcement.title}:</b> {announcement.body}</span>
          <button onClick={() => setAnnouncement(null)} className="underline">Dismiss</button>
        </div>
      )}
      {children}
    </NCtx.Provider>
  );
}

const openLink = (n: Notification) => {
  const l = n.link ?? {};
  if (l.page === 'messages') return navigate(`/messages${l.conversationId ? `/${l.conversationId}` : ''}`);
  if (l.page === 'friends') return navigate('/friends');
  if (l.page === 'dashboard') return navigate('/');
  if (l.campaignId) {
    const page = { quest: 'quests', handout: 'handouts', session: 'sessions', character: 'characters' }[l.kind as string] ?? 'overview';
    return navigate(`/c/remote:${l.campaignId}/${page}${l.id ? `?id=${l.id}` : ''}`);
  }
};

export function NotificationBell() {
  const n = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <IconButton label="Notifications" onClick={() => setOpen(!open)}>
        <Bell className="size-4" />
        {n.unread > 0 && <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-danger text-[9px] font-bold text-white">{n.unread}</span>}
      </IconButton>
      {open && (
        <div className="pop absolute right-0 top-10 z-50 w-[min(24rem,calc(100vw-1rem))] rounded-xl border border-line bg-panel shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-2">
            <span className="font-semibold">Notifications</span>
            <button className="text-xs text-accent" onClick={() => n.markRead()}>Mark all read</button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {n.items.length === 0 && <div className="p-6 text-center text-sm text-muted">You're all caught up.</div>}
            {n.items.slice(0, 30).map((x) => (
              <button key={x.id} onClick={() => (n.markRead([x.id]), openLink(x), setOpen(false))} className={cx('block w-full border-b border-line/50 px-4 py-2.5 text-left hover:bg-panel2', !x.read && 'bg-accent/5')}>
                <div className="flex items-start gap-2">
                  {!x.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" />}
                  <div className="min-w-0">
                    <div className="text-sm text-ink">{x.title}</div>
                    {x.body && <div className="truncate text-xs text-muted">{x.body}</div>}
                    <div className="text-[10px] text-faint">{timeAgo(x.created)}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
          <button className="w-full py-2 text-center text-xs text-muted hover:text-ink" onClick={() => (navigate('/notifications'), setOpen(false))}>See all</button>
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const n = useNotifications();
  const { remote } = useApp();
  if (!remote) return <NeedServer what="Notifications" />;
  return (
    <>
      <PageHeader title="Notifications" icon={<Bell />} actions={<><Button onClick={() => n.markRead()}>Mark all read</Button><Button variant="ghost" onClick={() => void remote.req('DELETE', '/api/notifications').then(n.refresh)}>Clear read</Button><Button variant="ghost" onClick={() => navigate('/settings/notifications')}>Choose what you get</Button></>} />
      <Panel bodyClass="p-0">
        {n.items.length === 0 && <div className="p-8 text-center text-muted">Nothing yet.</div>}
        {n.items.map((x) => (
          <button key={x.id} onClick={() => (n.markRead([x.id]), openLink(x))} className={cx('flex w-full items-center gap-3 border-b border-line/50 px-4 py-3 text-left hover:bg-panel2', !x.read && 'bg-accent/5')}>
            <Badge tone={x.read ? 'neutral' : 'accent'}>{x.type}</Badge>
            <div className="min-w-0 flex-1">
              <div className="text-sm">{x.title}</div>
              {x.body && <div className="text-xs text-muted">{x.body}</div>}
            </div>
            <span className="text-xs text-faint">{timeAgo(x.created)}</span>
          </button>
        ))}
      </Panel>
    </>
  );
}

export function NeedServer({ what }: { what: string }) {
  return (
    <Empty title={`${what} needs a server`} icon={<Users className="size-8" />} action={<Button variant="primary" onClick={() => navigate('/settings/app')}>Sign in to a server</Button>}>
      Friends, messages, notifications and invitations work through a DaggerSpire server, so you can reach people on other computers. Your local campaigns keep working without one.
    </Empty>
  );
}

// ------------------------------------------------------------------ friends

type PubUser = { id: string; name: string; avatarFileId: string | null; bio: string; online: boolean };

export function FriendsPage() {
  const app = useApp();
  const remote = app.remote;
  const [data, setData] = useState<{ friends: PubUser[]; incoming: PubUser[]; outgoing: PubUser[] }>({ friends: [], incoming: [], outgoing: [] });
  const [email, setEmail] = useState('');
  const [report, setReport] = useState<PubUser | null>(null);
  const { busy, run } = useAction();
  const load = () => remote?.req('GET', '/api/friends').then(setData).catch(() => {});
  useEffect(() => {
    void load();
    return remote?.onGlobal((e) => {
      if (e.type === 'presence' && !e.campaignId) setData((d) => ({ ...d, friends: d.friends.map((f) => (f.id === e.userId ? { ...f, online: e.online } : f)) }));
      if (e.type === 'notification' && e.notification.type === 'friend') void load();
    });
  }, [remote]);
  if (!remote) return <NeedServer what="Friends" />;
  const message = async (id: string) => {
    const conv = await remote.req('POST', '/api/conversations', { userIds: [id] });
    navigate(`/messages/${conv.id}`);
  };
  return (
    <>
      <PageHeader title="Friends" icon={<Users />} subtitle="Friends can message you, see when you're online and find your campaigns marked 'friends can join'." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Panel title={`Friends (${data.friends.length})`} bodyClass="p-0">
            {data.friends.length === 0 && <div className="p-6 text-center text-sm text-muted">Add friends by their account email.</div>}
            {data.friends.sort((a, b) => Number(b.online) - Number(a.online)).map((f) => (
              <div key={f.id} className="flex items-center gap-3 border-b border-line/50 px-4 py-3">
                <Avatar name={f.name} url={app.fileUrl('remote', f.avatarFileId)} online={f.online} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{f.name}</div>
                  <div className="truncate text-xs text-muted">{f.online ? 'Online' : 'Offline'}{f.bio ? ` · ${f.bio}` : ''}</div>
                </div>
                <Button size="sm" icon={<MessageSquare className="size-3.5" />} onClick={() => void message(f.id)}>Message</Button>
                <IconButton label="Report" onClick={() => setReport(f)}><Flag className="size-4" /></IconButton>
                <IconButton label="Remove friend" onClick={() => run(() => remote.req('DELETE', `/api/friends/${f.id}`).then(load))}><UserMinus className="size-4" /></IconButton>
              </div>
            ))}
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Add a friend">
            <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), void run(async () => { const r = await remote.req('POST', '/api/friends/request', { email }); setEmail(''); await load(); return r; }, 'Friend request sent.'))}>
              <Input placeholder="their@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Button type="submit" variant="primary" busy={busy} icon={<UserPlus className="size-4" />}>Add</Button>
            </form>
          </Panel>
          {data.incoming.length > 0 && (
            <Panel title="Requests">
              {data.incoming.map((u) => (
                <div key={u.id} className="flex items-center gap-2 py-1">
                  <Avatar name={u.name} size={28} />
                  <span className="flex-1">{u.name}</span>
                  <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} onClick={() => run(() => remote.req('POST', `/api/friends/${u.id}/accept`, {}).then(load))}>Accept</Button>
                  <IconButton label="Decline" onClick={() => run(() => remote.req('DELETE', `/api/friends/${u.id}`).then(load))}><Trash2 className="size-4" /></IconButton>
                </div>
              ))}
            </Panel>
          )}
          {data.outgoing.length > 0 && (
            <Panel title="Sent">
              {data.outgoing.map((u) => <div key={u.id} className="py-1 text-sm text-muted">{u.name} — waiting</div>)}
            </Panel>
          )}
        </div>
      </div>
      <ReportDialog user={report} onClose={() => setReport(null)} remote={remote} />
    </>
  );
}

function ReportDialog({ user, onClose, remote }: { user: PubUser | null; onClose: () => void; remote: RemoteBackend }) {
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  return (
    <Modal open={!!user} onClose={onClose} title={`Report ${user?.name}`} footer={<Button variant="danger" busy={busy} disabled={!reason.trim()} onClick={() => run(() => remote.req('POST', '/api/reports', { userId: user!.id, reason }).then(onClose), 'Report sent to the server administrator.')}>Send report</Button>}>
      <Field label="What happened?" hint="Reports go to this server's administrator.">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

// ------------------------------------------------------------------ messages

type Conv = { id: string; kind: 'dm' | 'group' | 'campaign'; name: string; campaignId: string | null; members: PubUser[]; unread: number; last: any; updated: number };
type Msg = { id: string; conversation_id: string; user_id: string; user_name: string; body: string; created: number };

export function MessagesPage() {
  const app = useApp();
  const remote = app.remote;
  const [convs, setConvs] = useState<Conv[]>([]);
  const activeId = app.route.parts[1];
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [newGroup, setNewGroup] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const loadConvs = () => remote?.req<Conv[]>('GET', '/api/conversations').then(setConvs).catch(() => {});
  useEffect(() => void loadConvs(), [remote]);
  useEffect(() => {
    if (!remote || !activeId) return;
    remote.req<Msg[]>('GET', `/api/conversations/${activeId}/messages`).then(setMsgs).catch(() => setMsgs([]));
    void remote.req('POST', `/api/conversations/${activeId}/read`, {}).then(loadConvs).catch(() => {});
  }, [remote, activeId]);
  useEffect(() => {
    if (!remote) return;
    return remote.onGlobal((e) => {
      if (e.type !== 'message') return;
      if (e.message.conversation_id === activeId) {
        setMsgs((m) => (m.some((x) => x.id === e.message.id) ? m : [...m, e.message]));
        void remote.req('POST', `/api/conversations/${activeId}/read`, {});
      }
      void loadConvs();
    });
  }, [remote, activeId]);
  useEffect(() => bottom.current?.scrollIntoView({ block: 'end' }), [msgs.length]);
  if (!remote) return <NeedServer what="Messaging" />;
  const active = convs.find((c) => c.id === activeId);
  const send = async () => {
    if (!text.trim() || !activeId) return;
    const body = text;
    setText('');
    const m = await remote.req<Msg>('POST', `/api/conversations/${activeId}/messages`, { body });
    setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
  };
  return (
    <div className="flex h-[calc(100dvh-7rem)] overflow-hidden rounded-xl border border-line bg-panel">
      <aside className={cx('w-full flex-col border-line md:flex md:w-72 md:border-r', active ? 'hidden' : 'flex')}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="font-semibold">Messages</span>
          <IconButton label="New group" onClick={() => setNewGroup(true)}><Plus className="size-4" /></IconButton>
        </div>
        <div className="flex-1 overflow-y-auto">
          {convs.length === 0 && <div className="p-4 text-sm text-muted">Message a friend from the Friends page, or chat with your campaign here once you join one.</div>}
          {convs.map((c) => (
            <button key={c.id} onClick={() => navigate(`/messages/${c.id}`)} className={cx('flex w-full items-center gap-3 border-b border-line/40 px-4 py-3 text-left', c.id === activeId ? 'bg-accent/10' : 'hover:bg-panel2')}>
              <Avatar name={c.name} size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 truncate text-sm font-medium">{c.name}{c.kind === 'campaign' && <Badge>campaign</Badge>}{c.kind === 'group' && <Badge>group</Badge>}</div>
                <div className="truncate text-xs text-muted">{c.last?.body ?? 'No messages yet'}</div>
              </div>
              {c.unread > 0 && <Badge tone="accent">{c.unread}</Badge>}
            </button>
          ))}
        </div>
      </aside>
      <section className={cx('min-w-0 flex-1 flex-col md:flex', active ? 'flex' : 'hidden')}>
        {active && <button onClick={() => navigate('/messages')} className="flex items-center gap-1 px-4 pt-3 text-sm text-muted md:hidden"><ChevronLeft className="size-4" /> All conversations</button>}
        {!active ? (
          <div className="flex flex-1 items-center justify-center text-muted">Pick a conversation.</div>
        ) : (
          <>
            <header className="border-b border-line px-5 py-3">
              <div className="font-semibold">{active.name}</div>
              <div className="text-xs text-muted">{active.members.map((m) => m.name).join(', ')}</div>
            </header>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {msgs.map((m) => {
                const mine = m.user_id === remote.me.id;
                return (
                  <div key={m.id} className={cx('flex', mine && 'justify-end')}>
                    <div className={cx('max-w-[70%] rounded-2xl px-3.5 py-2', mine ? 'bg-accent text-accent-ink' : 'bg-panel2')}>
                      {!mine && <div className="text-xs font-semibold text-accent">{m.user_name}</div>}
                      <div className="selectable whitespace-pre-wrap text-sm">{m.body}</div>
                      <div className={cx('mt-0.5 text-[10px]', mine ? 'text-accent-ink/70' : 'text-faint')}>{timeAgo(m.created)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottom} />
            </div>
            <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => (e.preventDefault(), void send())}>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${active.name}`} autoFocus />
              <Button type="submit" variant="primary" icon={<Send className="size-4" />}>Send</Button>
            </form>
          </>
        )}
      </section>
      <NewGroup open={newGroup} onClose={() => setNewGroup(false)} remote={remote} onCreated={(id) => (loadConvs(), navigate(`/messages/${id}`))} />
    </div>
  );
}

function NewGroup({ open, onClose, remote, onCreated }: { open: boolean; onClose: () => void; remote: RemoteBackend; onCreated: (id: string) => void }) {
  const [friends, setFriends] = useState<PubUser[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const [name, setName] = useState('');
  const { busy, run } = useAction();
  useEffect(() => {
    if (open) void remote.req('GET', '/api/friends').then((d) => setFriends(d.friends));
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="New group chat" footer={<Button variant="primary" busy={busy} disabled={!pick.length} onClick={() => run(async () => { const c = await remote.req('POST', '/api/conversations', { userIds: pick, name }); onClose(); onCreated(c.id); })}>Create</Button>}>
      <div className="space-y-3">
        <Field label="Group name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          {friends.map((f) => (
            <button key={f.id} onClick={() => setPick(pick.includes(f.id) ? pick.filter((x) => x !== f.id) : [...pick, f.id])} className={cx('rounded-full border px-3 py-1 text-sm', pick.includes(f.id) ? 'border-accent bg-accent/15' : 'border-line text-muted')}>
              {f.name}
            </button>
          ))}
          {!friends.length && <span className="text-sm text-muted">Add friends first.</span>}
        </div>
      </div>
    </Modal>
  );
}
