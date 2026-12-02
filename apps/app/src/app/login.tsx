import { useState } from 'react';
import { router } from 'expo-router';
import { NO_LOGIN } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, C, Field, H1, P, Row, Screen } from '../lib/ui';

export default function Login() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await signIn(mode, mode === 'login' ? { email: form.email, password: form.password } : form);
      router.replace('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (NO_LOGIN)
    return (
      <Screen>
        <H1>DaggerSpire</H1>
        <P dim style={{ marginBottom: 16 }}>Build Daggerheart characters, run campaigns and play live with your table.</P>
        {!!error && <P style={{ color: C.danger, marginBottom: 12 }}>{error}</P>}
        <Button title="Continue" onPress={submit} disabled={busy} />
      </Screen>
    );

  return (
    <Screen>
      <H1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</H1>
      <P dim style={{ marginBottom: 16 }}>
        Build Daggerheart characters, run campaigns and play live with your table.
      </P>
      {mode === 'register' && <Field label="Display name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} autoComplete="name" />}
      <Field label="Email" value={form.email} onChangeText={(email) => setForm({ ...form, email })} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Field label="Password" value={form.password} onChangeText={(password) => setForm({ ...form, password })} secureTextEntry autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onSubmitEditing={submit} />
      {!!error && <P style={{ color: C.danger, marginBottom: 12 }}>{error}</P>}
      <Row style={{ gap: 10 }}>
        <Button title={mode === 'login' ? 'Sign in' : 'Create account'} onPress={submit} disabled={busy} />
        <Button kind="ghost" title={mode === 'login' ? 'I need an account' : 'I have an account'} onPress={() => setMode(mode === 'login' ? 'register' : 'login')} />
      </Row>
    </Screen>
  );
}
