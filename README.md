# JaeTheTech.com

Source of [jaethetech.com](https://jaethetech.com): PC help, tech and gaming from JaeTheTech. Part of the [JaegerGRS](https://jaegergrs.com) network.

## What is in this repo

| Path | What it is |
|---|---|
| `content/` | What you edit: page text, guides, and the two store lists (`store-tech.json`, `store-gaming.json`) |
| `*.html`, `guides/`, `gaming/` | The built pages. Login, dashboard, admin and 404 are hand-written |
| `_redirects` | Sends the old development pages to jaegergrs.com |
| `archive/` | Those old development pages, kept but not published |
| `scripts/build.mjs` | Builds the pages and the sitemap from `content/` |
| `scripts/package.mjs` | Copies only the public files into a clean folder for deploying |
| `css/`, `js/` | Styles and scripts (`js/auth.js` talks to the sign-in worker) |
| `sitemap.xml`, `robots.txt`, `site.webmanifest`, icons, `og-image.png` | SEO and sharing files |
| `worker/` | The Cloudflare Worker behind sign-in (`/api/auth/*`). `code-book.js` holds the login code rules; test with `node --test worker/test/login-codes.test.mjs` and `node worker/test/service.mjs <wrangler.js>` |
| `scripts/check-links.mjs` | Checks every internal link, canonical URL and sitemap entry |
| `icons and share image` | Made by `scripts/brand.mjs` in the JaegerGRS-Site repo |
| `github-profile/` | A copy of the JaeTheTech GitHub profile (see its ABOUT.md) |

## Run it locally

```
node scripts/build.mjs
node scripts/package.mjs <empty-folder>
npx wrangler pages dev <that-folder>
```

## Add a product to a store

Add an entry to `content/store-tech.json` or `content/store-gaming.json`, then build:

```json
[{ "name": "", "price": "12.00", "image": "/img/photo.webp", "alt": "", "description": "", "url": "https://..." }]
```

An empty store says "Opening soon" and stays out of search. It joins the sitemap with its first product.

## Check before deploying

```
node scripts/check-links.mjs
```

Canonical URLs and sitemap entries must use clean URLs (`/about`, not `/about.html`): Cloudflare Pages redirects `.html` to the clean URL, and the checker fails if one slips in.

## Deploy

The site runs on Cloudflare Pages (project `jaethetech-site`). Run `node scripts/package.mjs <empty-folder>` and deploy that folder. Never deploy the repo folder itself, or `README.md`, `worker/` and `scripts/` become public.

```
npx wrangler pages deploy <clean-folder> --project-name jaethetech-site --branch main
```

## License


