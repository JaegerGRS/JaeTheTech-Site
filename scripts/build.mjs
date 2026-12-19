// Builds the public pages of jaethetech.com from content/.
//   node scripts/build.mjs
//
// content/pages/*.html    page bodies
// content/guides/*.html   guide text (listed in GUIDES below)
// content/store-tech.json, content/store-gaming.json   products:
//   [{ "name": "", "price": "12.00", "image": "/img/x.webp", "alt": "", "description": "", "url": "https://..." }]
// A store with no products stays out of search (noindex, not in the sitemap).
// login, dashboard and admin are hand-written; only their menu and footer are refreshed.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://jaethetech.com';
const UPDATED = '2026-12-19';
const OG_ALT = 'JaeTheTech: PC help, tech and gaming, on a dark background with the lightning-bolt mark';
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const write = (p, s) => {
  mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true });
  writeFileSync(path.join(ROOT, p), s.replace(/[ \t]+$/gm, ''));
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const GUIDES = [
  { slug: 'pc-wont-turn-on', group: 'tech', h1: "PC won't turn on: what to check, in order",
    title: "PC won't turn on? What to check, in order | JaeTheTech",
    desc: "PC won't turn on, or fans spin with no picture? Match the symptom to the cause and work through the checks in order, starting with the free ones.",
    card: 'No lights, no picture, or it cuts out. Match the symptom to the cause.' },
  { slug: 'first-pc-build-checklist', group: 'tech', h1: 'First PC build checklist',
    title: 'First PC build checklist: parts, order, mistakes',
    desc: 'Building your first PC? Check the parts fit before you buy, follow the build in order, and avoid the mistakes that catch people out.',
    card: 'What has to match, what order to build in, and what catches people out.' },
  { slug: 'which-pc-part-to-upgrade-first', group: 'tech', h1: 'Which PC part should you upgrade first?',
    title: 'Which PC part to upgrade first? Find the bottleneck',
    desc: 'Find out what is holding your PC back before you spend money. Use Task Manager to check, try the free fixes, then upgrade in a sensible order.',
    card: 'Find the part that is holding it back before you spend anything.' },
  { slug: 'fix-low-fps', group: 'gaming', h1: 'How to fix low FPS and stutter in PC games',
    title: 'How to fix low FPS and stutter in PC games',
    desc: 'Low FPS or stutter? One quick test shows if your graphics card or processor is the limit, then change only the settings that matter.',
    card: 'One quick test tells you which settings to change.' },
  { slug: 'start-streaming', group: 'gaming', h1: 'How to start streaming games on Twitch',
    title: 'How to start streaming on Twitch: settings that work',
    desc: 'Start streaming games with OBS: what you need, settings that suit most PCs, how to get clear sound, and a checklist for your first stream.',
    card: 'OBS settings, clear sound and a checklist for your first stream.' },
];

const PAGES = [
  { file: 'index.html', body: 'index', url: '/', priority: '1.0',
    title: 'JaeTheTech: PC help, tech and gaming',
    desc: "Plain-English PC guides from JaeTheTech: fix a PC that won't start, find the right upgrade, plan a first build and get better FPS. Plus live gaming." },
  { file: 'guides.html', body: 'guides', url: '/guides', nav: '/guides', priority: '0.9',
    title: 'PC and gaming guides in plain English | JaeTheTech',
    desc: "Free PC guides: what to do when a PC won't turn on, first build checklist, what to upgrade first, fixing low FPS and starting a stream." },
  { file: 'gaming.html', body: 'gaming', url: '/gaming', nav: '/gaming', priority: '0.8', changefreq: 'weekly',
    title: 'JaeTheTechGaming: live streams and gaming guides',
    desc: 'Watch JaeTheTechGaming live on Twitch with chat and the stream schedule, plus guides for better FPS and starting your own stream.' },
  { file: 'store.html', body: 'store', url: '/store', nav: '/store', priority: '0.7', store: 'tech',
    title: 'Tech store | JaeTheTech',
    desc: 'PC and tech products from JaeTheTech, with a separate store for gaming.' },
  { file: 'gaming/store.html', body: 'gaming-store', url: '/gaming/store', nav: '/gaming', priority: '0.7', store: 'gaming',
    title: 'Gaming store | JaeTheTechGaming',
    desc: 'Products for players and streamers from JaeTheTechGaming, kept separate from the tech store.' },
  { file: 'about.html', body: 'about', url: '/about', nav: '/about', priority: '0.6', type: 'AboutPage',
    title: 'About JaeTheTech | PCs, tech and gaming since 2013',
    desc: 'Who is behind JaeTheTech: in tech since 2013, building and fixing PCs, streaming on JaeTheTechGaming, and the PC everything gets tested on.' },
  { file: 'contact.html', body: 'contact', url: '/contact', nav: '/contact', priority: '0.5', type: 'ContactPage', script: '/js/contact.js',
    title: 'Contact JaeTheTech | Tech and gaming',
    desc: 'Get in touch with JaeTheTech about tech, gaming, collabs or a guide you would like to see. Your message goes straight to my inbox.' },
];

