import "server-only";

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { autopilotMock, writeJsonBest } from "@/lib/autopilot/ai";
import type { BrandProfile } from "@/lib/autopilot/brand-plan";
import { appStoreRefs, CHECK_PROMPT, isBlockPage, readCheck, readScreens, SCREEN_PROMPT, type ReadScreen } from "@/lib/autopilot/shorts-screens";
import { publicHttpsUrl } from "@/lib/autopilot/tool-posts";
import { ffmpegBin } from "@/lib/creative/audio";
import { hyperframesBin } from "@/lib/creative/render";
import { clip } from "@/lib/creative/spec";
import type { ShortApp } from "@/lib/creative/shorts-spec";
import { getSetting, setSetting } from "@/lib/settings";

/** One thing a Short can promote, with real screens of it. */
export type ShortProduct = { key: string; name: string; facts: string; url: string; screens: string; app: ShortApp };

type StoreApp = { wrapperType?: string; trackId: number; trackName: string; trackViewUrl: string; description?: string; artworkUrl512?: string; screenshotUrls?: string[] };

const MAX_SHOTS = 6;
const MAX_PAGES = 20;
const TTL_MS = 6 * 60 * 60_000;
const cache = new Map<string, { at: number; product: ShortProduct }>();

async function lookup(query: string): Promise<StoreApp[]> {
  const response = await fetch(`https://itunes.apple.com/lookup?${query}&country=us`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`The App Store answered ${response.status}.`);
  const json = (await response.json()) as { results?: StoreApp[] };
  return (json.results ?? []).filter((item) => item.trackId && item.trackName);
}

