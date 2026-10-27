# OG Checker

Paste a URL, see how it previews on Slack, X, LinkedIn, Facebook, and iMessage, and what is wrong
with its share tags (missing og:image, broken or oversized image, wrong ratio, no twitter:card).

One Cloudflare Worker: `GET /` is the page, `GET /api?url=` returns the report as JSON.

```sh
npm run dev      # wrangler dev
npm run check    # types, lint, format
npm run deploy
```
