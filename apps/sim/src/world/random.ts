/* The Strip's chance: who starts where, how quick a rival is, how long the last light holds, which way the traffic turns.
   It is Math.random in the game. The driving lab (world/lab) and the tests give it a seed, and then the same seed is the
   same race, to the step. How the cars look is not drawn from here (strip/scene.ts). */
let from: () => number = () => Math.random();
export const rnd = (): number => from();
/** Numbers in [0, 1) that are the same every time for the same seed (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Everything here runs on this seed from now on; null: on chance again. */
export function seedWorld(seed: number | null): void { from = seed == null ? () => Math.random() : seededRandom(seed); }
