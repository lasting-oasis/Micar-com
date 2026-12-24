// The ghost and the outrun in the city scene: what is drawn, what it costs, and that nothing is left behind.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
vi.mock('../../scene/carModel', () => ({
  buildCarModel: () => { const group = new THREE.Group(), pivots: THREE.Object3D[] = [], wheels: THREE.Object3D[] = []; for (let i = 0; i < 4; i++) { const p = new THREE.Object3D(), w = new THREE.Object3D(); p.add(w); pivots.push(p); wheels.push(w); } const tilt = new THREE.Group(); group.add(tilt); group.userData.car = { pivots, wheels, tilt, far: false }; return { group, wheels, frontPivots: pivots.slice(0, 2) }; },
  disposeCarModel: (g: THREE.Object3D) => { g.removeFromParent(); }, setCarLights: () => {}, syncCarWheels: () => {}, attachCarShadows: () => {}, carShadowScene: () => null,
}));
vi.mock('../parts', async o => ({ ...(await o<typeof import('../parts')>()), attachParts: () => ({}), disposeParts: () => {}, syncKitLod: () => {} }));
const { StripScene, STRIP_SPAWN } = await import('./scene');
const { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF } = await import('../data');
const { carParams, makeVehicle, resetVehicle } = await import('../physics');
const { GHOST_DT, GhostRecorder } = await import('./ghost');
const { HUB, TRACKS, routeFor } = await import('./district');
const { onLoop } = await import('./traffic');
const { readTrackSync, setTrackDir } = await import('./districtNode');
const { routePoint } = await import('./routes');
const { WORLD_PER_M } = await import('../units');
const path = await import('node:path');
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });

const ev = EVENTS.find(e => e.id === 'harbour_gp')!;
function setup(extra: object = {}) {
  const won: boolean[] = [], S = new StripScene({ onBanner: () => {}, onSfx: () => {}, loadModel: null, stage: () => 5, onOutrun: (w: boolean) => { won.push(w); }, fetchTrack: async (url: string) => readTrackSync(url.match(/tracks\/(\w+)\.json/)![1]), ...extra }); S.load();
  const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h); const car = new THREE.Group(); new THREE.Scene().add(car); S.enter(PV, car); return { S, PV, won };
}
const named = (S: { scene: THREE.Scene }, n: string) => { const out: THREE.Mesh[] = []; S.scene.traverse(o => { if (o.name === n) out.push(o as THREE.Mesh); }); return out; };
/** a best run that drove the route at 40 m/s */
const trace = () => { const r = routeFor(ev.id), R = new GhostRecorder(); for (let i = 0; i * GHOST_DT * 40 < 2000; i++) { const p = routePoint(r, i * GHOST_DT * 40); R.step(i * GHOST_DT, p.x, p.z, Math.atan2(p.tx, p.tz)); } return R.encode(); };

describe('the ghost in the scene', () => {
  it('is one mesh of a few hundred triangles, in no list of cars, where the best run was at that moment', async () => {
    const { S, PV } = setup({ best: () => ({ slot: 2, g: trace(), style: 'sedan' }) }); await S.startEvent(ev); const [m, ...rest] = named(S, 'ghost'); expect(rest).toEqual([]); expect(S.runner.active!.slot).toBe(2);
    expect(m.geometry.attributes.position.count / 3).toBeLessThan(500); expect(Object.keys(m.geometry.attributes)).toEqual(['position']); expect(m.castShadow).toBe(false); expect(S.ais.some(A => A.m === m)).toBe(false); expect(m.visible).toBe(false); // not before the green
    for (let i = 0; i < 1200 && S.runner.active!.state !== 'race'; i++) S.update(1 / 60, true); for (let i = 0; i < 300; i++) S.update(1 / 60, true);
    const t = S.runner.active!.time, p = routePoint(routeFor(ev.id), t * 40); expect(m.visible).toBe(true); expect(Math.hypot(m.position.x / WORLD_PER_M - p.x, m.position.z / WORLD_PER_M - p.z)).toBeLessThan(1);
    PV.x = p.x; PV.z = p.z; S.update(0, true); expect(m.visible).toBe(false); // on top of the player it is not drawn
    S.returnToHub(); expect(named(S, 'ghost')).toEqual([]); S.dispose();
  });
  it('goes, and comes back, as soon as the driver turns it off or on, in the middle of a race too', async () => {
    let wanted = true; const { S } = setup({ best: () => ({ slot: 2, g: trace(), style: 'sedan' }), ghost: () => wanted }); await S.startEvent(ev); const [m] = named(S, 'ghost');
    for (let i = 0; i < 1200 && S.runner.active!.state !== 'race'; i++) S.update(1 / 60, true); for (let i = 0; i < 300; i++) S.update(1 / 60, true); expect(m.visible).toBe(true);
    wanted = false; S.update(0, true); expect(m.visible).toBe(false); expect(S.ghostShown).toBe(false); for (let i = 0; i < 60; i++) S.update(1 / 60, true); expect(m.visible).toBe(false);
    wanted = true; S.update(0, true); expect(m.visible).toBe(true); S.dispose();
  });
  it('is not there in a race without a best, nor in a challenge', async () => { const a = setup(); await a.S.startEvent(ev); expect(named(a.S, 'ghost')).toEqual([]); a.S.dispose(); });
});
describe('an outrun in the scene', () => {
  it('is offered beside a rival, marks its road and its finish, and leaves the rival on its way', () => {
    const { S, PV, won } = setup(), R = S.ais.find(A => A.kind === 'rival')!; for (let i = 0; i < 60 || !onLoop(R); i++) S.update(1 / 60, true); // out on the loop: on the apron there is nothing to race for
    for (const A of S.ais) A.cool = A === R ? 0 : 99; R.v = 0; // (they start anywhere on the loop: only this one is asked, and from a stand, or on a long straight it is 300 m ahead before contact is lost)
    PV.x = R.x + Math.cos(R.h) * 4; PV.z = R.z - Math.sin(R.h) * 4; PV.h = R.h + Math.PI; expect(S.promptText()).toBe(''); PV.h = R.h; expect(S.promptText()).toBe('Enter · Outrun ' + R.name); expect(S.pressEnter()).toBe(true); const o = S.outrun!; expect(o.route.len).toBeGreaterThan(1500); expect(named(S, 'outrunRibbon')).toHaveLength(1); expect(S.hub!.cpMark.visible).toBe(true); expect(R.pace).toBeDefined();
    const d = Math.hypot(PV.x, PV.z), ux = PV.x / d, uz = PV.z / d; // straight out of the city: the agreed road goes round it, so the car never meets it again, wherever the rival was
    let n = 0; while (S.outrun && n++ < 60 * 60) { PV.x += ux * 1.4; PV.z += uz * 1.4; PV.vx = ux * 84; PV.vz = uz * 84; S.update(1 / 60, true); }
    expect([won, o.why]).toEqual([[false], 'route']); expect(S.outrun).toBeNull(); expect(named(S, 'outrunRibbon')).toEqual([]); expect(S.hub!.cpMark.visible).toBe(false); expect([R.vmax, R.acc, R.brk, R.pace]).toEqual([16, 6, 8, undefined]); expect(onLoop(R)).toBe(true); expect(HUB.portals[R.trip!.to]).toBeDefined(); expect(R.cool).toBeGreaterThan(19); S.dispose();
  });
});
