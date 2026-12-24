import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { autopilotMock, writeJsonFromMedia } from "@/lib/autopilot/ai";
import type { BrandProfile } from "@/lib/autopilot/brand-plan";
import { appStoreRefs, readScreens, SCREEN_PROMPT, type ReadScreen } from "@/lib/autopilot/shorts-screens";
import { publicHttpsUrl } from "@/lib/autopilot/tool-posts";
import type { ShortApp } from "@/lib/creative/shorts-spec";
import { getSetting, setSetting } from "@/lib/settings";

const run = promisify(execFile);

/** One thing a Short can promote, with real screens of it. */
export type ShortProduct = { key: string; name: string; facts: string; url: string; screens: string; app: ShortApp };

type StoreApp = { wrapperType?: string; trackId: number; trackName: string; trackViewUrl: string; description?: string; artworkUrl512?: string; screenshotUrls?: string[] };

const MAX_SHOTS = 5;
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

/** Ask Gemini where the app screen and its buttons are, once per set of pictures. */
async function findScreens(key: string, fingerprint: string, images: { body: Buffer; mimeType: string }[]): Promise<ReadScreen[]> {
  const setting = `shortsScreens:${key}`;
  const saved = await getSetting(setting);
  if (saved) {
    try {
      const value = JSON.parse(saved) as { fingerprint: string; screens: ReadScreen[] };
      if (value.fingerprint === fingerprint) return value.screens;
    } catch {
      // Damaged cache: look again.
    }
  }
  const screens = autopilotMock() ? [] : readScreens(await writeJsonFromMedia<unknown>(SCREEN_PROMPT(images.length), images), images.length);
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

/** A website opened at phone size, for brands without an app. */
async function siteProduct(url: string, name: string): Promise<ShortProduct> {
  const dir = await mkdtemp(path.join(tmpdir(), "sozal-site-"));
  try {
    const file = path.join(dir, "shot.png");
    await run(
      process.env.HYPERFRAMES_BROWSER_PATH || "/usr/bin/chromium",
      ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars", "--no-first-run", "--force-device-scale-factor=2", "--virtual-time-budget=8000", `--user-data-dir=${path.join(dir, "profile")}`, "--window-size=500,1080", `--screenshot=${file}`, url],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const body = await readFile(file);
    // A blank page compresses to a few KB; a real page never does.
    if (body.length < 15_000) throw new Error("The website picture came out blank.");
    const found = await findScreens(`site:${url}`, "phone-v1", [{ mimeType: "image/png", body }]);
    const shot = { src: `data:image/png;base64,${body.toString("base64")}`, width: body.readUInt32BE(16), height: body.readUInt32BE(20), screen: { x: 0, y: 0, w: 1, h: 1 }, elements: found[0]?.elements ?? [] };
    const app: ShortApp = { shots: [shot] };
    return { key: `site:${url}`, name, facts: "", url, screens: describe(app, [found[0]?.title ?? "the website"]), app };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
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
  const site = publicHttpsUrl(brand.primaryUrl ?? "") ?? publicHttpsUrl(/https:\/\/[^\s)]+/.exec(brand.notes ?? "")?.[0] ?? "");
  return site ? [`site:${site}`] : [];
}

export function loadProduct(key: string, brandName: string): Promise<ShortProduct> {
  return cached(key, async () => {
    if (key.startsWith("site:")) return siteProduct(key.slice(5), brandName);
    const [item] = await lookup(`id=${key.slice(4)}`);
    if (!item) throw new Error("That app is not on the App Store right now.");
    return storeProduct(item);
  });
}