const BOLT_DEFS = '<defs><linearGradient id="bolt-g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#a855f7"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs>';
const BOLT = (defs) => `<svg class="brand-mark" viewBox="0 0 64 64" aria-hidden="true">${defs ? BOLT_DEFS : ''}<path d="M27 7H52L44.5 27H54L38 50C35 54.5 31 57 25.5 57 17 57 11 51 11 43L22 39C22 43 23.5 45.5 26 45.5 27.5 45.5 28.8 44.8 29.8 43.3L36 34H26L33 17H22.5Z" fill="url(#bolt-g)"/></svg>`;
const NAV = [['/guides', 'Guides'], ['/gaming', 'Gaming'], ['/store', 'Store'], ['/about', 'About'], ['/contact', 'Contact']];

const navItems = (current, tail) => [
  ...NAV.map(([href, label]) => `          <li><a href="${href}"${href === current ? ' aria-current="page"' : ''}>${label}</a></li>`),
  ...tail,
].join('\n');

const header = (current) => `  <header class="site-header">
    <nav class="nav" aria-label="Main">
      <div class="container nav-inner">
        <a href="/" class="nav-brand" aria-label="JaeTheTech home">
          ${BOLT(true)}
          JaeTheTech
        </a>
        <button class="nav-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="site-nav"><span class="nav-toggle-bars" aria-hidden="true"></span></button>
        <ul class="nav-links" id="site-nav">
${navItems(current, ['          <li><a href="/login" class="nav-cta">Login</a></li>'])}
        </ul>
      </div>
    </nav>
  </header>`;

const footer = (tail = '<a href="/login">Login</a>') => `  <footer class="footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          <a href="/" class="nav-brand">${BOLT(false)} JaeTheTech</a>
          <p>PC help, tech and gaming in plain English. Live on JaeTheTechGaming.</p>
        </div>
        <div class="footer-col">
          <h2 class="footer-title">Tech</h2>
          <a href="/guides">All guides</a>
${GUIDES.filter((g) => g.group === 'tech').map((g) => `          <a href="/guides/${g.slug}">${esc(SHORT[g.slug])}</a>`).join('\n')}
          <a href="/store">Tech store</a>
        </div>
        <div class="footer-col">
          <h2 class="footer-title">Gaming</h2>
          <a href="/gaming">JaeTheTechGaming</a>
${GUIDES.filter((g) => g.group === 'gaming').map((g) => `          <a href="/guides/${g.slug}">${esc(SHORT[g.slug])}</a>`).join('\n')}
          <a href="/gaming/store">Gaming store</a>
          <a href="https://greysignal.uk">Grey Signal, tactical games</a>
        </div>
        <div class="footer-col">
          <h2 class="footer-title">More</h2>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="https://jaegergrs.com">Development work</a>
          <a href="https://svartsecurity.org">Svart Security</a>
          <a href="https://ko-fi.com/jaethetech" target="_blank" rel="noopener">Ko-fi</a>
        </div>
      </div>
      <div class="footer-bottom">
        <p>&copy; 2026 JaeTheTech. <a href="https://jaegergrs.com">Made by Jaeger Stratton</a>, professional site.</p>
        <div class="footer-bottom-links">
          ${tail}
          <a href="#top">Back to top</a>
        </div>
      </div>
    </div>
  </footer>`;

const SHORT = {
  'pc-wont-turn-on': "PC won't turn on",
  'first-pc-build-checklist': 'First PC build',
  'which-pc-part-to-upgrade-first': 'What to upgrade first',
  'fix-low-fps': 'Fix low FPS',
  'start-streaming': 'Start streaming',
};

const PERSON = {
  '@type': 'Person', '@id': `${SITE}/#person`, name: 'JaeTheTech', url: `${SITE}/`,
  sameAs: ['https://jaegergrs.com', 'https://github.com/JaegerGRS', 'https://www.twitch.tv/jaethetechgaming',
    'https://ko-fi.com/jaethetech', 'https://throne.com/jaethetech', 'https://x.com/JaegerGRS'],
};
const WEBSITE = {
  '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'JaeTheTech',
  description: 'PC help, tech and gaming in plain English.', inLanguage: 'en-GB', publisher: { '@id': `${SITE}/#person` },
};
const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + url })),
});

