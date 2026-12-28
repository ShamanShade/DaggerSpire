import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, Swords, Users, UserRound, MessageSquare, Map, Scroll, Skull, BookOpen, NotebookPen, FileImage, Dices, FlaskConical,
  CalendarClock, Menu, Settings as SettingsIcon, Palette, Bell, Volume2, ShieldCheck, Cog, ChevronDown, Home, Wifi, WifiOff, Eye, Sparkles, Crown, Monitor, Shield, Globe2, Loader2, BookMarked,
} from 'lucide-react';
import { AppProvider, navigate, useApp } from './lib/app.tsx';
import { CampaignProvider, useCampaign, useMaybeCampaign } from './lib/campaign.tsx';
import { Feedback, Button, cx, Badge, Empty, useConfirm, useToast } from './ui/kit.tsx';
import { NotificationBell, useNotifications, NotificationsProvider } from './pages/Social.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { isMobile, isTauri, openExternal } from './lib/native.ts';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const Campaigns = lazy(() => import('./pages/Campaigns.tsx'));
const Characters = lazy(() => import('./pages/characters/Characters.tsx'));
const CharacterPage = lazy(() => import('./pages/characters/CharacterPage.tsx'));
const Creator = lazy(() => import('./pages/characters/Creator.tsx'));
const Overview = lazy(() => import('./pages/campaign/Overview.tsx'));
const Party = lazy(() => import('./pages/campaign/Party.tsx'));
const Encounters = lazy(() => import('./pages/campaign/Encounters.tsx'));
const Tabletop = lazy(() => import('./pages/campaign/Tabletop.tsx'));
const Story = lazy(() => import('./pages/campaign/Story.tsx'));
const Quests = lazy(() => import('./pages/campaign/Quests.tsx'));
const Npcs = lazy(() => import('./pages/campaign/Npcs.tsx'));
const World = lazy(() => import('./pages/campaign/World.tsx'));
const Journal = lazy(() => import('./pages/campaign/Journal.tsx'));
const Handouts = lazy(() => import('./pages/campaign/Handouts.tsx'));
const Sessions = lazy(() => import('./pages/campaign/Sessions.tsx'));
const GmScreen = lazy(() => import('./pages/campaign/GmScreen.tsx'));
const DicePage = lazy(() => import('./pages/Dice.tsx'));
const Rules = lazy(() => import('./pages/Rules.tsx'));
const Homebrew = lazy(() => import('./pages/Homebrew.tsx'));
const Ai = lazy(() => import('./pages/Ai.tsx'));
const Friends = lazy(() => import('./pages/Social.tsx').then((m) => ({ default: m.FriendsPage })));
const Messages = lazy(() => import('./pages/Social.tsx').then((m) => ({ default: m.MessagesPage })));
const Notifications = lazy(() => import('./pages/Social.tsx').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('./pages/Settings.tsx'));
const Admin = lazy(() => import('./pages/Admin.tsx'));

export default function App() {
  return (
    <Feedback>
      <AppProvider>
        <Root />
      </AppProvider>
    </Feedback>
  );
}

function Root() {
  const app = useApp();
  useAutoUpdate();
  // daggerspire://join/CODE links from invitations.
  useEffect(() => {
    if (!isTauri) return;
    let off: (() => void) | undefined;
    void (async () => {
      const { listen } = await import('@tauri-apps/api/event');
      const { onOpenUrl, getCurrent } = await import('@tauri-apps/plugin-deep-link');
      const handle = (url: string) => {
        const code = url.match(/join\/([A-Za-z0-9]+)/)?.[1];
        if (code) navigate(`/campaigns?join=${code}`);
      };
      (await getCurrent())?.forEach(handle);
      const u1 = await onOpenUrl((urls) => urls.forEach(handle));
      const u2 = await listen<string>('deep-link', (e) => handle(e.payload));
      off = () => (u1(), u2());
    })();
    return () => off?.();
  }, []);
  if (!app.profile.name && !app.connection) return <Welcome />;
  return (
    <NotificationsProvider>
      <Shell />
    </NotificationsProvider>
  );
}

