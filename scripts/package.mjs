// Copies only the public files into a clean folder, ready for Cloudflare Pages.
//   node scripts/package.mjs <empty folder>
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2];
if (!out) { console.error('Give an output folder.'); process.exit(1); }
mkdirSync(out, { recursive: true });
if (readdirSync(out).length) { console.error('The output folder must be empty.'); process.exit(1); }
const files = readdirSync(ROOT).filter((f) => /\.(html|png|svg|ico|webmanifest)$/.test(f) || ['_redirects', 'robots.txt', 'sitemap.xml'].includes(f));
for (const f of [...files, 'css', 'js', 'guides', 'gaming']) cpSync(path.join(ROOT, f), path.join(out, f), { recursive: true });
console.log(`Packed ${files.length} files plus css, js, guides and gaming.`);
