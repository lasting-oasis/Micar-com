import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../../world/data';
import { townCollider } from '../../world/driver';
import { NO_INPUT, carParams, makeVehicle, resetVehicle, stepVehicle, syncBody, type Vehicle } from '../../world/physics';
import { WORLD_PER_M as W } from '../../world/units';
import { GATEWAY, inGateway, lotGate, type Body, type GateState } from './gateway';

const g = { x: 40, z: -300 }, shut = new THREE.Box3(new THREE.Vector3(g.x - GATEWAY.x, 0, g.z - GATEWAY.z), new THREE.Vector3(g.x + GATEWAY.x, 6, g.z + GATEWAY.z));
/** a lent car `z` metres past the middle of the gate, `x` to one side of it, and how far the gate moves it when it shuts there */
const stand = (car: keyof typeof FLEET_SPECS, x: number, z: number, h: number) => { const V = makeVehicle(carParams(FLEET_SPECS[car], STOCK_CFG.perf, TUNE_DEF)); resetVehicle(V, g.x / W + x, g.z / W + z, h); return V; };
const thrown = (V: ReturnType<typeof stand>) => { const { x, z } = V; townCollider([shut])(V); return Math.hypot(V.x - x, V.z - z); };
const body = (V: Vehicle): Body => ({ x: V.x * W, z: V.z * W, h: V.h, hull: V.P.hull });
/** the lot's owner at a gate that is shut, a frame of 1/60 s at a time */
class Gate { s: GateState & { ask: boolean } = { open: false, until: 0, ask: false }; now = 0; frame(at: Body, cars: Body[] = [], code = false, customer = false) { this.s = lotGate(g, this.s, at, cars, this.now += 1000 / 60, code, customer); return this.s; } wait(ms: number, at: Body, cars: Body[] = []) { for (let t = 0; t < ms; t += 1000 / 60) this.frame(at, cars); return this.s; } }
const FAR = { x: 999, z: 999 };

describe('a lot\'s gate', () => {
    it('does not shut on a car: where it may, the car stays where it is, and where it may not, it would be thrown', () => {
        let free = 0, most = 0;
        for (const car of ['ronin', 'brute', 'kanjo'] as const) for (const h of [0, .4, Math.PI / 2, 2.5, Math.PI, -1.2]) for (const x of [0, -3, 6.9]) for (let z = -5; z <= 5; z += .1) {
            const V = stand(car, x, z, h), held = inGateway(g, body(V)), by = thrown(V);
            if (!held) { free++; expect(by, `${car} ${z.toFixed(1)} m past it, turned ${h}`).toBe(0); } else most = Math.max(most, by);
        }
        expect(free).toBeGreaterThan(1000); expect(most).toBeGreaterThan(2.5);
    });
    it('nor on a person on foot, whom it would hold there', () => {
        for (const [dz, held] of [[0, true], [2.2, true], [-2.2, true], [2.4, false], [-2.4, false]] as const) expect(inGateway(g, { x: g.x + 3, z: g.z + dz }), String(dz)).toBe(held);
        expect(inGateway(g, { x: g.x + 15.4, z: g.z })).toBe(false);
    });
    it('opens by itself from the inside, and from the outside with the code', () => {
        const G = new Gate(), out = { x: g.x, z: g.z + 8 };
        expect(G.frame(FAR)).toMatchObject({ open: false, ask: false }); expect(G.frame(out)).toMatchObject({ open: false, ask: true });
        expect(G.frame(out, [], true)).toMatchObject({ open: true, ask: false }); expect(G.frame({ x: g.x, z: g.z + 1 })).toMatchObject({ open: true, ask: false }); // (who is in it when the code runs out goes through)
        expect(G.frame({ x: g.x, z: g.z - 8 })).toMatchObject({ open: true, ask: false }); expect(G.wait(1400, out)).toMatchObject({ open: true, ask: false }); expect(G.wait(200, out)).toMatchObject({ open: false, ask: true }); // 1.5 s to clear it
        expect(G.frame({ x: g.x + 40, z: g.z - 8 }).open).toBe(false); expect(G.frame(out, [], false, true).open).toBe(true); expect(G.frame(FAR).open).toBe(false);
    });
    // the driver got out in the gateway and walked off: .3 m past the middle of it the gate then threw the car 3.6 m as soon as they were in it again, 1 m past it 2.9 m
    it('stays open while a car is left standing in the gateway, and shuts when it is out of it', () => {
        for (const car of ['ronin', 'brute', 'kanjo'] as const) for (const [z, h] of [[.3, Math.PI], [1, Math.PI], [-1, 0], [2.2, .4], [0, Math.PI / 2]] as const) {
            const G = new Gate(), V = stand(car, 1, z, h), at = body(V), name = `${car} ${z} m past it`; G.frame({ x: g.x, z: g.z - 12 });
            G.wait(3000, at); expect(G.s.open, name).toBe(true);                                                    // in it
            for (let d = 0; d < 7; d += .05) G.frame({ x: g.x, z: g.z + d }, [at]);                                    // out of it, and off on foot to 3.5 m outside
            expect(G.wait(5000, { x: g.x, z: g.z + 7 }, [at]), name).toMatchObject({ open: true, ask: false }); expect(G.wait(5000, FAR, [at]).open, name).toBe(true);
            G.frame(at); expect(G.s.open, name).toBe(true); expect(G.wait(1600, { ...at, z: g.z + 16 }).open, name).toBe(false);   // and away in it
        }
    });
    it('is open for a car that is found in the gateway when the lot is loaded', () => { const G = new Gate(), at = body(stand('ronin', 0, .3, Math.PI)); expect(G.frame({ x: g.x, z: g.z + 7 }, [at])).toMatchObject({ open: true, ask: false }); expect(G.frame(at).open).toBe(true); });
    it('does not open for a car that pushes at it from the outside, driven or left there', () => {
        const no = { ...NO_INPUT, fwd: 1 }, P = townCollider([shut]); let pushed = 0;
        for (const car of ['ronin', 'brute', 'kanjo'] as const) for (const v of [0, 4, 12, 30, 60]) for (const h of [Math.PI, Math.PI - .5, Math.PI + 1.2]) {
            const V = stand(car, 1, 9, h), G = new Gate(); V.u = v; V.vx = Math.sin(h) * v; V.vz = Math.cos(h) * v; V.gear = 2;
            for (let i = 0; i < 120 * 4; i++) { stepVehicle(V, no, 1 / 120, false); if (P(V) > 0) { syncBody(V); pushed++; } if (i % 2) expect(G.frame(body(V)).open, `${car} at ${v} m/s`).toBe(false); }
            expect(G.wait(500, { x: g.x, z: g.z + 7 }, [body(V)]), `${car}, left there`).toMatchObject({ open: false, ask: true });
        }
        expect(pushed).toBeGreaterThan(2000);
    });
});