/** On launch, look for a newer release on GitHub. Desktop installs it and restarts; Android opens the new APK. iOS updates via TestFlight. */
function useAutoUpdate() {
  const confirm = useConfirm();
  const toast = useToast();
  useEffect(() => {
    if (!isTauri || import.meta.env.DEV) return;
    if (isMobile) {
      if (!/Android/i.test(navigator.userAgent)) return;
      void (async () => {
        try {
          const update = await (await import('./lib/update.ts')).checkAndroidUpdate();
          if (!update) return;
          const ok = await confirm({
            title: `DaggerSpire ${update.version} is available`,
            body: <>You have {update.current}. Download the new version, then tap Install; your campaigns stay as they are.{update.notes && <p className="mt-2 whitespace-pre-line">{update.notes}</p>}</>,
            confirm: 'Download update',
          });
          if (ok) await openExternal(update.apk);
        } catch (e) {
          console.warn('update check failed', e);
        }
      })();
      return;
    }
    void (async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (!update) return;
        const ok = await confirm({
          title: `DaggerSpire ${update.version} is available`,
          body: <>You have {update.currentVersion}. The update downloads, installs and restarts the app; your campaigns stay as they are.{update.body && <p className="mt-2 whitespace-pre-line">{update.body}</p>}</>,
          confirm: 'Update and restart',
        });
        if (!ok) return;
        toast('Downloading the update…');
        await update.downloadAndInstall();
        await (await import('@tauri-apps/plugin-process')).relaunch();
      } catch (e) {
        // Offline or no release yet: never block the app over this.
        console.warn('update check failed', e);
      }
    })();
  }, []);
}

const Loading = () => (
  <div className="flex h-full items-center justify-center text-muted">
    <Loader2 className="size-6 animate-spin" />
  </div>
);

function Shell() {
  const { route } = useApp();
  const [first, campaignKey, page] = route.parts;
  const inCampaign = first === 'c' && !!campaignKey;
  // Phones and narrow windows: the sidebar becomes a slide-out menu that closes on navigation.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [route.path]);
  const nav = <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />;
  const body = (
    <div className="flex h-full">
      {nav}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setNavOpen(true)} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<Loading />}>{inCampaign ? <CampaignRoutes page={page ?? 'overview'} /> : <MainRoutes />}</Suspense>
        </main>
        {inCampaign && <BottomNav />}
      </div>
    </div>
  );
  if (!inCampaign) return body;
  return (
    <CampaignProvider
      key={campaignKey}
      campaignKey={campaignKey}
      fallback={({ error }) => (
        <div className="flex h-full">
          {nav}
          <div className="flex flex-1 items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] md:p-10">
            {error ? (
              <Empty title="Can't open this campaign" action={<Button onClick={() => navigate('/campaigns')}>Back to campaigns</Button>}>
                {error}
              </Empty>
            ) : (
              <Loading />
            )}
          </div>
        </div>
      )}
    >
      {body}
    </CampaignProvider>
  );
}

const Page = ({ children, wide }: { children: ReactNode; wide?: boolean }) => <div className={cx('mx-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6', wide ? 'max-w-none' : 'max-w-7xl')}>{children}</div>;

function MainRoutes() {
  const { route } = useApp();
  const [first, second] = route.parts;
  switch (first) {
    case undefined:
      return <Page><Dashboard /></Page>;
    case 'campaigns':
      return <Page><Campaigns /></Page>;
    case 'characters':
      return <Page><Characters /></Page>;
    case 'create':
      return <Page><Creator /></Page>;
    case 'character':
      return <Page><CharacterPage /></Page>;
    case 'friends':
      return <Page><Friends /></Page>;
    case 'messages':
      return <Page wide><Messages /></Page>;
    case 'notifications':
      return <Page><Notifications /></Page>;
    case 'dice':
      return <Page><DicePage /></Page>;
    case 'rules':
      return <Page><Rules /></Page>;
    case 'homebrew':
      return <Page><Homebrew /></Page>;
    case 'ai':
      return <Page><Ai /></Page>;
    case 'settings':
      return <Page><SettingsPage tab={second} /></Page>;
    case 'admin':
      return <Page><Admin /></Page>;
  }
  return <Page><Empty title="Page not found" action={<Button onClick={() => navigate('/')}>Go home</Button>} /></Page>;
}

