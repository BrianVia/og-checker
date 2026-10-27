import puppeteer from "@cloudflare/puppeteer";
import { page } from "./page.ts";

// One Worker: GET / serves the checker page, GET /api?url= fetches a page and reports its share tags.

export interface ImageInfo {
  url: string;
  status: number | null;
  type: string | null;
  bytes: number | null;
  width: number | null;
  height: number | null;
  error?: string;
}

export interface Finding {
  level: "error" | "warn" | "info";
  text: string;
}

export interface Report {
  url: string;
  finalUrl: string;
  status: number;
  tags: Record<string, string>;
  title: string | null;
  canonical: string | null;
  image: ImageInfo | null;
  findings: Finding[];
}

const userAgent =
  "Mozilla/5.0 (compatible; og-checker/1.0; facebookexternalhit/1.1; Twitterbot/1.0)";

// Workers cannot reach private networks, but refuse the obvious internal targets anyway.
function allowed(url: URL): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^(10|127|0)\./.test(host) || host.startsWith("192.168.") || host.startsWith("169.254."))
    return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (host.startsWith("[")) return false;
  return true;
}

// HTMLRewriter hands attributes over raw; apps decode entities like &#124; before showing them.
const named: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) =>
    code[0] === "#"
      ? String.fromCodePoint(
          code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1)),
        )
      : (named[code.toLowerCase()] ?? whole),
  );

async function readTags(response: Response) {
  const tags: Record<string, string> = {};
  let title = "";
  let inTitle = false;
  let canonical: string | null = null;
  await new HTMLRewriter()
    .on("meta", {
      element(el) {
        const key = el.getAttribute("property") ?? el.getAttribute("name");
        const content = el.getAttribute("content");
        if (!key || content === null) return;
        const name = key.toLowerCase();
        if (/^(og|twitter|article|fb):/.test(name) || ["description", "theme-color"].includes(name))
          tags[name] ??= decode(content);
      },
    })
    .on("title", {
      element(el) {
        inTitle = true;
        el.onEndTag(() => {
          inTitle = false;
        });
      },
      text(chunk) {
        if (inTitle) title += chunk.text;
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        canonical ??= el.getAttribute("href");
      },
    })
    .transform(response)
    .arrayBuffer();
  return { tags, title: title.trim() || null, canonical };
}

// Width and height from the first bytes of a PNG, GIF, JPEG, or WebP; null for anything else.
function dimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));
  if (bytes.length >= 24 && ascii(1, 3) === "PNG")
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length >= 10 && ascii(0, 3) === "GIF")
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X")
      return {
        width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
        height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
      };
    if (kind === "VP8 ")
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    if (kind === "VP8L") {
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      const length = view.getUint16(at + 2);
      // SOF0-SOF15, except DHT (C4), JPG (C8), and DAC (CC), carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      at += 2 + length;
    }
  }
  return null;
}

async function inspectImage(url: string): Promise<ImageInfo> {
  const info: ImageInfo = { url, status: null, type: null, bytes: null, width: null, height: null };
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": userAgent, Range: "bytes=0-131071" },
      signal: AbortSignal.timeout(10_000),
    });
    info.status = response.status;
    info.type = response.headers.get("Content-Type");
    const range = response.headers.get("Content-Range")?.match(/\/(\d+)$/);
    const length = response.headers.get("Content-Length");
    info.bytes = range ? Number(range[1]) : length ? Number(length) : null;
    const head = new Uint8Array(await response.arrayBuffer()).subarray(0, 131_072);
    if (info.bytes === null && response.status === 200) info.bytes = head.length;
    const size = dimensions(head);
    if (size) Object.assign(info, size);
  } catch (error) {
    info.error = error instanceof Error ? error.message : String(error);
  }
  return info;
}

