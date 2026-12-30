export const MAX_PLAYERS = 8;
export const MIN_CARS = 4; // computer drivers fill the grid up to this
export const LAPS = 3;
export const TICK_HZ = 20;
export const BOOST_SPEED = 74;
export const COLORS = ["#16e0d0", "#ff3d81", "#ffb020", "#7c6cff", "#58e05a", "#ff6a3d", "#e8eef5", "#3da5ff"];
export const COLOR_NAMES = ["Teal", "Pink", "Amber", "Violet", "Green", "Orange", "White", "Blue"];

export type Phase = "lobby" | "countdown" | "racing" | "results";

export interface PlayerInfo {
  id: number; name: string; color: number; car: number; slot: number; bot: boolean;
  /** joined while a race was running: in from the next one */
  waiting: boolean;
  finish: number | null; best: number | null;
}
export interface RoomInfo {
  code: string; open: boolean; phase: Phase; host: number; players: PlayerInfo[];
  /** server time: lobby auto-start, green light, or return to lobby, depending on phase */
  until: number | null; startAt: number;
  /** weather for the next or current race, the same for everyone */
  rain: boolean;
  /** free roam only: hours the shared clock has been moved ahead */
  skip?: number;
}

/** id, x, z, heading, speed, steer, flags, then progress in a race or dents in the city */
export type CarState = [number, number, number, number, number, number, number, number];
export const DRIFT = 1, BOOST = 2, BRAKE = 4;

export type ClientMsg =
  | { t: "join"; name: string; color?: number; car?: number; room?: string; create?: boolean; roam?: boolean }
  | { t: "s"; x: number; z: number; h: number; v: number; st: number; f: number; /** free roam: dents, see CityCar.packed */ d?: number }
  | { t: "start" }
  /** free roam: move the clock on, or go back to the starting place */
  | { t: "later" } | { t: "home" }
  | { t: "ping"; c: number };

export type ServerMsg =
  | { t: "welcome"; id: number; now: number; room: RoomInfo }
  | { t: "room"; room: RoomInfo }
  | { t: "w"; n: number; c: CarState[] }
  | { t: "fix"; x: number; z: number; h: number }
  | { t: "pong"; c: number; n: number }
  | { t: "error"; msg: string };
