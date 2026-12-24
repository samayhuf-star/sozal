/**
 * HyperFrames composition for a ShortSpec (string in, string out): full-bleed colour blocks, type that slams
 * in on the beat, one animated graphic per scene, and a hard cut every seven beats. Deterministic: positions
 * come from the seed and every tween sits at an absolute time, so any frame can be sought.
 */
import { escapeHtml, seeded } from "@/lib/creative/spec";
import { inkOn, shortTimeline, stackRows, type AppShot, type ShortScene, type ShortSpec } from "@/lib/creative/shorts-spec";

const LOGO = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const W = 1080;
const H = 1920;
const PAD = 72;

/** Advance widths of Outfit Bold for ASCII 32 to 126, in hundredths of the font size. */
const WIDTHS = [19, 29, 46, 66, 60, 68, 69, 25, 31, 31, 49, 56, 28, 46, 30, 38, 67, 38, 56, 56, 61, 56, 57, 53, 56, 57, 29, 28, 56, 56, 56, 50, 76, 73, 64, 69, 75, 62, 59, 78, 73, 29, 53, 70, 56, 86, 74, 81, 63, 82, 65, 58, 64, 70, 71, 100, 72, 69, 61, 35, 38, 35, 47, 50, 32, 60, 60, 50, 60, 55, 44, 58, 57, 26, 27, 55, 26, 87, 57, 58, 60, 60, 44, 46, 40, 54, 54, 78, 54, 53, 48, 34, 30, 34, 56];

/** How wide a line is at font size 1. Letters outside ASCII are counted as wide ones. */
export function textWidth(text: string) {
  let total = 0;
  for (const ch of text) total += WIDTHS[ch.charCodeAt(0) - 32] ?? 90;
  return total / 100;
}

/** Rows of type, each sized to fill the width. */
function rows(text: string, maxRows: number, maxSize: number, highlight = false) {
  const lines = stackRows(text, maxRows);
  const longest = lines.reduce((best, line, i) => (line.length > lines[best].length ? i : best), 0);
  return lines
    .map((line, i) => {
      const size = Math.min(maxSize, Math.floor((W - PAD * 2 - (highlight && i === longest ? 60 : 0)) / textWidth(line.toUpperCase())));
      return `<div class="row"><span class="ri${highlight && i === longest ? " hl" : ""}" style="font-size:${size}px">${escapeHtml(line)}</span></div>`;
    })
    .join("");
}

function logo(spec: ShortSpec, cls: string) {
  return spec.logoDataUri && LOGO.test(spec.logoDataUri)
    ? `<img class="${cls}" src="${spec.logoDataUri}" alt="">`
    : `<span class="${cls} mono">${escapeHtml(spec.brand.slice(0, 1).toUpperCase())}</span>`;
}

const fit = (text: string, width: number, max: number) => Math.min(max, Math.floor(width / Math.max(1.2, textWidth(text))));

/** The phone: 640px of screen inside an 18px bezel. */
const PHONE = 640;
const BEZEL = 18;
const DEVICE_LEFT = (W - PHONE - BEZEL * 2) / 2;
const DEVICE_TOP = 640;

function screenSize(shot: AppShot) {
  const ratio = (shot.screen.h * shot.height) / (shot.screen.w * shot.width);
  return { w: PHONE, h: Math.round(PHONE * Math.min(2.2, Math.max(1.5, ratio))) };
}

/** Place the screenshot so that only its real app screen shows. */
function screenImage(shot: AppShot, cls: string) {
  const width = PHONE / shot.screen.w;
  const height = (width * shot.height) / shot.width;
  return `<img class="${cls}" src="${escapeHtml(shot.src)}" alt="" style="width:${width.toFixed(1)}px;height:${height.toFixed(1)}px;left:${(-shot.screen.x * width).toFixed(1)}px;top:${(-shot.screen.y * height).toFixed(1)}px">`;
}

/** Where a part of the screenshot sits on the phone, in device pixels. */
function onPhone(shot: AppShot, box: { x: number; y: number; w: number; h: number }) {
  const width = PHONE / shot.screen.w;
  const height = (width * shot.height) / shot.width;
  return { x: BEZEL + (box.x - shot.screen.x) * width, y: BEZEL + (box.y - shot.screen.y) * height, w: box.w * width, h: box.h * height, imageW: width, imageH: height };
}

function device(shot: AppShot, inside = "", over = "", cls = "") {
  const size = screenSize(shot);
  return `<div class="device ${cls}" style="width:${size.w + BEZEL * 2}px;height:${size.h + BEZEL * 2}px"><div class="screen">${screenImage(shot, "shot")}${inside}<i class="glare"></i></div>${over}</div>`;
}

