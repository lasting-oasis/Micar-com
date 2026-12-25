import { boxGap, type Hull } from '../../world/contact';
import { WORLD_PER_M as W } from '../../world/units';

/** Where a lot's gate comes down, world units: this far to each side of its middle, and before and behind it (the barrier VanillaThreeScene sets). */
export const GATEWAY = { x: 15, z: 2 };
/** The gate shut and a person on foot, as the scene takes them, to what cars touch (metres). */
const SHUT: Hull = { hl: GATEWAY.z / W, hw: GATEWAY.x / W }, WALKER: Hull = { hl: .3 / W, hw: .3 / W };
type Spot = { x: number; z: number };
/** Who or what stands somewhere in the town, world units: a car with its heading (its mesh's or its Vehicle's: front and back are the same here) and its size, or a person on foot. */
export interface Body extends Spot { h?: number; hull?: Hull }
/** Whether it stands in the gateway, by more than `by` metres: shut on it, the gate would throw a car up to 4 m to one side, and hold a person where they are. */
export const inGateway = (g: Spot, b: Body, by = 0): boolean => boxGap({ x: b.x / W, z: b.z / W, h: b.h ?? 0, hull: b.hull ?? WALKER }, { x: g.x / W, z: g.z / W, h: 0, hull: SHUT }) < -by;

export interface GateState { open: boolean; /** performance.now() up to which it lets its owner clear it on the way out */ until: number }
/** What the gate of a lot does for the lot's owner, who is `at` (in the car they drive, or on foot) while their other cars stand at `cars`; `ask`: they are outside and it wants the code.
 *  It opens by itself from the inside, from the outside with the code (`code`: just entered), and for a `customer` who takes a car out or brings it back. It does not shut on anybody, nor on
 *  a car left standing in it: that one was thrown as soon as its driver was back. (Shut, it lets no car in by more than a hair: one that is deeper in it was there when the lot was loaded.) */
export function lotGate(g: Spot, was: GateState, at: Body, cars: readonly Body[], now: number, code: boolean, customer: boolean): GateState & { ask: boolean } {
    const near = Math.hypot(at.x - g.x, at.z - g.z) < 24 && Math.abs(at.x - g.x) < 26, inside = near && at.z < g.z - .5, until = inside ? now + 1500 : was.until;
    const held = near && now < until || [at, ...cars].some(b => was.open ? inGateway(g, b) : !!b.hull && inGateway(g, b, .05));
    return { open: customer || inside || held || near && code, ask: near && !inside && !held && !code, until };
}
