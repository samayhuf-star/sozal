/** Render one sample Short: tsx scripts/render-short-sample.ts out.mp4 */
import { writeFileSync } from "node:fs";

import { renderShort } from "../src/lib/creative/render";
import { buildShortSpec } from "../src/lib/creative/shorts-spec";

async function main() {
  const spec = buildShortSpec({
    brand: "Klenzer AI",
    hook: "Your iPhone is full of junk",
    scenes: [
      { heading: "Same photo. Again.", visual: "swipe", items: ["Blurry", "Duplicate", "Screenshot", "Keeper"] },
      { heading: "Stop deleting by hand", visual: "versus", items: ["Scrolling for hours", "Swipe to clean"] },
      { heading: "It finds the clutter", visual: "checklist", items: ["Photos", "Videos", "Contacts"] },
      { heading: "Watch space come back", visual: "meter", items: ["Storage full", "Room to breathe"] },
      { heading: "You stay in charge", visual: "chat", items: ["Will it delete my pics?", "Only what you pick"] },
    ],
    cta: "Get Klenzer AI",
    linkText: "klenzer.online",
    colors: { background: "#0B1030", accent: "#38BDF8", text: "#FFFFFF" },
    seed: 11,
  });
  const started = Date.now();
  const { mp4, durationSec } = await renderShort(spec);
  writeFileSync(process.argv[2] ?? "short.mp4", mp4);
  console.log(durationSec.toFixed(2), "s,", (mp4.length / 1e6).toFixed(1), "MB, rendered in", Math.round((Date.now() - started) / 1000), "s");
}

void main();
