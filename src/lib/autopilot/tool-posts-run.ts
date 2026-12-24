import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { autopilotMock, writeJson } from "@/lib/autopilot/ai";
import { copyProblems, planSlots, publicHttpsUrl, readPage, childLinks, toolLinks, toolPrompt, type ToolCopy, type ToolPostSettings, type ToolSlot } from "@/lib/autopilot/tool-posts";

const run = promisify(execFile);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read a public page. Redirects must stay on the same site. */
export async function fetchPage(url: string) {
  const safe = publicHttpsUrl(url);
  if (!safe) throw new Error("The tools page must be a public https address.");
  const response = await fetch(safe, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Sozal (+https://sozal.pro)" } });
  if (!response.ok) throw new Error(`${safe} answered ${response.status}.`);
  if (response.url && new URL(response.url).host !== new URL(safe).host) throw new Error(`${safe} sends visitors to another site.`);
  return (await response.text()).slice(0, 3_000_000);
}

/** Decide which page each day's post is about. */
export async function planToolSlots(settings: ToolPostSettings, count: number): Promise<ToolSlot[]> {
  const tools = toolLinks(await fetchPage(settings.sourceUrl), settings.sourceUrl);
  if (tools.length === 0) throw new Error(`No tools were found on ${settings.sourceUrl}.`);
  const withGuides: { url: string; guides: string[] }[] = [];
  for (const url of tools) {
    const guides = tools.length < count ? await fetchPage(url).then((html) => childLinks(html, url), () => [] as string[]) : [];
    withGuides.push({ url, guides });
  }
  return planSlots(withGuides, count);
}

/** A 1280x800 PNG of the page as visitors see it. */
export async function screenshotPage(url: string) {
  const safe = publicHttpsUrl(url);
  if (!safe) throw new Error("Only public https pages can be pictured.");
  const dir = await mkdtemp(path.join(tmpdir(), "sozal-shot-"));
  const file = path.join(dir, "shot.png");
  try {
    await run(
      process.env.HYPERFRAMES_BROWSER_PATH || "/usr/bin/chromium",
      ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars", "--no-first-run", `--user-data-dir=${path.join(dir, "profile")}`, "--window-size=1280,800", `--screenshot=${file}`, safe],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const png = await readFile(file);
    // A blank page compresses to a few KB; a real page never does.
    if (png.length < 15_000) throw new Error("The screenshot came out blank.");
    return png;
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { killed?: boolean };
    if (err.code === "ENOENT") throw new Error("The server browser did not make a screenshot.");
    if (err.killed) throw new Error("The page took too long to open for a screenshot.");
    if (/blank/.test(err.message)) throw err;
    throw new Error("The screenshot could not be taken.");
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

const SAMPLE: ToolCopy = {
  problem: "This is sample text, because the server is in test mode.",
  what: "It shows where the post text goes.",
  benefits: ["Shows the first benefit", "Shows the second benefit", "Shows the third benefit"],
  question: "Does this look right?",
  short: "This is sample text, because the server is in test mode.",
};

/** Gemini writes the words; anything the page does not support is sent back once, then refused. */
async function writeCopy(name: string, topic: string | null, page: string): Promise<ToolCopy> {
  if (autopilotMock()) return SAMPLE;
  let problems: string[] = [];
  let waits = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let copy: ToolCopy;
    try {
      copy = await writeJson<ToolCopy>(toolPrompt({ name, topic, page, problems }), "GEMINI");
    } catch (error) {
      // Free keys have a per-minute limit: wait it out rather than failing the post.
      if (waits < 3 && error instanceof Error && /rate-limited/i.test(error.message)) {
        waits += 1;
        attempt -= 1;
        await wait(35_000);
        continue;
      }
      throw error;
    }
    problems = copyProblems(copy, `${name} ${topic ?? ""} ${page}`);
    if (problems.length === 0) return copy;
  }
  throw new Error(`Gemini's text was not usable: ${problems.slice(0, 3).join("; ")}.`);
}

export async function makeToolContent(slot: ToolSlot) {
  const toolPage = readPage(await fetchPage(slot.toolUrl));
  const page = slot.guide ? readPage(await fetchPage(slot.pageUrl)) : toolPage;
  const name = toolPage.heading;
  if (!name) throw new Error(`${slot.toolUrl} has no heading, so the tool's name is unknown.`);
  const topic = slot.guide ? page.heading || null : null;
  const text = slot.guide ? `${toolPage.text.slice(0, 3500)}\n\nGUIDE: ${page.text.slice(0, 3500)}` : page.text;
  const copy = await writeCopy(name, topic, text);
  const png = await screenshotPage(slot.pageUrl);
  return { name, topic, copy, png, signUp: /\b(log in|sign up)\b/i.test(toolPage.text) };
}
