/**
 * HyperFrames composition for a CreativeSpec (pure: string in, string out).
 *
 * The output is a plain HTML file in HyperFrames' format: a root with data-composition-id, timed `.clip`
 * children, and one paused GSAP timeline registered on window.__timelines. It references only local files
 * (gsap.min.js and fonts/*), never the network. Animation is deterministic: every position comes from the
 * spec's seed, and there is no Math.random or Date at render time.
 */
import { escapeHtml, sceneTimings, seeded, type CreativeSpec, type Section } from "@/lib/creative/spec";

export type CompositionOptions = {
  /** Relative path of the local GSAP build. */
  gsapSrc?: string;
  /** Relative folder holding Outfit-Bold.ttf and Outfit-Regular.ttf. */
  fontBase?: string;
};

const LOGO = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function words(text: string) {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `<span class="w"><span class="wi">${escapeHtml(word)}</span></span>`)
    .join(" ");
}

/** The longest word is highlighted on the hook, so the thumbnail has a clear focal point. */
function hookWords(text: string) {
  const parts = text.split(/\s+/).filter(Boolean);
  let focus = 0;
  parts.forEach((word, index) => {
    if (word.replace(/[^\p{L}\p{N}]/gu, "").length > parts[focus].replace(/[^\p{L}\p{N}]/gu, "").length) focus = index;
  });
  return parts.map((word, index) => `<span class="w"><span class="wi${index === focus ? " hl" : ""}">${escapeHtml(word)}</span></span>`).join(" ");
}

function hookSize(spec: CreativeSpec) {
  const length = spec.hook.length;
  const reel = spec.format === "REEL";
  if (length <= 24) return reel ? 156 : 124;
  if (length <= 40) return reel ? 128 : 104;
  return reel ? 108 : 88;
}

function headingSize(spec: CreativeSpec, text: string) {
  const reel = spec.format === "REEL";
  if (text.length <= 18) return reel ? 124 : 104;
  if (text.length <= 32) return reel ? 100 : 86;
  return reel ? 84 : 72;
}

function chip(spec: CreativeSpec) {
  const logo = spec.logoDataUri && LOGO.test(spec.logoDataUri) ? spec.logoDataUri : null;
  const mark = logo
    ? `<img class="logo" src="${logo}" alt="">`
    : `<span class="logo initial">${escapeHtml(spec.brand.slice(0, 1).toUpperCase())}</span>`;
  return `<div id="chip" class="chip clip" data-start="0" data-duration="${spec.durationSec}" data-track-index="2">${mark}<span class="brand">${escapeHtml(spec.brand)}</span></div>`;
}

function sectionHtml(spec: CreativeSpec, section: Section) {
  const len = Math.round((section.end - section.start) * 1000) / 1000;
  const attrs = `id="s${section.index}" class="scene ${section.kind} clip" data-start="${section.start}" data-duration="${len}" data-track-index="0"`;
  if (section.kind === "hook") {
    return `<section ${attrs}>
  <div class="deco"></div>
  <h1 class="hook" style="font-size:${hookSize(spec)}px">${hookWords(section.heading)}</h1>
  <div class="rule"></div>
  ${section.body ? `<p class="sub">${escapeHtml(section.body)}</p>` : ""}
</section>`;
  }
  if (section.kind === "cta") {
    return `<section ${attrs}>
  <div class="deco"></div>
  <h2 class="cta-text" style="font-size:${headingSize(spec, section.heading)}px">${words(section.heading)}</h2>
  <div class="button"><span>${escapeHtml(spec.cta)}</span><i>→</i></div>
  ${section.body ? `<p class="link">${escapeHtml(section.body)}</p>` : ""}
</section>`;
  }
  const total = spec.scenes.length;
  return `<section ${attrs}>
  <div class="count">${String(section.index).padStart(2, "0")}<small> / ${String(total).padStart(2, "0")}</small></div>
  <h2 style="font-size:${headingSize(spec, section.heading)}px">${words(section.heading)}</h2>
  ${section.body ? `<p class="body">${escapeHtml(section.body)}</p>` : ""}
</section>`;
}

