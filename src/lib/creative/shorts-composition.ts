/**
 * HyperFrames composition for a ShortSpec (string in, string out): full-bleed colour blocks, type that slams
 * in on the beat, one animated graphic per scene, and a hard cut every seven beats. Deterministic: positions
 * come from the seed and every tween sits at an absolute time, so any frame can be sought.
 */
import { escapeHtml, seeded } from "@/lib/creative/spec";
import { inkOn, shortTimeline, stackRows, type ShortScene, type ShortSpec } from "@/lib/creative/shorts-spec";

const LOGO = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const W = 1080;
const H = 1920;
const PAD = 72;

/** Rows of type, each sized to fill the width. */
function rows(text: string, maxRows: number, maxSize: number, highlight = false) {
  const lines = stackRows(text, maxRows);
  const longest = lines.reduce((best, line, i) => (line.length > lines[best].length ? i : best), 0);
  return lines
    .map((line, i) => {
      const size = Math.min(maxSize, Math.floor((W - PAD * 2 - (highlight && i === longest ? 60 : 0)) / (line.length * 0.655)));
      return `<div class="row"><span class="ri${highlight && i === longest ? " hl" : ""}" style="font-size:${size}px">${escapeHtml(line)}</span></div>`;
    })
    .join("");
}

function logo(spec: ShortSpec, cls: string) {
  return spec.logoDataUri && LOGO.test(spec.logoDataUri)
    ? `<img class="${cls}" src="${spec.logoDataUri}" alt="">`
    : `<span class="${cls} mono">${escapeHtml(spec.brand.slice(0, 1).toUpperCase())}</span>`;
}

const fit = (text: string, width: number, max: number) => Math.min(max, Math.floor(width / (Math.max(3, text.length) * 0.58)));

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
    if (section.kind === "hook") return `<section ${attrs}>${back}<div class="stack">${rows(spec.hook, 4, 330, true)}</div><div class="ring"></div></section>`;
    if (section.kind === "cta") {
      return `<section ${attrs}>${back}<div class="stack center">${logo(spec, "biglogo")}<div class="bname" style="font-size:${fit(spec.brand, 900, 120)}px">${escapeHtml(spec.brand)}</div><div class="button" style="font-size:${fit(spec.cta, 760, 104)}px">${escapeHtml(spec.cta)}</div>${spec.linkText ? `<div class="link" style="font-size:${fit(spec.linkText, 920, 58)}px">${escapeHtml(spec.linkText)}</div>` : ""}</div><div class="ring"></div></section>`;
    }
    const scene = spec.scenes[section.index - 1];
    return `<section ${attrs}>${back}<div class="ghost">${escapeHtml(`${scene.heading} `.repeat(3))}</div><div class="stack"><div class="head">${rows(scene.heading, 3, 210)}</div><div class="visual v-${scene.visual}">${visual(scene)}</div></div></section>`;
  });

  const data = {
    D: total,
    beat,
    beats,
    s: sections.map((section, n) => ({ k: section.kind, n, s: section.start, e: section.end, v: section.kind === "scene" ? spec.scenes[section.index - 1].visual : "", w: Math.floor(rand() * 4) })),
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
    put("#s" + (sec.n - 1) + " .stack", { scale: 1 }, { scale: 1.35, duration: 0.2, ease: "power2.in" }, at);
  }
  if (sec.k === "hook") {
    // Frame 0 is already the whole hook (it is also the cover): it only punches harder from there.
    tl.fromTo(S + " .stack", { scale: 1.16 }, { scale: 1, duration: B * 0.8, ease: "expo.out" }, 0);
    shake(S + " .stack", B * 0.8, 26);
    q(S + " .ri").forEach((el, i) => put(el, { scale: 1 }, { scale: 1.09, duration: B * 0.25, yoyo: true, repeat: 1, ease: "power2.out" }, B * (1 + i * 0.5)));
    put(S, { filter: "invert(0)" }, { filter: "invert(1)", duration: 0.001 }, B * 2);
    put(S, { filter: "invert(1)" }, { filter: "invert(0)", duration: 0.001 }, B * 2.5);
    put(S + " .ring", { scale: 0.2, opacity: 1 }, { scale: 2.6, opacity: 0, duration: B * 1.4, ease: "power2.out" }, B * 3);
    shake(S + " .stack", B * 3, 34);
    put(S + " .hl", { rotation: 0 }, { rotation: -4, duration: B * 0.5, ease: "back.out(3)" }, B * 3);
    return;
  }
  put("#flash", { opacity: 0.75 }, { opacity: 0, duration: 0.16, ease: "power1.out" }, at + 0.12);
  if (sec.k === "cta") {
    slam(S + " .biglogo", at + B * 0.5, { scale: 3, rotation: -30 });
    slam(S + " .bname", at + B * 1.25, { y: 160 });
    slam(S + " .button", at + B * 2, { scale: 0.2 });
    if (q(S + " .link").length) slam(S + " .link", at + B * 2.75, { y: 90 });
    put(S + " .ring", { scale: 0.2, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: B * 1.6, ease: "power2.out" }, at + B * 0.7);
    for (let b = 4; b < 8; b += 1) put(S + " .button", { scale: 1.1 }, { scale: 1, duration: B * 0.7, ease: "power2.out" }, at + B * b);
    return;
  }
  put(S + " .ghost", { x: 80 }, { x: -900, duration: len + 0.2, ease: "none" }, at);
  q(S + " .head .ri").forEach((el, i) => { hide(el, { yPercent: 120 }); put(el, { yPercent: 120, rotation: 9 }, { yPercent: 0, rotation: 0, duration: B * 0.6, ease: "expo.out" }, at + B * (0.25 + i * 0.3)); });
  const v = at + B * 1.25;
  if (sec.v === "counter") {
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
  put(S + " .visual", { scale: 1 }, { scale: 1.04, duration: len, ease: "none" }, at);
});
window.__timelines = window.__timelines || {};
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body>
</html>
`;
}
