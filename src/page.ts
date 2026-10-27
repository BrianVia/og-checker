import type { Report } from "./index.ts";

// The whole front end: one page, no build step. Every value from the checked site goes in through
// textContent or a validated src, never innerHTML; in the server-rendered head, through escape().

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function siteName(report: Report): string {
  return report.tags["og:site_name"] ?? new URL(report.finalUrl).hostname.replace(/^www\./, "");
}

function head(origin: string, report: Report | null): string {
  if (!report)
    return `<title>OG Checker</title>
<meta name="description" content="See how any link previews on Slack, X, LinkedIn, Facebook, and iMessage, and what is wrong with its share tags.">`;
  const title = `OG Checker: ${siteName(report)}`;
  const host = new URL(report.finalUrl).hostname.replace(/^www\./, "");
  const problems = report.findings.filter((finding) => finding.level !== "info").length;
  const description = `${problems ? `${problems} problem${problems === 1 ? "" : "s"}` : "No problems"}: how ${host} previews on Slack, X, LinkedIn, Facebook, and iMessage.`;
  const image = `${origin}/og.png?url=${encodeURIComponent(report.url)}`;
  const self = `${origin}/?url=${encodeURIComponent(report.url)}`;
  return [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="OG Checker">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${escape(self)}">`,
    `<meta property="og:image" content="${escape(image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(description)}">`,
    `<meta name="twitter:image" content="${escape(image)}">`,
  ].join("\n");
}

export function page(origin: string, report: Report | null, shot: boolean): string {
  // In a script element, "<" is the only character that can end it early.
  const embedded = JSON.stringify(report).replace(/</g, "\\u003c");
  const heading = shot && report ? `OG Checker: ${siteName(report)}` : "OG Checker";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head(origin, report)}