/** Animation script: one paused timeline, seeded and absolute-timed so any frame can be sought. */
function script(spec: CreativeSpec, sections: Section[]) {
  const beat = 60 / spec.bpm;
  const beats: number[] = [];
  for (let t = 0; t < spec.durationSec - 0.05; t += beat) beats.push(Math.round(t * 1000) / 1000);
  const rand = seeded(spec.seed);
  const drift = Array.from({ length: 3 }, () => ({ x: Math.round((rand() - 0.5) * 520), y: Math.round((rand() - 0.5) * 520), s: Math.round((0.85 + rand() * 0.5) * 100) / 100 }));
  const data = { D: spec.durationSec, beats, drift, sections: sections.map((s) => ({ k: s.kind, i: s.index, s: s.start, e: s.end })) };
  return `const DATA = ${JSON.stringify(data)};
const tl = gsap.timeline({ paused: true });
// Background: slow seeded drift, and a progress bar across the whole film.
DATA.drift.forEach((d, n) => tl.to(".b" + (n + 1), { x: d.x, y: d.y, scale: d.s, duration: DATA.D, ease: "sine.inOut" }, 0));
tl.fromTo("#fill", { width: "0%" }, { width: "100%", duration: DATA.D, ease: "none" }, 0);
// One soft ring pulse on every beat of the music.
DATA.beats.forEach((t) => tl.fromTo("#pulse", { scale: 1, opacity: 0.55 }, { scale: 1.35, opacity: 0, duration: 0.42, ease: "power2.out" }, t));
DATA.sections.forEach((sec) => {
  const sel = "#s" + sec.i;
  const len = sec.e - sec.s;
  const out = Math.max(sec.s + 0.2, sec.e - 0.28);
  if (sec.k === "hook") {
    // The hook is fully composed at t=0 (this is the thumbnail). Motion only adds to it.
    tl.fromTo(sel + " .deco", { rotation: -8, scale: 1 }, { rotation: -4, scale: 1.06, duration: len, ease: "sine.inOut" }, sec.s);
    tl.fromTo(sel + " .hook", { scale: 1 }, { scale: 1.035, duration: len, ease: "sine.inOut" }, sec.s);
  } else if (sec.k === "cta") {
    tl.fromTo(sel + " .wi", { yPercent: 110 }, { yPercent: 0, duration: 0.5, stagger: 0.07, ease: "power3.out" }, sec.s);
    tl.fromTo(sel + " .button", { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.55, ease: "back.out(1.8)" }, sec.s + 0.35);
    tl.fromTo(sel + " .link", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, sec.s + 0.7);
    tl.to(sel + " .button", { scale: 1.06, duration: 0.3, yoyo: true, repeat: 3, ease: "sine.inOut" }, sec.s + 1.0);
  } else {
    tl.fromTo(sel + " .count", { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.4, ease: "power2.out" }, sec.s);
    tl.fromTo(sel + " .wi", { yPercent: 110 }, { yPercent: 0, duration: 0.5, stagger: 0.07, ease: "power3.out" }, sec.s + 0.05);
    tl.fromTo(sel + " .body", { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, sec.s + 0.4);
  }
  if (sec.k !== "cta") tl.to(sel, { opacity: 0, y: -26, duration: 0.26, ease: "power2.in" }, out);
});
window.__timelines = window.__timelines || {};
window.__timelines["main"] = tl;
tl.seek(0);`;
}

