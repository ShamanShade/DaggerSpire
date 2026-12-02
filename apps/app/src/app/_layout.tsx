import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../lib/auth';
import { C } from '../lib/ui';

export default function Layout() {
  return (
    <AuthProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.card },
          headerTintColor: C.text,
          contentStyle: { backgroundColor: C.bg },
          title: 'DaggerSpire',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'DaggerSpire' }} />
        <Stack.Screen name="login" options={{ title: 'Sign in' }} />
        <Stack.Screen name="character/new" options={{ title: 'New character' }} />
        <Stack.Screen name="character/[id]" options={{ title: 'Character' }} />
        <Stack.Screen name="character/level/[id]" options={{ title: 'Level up' }} />
        <Stack.Screen name="campaign/[id]" options={{ title: 'Campaign' }} />
        <Stack.Screen name="compendium/index" options={{ title: 'Compendium' }} />
        <Stack.Screen name="homebrew/index" options={{ title: 'Homebrew' }} />
        <Stack.Screen name="homebrew/edit" options={{ title: 'Homebrew' }} />
        <Stack.Screen name="compendium/[kind]/[id]" options={{ title: 'Compendium' }} />
      </Stack>
    </AuthProvider>
  );
}
