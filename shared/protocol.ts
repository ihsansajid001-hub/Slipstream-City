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
  /** free roam: the race people are lining up for or driving */
  race?: SharedRace | null;
}

export interface Racer { id: number; gate: number; finish: number | null }
export interface SharedRace { id: number; by: number; startAt: number; racers: Racer[] }
/** Time to join a race somebody starts in the city. */
export const JOIN_MS = 15_000;

/** id, x, z, heading, speed, steer, flags, then progress in a race or dents in the city */
export type CarState = [number, number, number, number, number, number, number, number];
export const DRIFT = 1, BOOST = 2, BRAKE = 4, SIREN = 8;
/** Police cars travel with the players in the same list, under a number below zero. */
export const copId = (driver: number, k: number) => -(driver * 10 + k + 1), copOwner = (id: number) => Math.floor((-id - 1) / 10);

export type ClientMsg =
  | { t: "join"; name: string; color?: number; car?: number; room?: string; create?: boolean; roam?: boolean }
  | { t: "s"; x: number; z: number; h: number; v: number; st: number; f: number; /** free roam: dents, see CityCar.packed */ d?: number }
  | { t: "start" }
  /** free roam: move the clock on, or go back to the starting place */
  | { t: "later" } | { t: "home" }
  /** free roam: start race `id`, join the one being set up, leave it, and pass gate `g` (the last one finishes) */
  | { t: "race"; id: number; gates: number } | { t: "enter" } | { t: "quit" } | { t: "gate"; g: number }
  /** free roam: the police cars after this driver, each [number, x, z, heading, speed, siren] */
  | { t: "cops"; u: number[][] }
  /** free roam: what the everyday cars near this driver are doing */
  | { t: "cars"; c: number[][] }
  | { t: "ping"; c: number };

export type ServerMsg =
  | { t: "welcome"; id: number; now: number; room: RoomInfo }
  | { t: "room"; room: RoomInfo }
  | { t: "w"; n: number; c: CarState[] }
  | { t: "fix"; x: number; z: number; h: number }
  | { t: "cars"; id: number; c: number[][] }
  | { t: "pong"; c: number; n: number }
  | { t: "error"; msg: string };
