# JaeTheTech.com

Source of [jaethetech.com](https://jaethetech.com): tech, hardware, security and gaming from JaeTheTech. Part of the [JaegerGRS](https://jaegergrs.com) network.

## What is in this repo

| Path | What it is |
|---|---|
| `*.html` | The pages: home, about, projects, development, platforms, gaming, roadmap, 404, and the signed-in pages (login, dashboard, admin) |
| `css/`, `js/` | Styles and scripts (`js/auth.js` talks to the sign-in worker) |
| `sitemap.xml`, `robots.txt`, `site.webmanifest`, icons, `og-image.png` | SEO and sharing files |
| `worker/` | The Cloudflare Worker behind sign-in (`/api/auth/*`) |
| `scripts/check-links.mjs` | Checks every internal link, canonical URL and sitemap entry |
| `scripts/make-og-image.ps1` | Rebuilds the share image |
| `github-profile/` | A copy of the JaeTheTech GitHub profile (see its ABOUT.md) |

## Run it locally

```
npx http-server . -p 5500 -c-1
```

Then open http://localhost:5500.

## Check before deploying

```
node scripts/check-links.mjs
```

Canonical URLs and sitemap entries must use clean URLs (`/about`, not `/about.html`): Cloudflare Pages redirects `.html` to the clean URL, and the checker fails if one slips in.

## Deploy

The site runs on Cloudflare Pages (project `jaethetech-site`). Deploy a clean copy holding only the files the site serves: the `*.html` pages, `css/`, `js/`, the icons and images, `robots.txt`, `sitemap.xml` and `site.webmanifest`. Never deploy the repo folder itself, or `README.md`, `worker/` and `scripts/` become public.

```
npx wrangler pages deploy <clean-folder> --project-name jaethetech-site --branch main
```

## License


