export type MascotMood = "happy" | "sad" | "sleepy" | "surprised" | "excited";

export const MASCOT_KEY = "postly-mascot";

export function cueMascot(mood: MascotMood, ms = 4200) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("postly:mood", { detail: { mood, ms } }));
}

export function setMascotEnabled(enabled: boolean) {
  localStorage.setItem(MASCOT_KEY, enabled ? "on" : "off");
  window.dispatchEvent(new CustomEvent("postly:mascot", { detail: enabled }));
}