export function compositionHtml(spec: CreativeSpec, options: CompositionOptions = {}): string {
  const { width: W, height: H, colors } = spec;
  const gsapSrc = options.gsapSrc ?? "gsap.min.js";
  const fontBase = options.fontBase ?? "fonts";
  const reel = spec.format === "REEL";
  const pad = 76;
  const top = reel ? 230 : 150;
  const bottom = reel ? 380 : 170;
  const sections = sceneTimings(spec);
  const rand = seeded(spec.seed ^ 0x51ed);
  const blobs = [0, 1, 2].map((n) => {
    const size = Math.round((0.7 + rand() * 0.5) * Math.max(W, H) * 0.62);
    const left = Math.round(rand() * (W - size * 0.4) - size * 0.3);
    const topPos = Math.round(rand() * (H - size * 0.4) - size * 0.3);
    return `<div class="blob b${n + 1}" style="width:${size}px;height:${size}px;left:${left}px;top:${topPos}px;opacity:${n === 0 ? 0.9 : 0.55}"></div>`;
  });

  return `<!doctype html>
<html lang="en" data-resolution="${reel ? "portrait" : "square"}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=${W}, height=${H}">
<script src="${escapeHtml(gsapSrc)}"></script>
<style>
@font-face { font-family: "Outfit"; font-weight: 700; src: url("${escapeHtml(fontBase)}/Outfit-Bold.ttf") format("truetype"); }
@font-face { font-family: "Outfit"; font-weight: 400; src: url("${escapeHtml(fontBase)}/Outfit-Regular.ttf") format("truetype"); }
:root { --bg: ${colors.background}; --accent: ${colors.accent}; --text: ${colors.text}; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--bg); }
#root { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; font-family: "Outfit", "Inter", "Helvetica Neue", Arial, sans-serif; color: var(--text); background: linear-gradient(160deg, var(--bg) 0%, #000000 160%); }
.blob { position: absolute; border-radius: 50%; background: radial-gradient(circle at 50% 50%, var(--accent) 0%, rgba(0,0,0,0) 66%); mix-blend-mode: screen; }
.b2 { background: radial-gradient(circle at 50% 50%, #5b8cff 0%, rgba(0,0,0,0) 66%); }
.b3 { background: radial-gradient(circle at 50% 50%, #ff5fa2 0%, rgba(0,0,0,0) 66%); }
.grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,0.05) 2px, transparent 2px), linear-gradient(90deg, rgba(255,255,255,0.05) 2px, transparent 2px); background-size: 72px 72px; }
.vignette { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.55) 100%); }
#pulse { position: absolute; width: ${Math.round(Math.min(W, H) * 0.5)}px; height: ${Math.round(Math.min(W, H) * 0.5)}px; border-radius: 50%; border: 6px solid var(--accent); right: ${Math.round(W * 0.06)}px; bottom: ${bottom + 40}px; opacity: 0; }
.chip { position: absolute; left: ${pad}px; top: ${reel ? 120 : 64}px; display: flex; align-items: center; gap: 18px; padding: 12px 28px 12px 12px; border-radius: 999px; background: rgba(255,255,255,0.12); font-weight: 700; font-size: 38px; }
.logo { width: 72px; height: 72px; border-radius: 999px; object-fit: cover; }
.logo.initial { display: grid; place-items: center; background: var(--accent); color: var(--bg); font-size: 40px; font-weight: 700; }
.scene { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; padding: ${top}px ${pad}px ${bottom}px; display: flex; flex-direction: column; justify-content: center; gap: 36px; }
.w { display: inline-block; overflow: hidden; vertical-align: top; padding: 0.06em 0; }
.wi { display: inline-block; }
h1, h2 { font-weight: 700; line-height: 1.04; letter-spacing: -0.02em; text-wrap: balance; }
.hook .hl { color: var(--bg); background: var(--accent); padding: 0 0.16em; border-radius: 0.16em; }
.rule { width: 220px; height: 14px; border-radius: 999px; background: var(--accent); }
.sub, .body { font-size: ${reel ? 54 : 44}px; font-weight: 400; line-height: 1.25; opacity: 0.92; }
.count { font-size: 48px; font-weight: 700; color: var(--accent); }
.count small { font-size: 34px; color: var(--text); opacity: 0.6; }
.deco { position: absolute; right: -140px; top: ${reel ? 420 : 160}px; width: ${Math.round(W * 0.62)}px; height: ${Math.round(W * 0.62)}px; border-radius: 15%; border: 10px solid var(--accent); opacity: 0.22; transform: rotate(-8deg); }
.button { align-self: flex-start; display: inline-flex; align-items: center; gap: 22px; padding: 30px 52px; border-radius: 999px; background: var(--accent); color: var(--bg); font-size: ${reel ? 62 : 52}px; font-weight: 700; }
.button i { font-style: normal; }
.link { font-size: ${reel ? 46 : 40}px; font-weight: 700; opacity: 0.9; word-break: break-all; }
.bar { position: absolute; left: ${pad}px; right: ${pad}px; bottom: ${reel ? 300 : 90}px; height: 14px; border-radius: 999px; background: rgba(255,255,255,0.18); overflow: hidden; }
#fill { display: block; height: 100%; width: 0%; background: var(--accent); border-radius: 999px; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${spec.durationSec}" data-width="${W}" data-height="${H}">
${blobs.join("\n")}
<div class="grid"></div>
<div class="vignette"></div>
<div id="pulse"></div>
${chip(spec)}
${sections.map((section) => sectionHtml(spec, section)).join("\n")}
<div class="bar"><i id="fill"></i></div>
</div>
<script>
${script(spec, sections)}
</script>
</body>
</html>
`;
}
