import type { Controls } from "./car-physics.ts";

const KEYS: Record<string, string> = {
  ArrowUp: "gas", KeyW: "gas", ArrowDown: "brake", KeyS: "brake", ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right", Space: "drift", ShiftLeft: "boost", ShiftRight: "boost",
  KeyQ: "behind", KeyH: "horn",
};
const held = new Set<string>(), touched = new Map<number, string>();
export const touch = matchMedia("(pointer: coarse)").matches;

// during a race the keys always drive, even if a menu or button was used last
const typing = (e: Event) => document.body.dataset.screen !== "race" && (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement);
export const lookingBehind = () => held.has("behind");
export const honking = () => held.has("horn");
addEventListener("keydown", (e) => {
  const k = KEYS[e.code];
  if (!k || typing(e)) return;
  held.add(k); e.preventDefault();
});
addEventListener("keyup", (e) => { const k = KEYS[e.code]; if (k) held.delete(k); });
addEventListener("blur", () => { held.clear(); touched.clear(); });

for (const el of document.querySelectorAll<HTMLElement>("[data-touch]")) {
  el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); touched.set(e.pointerId, el.dataset.touch!); e.preventDefault(); });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(end, (e) => touched.delete(e.pointerId));
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

export function readControls(): Controls {
  const pressed = new Set(touched.values());
  const on = (k: string) => held.has(k) || pressed.has(k);
  let steer = Number(on("right")) - Number(on("left"));
  let brake = Number(on("brake")), gas = Number(on("gas") || (touch && !brake));
  let drift = on("drift"), boost = on("boost");
  const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard");
  if (pad) {
    const x = pad.axes[0];
    if (Math.abs(x) > 0.12) steer = x;
    gas = Math.max(gas, pad.buttons[7].value); brake = Math.max(brake, pad.buttons[6].value);
    drift ||= pad.buttons[5].pressed || pad.buttons[1].pressed; boost ||= pad.buttons[0].pressed;
  }
  return { steer, gas, brake, drift, boost };
}
