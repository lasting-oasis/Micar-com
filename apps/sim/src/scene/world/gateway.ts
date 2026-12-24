import type { Vehicle } from '../../world/physics';
import { WORLD_PER_M } from '../../world/units';

/** Where a lot's gate comes down, world units: this far to each side of its middle, and before and behind it (the barrier VanillaThreeScene sets). */
export const GATEWAY = { x: 15, z: 2 };
/** Half a person on foot, as the scene takes them. */
const WALKER = .3;
/** Whether the car standing at `p` (or, with none, the person) is in the gateway: shut on it, the gate would throw a car up to 3 m to one side, and hold a person where they stand. */
export function inGateway(g: { x: number; z: number }, p: { x: number; z: number }, V?: Vehicle | null): boolean {
    const s = V ? Math.abs(Math.sin(V.h)) : 0, c = V ? Math.abs(Math.cos(V.h)) : 0, hl = V ? V.P.hull.hl * WORLD_PER_M : 0, hw = V ? V.P.hull.hw * WORLD_PER_M : 0;
    return Math.abs(p.x - g.x) < GATEWAY.x + (V ? s * hl + c * hw : WALKER) && Math.abs(p.z - g.z) < GATEWAY.z + (V ? c * hl + s * hw : WALKER);
}