function page({ title, desc, url, nav, body, graph, noindex, type = 'website', script }) {
  if (title.length > 60) throw new Error(`Title too long (${title.length}): ${title}`);
  if (desc.length > 155) throw new Error(`Description too long (${desc.length}): ${url}`);
  const t = esc(title); const d = esc(desc); const canon = SITE + url;
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<!-- Built by scripts/build.mjs from content/. Edit the content, then run the build. -->
<html lang="en-GB">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${t}</title>
  <meta name="description" content="${d}">
  <meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}">
  <link rel="canonical" href="${canon}">
  <meta name="theme-color" content="#0a0a0b">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <link rel="manifest" href="/site.webmanifest">
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="JaeTheTech">
  <meta property="og:title" content="${t}">
  <meta property="og:description" content="${d}">
  <meta property="og:url" content="${canon}">
  <meta property="og:locale" content="en_GB">
  <meta property="og:image" content="${SITE}/og-image.png">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${OG_ALT}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${t}">
  <meta name="twitter:description" content="${d}">
  <meta name="twitter:image" content="${SITE}/og-image.png">
  <meta name="twitter:image:alt" content="${OG_ALT}">
  <script type="application/ld+json">
${ld}
  </script>
  <link rel="stylesheet" href="/css/style.css">
</head>
<body id="top">
  <a class="skip-link" href="#main">Skip to content</a>

${header(nav)}

  <main id="main">
${body.trimEnd()}
  </main>

${footer()}

  <script src="/js/config.js"></script>
  <script src="/js/scripts.js" defer></script>
${script ? `  <script src="${script}" defer></script>\n` : ''}</body>
</html>
`;
}

const minutes = (html) => Math.max(1, Math.round(html.replace(/<[^>]+>/g, ' ').split(/\s+/).length / 220));
const card = (g) => `
          <a class="card" href="/guides/${g.slug}">
            <span class="badge">${g.group === 'tech' ? 'Tech' : 'Gaming'}</span>
            <h3>${esc(g.h1)}</h3>
            <p>${esc(g.card)}</p>
            <span class="card-meta">${minutes(read(`content/guides/${g.slug}.html`))} min read</span>
          </a>`;
const cards = (group) => GUIDES.filter((g) => g.group === group).map(card).join('');

const products = { tech: JSON.parse(read('content/store-tech.json')), gaming: JSON.parse(read('content/store-gaming.json')) };
function storeHtml(kind) {
  const list = products[kind];
  if (!list.length) {
    return `
        <div class="callout">
          <div>
            <h2>Opening soon</h2>
            <p>There's nothing to buy yet. Until then, the guides are free, and Ko-fi or Throne are there if you want to support the channel.</p>
          </div>
          <div class="link-row">
            <a class="btn btn-primary" href="${kind === 'tech' ? '/guides' : '/gaming'}">${kind === 'tech' ? 'Read the guides' : 'Back to gaming'}</a>
            <a href="https://ko-fi.com/jaethetech" target="_blank" rel="noopener">Ko-fi</a>
            <a href="https://throne.com/jaethetech" target="_blank" rel="noopener">Throne</a>
          </div>
        </div>
      `;
  }
  return `\n        <h2 class="sr-only">Products</h2>\n        <div class="grid-3">${list.map((p) => {
    if (!/^https:\/\//.test(p.url)) throw new Error(`Product "${p.name}" needs an https link`);
    return `
          <article class="card">
            <img src="${esc(p.image)}" alt="${esc(p.alt || p.name)}" width="600" height="600" loading="lazy">
            <h3>${esc(p.name)}</h3>
            <p>${esc(p.description)}</p>
            <span class="card-meta">£${esc(p.price)}</span>
            <a class="btn btn-primary" href="${esc(p.url)}" target="_blank" rel="noopener">Buy ${esc(p.name)}</a>
          </article>`;
  }).join('')}\n        </div>\n      `;
}
const productLd = (kind, url) => products[kind].map((p) => ({
  '@type': 'Product', name: p.name, description: p.description, image: new URL(p.image, SITE).href, brand: { '@type': 'Brand', name: 'JaeTheTech' },
  offers: { '@type': 'Offer', price: p.price, priceCurrency: 'GBP', availability: 'https://schema.org/InStock', url: SITE + url },
}));

const sitemap = [];
for (const p of PAGES) {
  const body = read(`content/pages/${p.body}.html`)
    .replace(/\{\{cards:(\w+)\}\}/g, (_, g) => cards(g))
    .replace(/\{\{store:(\w+)\}\}/g, (_, k) => storeHtml(k));
  const noindex = p.store ? products[p.store].length === 0 : false;
  const graph = p.url === '/' ? [WEBSITE, PERSON] : [
    { '@type': p.type || (p.store || p.url === '/guides' ? 'CollectionPage' : 'WebPage'), '@id': `${SITE}${p.url}#page`, url: SITE + p.url, name: p.title, description: p.desc,
      inLanguage: 'en-GB', isPartOf: { '@id': `${SITE}/#website` }, ...(p.type === 'AboutPage' ? { mainEntity: { '@id': `${SITE}/#person` } } : {}) },
    WEBSITE, PERSON,
    crumbs(p.store === 'gaming' ? [['Home', '/'], ['Gaming', '/gaming'], ['Store', p.url]] : [['Home', '/'], [p.url.slice(1).replace(/^./, (c) => c.toUpperCase()), p.url]]),
    ...(p.store ? productLd(p.store, p.url) : []),
    ...(p.url === '/guides' ? [{ '@type': 'ItemList', itemListElement: GUIDES.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.h1, url: `${SITE}/guides/${g.slug}` })) }] : []),
  ];
  write(p.file, page({ ...p, body, graph, noindex }));
  if (!noindex) sitemap.push([p.url, p.priority, p.changefreq]);
}