function CampaignRoutes({ page }: { page: string }) {
  const c = useCampaign();
  const gmOnly = ['encounters', 'gmscreen', 'ai'];
  if (gmOnly.includes(page) && !c.isGm) return <Page><Empty title="GM only" icon={<Shield className="size-8" />}>This area is for the campaign's Game Masters.</Empty></Page>;
  switch (page) {
    case 'overview': return <Page><Overview /></Page>;
    case 'tabletop': return <Tabletop />;
    case 'party': return <Page><Party /></Page>;
    case 'characters': return <Page><Characters campaign /></Page>;
    case 'encounters': return <Page wide><Encounters /></Page>;
    case 'story': return <Page wide><Story /></Page>;
    case 'quests': return <Page><Quests /></Page>;
    case 'npcs': return <Page><Npcs /></Page>;
    case 'world': return <Page wide><World /></Page>;
    case 'journal': return <Page><Journal /></Page>;
    case 'handouts': return <Page><Handouts /></Page>;
    case 'sessions': return <Page><Sessions /></Page>;
    case 'gmscreen': return <Page wide><GmScreen /></Page>;
    case 'create': return <Page><Creator /></Page>;
    case 'dice': return <Page><DicePage /></Page>;
    case 'rules': return <Page><Rules /></Page>;
    case 'homebrew': return <Page><Homebrew /></Page>;
    case 'ai': return <Page><Ai /></Page>;
  }
  return <Page><Empty title="Page not found" /></Page>;
}

// ------------------------------------------------------------------ sidebar

type Item = { to: string; label: string; icon: ReactNode; gm?: boolean; badge?: ReactNode; match?: string };