<style>
:root {
  color-scheme: light dark;
  --bg: light-dark(#f6f7f9, #111317);
  --card: light-dark(#ffffff, #1a1d23);
  --ink: light-dark(#14171c, #eef0f3);
  --muted: light-dark(#5d6573, #9aa3b2);
  --line: light-dark(#e3e6eb, #2a2f38);
  --accent: light-dark(#2f5fc8, #8fb0ff);
  --error: light-dark(#b42318, #ff8a80);
  --warn: light-dark(#a15c07, #ffc266);
  --info: light-dark(#475467, #a9b4c4);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, sans-serif; }
main { width: min(1100px, 100% - 32px); margin: 40px auto 80px; }
h1 { font-size: 28px; letter-spacing: -0.02em; margin: 0 0 4px; }
.sub { color: var(--muted); margin: 0 0 24px; }
form { display: flex; gap: 8px; margin-bottom: 28px; }
input { flex: 1; min-width: 0; padding: 12px 14px; font: inherit; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink); }
button { padding: 12px 18px; font: inherit; font-weight: 600; border: 0; border-radius: 10px; background: var(--accent); color: light-dark(#fff, #0b1020); cursor: pointer; }
button:active { transform: scale(0.97); }
.status { color: var(--muted); margin: 0 0 16px; min-height: 1.5em; }
h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 32px 0 12px; }
.findings { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.findings li { padding: 10px 12px; background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--info); border-radius: 8px; }
.findings li.error { border-left-color: var(--error); }
.findings li.warn { border-left-color: var(--warn); }
.findings b { text-transform: uppercase; font-size: 11px; letter-spacing: 0.06em; margin-right: 8px; }
.findings .error b { color: var(--error); } .findings .warn b { color: var(--warn); } .findings .info b { color: var(--info); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; align-items: start; }
.platform { font-size: 12px; font-weight: 600; color: var(--muted); margin: 0 0 6px; }
.img { width: 100%; aspect-ratio: 1.91; object-fit: cover; display: block; background: var(--line); }
.clamp1, .clamp2 { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
.clamp1 { -webkit-line-clamp: 1; } .clamp2 { -webkit-line-clamp: 2; }
.slack { background: var(--card); border-radius: 8px; padding: 12px; border: 1px solid var(--line); }
.slack .wrap { border-left: 4px solid var(--line); padding-left: 12px; display: grid; gap: 2px; }
.slack .site { font-weight: 700; font-size: 13px; }
.slack .t { color: light-dark(#1264a3, #1d9bd1); font-weight: 700; }
.slack .img { border-radius: 8px; margin-top: 6px; max-width: 360px; }
.x { border: 1px solid var(--line); border-radius: 16px; overflow: hidden; position: relative; background: var(--card); }
.x .pill { position: absolute; left: 12px; bottom: 12px; background: rgba(0,0,0,0.75); color: #fff; font-size: 13px; padding: 2px 8px; border-radius: 4px; }
.x.small { display: flex; } .x.small .img { width: 130px; aspect-ratio: 1; flex: none; } .x.small .body { padding: 10px 12px; display: grid; align-content: center; gap: 2px; }
.linkedin { background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.linkedin .body { padding: 10px 12px; }
.linkedin .t { font-weight: 600; }
.fb { background: var(--card); border: 1px solid var(--line); overflow: hidden; }
.fb .body { padding: 10px 12px; background: light-dark(#f0f2f5, #242526); display: grid; gap: 2px; }
.fb .site { text-transform: uppercase; font-size: 12px; color: var(--muted); }
.fb .t { font-weight: 600; }
.imsg { max-width: 300px; border-radius: 18px; overflow: hidden; background: light-dark(#e9e9eb, #262628); }
.imsg .body { padding: 8px 12px; }
.imsg .t { font-weight: 600; font-size: 14px; }
.muted { color: var(--muted); font-size: 13px; }
table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; font-size: 14px; }
td { padding: 8px 12px; border-top: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
td:first-child { width: 220px; color: var(--muted); font-family: ui-monospace, monospace; font-size: 13px; }
tr:first-child td { border-top: 0; }
.note { color: var(--muted); font-size: 13px; margin-top: 8px; }
/* The share-image screenshot: 1200x630, the problems and the first three previews. */
.shot main { width: 1200px; margin: 0; padding: 28px 40px; }
.shot form, .shot .sub, .shot .status, .shot .note, .shot .after { display: none; }
.shot h2 { margin: 18px 0 8px; }
.shot .findings li:nth-child(n+3) { display: none; }
.shot .grid { grid-template-columns: repeat(3, 1fr); }
.shot .grid > :nth-child(n+4) { display: none; }
</style>
</head>
<body${shot ? ' class="shot"' : ""}>
<main>
  <h1>${escape(heading)}</h1>
  <p class="sub">Paste a link to see how it previews when shared, and what is wrong with its tags.</p>
  <form id="form"><input id="url" type="text" inputmode="url" placeholder="https://example.com/page" autofocus><button>Check</button></form>
  <p class="status" id="status" role="status"></p>
  <div id="out" hidden>
    <h2>Problems</h2>
    <ul class="findings" id="findings"></ul>
    <h2>Previews</h2>
    <div class="grid" id="previews"></div>
    <p class="note">Approximate: each app changes its layout now and then, and caches previews for days.</p>
    <div class="after">
    <h2>Image</h2>
    <p id="imageInfo" class="muted"></p>
    <h2>Tags found</h2>
    <table id="tags"></table>
    </div>
  </div>
</main>
<script>
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function img(src) {
  const node = el('img', 'img');
  if (src && /^https?:/.test(src)) node.src = src;
  node.alt = '';
  node.referrerPolicy = 'no-referrer';
  return node;
}
function frame(name, card) {
  const box = el('div');
  box.append(el('p', 'platform', name), card);
  return box;
}

function render(r) {
  const t = r.tags;
  const host = new URL(r.finalUrl).hostname.replace(/^www\\./, '');
  const title = t['og:title'] || t['twitter:title'] || r.title || host;
  const desc = t['og:description'] || t['twitter:description'] || t['description'] || '';
  const image = r.image && !r.image.error && (r.image.status === 200 || r.image.status === 206) ? r.image.url : null;
  const site = t['og:site_name'] || host;

  const findings = $('findings');
  findings.replaceChildren(...r.findings.map((f) => {
    const li = el('li', f.level);
    li.append(el('b', null, f.level), document.createTextNode(f.text));
    return li;
  }));

  const slack = el('div', 'slack');
  const sw = el('div', 'wrap');
  sw.append(el('div', 'site', site), el('div', 't', title));
  if (desc) sw.append(el('div', 'clamp2', desc));
  if (image) sw.append(img(image));
  slack.append(sw);

  const large = (t['twitter:card'] || '') === 'summary_large_image';
  const ximg = t['twitter:image'] ? new URL(t['twitter:image'], r.finalUrl).toString() : image;
  let x;
  if (large && ximg) {
    x = el('div', 'x');
    x.append(img(ximg), el('span', 'pill', host));
  } else {
    x = el('div', 'x small');
    const body = el('div', 'body');
    body.append(el('div', 'muted', host), el('div', 'clamp1', t['twitter:title'] || title), el('div', 'clamp2 muted', t['twitter:description'] || desc));
    x.append(img(ximg), body);
  }

  const li = el('div', 'linkedin');
  const lb = el('div', 'body');
  lb.append(el('div', 't clamp2', title), el('div', 'muted', host));
  li.append(img(image), lb);

  const fb = el('div', 'fb');
  const fbb = el('div', 'body');
  fbb.append(el('div', 'site', host), el('div', 't clamp2', title));
  if (desc) fbb.append(el('div', 'clamp1 muted', desc));
  fb.append(img(image), fbb);

  const im = el('div', 'imsg');
  const imb = el('div', 'body');
  imb.append(el('div', 't clamp2', title), el('div', 'muted', host));
  im.append(img(image), imb);

  $('previews').replaceChildren(
    frame('Slack', slack), frame('X' + (large ? ' (large card)' : ' (summary card)'), x),
    frame('LinkedIn', li), frame('Facebook', fb), frame('iMessage', im),
  );

  const i = r.image;
  $('imageInfo').textContent = !i ? 'No image.' : i.error ? 'Could not fetch: ' + i.error : [
    i.url,
    i.width && i.height ? i.width + '×' + i.height : 'size unknown',
    i.bytes != null ? Math.round(i.bytes / 1000) + ' KB' : null,
    i.type,
    'HTTP ' + i.status,
  ].filter(Boolean).join(' · ');

  const rows = Object.entries({ '<title>': r.title, canonical: r.canonical, 'final URL': r.finalUrl, ...t });
  $('tags').replaceChildren(...rows.filter(([, v]) => v).map(([k, v]) => {
    const tr = el('tr');
    tr.append(el('td', null, k), el('td', null, v));
    return tr;
  }));
  $('out').hidden = false;
}

async function run(url) {
  $('status').textContent = 'Checking ' + url + '…';
  $('out').hidden = true;
  try {
    const res = await fetch('/api?url=' + encodeURIComponent(url));
    const data = await res.json();
    if (data.error) { $('status').textContent = data.error; return; }
    $('status').textContent = 'Checked ' + data.finalUrl + ' (HTTP ' + data.status + ')';
    render(data);
  } catch (e) {
    $('status').textContent = 'Something went wrong: ' + e.message;
  }
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = $('url').value.trim();
  if (!url) return;
  history.replaceState(null, '', '?url=' + encodeURIComponent(url));
  run(url);
});
const embedded = ${embedded};
const start = new URLSearchParams(location.search).get('url');
if (embedded) {
  $('url').value = start;
  $('status').textContent = 'Checked ' + embedded.finalUrl + ' (HTTP ' + embedded.status + ')';
  render(embedded);
} else if (start) { $('url').value = start; run(start); }
</script>
</body>
</html>`;
}