/** Apple serves any size of a listing picture; ask for full resolution so zooms stay sharp. */
async function storeImage(url: string, size: string) {
  const response = await fetch(url.replace(/\/\d+x\d+[a-z]*\.\w+$/, `/${size}bb.jpg`), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error("An App Store picture could not be loaded.");
  return Buffer.from(await response.arrayBuffer());
}

function jpegSize(body: Buffer) {
  for (let i = 2; i + 9 < body.length; ) {
    if (body[i] !== 0xff) break;
    const marker = body[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: body.readUInt16BE(i + 5), width: body.readUInt16BE(i + 7) };
    i += 2 + body.readUInt16BE(i + 2);
  }
  throw new Error("An App Store picture could not be read.");
}

function cut(body: Buffer, box: { x: number; y: number; w: number; h: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const filter = `crop=iw*${box.w.toFixed(4)}:ih*${box.h.toFixed(4)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)}`;
    const child = execFile(ffmpegBin(), ["-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-i", "-", "-vf", filter, "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "3", "-"], { encoding: "buffer", maxBuffer: 16 * 1024 * 1024, timeout: 20_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(body);
  });
}

/** Keep only the parts whose cut-out really shows them. */
async function checkElements(screens: ReadScreen[], images: { body: Buffer }[]): Promise<ReadScreen[]> {
  const all = screens.flatMap((screen) => screen.elements.map((element) => ({ screen, element })));
  if (!all.length) return screens;
  const cuts = await Promise.all(all.map(({ screen, element }) => cut(images[screen.index].body, element.box)));
  const good = readCheck(await writeJsonBest<unknown>(CHECK_PROMPT(all.map(({ element }) => element.label)), cuts.map((body) => ({ mimeType: "image/jpeg", body }))), all.length);
  const kept = new Set(all.filter((_, i) => good.has(i)).map(({ element }) => element));
  return screens.map((screen) => ({ ...screen, elements: screen.elements.filter((element) => kept.has(element)) }));
}

/** Ask Gemini where the app screen and its buttons are, once per set of pictures. */
async function findScreens(key: string, fingerprint: string, images: { body: Buffer; mimeType: string }[]): Promise<ReadScreen[]> {
  const setting = `shortsScreens2:${key}`;
  const saved = await getSetting(setting);
  if (saved) {
    try {
      const value = JSON.parse(saved) as { fingerprint: string; screens: ReadScreen[] };
      if (value.fingerprint === fingerprint) return value.screens;
    } catch {
      // Damaged cache: look again.
    }
  }
  const screens = autopilotMock() ? [] : await checkElements(readScreens(await writeJsonBest<unknown>(SCREEN_PROMPT(images.length), images), images.length), images);
  if (screens.length) await setSetting(setting, JSON.stringify({ fingerprint, screens }));
  return screens;
}

function describe(app: ShortApp, titles: string[]) {
  return app.shots.map((shot, i) => `  screen ${i}: ${titles[i]}. Elements: ${shot.elements.map((item) => `"${item.label}"`).join(", ") || "none"}`).join("\n");
}

async function storeProduct(item: StoreApp): Promise<ShortProduct> {
  const urls = (item.screenshotUrls ?? []).slice(0, MAX_SHOTS);
  const bodies = await Promise.all(urls.map((url) => storeImage(url, "1320x2868")));
  const found = bodies.length ? await findScreens(String(item.trackId), urls.join("|"), bodies.map((body) => ({ mimeType: "image/jpeg", body }))) : [];
  const app: ShortApp = {
    icon: item.artworkUrl512 ? `data:image/jpeg;base64,${(await storeImage(item.artworkUrl512, "512x512")).toString("base64")}` : null,
    shots: found.map((screen) => ({ src: `data:image/jpeg;base64,${bodies[screen.index].toString("base64")}`, ...jpegSize(bodies[screen.index]), screen: screen.screen, elements: screen.elements })),
  };
  return { key: `app:${item.trackId}`, name: item.trackName.split(/[:\-–|]/)[0].trim(), facts: `${item.trackName}\n${(item.description ?? "").slice(0, 3000)}`, url: item.trackViewUrl.split("?")[0], screens: describe(app, found.map((screen) => screen.title)), app };
}

type Page = {
  setViewport(value: object): Promise<void>;
  goto(url: string, options: object): Promise<unknown>;
  evaluate<T, A extends unknown[]>(fn: string | ((...args: A) => T), ...args: A): Promise<T>;
  screenshot(options: object): Promise<Uint8Array>;
};
type Puppeteer = { launch(options: object): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }> };

/** HyperFrames ships puppeteer-core next to its CLI, so nothing extra is installed. */
function puppeteer(): Puppeteer {
  const bin = hyperframesBin();
  if (!bin) throw new Error("the motion-graphics engine is not installed");
  return createRequire(path.join(path.dirname(path.dirname(bin)), "index.js"))("puppeteer-core") as Puppeteer;
}

type Capture = { title: string; body: string; shots: string[]; parts?: { title: string; elements: ReadScreen["elements"] }[] };

/** Captures outlive restarts, and stand in when a site turns the server away. */
const captureFile = (url: string) => path.join(process.cwd(), "storage", "shorts-pages", `${createHash("sha256").update(url).digest("hex").slice(0, 32)}.json`);

async function capturePage(url: string): Promise<Capture> {
  const browser = await puppeteer().launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH || "/usr/bin/chromium", args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"], headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    // Pages with chat widgets never go fully quiet, so a slow finish is not a failure.
    await page.goto(url, { waitUntil: "networkidle2", timeout: 30_000 }).catch(() => undefined);
    // esbuild-based runners (tsx) wrap functions in a __name helper that the page does not have.
    await page.evaluate("globalThis.__name ??= (fn) => fn");
    const text = await page.evaluate(() => {
      const meta = document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
      return { title: document.querySelector("h1")?.textContent?.trim() || document.title, body: `${document.title}\n${meta}\n${document.body.innerText.slice(0, 2500)}` };
    });
    if (text.body.trim().length < 200) throw new Error("the page came out empty");
    if (isBlockPage(text.body)) throw new Error("the website showed a security check instead of the page");
    const bodies: Buffer[] = [];
    const parts: NonNullable<Capture["parts"]> = [];
    for (const step of [0, 1, 2]) {
      const moved = await page.evaluate((n: number) => {
        const before = window.scrollY;
        window.scrollTo({ top: n * 760, behavior: "instant" });
        // Cookie notices, feedback prompts and chat bubbles cover the page and are not part of the product.
        document.querySelectorAll<HTMLElement>("body *").forEach((el) => {
          if (getComputedStyle(el).position === "fixed" && (el.getBoundingClientRect().top > window.innerHeight * 0.4 || /cookie/i.test(el.innerText ?? ""))) el.style.visibility = "hidden";
        });
        return n === 0 || window.scrollY - before > 300;
      }, step);
      if (!moved) break;
      await new Promise((resolve) => setTimeout(resolve, 900));
      parts.push(await page.evaluate(findParts));
      bodies.push(Buffer.from(await page.screenshot({ type: "jpeg", quality: 85 })));
    }
    return { ...text, shots: bodies.map((body) => body.toString("base64")), parts };
  } finally {
    await browser.close();
  }
}

