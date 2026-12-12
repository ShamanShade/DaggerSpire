/** Android has no self-updater: compare with the newest GitHub release and hand the APK to the browser. */
const RELEASES = 'https://github.com/ShamanShade/DaggerSpire/releases';

/** True when version a (e.g. "2.1.0" or "v2.1.0") is newer than b. Pre-release suffixes are ignored. */
export function isNewer(a: string, b: string): boolean {
  const parse = (v: string) => v.replace(/^v/, '').split(/[-+]/)[0].split('.').map((n) => Number(n) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The newest published release's version and APK link, or null when this app is already up to date. */
export async function checkAndroidUpdate(): Promise<{ version: string; current: string; notes?: string; apk: string } | null> {
  const { httpFetch } = await import('./net.ts');
  const { getVersion } = await import('@tauri-apps/api/app');
  const res = await httpFetch(`${RELEASES}/latest/download/latest.json`);
  if (!res.ok) return null;
  const { version, notes } = (await res.json()) as { version: string; notes?: string };
  const current = await getVersion();
  if (!isNewer(version, current)) return null;
  const v = version.replace(/^v/, '');
  return { version: v, current, notes, apk: `${RELEASES}/download/v${v}/DaggerSpire_${v}_android.apk` };
}
