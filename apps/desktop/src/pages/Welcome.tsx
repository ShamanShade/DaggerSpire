import { useState } from 'react';
import { HardDrive, Globe2, ArrowLeft } from 'lucide-react';
import { useApp, navigate } from '../lib/app.tsx';
import { Button, Field, Input, Toggle, useAction, useToast } from '../ui/kit.tsx';
import { ApiError } from '../lib/backend.ts';
import { httpFetch, normalizeServerUrl } from '../lib/net.ts';

/** First run: play offline on this computer, or sign in to / register on a DaggerSpire server. */
export function Welcome() {
  const app = useApp();
  const [mode, setMode] = useState<'pick' | 'local' | 'online'>('pick');
  const [name, setName] = useState('');
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-3xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/logo.svg" alt="" className="mb-3 size-20" />
          <h1 className="font-display text-4xl font-bold">DaggerSpire</h1>
          <p className="mt-2 max-w-lg text-muted">Characters, campaigns, worlds and a live virtual tabletop for Daggerheart-compatible play.</p>
        </div>
        {mode === 'pick' && (
          <div className="grid gap-4 md:grid-cols-2">
            <Choice icon={<HardDrive className="size-7" />} title="Play on this computer" onClick={() => setMode('local')}>
              Prepare and run campaigns offline. Everything is saved on this computer with automatic backups. You can sign in to a server later.
            </Choice>
            <Choice icon={<Globe2 className="size-7" />} title="Sign in to a server" onClick={() => setMode('online')}>
              Play live with friends on other computers: shared tabletop, dice, chat and invitations. Use your group's server or host your own.
            </Choice>
          </div>
        )}
        {mode === 'local' && (
          <Card onBack={() => setMode('pick')} title="What should we call you?">
            <Field label="Your name" hint="Shown on your rolls and notes. You can change it in Settings.">
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && app.setProfileName(name.trim())} />
            </Field>
            <Button variant="primary" size="lg" className="mt-4 w-full" disabled={!name.trim()} onClick={() => app.setProfileName(name.trim())}>
              Start
            </Button>
          </Card>
        )}
        {mode === 'online' && (
          <Card onBack={() => setMode('pick')} title="Sign in">
            <SignInForm onDone={() => navigate('/')} />
          </Card>
        )}
      </div>
    </div>
  );
}

const Choice = ({ icon, title, children, onClick }: { icon: React.ReactNode; title: string; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className="group rounded-2xl border border-line bg-panel p-6 text-left shadow-[var(--shadow)] transition hover:-translate-y-0.5 hover:border-accent">
    <div className="mb-3 text-accent">{icon}</div>
    <div className="font-display text-xl font-semibold">{title}</div>
    <p className="mt-2 text-sm text-muted">{children}</p>
  </button>
);
const Card = ({ title, children, onBack }: { title: string; children: React.ReactNode; onBack: () => void }) => (
  <div className="mx-auto max-w-md rounded-2xl border border-line bg-panel p-6 shadow-[var(--shadow)]">
    <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
      <ArrowLeft className="size-4" /> Back
    </button>
    <h2 className="mb-4 font-display text-2xl">{title}</h2>
    {children}
  </div>
);

/** Sign in, register, two-factor and password reset, against any DaggerSpire server. */
export function SignInForm({ onDone }: { onDone?: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [server, setServer] = useState(localStorage.getItem('ds-last-server') ?? 'http://localhost:8787');
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState(app.profile.name);
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const { busy, run } = useAction();
  const post = async (path: string, body: object) => {
    const s = normalizeServerUrl(server);
    const res = await httpFetch(`${s}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
      throw new Error(`Can't reach ${s}.`);
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Request failed.');
    return data;
  };
  const submit = () =>
    run(async () => {
      if (mode === 'forgot') {
        await post('/api/auth/forgot', { email });
        toast('If that email has an account, a reset code is on its way.', 'ok');
        return setMode('reset');
      }
      if (mode === 'reset') {
        await post('/api/auth/reset', { code, password });
        toast('Password changed. Sign in with your new password.', 'ok');
        return setMode('login');
      }
      try {
        await app.signIn(server, email, password, { remember, totp: totp || undefined, register: mode === 'register' ? displayName || email.split('@')[0] : undefined });
        if (!app.profile.name) app.setProfileName(displayName || email.split('@')[0]);
        if (mode === 'register') toast('Account created. Check your email for a verification code (Settings → Privacy & Security).', 'ok');
        onDone?.();
      } catch (e) {
        if (e instanceof ApiError && e.data?.needsTotp) {
          setNeedsTotp(true);
          if (totp) throw e;
          return;
        }
        throw e;
      }
    });
  return (
    <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
      <Field label="Server address" hint="Ask your GM, or host your own (see the README). Example: https://my-table.example.com">
        <Input value={server} onChange={(e) => setServer(e.target.value)} />
      </Field>
      {mode !== 'reset' && (
        <Field label="Email">
          <Input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      )}
      {mode === 'register' && (
        <Field label="Display name">
          <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
      )}
      {mode === 'reset' && (
        <Field label="Reset code from your email">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
      )}
      {mode !== 'forgot' && (
        <Field label={mode === 'reset' ? 'New password' : 'Password'} hint={mode !== 'login' ? 'At least 8 characters.' : undefined}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}
      {needsTotp && mode === 'login' && (
        <Field label="Authenticator code">
          <Input inputMode="numeric" maxLength={6} autoFocus value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} />
        </Field>
      )}
      {(mode === 'login' || mode === 'register') && <Toggle checked={remember} onChange={setRemember} label="Remember me on this computer" hint="Otherwise you're signed out when the app closes." />}
      <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>
        {mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset code' : 'Set new password'}
      </Button>
      <div className="flex justify-between text-sm">
        {mode === 'login' ? (
          <>
            <button type="button" className="text-accent" onClick={() => setMode('register')}>Create an account</button>
            <button type="button" className="text-muted" onClick={() => setMode('forgot')}>Forgot password?</button>
          </>
        ) : (
          <button type="button" className="text-accent" onClick={() => setMode('login')}>Back to sign in</button>
        )}
      </div>
    </form>
  );
}