/** Runs inside the page: its buttons, fields and cards with their exact places. Exact beats asking a model to look. */
function findParts() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const found: { label: string; box: { x: number; y: number; w: number; h: number }; rank: number }[] = [];
  document.querySelectorAll<HTMLElement>("button, a, input, select, [role=button], div, section, article, li, form").forEach((el) => {
    const r = el.getBoundingClientRect();
    const middle = (r.top + r.height / 2) / H;
    if (r.left < 0 || r.right > W || r.top < 70 || r.bottom > H || middle < 0.14 || middle > 0.8 || r.width < W * 0.25 || r.height < 34 || r.height > H * 0.42) return;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || Number(style.opacity) < 0.5) return;
    const filled = !/rgba?\(0, 0, 0, 0\)|transparent/.test(style.backgroundColor) || style.backgroundImage !== "none";
    const framed = parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderLeftWidth) > 0;
    const press = el.matches("button, a, [role=button]");
    if (!(filled || framed) || parseFloat(style.borderTopLeftRadius) < 6) return;
    // Only what the visitor really sees: nothing covering it.
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!top || !(el.contains(top) || top.contains(el))) return;
    const words = el.matches("input") ? el.getAttribute("placeholder") : el.matches("select") ? (el as HTMLSelectElement).selectedOptions[0]?.text : el.querySelector("h1, h2, h3, h4, strong, label")?.textContent || el.innerText?.split("\n").find((line) => line.trim().length > 1);
    const label = (/[a-z0-9]{2}/i.test(words ?? "") ? clean(words) : clean(el.innerText)).slice(0, 40);
    if (!/[a-z0-9]{2}/i.test(label)) return;
    found.push({ label, box: { x: r.left / W, y: r.top / H, w: r.width / W, h: r.height / H }, rank: press && filled ? 0 : press ? 1 : el.matches("input, select") ? 2 : 3 });
  });
  const elements: typeof found = [];
  for (const item of found.sort((a, b) => a.rank - b.rank || b.box.w * b.box.h - a.box.w * a.box.h)) {
    if (elements.length < 5 && !elements.some((kept) => kept.label === item.label)) elements.push(item);
  }
  const heading = [...document.querySelectorAll<HTMLElement>("h1, h2, h3")].find((el) => { const r = el.getBoundingClientRect(); return r.top > 60 && r.bottom < H * 0.85 && r.height > 0; });
  return { title: clean(heading?.innerText).slice(0, 60), elements: elements.map(({ label, box }) => ({ label, box })) };
}

/** A website page as a phone shows it: the top and two screens further down, plus its own words as facts. */
async function siteProduct(url: string, brandName: string): Promise<ShortProduct> {
  const file = captureFile(url);
  let page: Capture;
  try {
    page = await capturePage(url);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(page));
  } catch (error) {
    page = await readFile(file, "utf8").then((raw) => JSON.parse(raw) as Capture, () => { throw error; });
  }
  // Below the top, a screen with nothing to press or read at a glance is only a wall of text.
  const keep = page.shots.map((_, i) => i).filter((i) => i === 0 || (page.parts?.[i]?.elements.length ?? 0) > 0);
  const bodies = keep.map((i) => Buffer.from(page.shots[i], "base64"));
  const parts = keep.map((i) => page.parts?.[i]);
  const titles = bodies.map((_, i) => parts[i]?.title || `Page, part ${i + 1}`);
  const app: ShortApp = { shots: bodies.map((body, i) => ({ src: `data:image/jpeg;base64,${body.toString("base64")}`, ...jpegSize(body), screen: { x: 0, y: 0, w: 1, h: 1 }, elements: parts[i]?.elements ?? [] })) };
  // The home page stands for the brand; any other page for the tool or course it is about.
  const name = new URL(url).pathname === "/" ? brandName : clip(page.title, 28);
  return { key: `site:${url}`, name, facts: page.body, url, screens: describe(app, titles), app };
}

async function cached(key: string, load: () => Promise<ShortProduct>) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.product;
  const product = await load();
  cache.set(key, { at: Date.now(), product });
  // Each product holds several full-size pictures, so only a few stay in memory.
  while (cache.size > 4) cache.delete(cache.keys().next().value!);
  return product;
}

/** The keys of everything this brand's Shorts can show: its App Store apps, or else its website. */
export async function productKeys(brand: BrandProfile): Promise<string[]> {
  const refs = appStoreRefs([brand.appStoreUrl, brand.notes].filter(Boolean).join("\n"));
  const ids = new Set(refs.apps);
  for (const developer of refs.developers) for (const app of await lookup(`id=${developer}&entity=software&limit=200`)) ids.add(String(app.trackId));
  if (ids.size) return [...ids].map((id) => `app:${id}`);
  // Without an app: every page linked in the instructions, or else the brand's own website.
  const pages = [...(brand.notes ?? "").matchAll(/https:\/\/[^\s)<>"']+/g)].map((match) => publicHttpsUrl(match[0].replace(/[.,;]+$/, "")));
  const sites = [...new Set((pages.length ? pages : [publicHttpsUrl(brand.primaryUrl ?? "")]).filter((url): url is string => Boolean(url)))];
  return sites.slice(0, MAX_PAGES).map((url) => `site:${url}`);
}

export function loadProduct(key: string, brandName: string): Promise<ShortProduct> {
  return cached(key, async () => {
    if (key.startsWith("site:")) return siteProduct(key.slice(5), brandName);
    const [item] = await lookup(`id=${key.slice(4)}`);
    if (!item) throw new Error("That app is not on the App Store right now.");
    return storeProduct(item);
  });
}