function appVisual(spec: ShortSpec, scene: ShortScene) {
  const move = scene.app!;
  const shots = spec.app!.shots;
  const shot = shots[move.shot];
  const note = scene.items[0] ? `<div class="note" style="font-size:${fit(scene.items[0], 760, 76)}px">${escapeHtml(scene.items[0])}</div>` : "";
  if (move.effect === "fan") {
    const others = shots.filter((_, i) => i !== move.shot);
    return `${device(others[0], "", "", "side sideL")}${device(others[1], "", "", "side sideR")}${device(shot, "", "", "main")}${note}`;
  }
  if (move.effect === "scan" || !move.element) return `${device(shot, `<i class="beam"></i>`, "", "main")}${note}`;
  const at = onPhone(shot, move.element);
  const box = `left:${at.x.toFixed(1)}px;top:${at.y.toFixed(1)}px;width:${at.w.toFixed(1)}px;height:${at.h.toFixed(1)}px`;
  if (move.effect === "lift") {
    const crop = `background-image:url(&quot;${escapeHtml(shot.src)}&quot;);background-size:${at.imageW.toFixed(1)}px ${at.imageH.toFixed(1)}px;background-position:${(-move.element.x * at.imageW).toFixed(1)}px ${(-move.element.y * at.imageH).toFixed(1)}px`;
    return `${device(shot, `<i class="dim"></i>`, `<div class="liftcard" style="${box};${crop}"></div>`, "main")}${note}`;
  }
  const next = shots[move.to];
  const second = move.to === move.shot ? "" : `<div class="next">${screenImage(next, "shot")}</div>`;
  return `${device(shot, second, `<div class="target" style="${box}"></div><i class="touch" style="left:${(at.x + at.w / 2).toFixed(1)}px;top:${(at.y + at.h / 2).toFixed(1)}px"></i>`, "main")}${note}`;
}

/** Numbers the animation needs to aim the camera at the chosen part of the screen. */
function appData(spec: ShortSpec, scene: ShortScene) {
  const move = scene.app;
  if (!move || !spec.app) return null;
  const shot = spec.app.shots[move.shot];
  const at = move.element ? onPhone(shot, move.element) : null;
  return { fx: move.effect, swap: move.to !== move.shot, box: at ? { cx: Math.round(at.x + at.w / 2), cy: Math.round(at.y + at.h / 2), w: Math.round(at.w), h: Math.round(at.h) } : null };
}

function visual(scene: ShortScene) {
  const [a = "", b = ""] = scene.items;
  switch (scene.visual) {
    case "counter": {
      const size = fit(a, 900, 420);
      const chars = Array.from(a)
        .map((ch) => (/\d/.test(ch) ? `<span class="digit"><span class="reel">${Array.from({ length: 10 + Number(ch) + 1 }, (_, n) => `<i>${n % 10}</i>`).join("")}</span></span>` : `<span class="sym">${escapeHtml(ch)}</span>`))
        .join("");
      return `<div class="counter" style="font-size:${size}px">${chars}</div>${b ? `<div class="label">${escapeHtml(b)}</div>` : ""}`;
    }
    case "versus":
      return `<div class="card bad"><b>✕</b><span style="font-size:${fit(a, 680, 84)}px">${escapeHtml(a)}</span><i class="strike"></i></div><div class="card good"><b>✓</b><span style="font-size:${fit(b, 680, 84)}px">${escapeHtml(b)}</span></div>`;
    case "swipe":
      return `<div class="deck">${[...scene.items].reverse().map((item) => `<div class="tile"><div class="art"></div><span style="font-size:${fit(item, 480, 72)}px">${escapeHtml(item)}</span></div>`).join("")}</div>`;
    case "meter":
      return `<div class="mlabels"><span class="from">${escapeHtml(a)}</span><span class="to">${escapeHtml(b)}</span></div><div class="meter"><i></i></div>`;
    case "chat":
      return scene.items.map((item, i) => `<div class="bubble ${i % 2 ? "me" : "you"}" style="font-size:${fit(item, 780, 72)}px">${escapeHtml(item)}</div>`).join("");
    default:
      return scene.items.map((item) => `<div class="card item"><b>✓</b><span style="font-size:${fit(item, 680, 80)}px">${escapeHtml(item)}</span></div>`).join("");
  }
}