function Sidebar({ open: navOpen, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const c = useMaybeCampaign();
  const notes = useNotifications();
  const path = app.route.path;
  const base = c ? `/c/${c.key}` : '';
  const tool = (p: string) => (c ? `${base}/${p}` : `/${p}`);
  const sections: { id: string; title: string; items: Item[] }[] = [
    {
      id: 'main',
      title: 'Main',
      items: [
        { to: '/', label: 'Dashboard', icon: <LayoutDashboard />, match: '/' },
        { to: '/campaigns', label: 'My Campaigns', icon: <Crown /> },
        { to: '/characters', label: 'My Characters', icon: <UserRound /> },
        { to: '/friends', label: 'Friends', icon: <Users /> },
        { to: '/messages', label: 'Messages', icon: <MessageSquare />, badge: notes.unreadMessages ? <Badge tone="accent">{notes.unreadMessages}</Badge> : null },
      ],
    },
    ...(c
      ? [
          {
            id: 'campaign',
            title: c.campaign.name,
            items: [
              { to: `${base}/overview`, label: 'Overview', icon: <Home /> },
              { to: `${base}/tabletop`, label: 'Virtual Tabletop', icon: <Map /> },
              { to: `${base}/party`, label: 'Party', icon: <Users /> },
              { to: `${base}/characters`, label: 'Characters', icon: <UserRound /> },
              { to: `${base}/encounters`, label: 'Encounters', icon: <Swords />, gm: true },
              { to: `${base}/story`, label: 'Story', icon: <BookMarked /> },
              { to: `${base}/quests`, label: 'Quests', icon: <Scroll /> },
              { to: `${base}/npcs`, label: 'NPCs', icon: <Skull /> },
              { to: `${base}/world`, label: 'World', icon: <Globe2 /> },
              { to: `${base}/journal`, label: 'Journal', icon: <NotebookPen /> },
              { to: `${base}/handouts`, label: 'Handouts', icon: <FileImage /> },
              { to: `${base}/sessions`, label: 'Sessions', icon: <CalendarClock /> },
              { to: `${base}/gmscreen`, label: 'GM Screen', icon: <Monitor />, gm: true },
            ],
          },
        ]
      : []),
    {
      id: 'tools',
      title: 'Tools',
      items: [
        { to: tool('dice'), label: 'Dice Roller', icon: <Dices /> },
        { to: tool('rules'), label: 'Rules Reference', icon: <BookOpen /> },
        { to: tool('homebrew'), label: 'Homebrew Library', icon: <FlaskConical /> },
        { to: tool('ai'), label: 'AI GM Assistant', icon: <Sparkles />, gm: !!c },
      ],
    },
    {
      id: 'settings',
      title: 'Settings',
      items: [
        { to: '/settings/profile', label: 'Profile', icon: <UserRound /> },
        { to: '/settings/appearance', label: 'Appearance', icon: <Palette /> },
        { to: '/settings/notifications', label: 'Notifications', icon: <Bell /> },
        { to: '/settings/audio', label: 'Audio', icon: <Volume2 /> },
        { to: '/settings/privacy', label: 'Privacy & Security', icon: <ShieldCheck /> },
        { to: '/settings/app', label: 'Application', icon: <Cog /> },
        ...(app.connection?.user.isAdmin ? [{ to: '/admin', label: 'Server Admin', icon: <Shield /> }] : []),
      ],
    },
  ];
  const collapsed = app.settings.sidebarCollapsed;
  return (
    <>
    {navOpen && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onClose} aria-hidden />}
    <nav
      className={cx(
        'fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] shrink-0 flex-col border-r border-line bg-bg2 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] transition-transform md:static md:w-60 md:translate-x-0 md:p-0',
        navOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      )}
    >
      <button onClick={() => navigate('/')} className="flex items-center gap-2.5 px-4 py-4 text-left">
        <img src="/logo.svg" alt="" className="size-9" />
        <div>
          <div className="font-display text-lg font-bold leading-none text-ink">DaggerSpire</div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-faint">Campaign Forge</div>
        </div>
      </button>
      <div className="flex-1 space-y-3 overflow-y-auto px-2 pb-4">
        {sections.map((s) => {
          const items = s.items.filter((i) => !i.gm || !c || c.isGm);
          const open = !collapsed[s.id];
          return (
            <div key={s.id}>
              <button
                onClick={() => app.setSettings({ sidebarCollapsed: { ...collapsed, [s.id]: open } })}
                className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-[0.15em] text-faint hover:text-muted"
              >
                <span className="truncate">{s.title}</span>
                <ChevronDown className={cx('size-3 transition-transform', !open && '-rotate-90')} />
              </button>
              {open && (
                <div className="mt-0.5 space-y-0.5">
                  {s.id === 'campaign' && c && (
                    <div className="mb-1 flex items-center gap-1.5 px-2.5">
                      <Badge tone={c.isGm ? 'gm' : 'neutral'}>{c.playerPreview ? 'Player preview' : ROLE_SHORT[c.campaign.role]}</Badge>
                      <Badge>{c.origin === 'local' ? 'This computer' : 'Online'}</Badge>
                    </div>
                  )}
                  {items.map((i) => {
                    const active = i.match ? path === i.match : path === i.to || path.startsWith(i.to + '/');
                    return (
                      <button
                        key={i.to}
                        onClick={() => navigate(i.to)}
                        className={cx(
                          'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm md:py-1.5 transition-colors [&_svg]:size-4',
                          active ? 'bg-accent/15 font-medium text-ink [&_svg]:text-accent' : 'text-muted hover:bg-panel2 hover:text-ink',
                        )}
                      >
                        {i.icon}
                        <span className="flex-1 truncate text-left">{i.label}</span>
                        {i.gm && <span className="text-[9px] font-bold text-fear">GM</span>}
                        {i.badge}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-line p-3 text-[10px] leading-snug text-faint">
        Independent product. Uses Daggerheart SRD content under the DPCGL. Not affiliated with Critical Role or Darrington Press.
      </div>
    </nav>
    </>
  );
}

/** Phones: the pages used most at the table, in thumb's reach. Everything else stays in the menu. */
function BottomNav() {
  const { route } = useApp();
  const c = useCampaign();
  const items: [string, string, ReactNode][] = [
    ['overview', 'Overview', <Home />], ['characters', 'Characters', <UserRound />], ['story', 'Story', <BookMarked />], ['tabletop', 'Tabletop', <Map />], ['dice', 'Dice', <Dices />],
  ];
  return (
    <nav aria-label="Quick pages" className="bottom-nav flex shrink-0 border-t border-line bg-bg2 pb-[env(safe-area-inset-bottom)] md:hidden">
      {items.map(([page, label, icon]) => {
        const active = route.parts[2] === page;
        return (
          <button key={page} onClick={() => navigate(`/c/${c.key}/${page}`)} aria-current={active ? 'page' : undefined} className={cx('flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] [&_svg]:size-5', active ? 'text-accent' : 'text-muted')}>
            {icon}
            {label}
          </button>
        );
      })}
    </nav>
  );
}
const ROLE_SHORT = { gm: 'Game Master', cogm: 'Co-GM', player: 'Player', observer: 'Observer' } as const;

function TopBar({ onMenu }: { onMenu: () => void }) {
  const app = useApp();
  const c = useMaybeCampaign();
  const live = c?.campaign.state.liveSessionId ? c.get<'session'>(c.campaign.state.liveSessionId) : undefined;
  return (
    <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line bg-bg2/60 px-3 pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] backdrop-blur sm:gap-3 sm:px-5">
      <button onClick={onMenu} className="-ml-1 rounded-lg p-2 text-muted hover:bg-panel2 md:hidden" aria-label="Open menu">
        <Menu className="size-5" />
      </button>
      <div className="min-w-0 flex-1 truncate text-sm text-muted">
        {c ? (
          <span>
            <span className="font-display text-ink">{c.campaign.name}</span>
            {live && (
              <button onClick={() => navigate(`/c/${c.key}/sessions?id=${live.id}`)} className="ml-3 inline-flex items-center gap-1.5 rounded-full bg-danger/15 px-2 py-0.5 text-xs font-semibold text-danger">
                <span className="size-1.5 animate-pulse rounded-full bg-danger" /> <span className="hidden sm:inline">Live: {live.data.title || `Session ${live.data.number}`}</span><span className="sm:hidden">Live</span>
              </button>
            )}
          </span>
        ) : (
          <span>Welcome{app.connection ? `, ${app.connection.user.name}` : app.profile.name ? `, ${app.profile.name}` : ''}</span>
        )}
      </div>
      {c && c.campaign.role !== 'player' && c.campaign.role !== 'observer' && (
        <Button size="sm" variant={c.playerPreview ? 'primary' : 'ghost'} icon={<Eye className="size-3.5" />} onClick={() => c.setPlayerPreview(!c.playerPreview)} title="See the campaign exactly as players see it">
          <span className="hidden sm:inline">{c.playerPreview ? 'Exit player view' : 'View as player'}</span>
        </Button>
      )}
      {c && typeof c.campaign.state.fear === 'number' && (
        <div className="flex items-center gap-1.5 rounded-full border border-fear/40 bg-fear/10 px-2.5 py-0.5 text-xs font-semibold text-fear" title="The GM's Fear">
          <Skull className="size-3.5" /> <span className="hidden sm:inline">Fear</span> {c.campaign.state.fear}
        </div>
      )}
      {app.connection ? (
        <button onClick={() => navigate('/settings/app')} className={cx('flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs', app.online ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger')} title={app.connection.server}>
          {app.online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
          <span className="hidden sm:inline">{app.online ? 'Online' : 'Offline — changes will sync'}</span>
        </button>
      ) : (
        <button onClick={() => navigate('/settings/app')} className="flex items-center gap-1.5 rounded-full bg-panel2 px-2.5 py-0.5 text-xs text-muted">
          <WifiOff className="size-3.5" /> <span className="hidden sm:inline">Local only</span>
        </button>
      )}
      {app.connection && <NotificationBell />}
      <button onClick={() => navigate('/settings/profile')} className="flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-2 hover:bg-panel2">
        <div className="flex size-7 items-center justify-center rounded-full bg-accent/20 text-xs font-bold text-accent">{(app.connection?.user.name ?? app.profile.name ?? '?').slice(0, 1).toUpperCase()}</div>
        <SettingsIcon className="hidden size-3.5 text-faint sm:block" />
      </button>
    </header>
  );
}

