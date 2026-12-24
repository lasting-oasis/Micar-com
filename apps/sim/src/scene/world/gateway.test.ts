import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../../world/data';
import { townCollider } from '../../world/driver';
import { carParams, makeVehicle, resetVehicle } from '../../world/physics';
import { WORLD_PER_M as W } from '../../world/units';
import { GATEWAY, inGateway } from './gateway';

const g = { x: 40, z: -300 }, shut = new THREE.Box3(new THREE.Vector3(g.x - GATEWAY.x, 0, g.z - GATEWAY.z), new THREE.Vector3(g.x + GATEWAY.x, 6, g.z + GATEWAY.z));
/** a lent car `z` metres past the middle of the gate, `x` to one side of it, and how far the gate moves it when it shuts there */
const stand = (car: keyof typeof FLEET_SPECS, x: number, z: number, h: number) => { const V = makeVehicle(carParams(FLEET_SPECS[car], STOCK_CFG.perf, TUNE_DEF)); resetVehicle(V, g.x / W + x, g.z / W + z, h); return V; };
const thrown = (V: ReturnType<typeof stand>) => { const { x, z } = V; townCollider([shut])(V); return Math.hypot(V.x - x, V.z - z); };

describe('a lot\'s gate', () => {
    it('does not shut on a car: where it may, the car stays where it is, and where it may not, it would be thrown', () => {
        let free = 0, most = 0;
        for (const car of ['ronin', 'brute', 'kanjo'] as const) for (const h of [0, .4, Math.PI / 2, 2.5, Math.PI, -1.2]) for (const x of [0, -3, 6.9]) for (let z = -5; z <= 5; z += .1) {
            const V = stand(car, x, z, h), at = { x: V.x * W, z: V.z * W }, held = inGateway(g, at, V), by = thrown(V);
            if (!held) { free++; expect(by, `${car} ${z.toFixed(1)} m past it, turned ${h}`).toBe(0); } else most = Math.max(most, by);
        }
        expect(free).toBeGreaterThan(1000); expect(most).toBeGreaterThan(2.5);
    });
    it('nor on a person on foot, whom it would hold there', () => {
        for (const [dz, held] of [[0, true], [2.2, true], [-2.2, true], [2.4, false], [-2.4, false]] as const) expect(inGateway(g, { x: g.x + 3, z: g.z + dz }), String(dz)).toBe(held);
        expect(inGateway(g, { x: g.x + 15.4, z: g.z })).toBe(false);
    });
});
