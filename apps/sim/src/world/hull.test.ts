import { closeSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAR_CATALOG } from '../carCatalog';
import { BODY_SPECS } from '../scene/car/carStyles';
import { carMeshId, parseMicar } from '../scene/car/carMeshes';
import { HULL_BOX } from './contact';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF, driveSpecFor, specFor } from './data';
import { hullFor } from './hull';
import hulls from './hulls.json';
import { baselines } from './lab/cars';
import { carParams } from './physics';
import { RENTAL_FLEET } from './rental';
import { WORLD_PER_M } from './units';

const ROWS = hulls as unknown as Record<string, number[]>, CARS = fileURLToPath(new URL('../../public/cars/', import.meta.url)), FILES = readdirSync(CARS).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4));
/** The sizes a model's file says it has: only the start of the file is read. */
const measured = (id: string): number[] => { const fd = openSync(`${CARS}${id}.glb`, 'r'), head = Buffer.alloc(20); readSync(fd, head, 0, 20, 0); const json = Buffer.alloc(head.readUInt32LE(12)); readSync(fd, json, 0, json.length, 20); closeSync(fd); const m = parseMicar(JSON.parse(json.toString('utf8')).nodes.find((n: { name: string }) => n.name === 'body').extras.micar), { front, rear } = m.wheels; return [m.length, Math.max(front.x_out, rear.x_out), -front.z, rear.z].map(v => Math.round(v * 100)); };

describe('the size of a car', () => {
  it('every model the game can draw is in hulls.json as its own file measures it (else run: pnpm --filter @micar/sim hulls)', () => {
    expect(Object.keys(ROWS).sort()).toEqual([...FILES, ...Object.keys(BODY_SPECS)].sort()); for (const id of FILES) expect(ROWS[id], id).toEqual(measured(id));
    for (const [style, s] of Object.entries(BODY_SPECS)) { const [length, half, front, rear] = ROWS[style]; expect(length / 100, style).toBeCloseTo((s.tailZ - s.noseZ) / WORLD_PER_M, 2); expect(half / 100, style).toBeCloseTo(s.hw / WORLD_PER_M, 1); expect(front / 100, style).toBeCloseTo(-s.axles[0] / WORLD_PER_M, 1); expect(rear / 100, style).toBeCloseTo(s.axles[1] / WORLD_PER_M, 1); }
  });
  it('a car is the size of the model it is drawn with, whatever name the world gives it', () => {
    const cars = [...Object.entries(CAR_CATALOG).flatMap(([make, list]) => list.map(m => ({ make, model: m.model, bodyStyle: m.style }))), ...RENTAL_FLEET.map(r => ({ make: r.make, model: r.model, bodyStyle: 'sports' }))];
    for (const car of cars) { const id = carMeshId(car.make, car.model)!, [length, half, f, r] = ROWS[id]; expect(hullFor(car), id).toEqual({ hl: length / 200, hw: half / 100, f: f / 100, r: r / 100 }); expect(hullFor({ meshId: id }), id).toEqual(hullFor(car)); }
    expect(hullFor({ make: 'chevy', model: 'Tahoe' })).toEqual(hullFor({ make: 'Chevy', model: 'Tahoe' }));
  });
  it('one with no model of its own is the size of its body style, and one with neither is the box every car was', () => {
    expect(hullFor({ make: 'Nobody', model: 'Nothing', bodyStyle: 'van' })).toEqual({ hl: 2.575, hw: .99, f: 1.63, r: 1.43 }); expect(hullFor({ bodyStyle: 'truck' }).hl).toBe(2.7); expect(hullFor({ make: 'Nobody', model: 'Nothing' })).toBe(HULL_BOX); expect(hullFor({})).toBe(HULL_BOX);
  });
  it('they are the sizes of real cars, with the wheels inside them', () => { for (const [id, [length, half, f, r]] of Object.entries(ROWS)) { expect(length, id).toBeGreaterThan(260); expect(length, id).toBeLessThan(620); expect(half, id).toBeGreaterThan(75); expect(half, id).toBeLessThan(116); expect(Math.max(f, r) + 30, id).toBeLessThan(length / 2); } });
  it('goes with a car wherever it is driven, in the world and in the lab, and stays out of its figures', () => {
    const smart = driveSpecFor({ make: 'Smart', model: 'Fortwo', bodyStyle: 'hatchback' }), f150 = driveSpecFor({ make: 'Ford', model: 'F-150', bodyStyle: 'truck' }); expect(f150.hull).toEqual(hullFor({ make: 'Ford', model: 'F-150' })); expect(f150.hull!.hl).toBeGreaterThan(smart.hull!.hl); expect(carParams(f150, STOCK_CFG.perf, TUNE_DEF).hull).toEqual(f150.hull);
    for (const r of RENTAL_FLEET) { const car = { make: r.make, model: r.model, rental: true }; expect(driveSpecFor(car)).toEqual({ ...FLEET_SPECS[r.key], hull: hullFor(r) }); expect(specFor(car)).toEqual(FLEET_SPECS[r.key]); } for (const c of baselines()) expect(c.spec.hull, c.name).toBeDefined();
    const page = readFileSync(new URL('../VanillaThreeScene.tsx', import.meta.url), 'utf8'); expect(page).toContain('spec: driveSpecFor(car)'); expect(page).not.toMatch(/\bspecFor\(/); // the page drives nothing without its size
  });
});