function findings(report: Omit<Report, "findings">): Finding[] {
  const out: Finding[] = [];
  const add = (level: Finding["level"], text: string) => out.push({ level, text });
  const { tags, image } = report;
  const title = tags["og:title"] ?? tags["twitter:title"] ?? report.title;
  const description = tags["og:description"] ?? tags["twitter:description"] ?? tags.description;

  if (report.status >= 400)
    add("error", `The page returned HTTP ${report.status}; crawlers will not show a preview.`);
  if (!tags["og:title"])
    add(
      title ? "warn" : "error",
      title ? "No og:title; most apps fall back to <title>." : "No title at all.",
    );
  if (!description) add("warn", "No description (og:description or meta description).");
  if (title && title.length > 70)
    add("warn", `Title is ${title.length} characters; most previews cut it near 60-70.`);
  if (description && description.length > 200)
    add("info", `Description is ${description.length} characters; previews show about 150-200.`);
  if (!tags["og:url"]) add("info", "No og:url; apps use the URL as shared.");
  if (tags["twitter:card"] === "summary")
    add("info", "twitter:card is summary: X shows a small square thumbnail, not a large image.");
  if (!tags["twitter:card"])
    add("warn", "No twitter:card; X shows a small summary card, not a large image.");

  const raw = tags["og:image"] ?? tags["twitter:image"];
  if (!raw) add("error", "No og:image; the preview will have no picture.");
  else if (!/^https?:\/\//.test(raw))
    add("warn", `og:image is relative (${raw}); the spec wants an absolute URL.`);
  if (image) {
    if (image.error) add("error", `Image could not be fetched: ${image.error}`);
    else if (image.status !== 200 && image.status !== 206)
      add("error", `Image returned HTTP ${image.status}.`);
    else if (!image.type?.startsWith("image/"))
      add("error", `Image is served as ${image.type ?? "no content type"}, not image/*.`);
    if (image.type?.includes("svg"))
      add("error", "SVG images are not shown by Facebook, X, LinkedIn, or Slack.");
    if (image.url.startsWith("http:"))
      add("warn", "Image is http, not https; some apps refuse it.");
    if (image.bytes !== null) {
      const mb = image.bytes / 1_048_576;
      if (mb > 5) add("error", `Image is ${mb.toFixed(1)} MB; X's limit is 5 MB.`);
      else if (image.bytes > 300_000)
        add(
          "info",
          `Image is ${Math.round(image.bytes / 1000)} KB; WhatsApp may skip images over about 300 KB.`,
        );
    }
    if (image.width && image.height) {
      const ratio = image.width / image.height;
      if (image.width < 600)
        add(
          "warn",
          `Image is ${image.width}×${image.height}; under 600 wide, apps show a small thumbnail.`,
        );
      else if (image.width < 1200)
        add("info", `Image is ${image.width}×${image.height}; 1200×630 looks sharp everywhere.`);
      if (Math.abs(ratio - 1.91) > 0.25 && Math.abs(ratio - 1) > 0.1)
        add(
          "warn",
          `Image ratio is ${ratio.toFixed(2)}:1; large cards use 1.91:1 and will crop it.`,
        );
    }
  }
  if (!out.some((finding) => finding.level !== "info")) add("info", "No problems found.");
  return out;
}

async function check(target: string): Promise<Report> {
  const response = await fetch(target, {
    headers: { "User-Agent": userAgent, Accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(10_000),
  });
  const { tags, title, canonical } = await readTags(response);
  const raw = tags["og:image"] ?? tags["twitter:image"];
  const imageUrl = raw ? new URL(raw, response.url).toString() : null;
  const base = {
    url: target,
    finalUrl: response.url,
    status: response.status,
    tags,
    title,
    canonical,
    image: imageUrl ? await inspectImage(imageUrl) : null,
  };
  return { ...base, findings: findings(base) };
}

function targetOf(input: string): URL | null {
  try {
    const target = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    return allowed(target) ? target : null;
  } catch {
    return null;
  }
}

// A real screenshot of the checker's own result page, so a shared checker link previews as the
// result. Kept a day in the edge cache: repeat shares never start a browser.
async function shareImage(
  env: Env,
  ctx: ExecutionContext,
  origin: string,
  target: URL,
): Promise<Response> {
  const key = new Request(`${origin}/og.png?url=${encodeURIComponent(target.toString())}`);
  const cached = await caches.default.match(key);
  if (cached) return cached;
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const tab = await browser.newPage();
    await tab.setViewport({ width: 1200, height: 630 });
    await tab.goto(`${origin}/?shot=1&url=${encodeURIComponent(target.toString())}`, {
      waitUntil: "networkidle0",
      timeout: 20_000,
    });
    const png = await tab.screenshot({ type: "png" });
    const response = new Response(png, {
      headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
    });
    ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  } finally {
    await browser.close();
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const input = url.searchParams.get("url")?.trim() ?? "";
    const target = input ? targetOf(input) : null;
    if (url.pathname === "/api") {
      if (!target) return Response.json({ error: "Only public http(s) URLs." }, { status: 400 });
      try {
        return Response.json(await check(target.toString()), {
          headers: { "Cache-Control": "no-store" },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return Response.json({ error: `Could not fetch the page: ${message}` }, { status: 502 });
      }
    }
    if (url.pathname === "/og.png") {
      if (!target) return new Response("Bad url", { status: 400 });
      try {
        return await shareImage(env, ctx, url.origin, target);
      } catch (error) {
        console.error("screenshot failed", error instanceof Error ? error.message : String(error));
        return new Response("Screenshot failed", { status: 503 });
      }
    }
    if (url.pathname === "/") {
      // With ?url=, check on the server too: the title, description, and share image name the
      // site, and the page renders the embedded report without a second fetch.
      const report = target ? await check(target.toString()).catch(() => null) : null;
      const html = page(url.origin, report, url.searchParams.has("shot"));
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