for (const g of GUIDES) {
  const text = read(`content/guides/${g.slug}.html`).trim();
  const url = `/guides/${g.slug}`;
  const sections = [...text.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]);
  const id = (s) => s.toLowerCase().replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const body = `    <header class="page-header">
      <div class="container">
        <p class="crumb"><a href="/guides">Guides</a> / ${g.group === 'tech' ? 'Tech' : 'Gaming'}</p>
        <h1>${esc(g.h1)}</h1>
        <p>${esc(g.card)}</p>
      </div>
    </header>
    <section class="section">
      <div class="container guide">
        <nav class="toc" aria-labelledby="toc-title">
          <h2 id="toc-title">On this page</h2>
          <ul>
${sections.map((s) => `            <li><a href="#${id(s)}">${s}</a></li>`).join('\n')}
          </ul>
        </nav>
        <article class="prose">
${text.replace(/<h2>(.*?)<\/h2>/g, (_, s) => `<h2 id="${id(s)}">${s}</h2>`)}
          <p class="muted">By <a href="/about">JaeTheTech</a>. Last updated 19 December 2026.</p>
        </article>
      </div>
    </section>
    <section class="section section-alt" aria-labelledby="next-title">
      <div class="container">
        <h2 id="next-title" class="section-title">Read next</h2>
        <div class="grid-3">${GUIDES.filter((o) => o !== g).sort((a, b) => (b.group === g.group) - (a.group === g.group)).slice(0, 3).map(card).join('')}</div>
      </div>
    </section>`;
  write(`guides/${g.slug}.html`, page({
    ...g, url, nav: '/guides', body, type: 'article',
    graph: [
      { '@type': 'TechArticle', '@id': `${SITE}${url}#article`, headline: g.h1, description: g.desc, url: SITE + url, mainEntityOfPage: SITE + url,
        datePublished: UPDATED, dateModified: UPDATED, inLanguage: 'en-GB', image: `${SITE}/og-image.png`,
        author: { '@id': `${SITE}/#person` }, publisher: { '@id': `${SITE}/#person` }, isPartOf: { '@id': `${SITE}/#website` } },
      WEBSITE, PERSON, crumbs([['Home', '/'], ['Guides', '/guides'], [g.h1, url]]),
    ],
  }));
  sitemap.push([url, '0.8', 'monthly']);
}

write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.map(([u, pr, cf = 'monthly']) => `  <url><loc>${SITE}${u}</loc><lastmod>${UPDATED}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`);

// Menus and footers of the hand-written private pages.
const TAILS = {
  'login.html': ['          <li><a href="/login" class="nav-cta" aria-current="page">Login</a></li>'],
  'dashboard.html': ['          <li><a href="/dashboard" class="nav-cta" aria-current="page">Dashboard</a></li>', '          <li><a href="#" id="logout-btn">Logout</a></li>'],
  'admin.html': ['          <li><a href="/dashboard">Dashboard</a></li>', '          <li><a href="/admin" class="nav-cta" aria-current="page">Admin</a></li>', '          <li><a href="#" id="logout-btn">Logout</a></li>'],
  '404.html': ['          <li><a href="/login" class="nav-cta">Login</a></li>'],
};
for (const [file, tail] of Object.entries(TAILS)) {
  const signedIn = file === 'dashboard.html' || file === 'admin.html';
  let h = read(file);
  const before = h;
  h = h.replace(/(<ul class="nav-links" id="site-nav">\n)[\s\S]*?(\n        <\/ul>)/, (_, a, b) => a + navItems('', tail) + b);
  h = h.replace(/  <footer class="footer">[\s\S]*?<\/footer>/, () => footer(signedIn ? '<a href="#" id="footer-logout">Logout</a>' : '<a href="/login">Login</a>'));
  if (h === before && !h.includes('href="/guides"')) throw new Error(`${file}: menu or footer not found`);
  write(file, h);
}
console.log(`Built ${PAGES.length + GUIDES.length} pages, ${sitemap.length} in the sitemap.`);
