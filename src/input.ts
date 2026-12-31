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
const padHeld = (i: number) => !!navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard")?.buttons[i]?.pressed;
export const lookingBehind = () => held.has("behind") || padHeld(4);
export const honking = () => held.has("horn") || padHeld(10);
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

/** Buttons just pressed on a controller, for the menus and for things that are not driving. */
export type PadKey = "up" | "down" | "left" | "right" | "ok" | "back" | "menu" | "race" | "camera";
const PAD: [number, PadKey][] = [[12, "up"], [13, "down"], [14, "left"], [15, "right"], [0, "ok"], [1, "back"], [9, "menu"], [3, "race"], [2, "camera"]];
let padWas = new Set<PadKey>();
export function padKeys(): PadKey[] {
  const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard"), now = new Set<PadKey>(); if (pad) { for (const [i, k] of PAD) if (pad.buttons[i]?.pressed) now.add(k); if (pad.axes[1] < -0.6) now.add("up"); if (pad.axes[1] > 0.6) now.add("down"); if (pad.axes[0] < -0.6) now.add("left"); if (pad.axes[0] > 0.6) now.add("right"); }
  const fresh = [...now].filter((k) => !padWas.has(k)); padWas = now; return fresh;
}
/** Shakes the controller, where the browser and the controller can. */
export function rumble(k: number, ms: number) { const pad = navigator.getGamepads?.().find((p) => p?.connected) as (Gamepad & { vibrationActuator?: { playEffect(t: string, o: object): Promise<unknown> } }) | undefined; void pad?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: Math.min(1, k), weakMagnitude: Math.min(1, k * 0.7) }).catch(() => {}); }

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
