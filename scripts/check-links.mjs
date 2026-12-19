// Checks every internal link and asset reference in the site's .html files,
// plus the SEO basics for every page and the sitemap.
// - href/src/action values that point inside the repo must resolve to a file.
// - #fragment values must match an id="..." in the target page.
// - Every page: one <title> (<= 60 chars), one meta description (<= 155 chars),
//   an absolute canonical on https://jaethetech.com that resolves to a file,
//   og:image (absolute, 1200x630 declared, file exists), twitter:card.
// - Pages with login/dashboard/admin/ops/404 in the name carry noindex; all other
//   pages must be indexable. sitemap.xml lists exactly the indexable pages.
// - JSON-LD blocks must parse. No mojibake (UTF-8 read as cp1252) in pages.
// External URLs (http, https, mailto, tel, data, javascript) are skipped for links.
// Run from the repo root:  node scripts/check-links.mjs

import { readdir, readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://jaethetech.com';
const SKIP_SCHEME = /^(https?:|mailto:|tel:|data:|javascript:|\/\/)/i;
const ATTR_RE = /\b(href|src|action|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const ID_RE = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const PRIVATE_RE = /^(login|dashboard|admin|ops|rig-admin|404)/i;
const MOJIBAKE_RE = /â€|Ã[\u0080-¿]|Â[ -¿]|â•|â”/;

async function listHtml(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['worker', 'scripts', 'content', 'archive', 'github-profile'].includes(entry.name)) continue;
      out.push(...(await listHtml(full)));
    } else if (entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function idsIn(html) {
  const ids = new Set();
  for (const m of html.matchAll(ID_RE)) ids.add(m[1] ?? m[2]);
  return ids;
}

const htmlCache = new Map();
async function loadHtml(file) {
  if (!htmlCache.has(file)) htmlCache.set(file, await readFile(file, 'utf8'));
  return htmlCache.get(file);
}

const problems = [];
let checked = 0;

const files = await listHtml(ROOT);
if (files.length === 0) {
  console.error('No .html files found under', ROOT);
  process.exit(1);
}

// ── 1. Links and fragments ─────────────────────────────────
for (const file of files) {
  // Strip inline <script> bodies: JS assignments such as el.href = x are not links.
  const html = (await loadHtml(file)).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<script></script>');
  const rel = path.relative(ROOT, file);
  for (const m of html.matchAll(ATTR_RE)) {
    const raw = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (!raw || SKIP_SCHEME.test(raw)) continue;
    checked++;

    const [pathPart, fragment] = raw.split('#');
    let target;
    if (pathPart === '') {
      target = file; // same-page fragment
    } else {
      const clean = decodeURIComponent(pathPart.split('?')[0]);
      target = clean.startsWith('/')
        ? path.join(ROOT, clean)
        : path.join(path.dirname(file), clean);
      if (clean.endsWith('/')) target = path.join(target, 'index.html');
    }

    // Pages serves /about from about.html, so links use the clean address.
    if (/\.html$/.test(pathPart)) problems.push(`${rel}: "${raw}" should be a clean address without .html`);
    if (!path.extname(target) && existsSync(target + '.html')) target += '.html';

    if (!target.startsWith(ROOT)) {
      problems.push(`${rel}: "${raw}" points outside the repo`);
      continue;
    }
    if (!existsSync(target)) {
      problems.push(`${rel}: "${raw}" does not resolve to a file`);
      continue;
    }
    if (statSync(target).isDirectory()) {
      if (!existsSync(path.join(target, 'index.html'))) {
        problems.push(`${rel}: "${raw}" is a directory with no index.html`);
      }
      continue;
    }
    if (fragment && target.endsWith('.html')) {
      const ids = idsIn(await loadHtml(target));
      if (!ids.has(fragment)) {
        problems.push(`${rel}: "${raw}" has no matching id="${fragment}" in ${path.relative(ROOT, target)}`);
      }
    }
  }
}

// ── 2. SEO per page ────────────────────────────────────────
const indexable = [];
const urlToFile = new Map();

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? m[1] : null;
}

function metaContent(html, key, value) {
  const re = new RegExp(`<meta\\s+${key}\\s*=\\s*"${value}"[^>]*>`, 'gi');
  return [...html.matchAll(re)].map((m) => attr(m[0], 'content'));
}

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const html = await loadHtml(file);
  const isPrivate = PRIVATE_RE.test(path.basename(file));

  if (MOJIBAKE_RE.test(html)) problems.push(`${rel}: looks like mojibake (UTF-8 read as cp1252)`);
  if (!/<html[^>]*\slang="en-GB"/i.test(html)) problems.push(`${rel}: <html lang="en-GB"> missing`);

  const titles = [...html.matchAll(/<title>([\s\S]*?)<\/title>/gi)].map((m) => m[1].trim());
  if (titles.length !== 1) problems.push(`${rel}: expected 1 <title>, found ${titles.length}`);
  else if (!titles[0] || titles[0].length > 60) problems.push(`${rel}: title is ${titles[0].length} chars (max 60)`);

  const descs = metaContent(html, 'name', 'description');
  if (descs.length !== 1) problems.push(`${rel}: expected 1 meta description, found ${descs.length}`);
  else if (!descs[0] || descs[0].length > 155) problems.push(`${rel}: description is ${descs[0]?.length ?? 0} chars (max 155)`);

  const canon = [...html.matchAll(/<link\s+rel="canonical"[^>]*>/gi)].map((m) => attr(m[0], 'href'));
  if (canon.length !== 1) {
    problems.push(`${rel}: expected 1 canonical, found ${canon.length}`);
  } else if (!canon[0].startsWith(SITE + '/')) {
    problems.push(`${rel}: canonical "${canon[0]}" must start with ${SITE}/`);
  } else if (canon[0].endsWith('.html')) {
    problems.push(`${rel}: canonical "${canon[0]}" ends in .html, but Cloudflare Pages 308-redirects .html to the clean URL`);
  } else {
    const p = canon[0].slice(SITE.length);
    const local = path.join(ROOT, p.endsWith('/') ? p + 'index.html' : (p.endsWith('.html') ? p : p + '.html'));
    if (!existsSync(local)) problems.push(`${rel}: canonical "${canon[0]}" does not match a file`);
    else urlToFile.set(canon[0], file);
  }

  const ogImg = metaContent(html, 'property', 'og:image');
  if (ogImg.length !== 1 || !ogImg[0]) {
    problems.push(`${rel}: og:image missing`);
  } else {
    if (!ogImg[0].startsWith(SITE + '/')) problems.push(`${rel}: og:image must be an absolute ${SITE} URL`);
    const local = path.join(ROOT, ogImg[0].slice(SITE.length));
    if (!existsSync(local)) problems.push(`${rel}: og:image file ${ogImg[0]} not found`);
    if (metaContent(html, 'property', 'og:image:width')[0] !== '1200' || metaContent(html, 'property', 'og:image:height')[0] !== '630') {
      problems.push(`${rel}: og:image width/height must be 1200 and 630`);
    }
    if (!metaContent(html, 'property', 'og:image:alt')[0]) problems.push(`${rel}: og:image:alt missing`);
  }
  if (!metaContent(html, 'name', 'twitter:card').includes('summary_large_image')) {
    problems.push(`${rel}: twitter:card must be summary_large_image`);
  }
  for (const key of ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name']) {
    if (!metaContent(html, 'property', key)[0]) problems.push(`${rel}: ${key} missing`);
  }

  const robots = (metaContent(html, 'name', 'robots')[0] || '').toLowerCase();
  if (isPrivate && !robots.includes('noindex')) problems.push(`${rel}: private page must be noindex`);
  // An empty store stays out of search until it has a product.
  const emptyStore = /store\.html$/.test(rel) && html.includes('Opening soon');
  if (emptyStore && !robots.includes('noindex')) problems.push(`${rel}: empty store must be noindex`);
  if (!isPrivate && !emptyStore && robots.includes('noindex')) problems.push(`${rel}: public page is noindex`);
  if (!isPrivate && !emptyStore) indexable.push(file);

  for (const m of html.matchAll(/<script\s+type="application\/ld\+json"\s*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]); } catch (e) { problems.push(`${rel}: JSON-LD does not parse (${e.message})`); }
  }

  for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = img[0];
    if (attr(tag, 'alt') === null) problems.push(`${rel}: <img> without alt`);
    if (!attr(tag, 'width') || !attr(tag, 'height')) problems.push(`${rel}: <img> without width/height`);
  }
}

