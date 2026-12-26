// Tai font KaTeX (woff2) tu CDN ve public/vendor/katex/fonts/ trong luc build Docker.
// Font la file nhi phan nen khong dua vao Git; ban chay local (zip) da co san font.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'public/vendor/katex/katex.min.css'), 'utf8');
const names = [...new Set([...css.matchAll(/fonts\/([A-Za-z0-9_.-]+\.woff2)/g)].map(m => m[1]))];
const dir = join(ROOT, 'public/vendor/katex/fonts');
mkdirSync(dir, { recursive: true });
for (const name of names) {
  const dest = join(dir, name);
  if (existsSync(dest)) { console.log('co san:', name); continue; }
  const url = `https://cdn.jsdelivr.net/npm/katex@0.16.47/dist/fonts/${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Tai ${name} that bai: HTTP ${res.status}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log('da tai:', name);
}
console.log(`Xong: ${names.length} font KaTeX.`);
