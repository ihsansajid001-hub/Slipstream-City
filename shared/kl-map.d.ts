/** Written by scripts/build-map.ts. Points are flat lists: x, z, x, z... in metres east and south of the middle. */
declare const map: {
  credit: string; half: [number, number]; names: string[];
  /** n name, c class (0 motorway to 5 service), w width, o one-way, l slip road, y height of each point if it leaves the ground */
  roads: { n: number; c: number; w: number; o: 0 | 1; l: 0 | 1; p: number[]; y?: number[] }[];
  areas: { k: "water" | "forest" | "grass"; p: number[] }[];
  /** h top, y bottom, s style, o set when cars can pass underneath */
  buildings: { p: number[]; h: number; y: number; s: number; o?: 1 }[];
  /** closed loops for traffic: x, z, y, x, z, y... */
  routes: number[][];
};
export default map;
