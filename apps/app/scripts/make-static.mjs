// Makes an `expo export --platform web` build work from any folder (e.g. a hosted page at /some/path/index.html):
// files load relative to the page, and the router starts at "/" whatever the page's real path is.
// Folders starting with "_" are renamed too, since some static hosts (claude.ai artifacts) reserve them.
// Usage: node scripts/make-static.mjs <export-dir>
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist';
const boot = '<script>window.__DS_BASE=location.href.replace(/[?#].*$/,"").replace(/[^/]*$/,"");</script>';
// Runs after the bundle's <script defer> tag has resolved its URL, but before the bundle executes.
const reroot = '<script>if(location.pathname!=="/")history.replaceState(null,"","/"+location.hash);</script>';

const htmlPath = join(dir, 'index.html');
const html = readFileSync(htmlPath, 'utf8');
if (!html.includes('src="/_expo/')) throw new Error('index.html does not look like an Expo web export');
writeFileSync(htmlPath, html.replace(/(src|href)="\/(?!\/)/g, '$1="./').replaceAll('./_expo/', './expo/').replace('<head>', `<head>${boot}`).replace('</body>', `${reroot}</body>`));
renameSync(join(dir, '_expo'), join(dir, 'expo'));
renameSync(join(dir, 'assets/__node_modules'), join(dir, 'assets/node_modules'));

// Image assets are referenced as "/assets/...": point them at the page's own folder instead.
const js = join(dir, 'expo/static/js/web');
for (const f of readdirSync(js).filter((f) => f.endsWith('.js'))) {
  const p = join(js, f);
  writeFileSync(p, readFileSync(p, 'utf8').replaceAll('"/assets/', '(window.__DS_BASE||"/")+"assets/').replaceAll('assets/__node_modules/', 'assets/node_modules/'));
}
console.log(`static build ready in ${dir}`);