export function shortCompositionHtml(spec: ShortSpec, options: { gsapSrc?: string; fontBase?: string } = {}) {
  const { sections, durationSec, beat, beats } = shortTimeline(spec);
  const fontBase = escapeHtml(options.fontBase ?? "fonts");
  const { accent, background } = spec.colors;
  // Light scenes carry most of the film; accents and one dark scene keep the cuts loud.
  const palette = [accent, "#FFF8EC", spec.accent2, "#FFFFFF", background, "#FFF8EC", accent];
  const rand = seeded(spec.seed ^ 0x77a1);
  const total = Math.round(durationSec * 1000) / 1000;

  const html = sections.map((section, n) => {
    const bg = n === sections.length - 1 ? accent : palette[n % palette.length];
    const ink = inkOn(bg);
    const pop = bg === accent ? (ink === "#FFFFFF" ? "#FFE14D" : spec.accent2) : accent;
    const start = Math.round(section.start * 1000) / 1000;
    // Each scene stays up a little past its cut so the next one can wipe over it.
    const len = Math.round((Math.min(total, section.end + (n === sections.length - 1 ? 0 : 0.2)) - start) * 1000) / 1000;
    const attrs = `id="s${n}" class="scene ${section.kind} clip" style="--bg:${bg};--ink:${ink};--pop:${pop};--popink:${inkOn(pop)};z-index:${n + 1}" data-start="${start}" data-duration="${len}" data-track-index="${n % 2}"`;
    const shapes = Array.from({ length: 5 }, (_, i) => {
      const size = 60 + Math.round(rand() * 150);
      return `<i class="shape k${(i + n) % 3}" style="width:${size}px;height:${size}px;left:${Math.round(rand() * (W - size))}px;top:${Math.round(H * 0.56 + rand() * (H * 0.44 - size))}px"></i>`;
    }).join("");
    const back = `<div class="rays"></div><div class="shapes">${shapes}</div>`;
    if (section.kind === "hook") return `<section ${attrs}>${back}${spec.app ? `<div class="stack withapp">${rows(spec.hook, 4, 230, true)}</div><div class="peek">${device(spec.app.shots[0], "", "", "main")}</div>` : `<div class="stack">${rows(spec.hook, 4, 330, true)}</div>`}<div class="ring"></div></section>`;
    if (section.kind === "cta") {
      const phones = spec.app ? `<div class="corner cornerL">${device(spec.app.shots[1] ?? spec.app.shots[0])}</div><div class="corner cornerR">${device(spec.app.shots[2] ?? spec.app.shots[0])}</div>` : "";
      return `<section ${attrs}>${back}${phones}<div class="stack center${spec.app ? " raised" : ""}">${logo(spec, "biglogo")}<div class="bname" style="font-size:${fit(spec.brand, 900, 120)}px">${escapeHtml(spec.brand)}</div><div class="button" style="font-size:${fit(spec.cta, 760, 104)}px">${escapeHtml(spec.cta)}</div>${spec.linkText ? `<div class="link" style="font-size:${fit(spec.linkText, 920, 58)}px">${escapeHtml(spec.linkText)}</div>` : ""}</div><div class="ring"></div></section>`;
    }
    const scene = spec.scenes[section.index - 1];
    if (scene.app && spec.app) return `<section ${attrs}>${back}<div class="stage">${appVisual(spec, scene)}</div><div class="top"><div class="head">${rows(scene.heading, 2, 200)}</div></div></section>`;
    return `<section ${attrs}>${back}<div class="ghost">${escapeHtml(`${scene.heading} `.repeat(3))}</div><div class="stack"><div class="head">${rows(scene.heading, 3, 210)}</div><div class="visual v-${scene.visual}">${visual(scene)}</div></div></section>`;
  });

  const data = {
    D: total,
    beat,
    beats,
    s: sections.map((section, n) => ({ k: section.kind, n, s: section.start, e: section.end, v: section.kind === "scene" ? spec.scenes[section.index - 1].visual : "", a: section.kind === "scene" ? appData(spec, spec.scenes[section.index - 1]) : null, w: Math.floor(rand() * 4) })),
  };

  return `<!doctype html>
<html lang="en" data-resolution="portrait">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=${W}, height=${H}">
<script src="${escapeHtml(options.gsapSrc ?? "gsap.min.js")}"></script>
<style>
@font-face { font-family: "Outfit"; font-weight: 700; src: url("${fontBase}/Outfit-Bold.ttf") format("truetype"); }
@font-face { font-family: "Outfit"; font-weight: 400; src: url("${fontBase}/Outfit-Regular.ttf") format("truetype"); }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${accent}; }
#root { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; font-family: "Outfit", Arial, sans-serif; font-weight: 700; }
.scene { position: absolute; inset: 0; overflow: hidden; background: var(--bg); color: var(--ink); }
.rays { position: absolute; left: -700px; top: -280px; width: 2480px; height: 2480px; border-radius: 50%; opacity: 0.07; background: repeating-conic-gradient(var(--ink) 0deg 9deg, transparent 9deg 18deg); }
.shape { position: absolute; opacity: 0.9; }
.k0 { border-radius: 50%; background: var(--pop); }
.k1 { border: 16px solid var(--pop); border-radius: 24%; }
.k2 { background: var(--ink); opacity: 0.12; clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.ghost { position: absolute; left: 0; bottom: 120px; white-space: nowrap; font-size: 300px; line-height: 1; color: transparent; -webkit-text-stroke: 4px var(--ink); opacity: 0.1; }
.stack { position: absolute; left: ${PAD}px; right: ${PAD}px; top: 210px; bottom: 400px; display: flex; flex-direction: column; justify-content: center; }
.center { align-items: center; text-align: center; gap: 44px; }
.head { margin-bottom: 70px; }
.row { overflow: hidden; line-height: 0.98; padding: 0.02em 0 0.05em; }
.ri { display: inline-block; letter-spacing: -0.035em; text-transform: uppercase; white-space: nowrap; transform-origin: 0 60%; }
.hl { background: var(--pop); color: var(--popink); padding: 0 26px 0.04em; border-radius: 26px; }
.visual { position: relative; display: flex; flex-direction: column; gap: 28px; min-height: 620px; justify-content: center; }
.card { position: relative; display: flex; align-items: center; gap: 30px; padding: 38px 40px; border-radius: 38px; background: #fff; color: #0B0B14; box-shadow: 0 18px 0 rgba(0,0,0,0.16); }
.card b { flex: none; display: grid; place-items: center; width: 92px; height: 92px; border-radius: 28px; background: var(--pop); color: var(--popink); font-size: 58px; }
.card span { line-height: 1.02; letter-spacing: -0.02em; }
.bad b { background: #E5264B; color: #fff; }
.good b { background: #12A150; color: #fff; }
.good { padding-top: 60px; padding-bottom: 60px; }
.strike { position: absolute; left: 150px; right: 40px; top: 50%; height: 14px; border-radius: 9px; background: #E5264B; transform-origin: 0 50%; }
.counter { display: flex; justify-content: center; line-height: 1; letter-spacing: -0.04em; }
.digit { display: inline-block; height: 1em; overflow: hidden; }
.reel { display: block; }
.reel i { display: block; height: 1em; font-style: normal; }
.label { align-self: center; padding: 18px 44px 24px; border-radius: 999px; background: var(--pop); color: var(--popink); font-size: 66px; text-align: center; }
.deck { position: relative; height: 700px; }
.tile { position: absolute; left: 178px; top: 0; width: 580px; height: 680px; padding: 32px; border-radius: 56px; background: #fff; color: #0B0B14; box-shadow: 0 18px 0 rgba(0,0,0,0.16); display: flex; flex-direction: column; justify-content: space-between; text-align: center; }
.art { height: 440px; border-radius: 34px; background: radial-gradient(circle at 74% 26%, #FFE14D 0 60px, transparent 62px), linear-gradient(160deg, transparent 55%, ${spec.accent2} 55.4%), linear-gradient(200deg, transparent 62%, #12A150 62.4%), linear-gradient(#BDE6FF, #EAF7FF); }
.mlabels { position: relative; height: 130px; font-size: 84px; }
.mlabels span { position: absolute; left: 0; top: 0; white-space: nowrap; }
.meter { height: 170px; padding: 20px; border-radius: 60px; background: #fff; box-shadow: 0 18px 0 rgba(0,0,0,0.16); }
.meter i { display: block; height: 100%; width: 100%; border-radius: 44px; background: #E5264B; }
.bubble { max-width: 860px; padding: 40px 50px 46px; border-radius: 54px; line-height: 1.05; box-shadow: 0 14px 0 rgba(0,0,0,0.14); }
.you { align-self: flex-start; background: #fff; color: #0B0B14; border-bottom-left-radius: 10px; }
.me { align-self: flex-end; background: var(--pop); color: var(--popink); border-bottom-right-radius: 10px; }
.ring { position: absolute; left: 140px; top: 520px; width: 800px; height: 800px; border-radius: 50%; border: 40px solid var(--pop); opacity: 0; }
.biglogo { width: 300px; height: 300px; border-radius: 80px; object-fit: cover; box-shadow: 0 22px 0 rgba(0,0,0,0.18); }
.mono { display: grid; place-items: center; background: var(--ink); color: var(--bg); font-size: 180px; }
.bname { letter-spacing: -0.03em; line-height: 1; }
.button { padding: 44px 70px 52px; border-radius: 999px; background: var(--ink); color: var(--bg); white-space: nowrap; }
.link { white-space: nowrap; }
.stage, .peek, .corner { position: absolute; inset: 0; perspective: 2200px; }
.top { position: absolute; left: 0; right: 0; top: 0; height: ${DEVICE_TOP - 50}px; padding: 190px ${PAD}px 0; background: var(--bg); display: flex; align-items: center; }
.top .head { margin: 0; width: 100%; }
.withapp { bottom: 860px; }
.device { position: absolute; left: ${DEVICE_LEFT}px; top: ${DEVICE_TOP}px; padding: ${BEZEL}px; border-radius: 96px; background: #0B0B14; box-shadow: 0 0 0 4px #3A3A48, 0 60px 90px rgba(0,0,0,0.38); transform-origin: 0 0; }
.screen { position: relative; width: 100%; height: 100%; overflow: hidden; border-radius: 78px; background: #0B0B14; }
.shot { position: absolute; max-width: none; }
.glare { position: absolute; left: -60%; top: -20%; width: 45%; height: 150%; transform: rotate(18deg); background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.34), rgba(255,255,255,0)); }
.next { position: absolute; inset: 0; overflow: hidden; background: #0B0B14; }
.beam { position: absolute; left: 0; right: 0; top: 0; height: 280px; border-bottom: 14px solid #fff; background: linear-gradient(transparent, var(--pop)); opacity: 0.8; box-shadow: 0 0 80px 20px var(--pop); }
.dim { position: absolute; inset: 0; background: #05050C; opacity: 0; }
.liftcard { position: absolute; border-radius: 28px; background-repeat: no-repeat; box-shadow: 0 0 0 5px var(--pop), 0 30px 60px rgba(0,0,0,0.55); }
.target { position: absolute; border-radius: 30px; box-shadow: 0 0 0 9px var(--pop), 0 0 50px var(--pop); opacity: 0; }
.touch { position: absolute; width: 150px; height: 150px; margin: -75px; border-radius: 50%; background: rgba(255,255,255,0.55); border: 8px solid #fff; box-shadow: 0 10px 40px rgba(0,0,0,0.5); opacity: 0; }
.note { position: absolute; left: 50%; bottom: 400px; padding: 26px 50px 32px; border-radius: 999px; background: var(--pop); color: var(--popink); white-space: nowrap; box-shadow: 0 16px 0 rgba(0,0,0,0.2); }
.peek .device { top: 1130px; }
.corner .device { top: 1330px; }
.raised { top: 170px; bottom: 620px; gap: 34px; }
#chip { position: absolute; z-index: 40; left: ${PAD}px; top: 96px; display: flex; align-items: center; gap: 16px; padding: 10px 28px 10px 10px; border-radius: 999px; background: #0B0B14; color: #fff; font-size: 34px; }
.chiplogo { width: 60px; height: 60px; border-radius: 50%; object-fit: cover; }
.chiplogo.mono { background: ${accent}; color: ${inkOn(accent)}; font-size: 32px; }
#bar { position: absolute; z-index: 41; left: 0; top: 0; width: 100%; height: 16px; background: #0B0B14; transform-origin: 0 0; }
#flash { position: absolute; z-index: 42; inset: 0; background: #fff; opacity: 0; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
${html.join("\n")}
<div id="chip" class="clip" data-start="0" data-duration="${total}" data-track-index="2">${logo(spec, "chiplogo")}<span>${escapeHtml(spec.brand)}</span></div>
<div id="bar" class="clip" data-start="0" data-duration="${total}" data-track-index="3"></div>
<div id="flash" class="clip" data-start="0" data-duration="${total}" data-track-index="4"></div>
</div>
<script>
const DATA = ${JSON.stringify(data)};
const B = DATA.beat;
const tl = gsap.timeline({ paused: true });
const q = (sel) => gsap.utils.toArray(sel);
const put = (el, from, to, at) => tl.fromTo(el, from, { ...to, immediateRender: false }, at);
const hide = (el, from) => gsap.set(el, from);
tl.fromTo("#bar", { scaleX: 0 }, { scaleX: 1, duration: DATA.D, ease: "none" }, 0);
const WIPES = [
  ["inset(100% 0% 0% 0%)", "inset(0% 0% 0% 0%)"],
  ["inset(0% 0% 0% 100%)", "inset(0% 0% 0% 0%)"],
  ["circle(0% at 50% 50%)", "circle(120% at 50% 50%)"],
  ["polygon(0% 0%, 0% 0%, -40% 100%, -40% 100%)", "polygon(0% 0%, 140% 0%, 100% 100%, -40% 100%)"],
];
// Slam: far too big, then snapped to size. in() keeps the element hidden until its moment.
const slam = (el, at, from) => { hide(el, { opacity: 0 }); put(el, { opacity: 0, ...from }, { opacity: 1, scale: 1, x: 0, y: 0, rotation: 0, duration: B * 0.55, ease: "back.out(1.7)" }, at); };
const shake = (el, at, d) => [d, -d * 0.8, d * 0.5, -d * 0.3, 0].forEach((x, i) => tl.to(el, { x, y: x * 0.6, duration: 0.034, ease: "none" }, at + i * 0.034));
DATA.s.forEach((sec) => {
  const S = "#s" + sec.n;
  const at = sec.s;
  const len = sec.e - sec.s;
  put(S + " .rays", { rotation: 0 }, { rotation: 38, duration: len + 0.2, ease: "none" }, at);
  q(S + " .shape").forEach((el, i) => put(el, { y: 0, rotation: 0 }, { y: (i % 2 ? -1 : 1) * 170, rotation: (i % 2 ? -1 : 1) * 130, duration: len + 0.2, ease: "none" }, at));
  if (sec.n > 0) {
    const [from, to] = WIPES[sec.w];
    hide(S, { clipPath: from });
    put(S, { clipPath: from }, { clipPath: to, duration: 0.2, ease: "power3.inOut" }, at);
    if (q("#s" + (sec.n - 1) + " .stack").length) put("#s" + (sec.n - 1) + " .stack", { scale: 1 }, { scale: 1.35, duration: 0.2, ease: "power2.in" }, at);
  }
  if (sec.k === "hook") {
    if (q(S + " .peek").length) {
      tl.fromTo(S + " .device", { rotation: -7, rotationY: -16, y: 60 }, { rotation: -3, rotationY: 10, y: -50, duration: len + 0.2, ease: "sine.inOut" }, 0);
      put(S + " .glare", { xPercent: 0 }, { xPercent: 520, duration: B * 1.6, ease: "power1.inOut" }, B * 0.6);
    }
    // Frame 0 is already the whole hook (it is also the cover): it only punches harder from there.
    tl.fromTo(S + " .stack", { scale: 1.07 }, { scale: 1, duration: B * 0.8, ease: "expo.out" }, 0);
    shake(S + " .stack", B * 0.8, 26);
    q(S + " .ri").forEach((el, i) => put(el, { scale: 1 }, { scale: 1.05, duration: B * 0.25, yoyo: true, repeat: 1, ease: "power2.out" }, B * (1 + i * 0.5)));
    put(S, { filter: "invert(0)" }, { filter: "invert(1)", duration: 0.001 }, B * 2);
    put(S, { filter: "invert(1)" }, { filter: "invert(0)", duration: 0.001 }, B * 2.5);
    put(S + " .ring", { scale: 0.2, opacity: 1 }, { scale: 2.6, opacity: 0, duration: B * 1.4, ease: "power2.out" }, B * 3);
    shake(S + " .stack", B * 3, 34);
    put(S + " .hl", { rotation: 0 }, { rotation: -4, duration: B * 0.5, ease: "back.out(3)" }, B * 3);
    return;
  }
  put("#flash", { opacity: 0.75 }, { opacity: 0, duration: 0.16, ease: "power1.out" }, at + 0.12);
  if (sec.k === "cta") {
    if (q(S + " .corner").length) {
      [[" .cornerL .device", -430, -14], [" .cornerR .device", 430, 14]].forEach(([el, x, r]) => { hide(S + el, { y: 900 }); put(S + el, { x, rotation: r * 2, y: 900 }, { x, rotation: r, y: 0, duration: B * 1.1, ease: "back.out(1.4)" }, at + B * 0.4); });
    }
    slam(S + " .biglogo", at + B * 0.5, { scale: 3, rotation: -30 });
    slam(S + " .bname", at + B * 1.25, { y: 160 });
    slam(S + " .button", at + B * 2, { scale: 0.2 });
    if (q(S + " .link").length) slam(S + " .link", at + B * 2.75, { y: 90 });
    put(S + " .ring", { scale: 0.2, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: B * 1.6, ease: "power2.out" }, at + B * 0.7);
    for (let b = 4; b < 8; b += 1) put(S + " .button", { scale: 1.1 }, { scale: 1, duration: B * 0.7, ease: "power2.out" }, at + B * b);
    return;
  }
  if (q(S + " .ghost").length) put(S + " .ghost", { x: 80 }, { x: -900, duration: len + 0.2, ease: "none" }, at);
  q(S + " .head .ri").forEach((el, i) => { hide(el, { yPercent: 120 }); put(el, { yPercent: 120, rotation: 9 }, { yPercent: 0, rotation: 0, duration: B * 0.6, ease: "expo.out" }, at + B * (0.25 + i * 0.3)); });
  const v = at + B * 1.25;
  if (sec.a) {
    const phone = S + " .main";
    const L = ${DEVICE_LEFT};
    const T = ${DEVICE_TOP};
    // The phone swings in from below, then the chosen effect plays on its real screen.
    hide(phone, { y: 1500 });
    put(phone, { y: 1500, rotationY: -55, rotationX: 24, rotation: 8 }, { y: 0, rotationY: -14, rotationX: 4, rotation: 0, duration: B * 1.1, ease: "back.out(1.15)" }, at + B * 0.2);
    put(phone + " .glare", { xPercent: 0 }, { xPercent: 520, duration: B * 1.5, ease: "power1.inOut" }, at + B * 0.9);
    const box = sec.a.box;
    if (sec.a.fx === "fan") {
      tl.to(phone, { rotationY: 0, rotationX: 0, duration: B * 0.8, ease: "power2.out" }, at + B * 1.6);
      [[" .sideL", -1], [" .sideR", 1]].forEach(([el, d]) => { hide(S + el, { opacity: 0 }); put(S + el, { opacity: 1, x: 110, y: 160, scale: 0.7, rotation: 0 }, { x: 110 + d * 330, y: 190, scale: 0.8, rotation: d * 11, duration: B * 0.9, ease: "back.out(1.6)" }, at + B * 1.7); tl.to(S + el, { rotation: d * 15, duration: B * 4, ease: "sine.inOut" }, at + B * 2.8); });
      tl.to(phone, { y: -24, duration: B * 4, ease: "sine.inOut" }, at + B * 2.6);
    } else if (sec.a.fx === "scan" || !box) {
      hide(phone + " .beam", { y: -300 });
      put(phone + " .beam", { y: -300 }, { y: 1240, duration: B * 2.2, ease: "none" }, at + B * 1.3);
      put(phone + " .beam", { y: 1240, scaleY: -1 }, { y: -300, duration: B * 2.2, ease: "none" }, at + B * 3.6);
      tl.to(phone, { rotationY: 14, scale: 1.08, x: -28, duration: B * 5, ease: "sine.inOut" }, at + B * 1.5);
    } else if (sec.a.fx === "lift") {
      const card = S + " .liftcard";
      const z = Math.min(920 / box.w, 460 / box.h, 2.6);
      hide(card, { opacity: 0 });
      tl.to(phone, { rotationY: 0, rotationX: 0, duration: B * 0.6, ease: "power2.out" }, at + B * 1.5);
      put(S + " .dim", { opacity: 0 }, { opacity: 0.72, duration: B * 0.6 }, at + B * 2);
      put(card, { opacity: 1, x: 0, y: 0, scale: 1, rotation: 0 }, { x: 540 - L - box.cx, y: 1130 - T - box.cy, scale: z, rotation: -3, duration: B * 0.9, ease: "back.out(1.7)" }, at + B * 2);
      shake(S + " .stage", at + B * 3, 16);
      tl.to(card, { rotation: 2, scale: z * 1.05, duration: B * 3.6, ease: "sine.inOut" }, at + B * 3.2);
    } else {
      const z = Math.min(1.9, Math.max(1.25, 860 / box.w));
      // Push in on the button, tap it, and let the next screen burst out of the tap.
      tl.to(phone, { rotationY: 0, rotationX: 0, scale: z, x: 540 - L - box.cx * z, y: 1180 - T - box.cy * z, duration: B * 0.9, ease: "power3.inOut" }, at + B * 1.5);
      put(S + " .target", { opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, duration: B * 0.4, ease: "back.out(2)" }, at + B * 2.3);
      put(S + " .touch", { opacity: 0, scale: 2.2 }, { opacity: 1, scale: 0.75, duration: B * 0.5, ease: "power3.in" }, at + B * 2.5);
      tl.to(S + " .touch", { opacity: 0, scale: 2.6, duration: B * 0.5, ease: "power2.out" }, at + B * 3);
      tl.to(S + " .target", { opacity: 0, duration: B * 0.2 }, at + B * 3.1);
      if (sec.a.swap) {
        const spot = "at " + (box.cx - ${BEZEL}) + "px " + (box.cy - ${BEZEL}) + "px";
        hide(S + " .next", { clipPath: "circle(0px " + spot + ")" });
        put(S + " .next", { clipPath: "circle(0px " + spot + ")" }, { clipPath: "circle(1700px " + spot + ")", duration: B * 0.8, ease: "power2.in" }, at + B * 3);
      }
      tl.to(phone, { scale: 1, x: 0, y: 0, rotationY: 12, duration: B * 0.9, ease: "back.out(1.2)" }, at + B * 3.8);
      tl.to(phone, { rotationY: -6, duration: B * 2.2, ease: "sine.inOut" }, at + B * 4.8);
    }
    if (q(S + " .note").length) { gsap.set(S + " .note", { xPercent: -50 }); hide(S + " .note", { opacity: 0 }); put(S + " .note", { opacity: 0, scale: 0.2, rotation: -12 }, { opacity: 1, scale: 1, rotation: -4, duration: B * 0.55, ease: "back.out(2.2)" }, at + B * 4.4); }
  } else if (sec.v === "counter") {
    slam(S + " .counter", v, { scale: 0.4 });
    q(S + " .reel").forEach((el, i) => { const n = el.children.length; put(el, { yPercent: 0 }, { yPercent: (-100 * (n - 1)) / n, duration: B * (2 + i * 0.4), ease: "power4.out" }, v); });
    if (q(S + " .label").length) slam(S + " .label", at + B * 3.5, { y: 120 });
    shake(S + " .counter", at + B * 4, 18);
  } else if (sec.v === "versus") {
    slam(S + " .bad", v, { x: -900 });
    hide(S + " .strike", { scaleX: 0 });
    put(S + " .strike", { scaleX: 0 }, { scaleX: 1, duration: B * 0.5, ease: "power4.out" }, at + B * 2.5);
    shake(S + " .bad", at + B * 3, 20);
    put(S + " .bad", { opacity: 1 }, { opacity: 0.55, duration: B * 0.4 }, at + B * 3.4);
    slam(S + " .good", at + B * 3.5, { scale: 2.2, rotation: 6 });
  } else if (sec.v === "swipe") {
    const tiles = q(S + " .tile").reverse();
    tiles.forEach((el, i) => gsap.set(el, { rotation: (i % 2 ? 1 : -1) * i * 3, y: i * 12 }));
    slam(S + " .deck", at + B * 0.75, { y: 900 });
    tiles.slice(0, -1).forEach((el, i) => put(el, { x: 0 }, { x: (i % 2 ? 1 : -1) * 1300, rotation: (i % 2 ? 1 : -1) * 50, duration: B * 0.8, ease: "power2.in" }, at + B * (2 + i * 1.1)));
    put(tiles[tiles.length - 1], { scale: 1 }, { scale: 1.1, rotation: 0, duration: B * 0.6, ease: "back.out(3)" }, at + B * (2.4 + (tiles.length - 1) * 1.1));
  } else if (sec.v === "meter") {
    slam(S + " .meter", v, { scale: 0.3 });
    slam(S + " .from", v, { y: 90 });
    hide(S + " .to", { opacity: 0 });
    put(S + " .meter i", { width: "100%", backgroundColor: "#E5264B" }, { width: "14%", backgroundColor: "#12A150", duration: B * 1.6, ease: "power3.inOut" }, at + B * 2.6);
    tl.to(S + " .from", { opacity: 0, y: -90, duration: B * 0.4 }, at + B * 3.4);
    put(S + " .to", { opacity: 0, y: 90, scale: 1 }, { opacity: 1, y: 0, duration: B * 0.5, ease: "back.out(2)" }, at + B * 3.7);
  } else {
    const list = q(S + (sec.v === "chat" ? " .bubble" : " .item"));
    list.forEach((el, i) => slam(el, v + (B * 3.6 * i) / list.length, sec.v === "chat" ? { scale: 0.3, y: 120 } : { x: i % 2 ? 1000 : -1000, rotation: i % 2 ? 8 : -8 }));
  }
  if (!sec.a) put(S + " .visual", { scale: 1 }, { scale: 1.04, duration: len, ease: "none" }, at);
});
window.__timelines = window.__timelines || {};
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body>
</html>
`;
}