// ── 3. Sitemap ─────────────────────────────────────────────
const sitemapPath = path.join(ROOT, 'sitemap.xml');
if (!existsSync(sitemapPath)) {
  problems.push('sitemap.xml is missing');
} else {
  const xml = await readFile(sitemapPath, 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const locSet = new Set(locs);
  if (locSet.size !== locs.length) problems.push('sitemap.xml has duplicate <loc> entries');
  for (const loc of locs) {
    if (!loc.startsWith(SITE + '/')) { problems.push(`sitemap.xml: ${loc} is not on ${SITE}`); continue; }
    if (loc.endsWith('.html')) { problems.push(`sitemap.xml: ${loc} ends in .html (Pages serves the clean URL)`); continue; }
    const p = loc.slice(SITE.length);
    const local = path.join(ROOT, p.endsWith('/') ? p + 'index.html' : (p.endsWith('.html') ? p : p + '.html'));
    if (!existsSync(local)) { problems.push(`sitemap.xml: ${loc} does not match a file`); continue; }
    const html = await loadHtml(local);
    if (/noindex/i.test(metaContent(html, 'name', 'robots')[0] || '')) {
      problems.push(`sitemap.xml: ${loc} is noindex and must not be listed`);
    }
  }
  for (const file of indexable) {
    const rel = path.relative(ROOT, file);
    const expected = path.basename(file) === 'index.html' ? `${SITE}/` : `${SITE}/${rel.replace(/\\/g, '/').replace(/\.html$/, '')}`;
    if (!locSet.has(expected)) problems.push(`sitemap.xml: missing ${expected} (${rel})`);
  }
  if (!/Sitemap:\s*https:\/\/jaethetech\.com\/sitemap\.xml/.test(await readFile(path.join(ROOT, 'robots.txt'), 'utf8'))) {
    problems.push('robots.txt does not point to https://jaethetech.com/sitemap.xml');
  }
}

// ── 4. Accessibility and performance regressions ───────────
const cssPath = path.join(ROOT, 'css', 'style.css');
const css = await readFile(cssPath, 'utf8');
const cssChecks = [
  [/:focus-visible\s*\{/, 'css: :focus-visible rule missing'],
  [/prefers-reduced-motion/, 'css: prefers-reduced-motion block missing'],
  [/\.nav-links a \{[^}]*min-height:\s*44px/, 'css: mobile nav links need min-height 44px'],
  [/\.link-row a,\s*\.link-pill \{[^}]*min-height:\s*44px/, 'css: .link-row a needs min-height 44px'],
  [/\.nav-brand \{[^}]*min-height:\s*44px/, 'css: .nav-brand needs min-height 44px'],
  [/\.login-tab \{\s*min-height:\s*44px/, 'css: .login-tab needs min-height 44px'],
  [/\.footer-col a, \.footer-bottom a \{ display: inline-flex; align-items: center; min-height: 44px; \}/, 'css: mobile footer links need min-height 44px'],
];
for (const [re, msg] of cssChecks) if (!re.test(css)) problems.push(msg);

const cfg = await readFile(path.join(ROOT, 'js', 'config.js'), 'utf8');
for (const host of ['jaethetech.com', 'localhost']) {
  if (!cfg.includes("'" + host + "'")) problems.push(`js/config.js: embedParents must include '${host}' (Twitch parent)`);
}

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const html = (await loadHtml(file)).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const levels = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => +m[1]);
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] > levels[i - 1] + 1) { problems.push(`${rel}: heading jumps from h${levels[i - 1]} to h${levels[i]} (heading ${i + 1})`); break; }
  }
  for (const f of html.matchAll(/<iframe\b[^>]*>/gi)) {
    if (!attr(f[0], 'title')) problems.push(`${rel}: <iframe> without title`);
  }
  const ids = idsIn(html);
  for (const m of html.matchAll(/aria-controls\s*=\s*"([^"]+)"/gi)) {
    for (const id of m[1].split(/\s+/)) if (!ids.has(id)) problems.push(`${rel}: aria-controls="${id}" has no matching id`);
  }
  if (!/class="skip-link"/.test(html)) problems.push(`${rel}: skip link missing`);
  if (/<h4>(Site|Connect|Channels|More)<\/h4>/.test(html)) problems.push(`${rel}: footer titles must be h2 (heading order)`);
  const h1s = [...html.matchAll(/<h1\b/gi)].length;
  if (h1s !== 1) problems.push(`${rel}: expected 1 <h1>, found ${h1s}`);
}

if (problems.length) {
  console.error(`FAIL: ${problems.length} problem(s) across ${files.length} HTML file(s):`);
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`PASS: ${checked} internal references and SEO basics checked across ${files.length} HTML file(s); sitemap lists ${indexable.length} indexable pages.`);
