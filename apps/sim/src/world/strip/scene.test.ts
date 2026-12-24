import { describe, it, expect, vi, beforeAll } from 'vitest';
import * as THREE from 'three';
import { LAMP_OFF, LAMP_ON, makeTrackLib } from './trackMaterials';

// the lofted bodies need a browser (canvas atlas): stand in a bare group with the model's wheel nodes
vi.mock('../../scene/carModel', () => {
  let shadow: THREE.Object3D | null = null;
  return {
    buildCarModel: () => {
      const group = new THREE.Group(); const pivots: THREE.Object3D[] = [], wheels: THREE.Object3D[] = [];
      for (let i = 0; i < 4; i++) { const p = new THREE.Object3D(), w = new THREE.Object3D(); p.add(w); pivots.push(p); wheels.push(w); }
      const body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
      const wheelMesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial(), 4);
      const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, -4, 0, 1, 4], 3)); hg.setAttribute('lampDir', new THREE.Float32BufferAttribute([-1, 1], 1));
      const halos = new THREE.Points(hg); const tilt = new THREE.Group(); tilt.add(body, halos); group.add(tilt, wheelMesh);
      group.userData.car = { pivots, wheels, body, wheelMesh, halos, tilt, far: false };
      return { group, wheels, frontPivots: pivots.slice(0, 2) };
    },
    disposeCarModel: (g: THREE.Object3D) => { g.removeFromParent(); g.userData.disposed = true; },
    setCarLights: () => {}, syncCarWheels: () => {},
    attachCarShadows: (s: THREE.Object3D) => { shadow = s; }, carShadowScene: () => shadow,
    // the field's drawing: what each frame put, and nothing on the GPU
    buildCarField: () => { const group = new THREE.Group(), put: [string, number][] = [];
      return { group, put_: put, wheelR: () => .66, begin: () => { put.length = 0; }, put: (look: string, m: THREE.Matrix4) => { put.push([look, m.elements[12]]); }, wheel: () => {}, end: () => {}, dispose: () => { group.removeFromParent(); } }; },
  };
});
const { StripScene, STRIP_SPAWN } = await import('./scene');
const { EVENTS } = await import('../data');
const { DRAG_LANES } = await import('./events');
const { roadRoute, routePoint } = await import('./routes');
const { bodyOf, parkAI } = await import('./ai');
const { makeVehicle, carParams, resetVehicle } = await import('../physics');
const { ARCHETYPES, STOCK_CFG, TUNE_DEF } = await import('../data');
const { RENTAL_CAM } = await import('../rental');
const { WORLD_PER_M } = await import('../units');
const { HUB, TRACKS, offsetOf, forgetTrack } = await import('./district');
const { setTrackDir, readTrackSync } = await import('./districtNode');
const { promptLine, say } = await import('../words');
const { CONES, LAP, WARM } = await import('./warmup');
const path = await import('node:path');

beforeAll(() => {
  setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks'));
  for (const t of TRACKS) readTrackSync(t.id);
});

const cars = (s: THREE.Scene) => s.children.filter(o => o.userData.strip);
const lights = (s: THREE.Scene) => { let n = 0; s.traverse(o => { if ((o as THREE.Light).isLight) n++; }); return n; };
const ev = (id: string) => EVENTS.find(e => e.id === id)!;
function setup(extra: object = {}) {
  const banners: string[] = [];
  const S = new StripScene({
    onBanner: t => { banners.push(t); }, onSfx: () => {}, loadModel: null, stage: () => 5, ...extra,
    fetchTrack: async url => { const id = url.match(/tracks\/(\w+)\.json/)![1]; return readTrackSync(id); },
  });
  S.load();
  const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h);
  const town = new THREE.Scene(), car = new THREE.Group(); town.add(car);
  return { S, PV, town, car, banners };
}
// a 2D context stub that counts every method call (and swallows property writes)
/** a drawing context's measureText, at 6 px a letter */
const measureText = (t: string) => ({ width: t.length * 6 });
const ctxStub = () => {
  const calls: Record<string, number> = {};
  const ctx = new Proxy({}, { get: (_t, k: string) => k === 'measureText' ? measureText : (..._a: unknown[]) => { calls[k] = (calls[k] ?? 0) + 1; }, set: () => true }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
};

describe('StripScene', () => {
  it('loads 14 traffic cars and 3 rivals with no lights of their own; the hub shows the ten portals and no events', () => {
    const { S } = setup();
    expect(S.ais.filter(A => A.kind === 'traffic').length).toBe(14);
    expect(S.ais.filter(A => A.kind === 'rival').length).toBe(3);
    expect(cars(S.scene).length).toBe(17);
    expect(lights(S.scene)).toBe(3); // the hub's hemisphere light and sun, the rental bay's spot
    expect(S.markers.length).toBe(10); expect(S.markers.every(m => m.kind === 'portal')).toBe(true);
    expect(S.hudMarkers().length).toBe(0);
    expect(S.zone.kind).toBe('hub');
    S.dispose();
  });

  it('the traffic and the rivals are as big and as heavy as the bodies they are drawn with', () => {
    const { S } = setup(); const seen = new Set<string>(); for (const A of S.ais) { const { style } = (A.m as THREE.Object3D).userData.strip as { style: string }; seen.add(style); expect({ mass: A.mass, hull: A.hull }, `${A.kind}: ${style}`).toEqual(bodyOf(style)); }
    expect(seen.size).toBeGreaterThan(2); expect(bodyOf('truck')).not.toEqual(bodyOf('hatchback')); S.dispose();
  });
  it('on a circuit each wheel of the player\'s car finds the ground that is there; the paddock is asphalt all over', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car); const on = (x: number, z: number, h = 0) => { resetVehicle(PV, x, z, h); S.sim.drive.ground(PV); return [...PV.on]; };
    expect(on(400, 400)).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); await S.enterTrack('spa');
    const t = readTrackSync('spa'), [a, b] = t.centre.pts, L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, at = (right: number) => on(a[0] + t.offset[0] - tz * right, a[1] + t.offset[1] + tx * right, Math.atan2(tx, tz));
    expect(at(0)).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); const beside = at(t.centre.width / 2 + 3); expect(beside.every(s => s !== 'asphalt')).toBe(true); expect(PV.ground.drag).toBeGreaterThan(0); expect(PV.ground.f).toBeLessThan(1);
    S.dispose();
  });
  it('builds the rental lot and leaves the lobby camera on the bay', () => {
    const { S } = setup();
    S.load();
    expect(S.scene.getObjectByName('rentalLot')).toBeTruthy();
    const cam = new THREE.PerspectiveCamera();
    S.lobby(cam);
    expect(S.inLobby).toBe(true);
    expect(cam.position.x).toBe(RENTAL_CAM.x * WORLD_PER_M); expect(cam.position.z).toBe(RENTAL_CAM.z * WORLD_PER_M);
    const fwd = cam.getWorldDirection(new THREE.Vector3()); // looks from the camera toward the bay
    const bay = new THREE.Vector3(HUB.rental.bay.x * WORLD_PER_M, 0, HUB.rental.bay.z * WORLD_PER_M).sub(cam.position).setY(0).normalize();
    expect(fwd.setY(0).normalize().dot(bay)).toBeGreaterThan(0.5);
    S.leaveLobby(); expect(S.inLobby).toBe(false);
    S.dispose();
    expect(S.scene.getObjectByName('rentalLot')).toBeUndefined();
  });

  it('draws the AI in world units, facing -Z', () => {
    const { S } = setup(); S.update(1 / 60, true);
    const A = S.ais[0], m = A.m as THREE.Group;
    expect(m.position.x).toBeCloseTo(A.x * 2, 6); expect(m.position.z).toBeCloseTo(A.z * 2, 6);
    expect(m.rotation.y).toBeCloseTo(A.h + Math.PI, 6); expect(m.visible).toBe(true);
    S.dispose();
  });

  it('leaving the Strip in the pause after the flag still reports the run, with no card, and does not give it up', async () => {
    const seen: unknown[][] = []; let quits = 0;
    const { S, PV, car } = setup({ onResults: (...a: unknown[]) => { seen.push(a); }, onEventQuit: () => { quits++; } }); S.enter(PV, car); await S.startEvent(ev('lagoons_sprint')); const a = S.runner.active!;
    while (a.state === 'count') S.update(1 / 60, true);
    for (let s = 0; a.state === 'race'; s += 20) { const p = routePoint(a.route, Math.min(s, a.route.len)), x = Math.max(0, s - a.route.len); PV.x = p.x + p.tx * x; PV.z = p.z + p.tz * x; S.runner.update(1 / 60); }
    expect(a.pFt).not.toBeNull(); S.exit(); expect(seen).toEqual([[expect.objectContaining({ outcome: 'finished', time: a.pFt }), true]]); expect(quits).toBe(0);
    S.dispose();
  });

  it('enter / exit move the player car in and out; a drag race places its cars by lane and cleans up', async () => {
    const { S, PV, town, car } = setup();
    S.enter(PV, car); expect(car.parent).toBe(S.scene);
    await S.startEvent(ev('royal_drag'));
    const L0 = lights(S.scene);
    expect(cars(S.scene).length).toBe(17 + 3);
    for (let i = 0; i < 300; i++) S.update(1 / 60, true);
    const a = S.runner.active!, d = a.drag;
    for (const o of d.ai) {
      const m = o.m as THREE.Group, lat = (m.position.x / 2 - d.p0!.x) * d.right[0] + (m.position.z / 2 - d.p0!.z) * d.right[1];
      expect(lat).toBeCloseTo(DRAG_LANES[o.lane], 4); expect(m.visible).toBe(true);
    }
    expect(S.ais.filter(A => A.kind === 'rival').every(A => !(A.m as THREE.Group).visible)).toBe(true);
    expect(lights(S.scene)).toBe(L0); // racers' neon lights are left out
    S.exit();
    expect(car.parent).toBe(town); expect(S.runner.active).toBeNull();
    expect(cars(S.scene).length).toBe(17);
    S.dispose();
  });

  it('an exit during the outrun wind-down still gives the rival back its pace and a cooldown', async () => {
    const { startOutrun } = await import('./events');
    const { S, PV, car } = setup(); S.enter(PV, car);
    const R = S.ais.find(A => A.kind === 'rival')!;
    S.outrun = startOutrun(R, 60, 5, 1); S.outrun.state = 'done'; // decided: the 2.2 s wind-down
    S.exit();
    expect(S.outrun).toBeNull(); expect(R.vmax).toBe(16); expect(R.acc).toBe(6); expect(R.brk).toBe(8); expect(R.cool).toBe(20);
    S.dispose();
  });

  it('a circuit has the overcast day and the hub its sunny look, reflections included', async () => {
    const { OVERCAST, SKY } = await import('./park');
    const { S, PV, car } = setup(); S.enter(PV, car);
    const fog = () => (S.scene.fog as THREE.FogExp2).color.getHex(), env0 = S.scene.environment;
    expect(fog()).toBe(SKY);
    await S.enterTrack('monza');
    expect(fog()).toBe(OVERCAST);
    expect(S.scene.environment === env0).toBe(env0 === null);   // a renderer gives each look its own reflections
    S.returnToHub();
    expect(fog()).toBe(SKY); expect(S.scene.environment).toBe(env0);
    S.dispose();
  });

  it('reports the mounted circuit as drawn (the smoke checks it): its trk meshes and whether the asphalt has its picture', async () => {
    const { makeTrackLib } = await import('./trackMaterials');
    const lib = makeTrackLib((_u, ok) => ok(new THREE.Texture()), '/s/');
    const loadModel = async (url: string) => {
      const g = new THREE.Group();
      if (url.includes('tracks/')) for (const n of ['trk_asphalt', 'trk_grass']) { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()); (m.material as THREE.Material).name = n; g.add(m); }
      return g;
    };
    const { S, PV, car } = setup({ loadModel, trackLib: lib }); S.enter(PV, car);
    expect(S.circuitModel()).toBeNull();
    await S.enterTrack('monza');
    await vi.waitFor(() => expect(S.circuitModel()).toEqual({ id: 'monza', meshes: 2, asphaltMap: true }));
    S.returnToHub();
    expect(S.circuitModel()).toBeNull();
    S.dispose(); lib.dispose();
  });

  it('the cars drive with their lamps off on a circuit (a day) and glowing in the hub', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    expect(S.carLampGlow()).toBe(1);
    await S.enterTrack('monza');
    expect(S.carLampGlow()).toBe(0);
    S.returnToHub();
    expect(S.carLampGlow()).toBe(1);
    S.dispose();
  });

  it('entering a track mounts it, parks the hub traffic and places the car at the lobby', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.enterTrack('monza');
    expect(S.zone.kind).toBe('track');
    const t = S.zone.kind === 'track' ? S.zone.track : null, off = offsetOf('monza');
    expect(t!.id).toBe('monza'); expect(S.mounted).not.toBeNull();
    expect(Math.abs(PV.x - (t!.lobby.x + off[0]))).toBeLessThan(0.01); expect(Math.abs(PV.z - (t!.lobby.z + off[1]))).toBeLessThan(0.01);
    expect(car.position.x).toBeCloseTo(PV.x * WORLD_PER_M, 6);
    expect(S.ais.filter(A => A.kind === 'traffic' || A.kind === 'rival').every(A => A.parked && A.hold)).toBe(true);
    const ids = S.markers.map(m => m.id);
    for (const e of EVENTS.filter(e => e.track === 'monza')) expect(ids).toContain(e.id);
    expect(S.markers.filter(m => m.kind === 'return').length).toBe(1);
    S.update(1 / 60, true); // the traffic stays parked
    expect(S.ais.filter(A => A.kind === 'traffic' || A.kind === 'rival').every(A => A.parked)).toBe(true);
    S.dispose();
  });

  it('pressEnter at a portal enters the track', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    const [px, pz] = HUB.portals.monza; resetVehicle(PV, px, pz, 0);
    expect(S.promptText()).toBe('Enter · Royal Park');
    expect(S.pressEnter()).toBe(true);
    await S.enterTrack('monza'); // resolves once the mount (started by pressEnter) is done
    expect(S.zone.kind).toBe('track');
    S.dispose();
  });

  it("pressEnter at a drag's marker starts it as the options say: with false starts called, or not", async () => {
    for (const falseStart of [true, false]) {
      const { S, PV, car } = setup({ stage: () => 5 }); S.enter(PV, car); await S.enterTrack('monza');
      const m = S.markers.find(x => x.id === 'royal_drag')!; resetVehicle(PV, m.x, m.z, 0); expect(S.pressEnter({ falseStart })).toBe(true);
      expect(S.runner.active).toMatchObject({ type: 'drag', falseStart }); S.dispose();
    }
  });

  it('returning during a live event abandons it and restores the hub walls', async () => {
    let quits = 0;
    const { S, PV, car } = setup({ onEventQuit: () => { quits++; } }); S.enter(PV, car);
    await S.enterTrack('monza');
    await S.startEvent(ev('royal_gp'));
    expect(S.runner.active).not.toBeNull();
    S.returnToHub();
    expect(S.runner.active).toBeNull(); expect(quits).toBe(1); expect(S.zone.kind).toBe('hub'); expect(S.mounted).toBeNull();
    expect(S.ais.filter(A => A.kind === 'traffic').every(A => !A.parked)).toBe(true);
    const w = HUB.walls[0]; let k = 0, best = 0;
    for (let i = 0; i + 1 < w.length; i++) { const L = Math.hypot(w[i + 1][0] - w[i][0], w[i + 1][1] - w[i][1]); if (L > best) { best = L; k = i; } }
    const a = w[k], b = w[k + 1], tx = (b[0] - a[0]) / best, tz = (b[1] - a[1]) / best, nx = -tz, nz = tx;
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    resetVehicle(V, (a[0] + b[0]) / 2 + nx * .5, (a[1] + b[1]) / 2 + nz * .5, Math.atan2(tx, tz));
    V.vx = -nx * 5; V.vz = -nz * 5;
    expect(S.sim.collide(V)).toBeGreaterThan(0);
    S.dispose();
  });

  it('two starts while the circuit loads: only the last starts, nothing is abandoned (a guest keeps the rental), and the scene says it is starting', async () => {
    let quits = 0; const banners: string[] = [];
    const { S, PV, car } = setup({ onEventQuit: () => { quits++; }, onBanner: (t: string) => { banners.push(t); } }); S.enter(PV, car);
    expect(S.starting).toBe(false);
    const first = S.startEvent(ev('harbour_gp')), second = S.startEvent(ev('harbour_x'));   // both before Monaco is in
    expect(S.starting).toBe(true);
    await Promise.all([first, second]);
    expect(S.runner.active?.ev.id).toBe('harbour_x');
    expect(quits).toBe(0);
    expect(S.starting).toBe(false);
    expect(banners.some(t => /loading/i.test(t))).toBe(true);
    S.dispose();
  });

  it('a restart ends the run it replaces first, so that the new race begins on nothing but its own seed (a recording has it)', async () => {
    const seen: string[] = []; let S: InstanceType<typeof StripScene> | null = null;
    const s = setup({ onEventQuit: () => { seen.push('quit'); }, onBeforeStart: () => { seen.push(S!.runner.active ? 'on' : 'over'); } }); S = s.S; S.enter(s.PV, s.car);
    await S.startEvent(ev('harbour_gp')); await S.startEvent(ev('harbour_gp')); expect(seen).toEqual(['over', 'quit', 'over']); expect(S.runner.active?.state).toBe('count'); S.dispose();
  });

  it('drag and drift draw a route ribbon that cleanup removes; a lap race draws none (the circuit shows the way)', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'));
    const count = () => { let n = 0; S.scene.traverse(o => { if (o.name === 'routeRibbon') n++; }); return n; };
    expect(count()).toBe(0);
    S.runner.cleanup();
    await S.startEvent(ev('harbour_drift'));
    expect(count()).toBe(1);
    S.runner.cleanup();
    expect(count()).toBe(0);
    await S.startEvent(ev('royal_drag'));
    expect(count()).toBe(1);
    S.returnToHub();
    expect(count()).toBe(0);
    S.dispose();
  });

  it('a lap race shows no checkpoint gate or beam', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'));
    for (let i = 0; i < 600 && S.runner.active!.state !== 'race'; i++) S.update(1 / 60, true);
    expect(S.runner.active!.state).toBe('race');
    expect(S.scene.getObjectByName('cpMark')!.visible).toBe(false);
    S.dispose();
  });

  it('the gantry lamps light with the start lights and go out at the green', async () => {
    const lib = makeTrackLib((_u, ok) => ok(new THREE.Texture()), '/b/');
    const { S, PV, car } = setup({ trackLib: lib }); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'));
    const lamps = (lib.material('trk_lamps') as THREE.MeshBasicMaterial).map as THREE.DataTexture;
    const lamp = (i: number) => { const d = lamps.image.data, j = 4 * (i - 1); return (d[j] << 16) | (d[j + 1] << 8) | d[j + 2]; };
    for (let i = 0; i < 600 && (S.runner.active!.lit ?? 0) < 3; i++) S.update(1 / 60, true);
    expect(S.runner.active!.lit).toBe(3);
    expect([1, 2, 3, 4, 5].map(lamp)).toEqual([LAMP_ON, LAMP_ON, LAMP_ON, LAMP_OFF, LAMP_OFF]);
    for (let i = 0; i < 600 && S.runner.active!.state !== 'race'; i++) S.update(1 / 60, true);
    S.update(1 / 60, true);
    expect([1, 2, 3, 4, 5].map(lamp)).toEqual([LAMP_OFF, LAMP_OFF, LAMP_OFF, LAMP_OFF, LAMP_OFF]);
    S.dispose();
  });

  it('the checkpoint gate faces along the route at the next checkpoint', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_drift'));
    for (let i = 0; i < 400 && S.runner.active!.state !== 'race'; i++) S.update(1 / 60, true);
    const a = S.runner.active!; expect(a.state).toBe('race');
    const t = routePoint(a.route, a.route.cps[a.pCp % a.route.cps.length]);
    const mark = S.scene.getObjectByName('cpMark')!;
    expect(mark.visible).toBe(true);
    const want = Math.atan2(t.tx, t.tz), d = mark.rotation.y - want;
    expect(Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))).toBeLessThan(.01);
    expect(mark.getObjectByName('cpGate')).toBeDefined();
    S.dispose();
  });

  it('racers are coupes or sports cars', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'));
    const a = S.runner.active!; expect(a.racers.length).toBeGreaterThan(0);
    for (const R of a.racers) expect(['coupe', 'sports']).toContain((R.m as THREE.Object3D).userData.strip.style);
    S.dispose();
  });

  it('startEvent for an unmounted track mounts it first', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'));
    expect(S.zone.kind === 'track' && S.zone.track.id).toBe('monaco');
    expect(S.runner.active!.ev.id).toBe('harbour_gp');
    S.dispose();
  });

  it('the map draws for both zones', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    const h = ctxStub(); S.drawMapInto(h.ctx, 300, 300); expect(h.calls.stroke).toBeGreaterThanOrEqual(1);
    await S.enterTrack('monza');
    const t = ctxStub(); S.drawMapInto(t.ctx, 300, 300); expect(t.calls.stroke).toBeGreaterThanOrEqual(1);
    S.dispose();
  });

  it('setGps in the hub routes to the portal', () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    S.setGps(ev('royal_gp'));
    expect(S.gpsTarget!.target).toEqual(HUB.portals.monza); expect(S.gpsTarget!.path.length).toBeGreaterThanOrEqual(2);
    S.dispose();
  });

  it('the ribbon on the tarmac, the map and the arrow show one way, from the car to the portal, less what is already driven', () => {
    const { S, PV, car } = setup(); S.enter(PV, car); S.setGps(ev('mountain_gp')); // to Bathurst, round the rings between
    const ribbon = () => S.scene.children.find(o => o.name === 'gpsRibbon') as THREE.Mesh | undefined;
    /** the ribbon's pieces that are drawn, each from the middle of its near edge to the middle of its far one, in metres (they run .55 m past both ends) */
    const pieces = () => { const g = ribbon()!.geometry, p = g.getAttribute('position'), mid = (i: number): [number, number] => [(p.getX(i) + p.getX(i + 1)) / 2 / WORLD_PER_M, (p.getZ(i) + p.getZ(i + 1)) / 2 / WORLD_PER_M]; const out: [number, number][][] = []; for (let k = g.drawRange.start / 6; k < g.index!.count / 6; k++) out.push([mid(k * 4), mid(k * 4 + 2)]); return out; };
    const near = (a: number[], b: number[], d: number) => expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(d);
    const all = pieces().length; let seen = Infinity;
    for (const f of [0, .3, .7, .9]) {
      const way = S.gpsTarget!.way, L = way.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - way[i][0], q[1] - way[i][1]), 0);
      let s = f * L, i = 1; for (; i < way.length - 1; i++) { const d = Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]); if (s <= d) break; s -= d; }
      const d = Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]), x = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * s / d, z = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * s / d;
      resetVehicle(PV, x, z, 0); S.update(1 / 60, true);
      const g = S.gpsTarget!, P = pieces(), calls: unknown[][] = [], map = new Proxy({}, { get: (_t, k: string) => k === 'measureText' ? measureText : (...a: unknown[]) => { calls.push([k, ...a]); }, set: () => true }) as unknown as CanvasRenderingContext2D;
      near(g.path[0], [x, z], 1e-6); near(g.path[g.path.length - 1], HUB.portals.bathurst, 1e-6); // the way: from the car to the portal
      expect(P.length).toBe(g.path.length - 1); near(P[0][0], g.path[0], .6); near(P[P.length - 1][1], HUB.portals.bathurst, .6); P.forEach((q, k) => near(q[1], g.path[k + 1], .6)); // the ribbon: the same
      S.drawMapInto(map, 800, 600); const at = calls.findIndex(c => c[0] === 'moveTo' && c[1] === g.path[0][0] && c[2] === g.path[0][1]); expect(at).toBeGreaterThan(-1); // the map: the same
      expect(calls.slice(at + 1, at + g.path.length).map(c => [c[0], c[1], c[2]])).toEqual(g.path.slice(1).map(q => ['lineTo', q[0], q[1]]));
      expect(Math.min(...g.path.slice(1).map((q, k) => { const [ax, az] = g.path[k], t = Math.max(0, Math.min(1, ((g.aim[0] - ax) * (q[0] - ax) + (g.aim[1] - az) * (q[1] - az)) / ((q[0] - ax) ** 2 + (q[1] - az) ** 2))); return Math.hypot(ax + (q[0] - ax) * t - g.aim[0], az + (q[1] - az) * t - g.aim[1]); }))).toBeLessThan(1e-6); // the arrow points along it
      expect(P.length).toBeLessThanOrEqual(seen); seen = P.length;
    }
    expect(all).toBeGreaterThan(1); expect(seen).toBe(1); expect(S.gpsTarget!.way.length - 1).toBe(all); // cut, not planned again
    S.dispose();
  });

  it('the GPS stays until Enter works at the portal, 11 m from it', () => {
    const { S, PV, car } = setup(); S.enter(PV, car); S.setGps(ev('royal_gp')); const [x, z] = HUB.portals.monza;
    resetVehicle(PV, x, z + 11.5, Math.PI); S.update(1 / 60, true); expect(S.gpsTarget).not.toBeNull(); expect(S.promptText()).toBe('');
    resetVehicle(PV, x, z + 10.9, Math.PI); S.update(1 / 60, true); expect(S.gpsTarget).toBeNull(); expect(S.promptText()).toBe('Enter · Royal Park');
    expect(S.scene.children.some(o => o.name === 'gpsRibbon')).toBe(false);
    S.dispose();
  });

  it('a portal says what kinds of race it has, or the stage it opens at, in the player\'s language; so does the Enter prompt', () => {
    let stage = 1; const { S, PV, car } = setup({ stage: () => stage, lang: () => 'es' }); S.enter(PV, car);
    expect(S.signOf('monza')).toEqual(['Parque Real', 'Arrancones', false]); expect(S.signOf('spa')).toEqual(['Ardenas', 'Etapa 5', true]);
    const at = (id: string) => { const [x, z] = HUB.portals[id]; resetVehicle(PV, x, z, 0); return S.promptText(); };
    expect(at('monza')).toBe('Enter · Royal Park'); expect(at('spa')).toBe('Enter · Ardennes · races from stage 5');
    expect(promptLine('es', at('spa'))).toBe('Ardenas · carreras desde la etapa 5'); expect(promptLine('en', at('spa'))).toBe('Ardennes · races from stage 5');
    stage = 5; expect(S.signOf('spa')).toEqual(['Ardenas', 'Circuito · Sprint', false]); expect(at('spa')).toBe('Enter · Ardennes');
    S.dispose();
  });

  it('on the big map a portal\'s name and its races stand clear of its square, however the context was left; where it is small, those of the chosen one alone', () => {
    const { S, PV, car } = setup({ stage: () => 1 }); S.enter(PV, car); S.toggleMap(true); S.mapSel = S.mapItems().findIndex(i => i.ev?.id === 'royal_drag'); const [x, z] = HUB.portals.monza;
    for (const [w, h, all] of [[1120, 526, true], [1900, 960, true], [844, 286, false]] as const) {
      const said = new Map<string, { y: number; px: number; base: unknown }>(), sq: number[][] = [], o: Record<string, unknown> = { textBaseline: 'top' }; // as the HUD leaves it
      S.drawMapInto(new Proxy(o, { get: (_t, k: string) => k === 'fillText' ? (t: string, _x: number, y: number) => { said.set(t, { y, px: Number(/([\d.]+)px/.exec(String(o.font))![1]), base: o.textBaseline }); } : k === 'fillRect' ? (...a: number[]) => { sq.push(a); } : k === 'measureText' ? measureText : k in o ? o[k] : () => {}, set: (_t, k: string, v) => { o[k] = v; return true; } }) as unknown as CanvasRenderingContext2D, w, h);
      const box = sq.find(q => Math.abs(q[0] + q[2] / 2 - x) < 1e-6 && Math.abs(q[1] + q[3] / 2 - z) < 1e-6)!, name = said.get('Royal Park')!, races = said.get('Drag')!; expect([name.base, races.base]).toEqual(['alphabetic', 'alphabetic']);
      expect(name.y + .25 * name.px).toBeLessThan(box[1]); expect(races.y - .8 * races.px).toBeGreaterThan(box[1] + box[3]); expect(said.has('Harbour')).toBe(all);
    }
    S.dispose();
  });

  it('on the big map every name can be read: edged in the dark, for it may lie on a road, and whole on the screen however narrow that is', () => {
    const { S, PV, car } = setup(); S.enter(PV, car); S.toggleMap(true); S.mapSel = S.mapItems().findIndex(i => i.ev?.id === 'royal_drag'); const R = S.ais.find(A => A.kind === 'rival')!; for (const A of S.ais) if (A !== R) parkAI(A);
    for (const [w, h] of [[375, 627], [320, 528], [844, 350], [1366, 728]] as const) for (const [x, z] of HUB.roads[0].pts.filter((_, i) => i % 9 === 0)) {
      R.parked = false; R.x = x; R.z = z; let sc = 1, ox = 0, edge = ''; const o: Record<string, unknown> = {}, cut: string[] = [], bare: string[] = []; let said = 0;
      const g = new Proxy(o, { get: (_t, k: string) => k === 'translate' ? (a: number) => { if (!ox) ox = a; } : k === 'scale' ? (a: number) => { sc = a; } : k === 'measureText' ? (t: string) => ({ width: t.length * 6 / sc }) : k === 'strokeText' ? (t: string) => { edge = t; } : k === 'fillText' ? (t: string, at: number) => { if (edge !== t) bare.push(t); if (t.includes('©')) return; said++; const m = ox + at * sc, hw = t.length * 3; if (m - hw < 0 || m + hw > w) cut.push(`${t} at ${(m - hw).toFixed(0)} to ${(m + hw).toFixed(0)} of ${w}`); } : k in o ? o[k] : () => {}, set: (_t, k: string, v) => { o[k] = v; return true; } });
      S.drawMapInto(g as unknown as CanvasRenderingContext2D, w, h); expect(cut).toEqual([]); expect(bare).toEqual([]); expect(said).toBeGreaterThanOrEqual(3); // (the chosen portal's two and the rival's)
    }
    S.dispose();
  });

  it('R on the paddock\'s apron stops the car where it stands; on the loop it goes back to the road', () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    for (const A of S.ais) parkAI(A); resetVehicle(PV, 60, 40, 1); PV.vx = 9; S.snap(); expect([PV.x, PV.z, PV.h, PV.vx]).toEqual([60, 40, 1, 0]);
    const p = routePoint(roadRoute(HUB.roads[0]), 300); resetVehicle(PV, p.x + p.tz * 20, p.z - p.tx * 20, 0); S.snap(); expect(Math.hypot(PV.x - p.x, PV.z - p.z)).toBeLessThan(3.5);
    S.dispose();
  });

  it('a circuit hides the hub scenery (ribbons, portals, rental lot) and the paddock shows it again', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    const hub = S.hub!, portals = hub.markers.filter(m => m.kind === 'portal'), lot = S.scene.getObjectByName('rentalLot')!;
    expect(hub.roads.visible).toBe(true); expect(portals.every(m => m.ring.visible)).toBe(true);
    await S.enterTrack('monza');
    expect(hub.roads.visible).toBe(false); expect(lot.visible).toBe(false);
    expect(portals.every(m => !m.ring.visible && !m.beam.visible)).toBe(true);
    S.update(1 / 60, true); // the circuit's markers are updated, the hub's stay hidden
    expect(portals.every(m => !m.ring.visible)).toBe(true);
    S.returnToHub();
    expect(hub.roads.visible).toBe(true); expect(lot.visible).toBe(true);
    expect(portals.every(m => m.ring.visible && m.beam.visible)).toBe(true);
    S.dispose();
  });

  it('onZone fires on a circuit entry and on the way back, with the player\'s vehicle', async () => {
    const zones: string[] = [];
    const S = new StripScene({ onBanner: () => {}, onSfx: () => {}, loadModel: null, stage: () => 5, onZone: (z, V) => { zones.push(z.kind === 'track' ? z.track.id : 'hub'); expect(V).toBe(PV); },
      fetchTrack: async url => readTrackSync(url.match(/tracks\/(\w+)\.json/)![1]) });
    const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h);
    S.enter(PV, new THREE.Group());
    await S.enterTrack('monza'); S.returnToHub();
    expect(zones).toEqual(['monza', 'hub']);
    S.dispose();
  });

  it('an exit while the circuit is still loading leaves the hub as it was and starts nothing', async () => {
    forgetTrack('monza');
    const slow = (url: string) => new Promise<ReturnType<typeof readTrackSync>>(res => setTimeout(() => res(readTrackSync(url.match(/tracks\/(\w+)\.json/)![1])), 50));
    const S = new StripScene({ onBanner: () => {}, onSfx: () => {}, loadModel: null, stage: () => 5, fetchTrack: slow });
    S.load();
    try {
      const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h);
      S.enter(PV, new THREE.Group());
      const p = S.enterTrack('monza'), q = S.startEvent(ev('royal_gp'));
      S.exit();
      await p; await q;
      expect(S.zone.kind).toBe('hub'); expect(S.mounted).toBeNull(); expect(S.runner.active).toBeNull();
      expect(S.hub!.roads.visible).toBe(true);
      expect(Math.abs(PV.x - STRIP_SPAWN.x)).toBeLessThan(0.01); // the car was not moved to the circuit
    } finally { S.dispose(); readTrackSync('monza'); }
  });

  it('the map credits OpenStreetMap in both zones', async () => {
    const { OSM_CREDIT } = await import('./scene');
    const texts: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k: string) => k === 'measureText' ? measureText : k === 'fillText' ? (t: string) => { texts.push(t); } : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
    const { S, PV, car } = setup(); S.enter(PV, car);
    S.drawMapInto(ctx, 300, 300); expect(texts).toContain(OSM_CREDIT);
    texts.length = 0; await S.enterTrack('monza');
    S.drawMapInto(ctx, 300, 300); expect(texts).toContain(OSM_CREDIT);
    expect(OSM_CREDIT).toBe('Map data © OpenStreetMap contributors (ODbL)');
    S.dispose();
  });

  it('exit from a track returns home first', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.enterTrack('monza');
    S.exit();
    expect(S.zone.kind).toBe('hub'); expect(S.mounted).toBeNull();
    S.dispose();
  });

  describe('a circuit that fails to load', () => {
    const failing = () => {
      const bad: [string, boolean | undefined][] = [];
      const S = new StripScene({ onBanner: (t, b) => { bad.push([t, b]); }, onSfx: () => {}, loadModel: null, stage: () => 5, fetchTrack: async () => { throw new Error('offline'); } });
      S.load(); forgetTrack('monza');
      const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h);
      S.enter(PV, new THREE.Group());
      return { S, bad };
    };
    it('keeps the hub and shows a banner', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { S, bad } = failing();
      try {
        await S.enterTrack('monza');
        expect(S.zone.kind).toBe('hub'); expect(S.mounted).toBeNull();
        expect(bad).toContainEqual(['Could not load the circuit', true]);
      } finally { warn.mockRestore(); S.dispose(); readTrackSync('monza'); }
    });
    it('startEvent on a circuit that fails to load starts nothing', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { S } = failing();
      try {
        await S.startEvent(ev('royal_gp'));
        expect(S.runner.active).toBeNull(); expect(S.zone.kind).toBe('hub');
      } finally { warn.mockRestore(); S.dispose(); readTrackSync('monza'); }
    });
  });
});

describe('a challenge in the scene: the other cars are people', () => {
  type Pose = { t: number; x: number; z: number; h: number; v: number; s: number; sc: number };
  const others = [{ id: 'p2', name: 'Ana', slot: 0, color: '#ffd23f', style: 'hatchback' }, { id: 'p3', name: 'Bo', slot: 1, color: '#2a9df4', style: 'hatchback' }];
  const field = (over: object = {}) => ({ slot: 2, others, goAt: () => null as number | null, now: () => 0, ...over });

  it('a challenge puts only the people on the grid, in the car the room lends', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('royal_drag'), { net: field() });
    expect(cars(S.scene).length).toBe(17 + 2); // no computer car beside them
    const racers = S.runner.active!.racers;
    expect(racers.map(r => r.name)).toEqual(['Ana', 'Bo']);
    expect(racers.map(r => (r.m as THREE.Group).userData.strip.style)).toEqual(['hatchback', 'hatchback']); // the body asked for, not a racer's random one
    S.exit();
    expect(cars(S.scene).length).toBe(17);
    S.dispose();
  });

  it('the other racers are drawn from their poses; one with no pose yet stays on its grid place', async () => {
    const poses: Record<string, Pose | null> = { p2: null, p3: null };
    const { S, PV, car } = setup({ remotePose: (pid: string) => poses[pid] ?? null, remoteQuiet: (pid: string) => poses[pid] ? 40 : null }); S.enter(PV, car); let clock = 0;
    await S.startEvent(ev('harbour_gp'), { net: field({ now: () => clock }) });
    const [ana, bo] = S.runner.active!.racers, m = ana.m as THREE.Group, bm = bo.m as THREE.Group;
    const boAt = [bo.x, bo.z];
    poses.p2 = { t: 0, x: PV.x + 10, z: PV.z + 30, h: 1, v: 20, s: 77, sc: 5 };
    S.update(1 / 60, true);
    expect(m.position.x).toBeCloseTo((PV.x + 10) * 2, 6); expect(m.position.z).toBeCloseTo((PV.z + 30) * 2, 6);
    expect(m.rotation.y).toBeCloseTo(1 + Math.PI, 6); expect(m.visible).toBe(true);
    expect([ana.s, ana.score, ana.v]).toEqual([77, 5, 20]); // the standings and the minimap read these
    expect([bo.x, bo.z]).toEqual(boAt);
    expect(bm.position.x).toBeCloseTo(boAt[0] * 2, 6); expect(bm.position.z).toBeCloseTo(boAt[1] * 2, 6); expect(bm.visible).toBe(true);
    // nothing at all from Bo's page since the green light is as quiet as a page that stopped: see-through after a second, gone after four, and marked in the tower
    const a = S.runner.active!; expect([ana.quiet, bo.quiet]).toEqual([40, undefined]);
    const looks = () => { S.drawField(m.position, true); return S.fieldLooks(); }; expect(looks()).toEqual(['near', 'near']);
    a.go = 1000; clock = 400; S.update(1 / 60, true); expect(bo.quiet).toBe(0); expect(looks()).toEqual(['near', 'near']); // the green is named, and still to come
    a.state = 'race'; clock = 6000; S.update(1 / 60, true); expect(ana.quiet).toBe(40); expect(bo.quiet).toBe(5000); expect(looks()).toEqual(['near', 'none']);
    a.state = 'done'; S.update(1 / 60, true); expect(looks()).toEqual(['near', 'none']); // and is not back on the grid for a driver who is home
    a.state = 'count'; a.go = null; S.update(1 / 60, true); expect(looks()).toEqual(['near', 'near']);
    // a racer who is home rolls on from its poses, but its distance and score are the ones it finished with
    S.runner.remoteDone('p2', 31.2);
    poses.p2 = { t: 0, x: PV.x + 12, z: PV.z + 40, h: 1, v: 10, s: 99, sc: 9 };
    S.update(1 / 60, true);
    expect(m.position.z).toBeCloseTo((PV.z + 40) * 2, 6);
    expect([ana.s, ana.score]).toEqual([77, 5]);
    // one who is out of the race leaves the track, whatever arrives late
    S.runner.remoteDone('p3', null);
    poses.p3 = { t: 0, x: PV.x, z: PV.z + 5, h: 0, v: 30, s: 50, sc: 0 };
    S.update(1 / 60, true);
    expect(bm.visible).toBe(false);
    S.dispose();
  });

  it('people do not collide: a car on top of the player moves nobody', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp'), { net: field() });
    const ana = S.runner.active!.racers[0];
    ana.x = PV.x; ana.z = PV.z + 1; ana.h = PV.h; // overlapping: against the computer this is a crash
    const at = [PV.x, PV.z, ana.x, ana.z];
    expect(S.sim.collide(PV)).toBe(0);
    expect([PV.x, PV.z, ana.x, ana.z]).toEqual(at);
    S.dispose();
  });

  /** the driving camera `back` metres behind the player and `up` over the road, looking the way the car points */
  const behind = (PV: { x: number; z: number; h: number }, back = 6, up = 2.6) => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, .1, 4000), sx = Math.sin(PV.h), cz = Math.cos(PV.h);
    cam.position.set((PV.x - sx * back) * WORLD_PER_M, up * WORLD_PER_M, (PV.z - cz * back) * WORLD_PER_M); cam.lookAt(PV.x * WORLD_PER_M, 1 * WORLD_PER_M, PV.z * WORLD_PER_M); return cam;
  };
  it("the others' names stand over their cars on the screen, in the colour and by the number of the grid", async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    const named = [{ ...others[0], slot: 0 }, { ...others[1], slot: 3 }], view = { w: 1280, h: 656, top: 64 };
    await S.startEvent(ev('harbour_gp'), { net: field({ others: named }) });
    const [ana, bo] = S.runner.active!.racers, ahead = (R: { x: number; z: number }, f: number, right: number) => { R.x = PV.x + Math.sin(PV.h) * f - Math.cos(PV.h) * right; R.z = PV.z + Math.cos(PV.h) * f + Math.sin(PV.h) * right; };
    ahead(ana, 20, 2); ahead(bo, 40, -6);
    const cam = behind(PV); expect(S.labels(cam, view)).toEqual([]); // before the first frame is drawn nobody has a look yet
    S.update(1 / 60, true); ahead(ana, 20, 2); ahead(bo, 40, -6); S.drawField(cam.position, true);
    const [a, b] = S.labels(cam, view);
    expect([a.num, a.name, a.color, b.num, b.name]).toEqual(['1', others[0].name, others[0].color, '4', others[1].name]);
    expect(a.x).toBeGreaterThan(640); expect(b.x).toBeLessThan(640);               // on their own side of the road
    // the same place through the camera's own projection, moved up by what the canvas starts under the page's top
    const at = new THREE.Vector3(ana.x * WORLD_PER_M, 1.9 * WORLD_PER_M, ana.z * WORLD_PER_M).project(cam);
    expect(a.x).toBeCloseTo((at.x + 1) / 2 * 1280, 4); expect(a.y).toBeCloseTo((1 - at.y) / 2 * 720 - 64, 4);
    expect(a.scale).toBe(1); expect(b.scale).toBeLessThan(1);
    ahead(ana, -30, 0); expect(S.labels(cam, view).map(l => l.num)).toEqual(['4']);  // behind the camera
    S.runner.remoteDone('p3', null); S.update(1 / 60, true); S.drawField(cam.position, true);
    expect(S.labels(cam, view)).toEqual([]);                                        // and none over a car that has left
    S.dispose();
  });
  it('against the computer nobody has a name over their car, and a room without a DOM draws them the same', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car);
    await S.startEvent(ev('harbour_gp')); S.update(1 / 60, true);
    expect(S.labels(behind(PV), { w: 1280, h: 656, top: 64 })).toEqual([]);
    S.dispose();
  });

  it("the player's finish is passed on once, at the line", async () => {
    let n = 0, clock = 0;
    const { S, PV, car } = setup({ onPlayerFinish: () => { n++; } }); S.enter(PV, car);
    await S.startEvent(ev('royal_drag'), { net: field({ goAt: () => 0, now: () => clock }) });
    clock = 100; S.update(1 / 60, true); // the green light has passed: racing
    const a = S.runner.active!, d = a.drag;
    expect(a.state).toBe('race'); expect(n).toBe(0);
    resetVehicle(PV, d.p0!.x + d.fwd[0] * (a.route.len + 1), d.p0!.z + d.fwd[1] * (a.route.len + 1), d.dir);
    clock = 15_000; S.update(1 / 60, true);
    expect(a.state).toBe('done'); expect(n).toBe(1);
    for (let i = 0; i < 120; i++) S.update(1 / 60, true);
    expect(n).toBe(1);
    S.dispose();
  });
});

describe('practice goals', () => {
  /** put the player's car at (x, z) doing u, and draw a frame */
  const at = (S: InstanceType<typeof StripScene>, PV: ReturnType<typeof makeVehicle>, x: number, z: number, u = 0) => { PV.x = x; PV.z = z; PV.u = u; S.draw(1 / 60, true); };
  const pass = (S: InstanceType<typeof StripScene>, PV: ReturnType<typeof makeVehicle>) => {
    const { START, LINE, BOX, GATES } = WARM; for (let d = 0; d <= LINE; d += 2) at(S, PV, START.x, START.z + d, 12); at(S, PV, BOX.x, BOX.z, 0); at(S, PV, -110, 118, 6);
    for (const [x, z] of GATES) { at(S, PV, x, z + 3, 6); at(S, PV, x, z - 1, 6); } at(S, PV, START.x, START.z, 5);
  };
  it('are the first things on the map, in the driver\'s language, and lead the way there; on a circuit there are none', async () => {
    const { S, PV, car } = setup(); S.enter(PV, car); const names = S.mapItems().map(i => i.n); expect(names.slice(0, 3)).toEqual(['Clear GPS', 'Warm-up', 'First lap']); expect(names.slice(1, 3).map(n => say('es', n))).toEqual(['Calentamiento', 'Primera vuelta']);
    S.toggleMap(true); S.mapSel = 1; S.mapActivate(); expect(S.gpsTarget).toMatchObject({ target: [WARM.START.x, WARM.START.z], label: 'Warm-up' }); expect(S.mapOpen).toBe(false);
    S.setGps(ev('harbour_drift')); expect(S.gpsTarget!.label).toMatch(/^DRIFT/); await S.enterTrack('monza'); expect(S.mapItems().some(i => i.goal)).toBe(false); S.goTo('warmup'); expect(S.gpsTarget).toBeNull();
    expect(S.scene.getObjectByName('warmup')!.visible).toBe(true); S.draw(1 / 60, true); expect(S.scene.getObjectByName('warmup')!.visible).toBe(false); S.dispose();
  });
  it('the warm-up: Enter in its ring, stage by stage to the end, a second pass beside the first line, then the first lap; nothing is recorded', () => {
    const heard: string[] = [], note = (n: string) => () => { heard.push(n); }, { S, PV, car, banners } = setup({ onEventStart: note('start'), onResults: note('results'), onBeforeStart: note('before'), onMark: note('mark'), onOutrun: note('outrun'), onPlayerFinish: note('finish') }); S.enter(PV, car);
    at(S, PV, WARM.START.x + 4, WARM.START.z - 3); PV.h = 2; expect(S.promptText()).toBe('Enter · Warm-up · free'); expect(promptLine('es', S.promptText())).toBe('Calentamiento · gratis');
    expect(S.pressEnter()).toBe(true); expect([PV.x, PV.z, PV.h, PV.u]).toEqual([WARM.START.x, WARM.START.z, WARM.START.h, 0]); expect(S.promptText()).toBe('');
    pass(S, PV); expect(banners.slice(0, 5)).toEqual(['Full throttle to the white line', 'Brake: stop inside the box', 'Off again: between the cones', 'Back to the ring', banners[4]]); expect(banners[4]).toMatch(/^First pass \d+\.\d s$/); expect(say('es', banners[4])).toMatch(/^Primera pasada \d+\.\d s$/);
    expect(S.scene.getObjectByName('firstLine')).toBeDefined(); expect(S.promptText()).toBe('Enter · Second pass, beside your first line'); expect(S.pressEnter()).toBe(true); expect(S.scene.getObjectByName('firstLine')).toBeDefined();
    pass(S, PV); const last = banners[banners.length - 1]; expect(last).toMatch(/^Second pass [\d.]+ s · first [\d.]+ s$/); expect(say('es', last)).toMatch(/^Segunda pasada [\d.]+ s · primera [\d.]+ s$/); expect(S.scene.getObjectByName('firstLine')).toBeUndefined();
    expect(S.gpsTarget).toMatchObject({ target: LAP[0], label: 'First lap' }); expect(S.runner.active).toBeNull(); expect(heard).toEqual([]);
    for (const line of banners) expect(say('es', line), line).not.toBe(line); S.dispose();
  });
  it('a pass\'s result goes after a few seconds, wherever the driver is by then: on a phone no Enter button shows under a banner', () => {
    const { S, PV, car, banners } = setup(), last = () => banners[banners.length - 1], wait = (s: number) => { for (let i = 0; i < s * 60; i++) S.draw(1 / 60, true); }; S.enter(PV, car);
    at(S, PV, WARM.START.x, WARM.START.z); S.pressEnter(); pass(S, PV); expect(last()).toMatch(/^First pass/); wait(WARM.TOLD_S - .5); expect(last()).toMatch(/^First pass/); wait(1); expect(last()).toBe(''); expect(S.promptText()).toBe('Enter · Second pass, beside your first line');
    S.pressEnter(); wait(WARM.TOLD_S + 1); expect(last()).toBe('Full throttle to the white line'); // what to do next is not cut short
    pass(S, PV); expect(last()).toMatch(/^Second pass/); at(S, PV, -20, 30, 10); wait(WARM.TOLD_S); expect(last()).toBe(''); expect(S.gpsTarget!.label).toBe('First lap'); S.dispose();
    const b = setup(); b.S.enter(b.PV, b.car); at(b.S, b.PV, WARM.START.x, WARM.START.z); b.S.pressEnter(); pass(b.S, b.PV); b.S.exit(); expect(b.banners[b.banners.length - 1]).toBe(''); b.S.dispose(); // nor does it follow them out of the Strip
  });
  it('after the box the GPS leads through the gates that are left and home, on the first pass; the ring shows again for the way back', () => {
    const { S, PV, car } = setup(), { START, LINE, BOX, GATES } = WARM, ring = () => S.scene.getObjectByName('warmup')!.children[0].visible, through = (g: readonly number[]) => S.gpsTarget!.path.slice(1).some((q, i) => { const p = S.gpsTarget!.path[i], t = (g[1] - p[1]) / (q[1] - p[1]); return t >= 0 && t <= 1 && Math.abs(p[0] + (q[0] - p[0]) * t - g[0]) < 1; }); S.enter(PV, car);
    at(S, PV, START.x, START.z); expect(ring()).toBe(true); S.pressEnter(); at(S, PV, START.x, START.z + LINE, 12); expect([ring(), S.gpsTarget]).toEqual([false, null]); at(S, PV, BOX.x, BOX.z, 0); expect(S.gpsTarget).toMatchObject({ target: [START.x, START.z], label: 'Warm-up' }); for (const g of GATES) expect(through(g)).toBe(true);
    for (const [x, z] of GATES.slice(0, 2)) { at(S, PV, x, z + 2, 6); at(S, PV, x, z - 1, 6); } for (let i = 0; i < 90; i++) at(S, PV, -100, 80, 3); expect(through(GATES[1])).toBe(false); for (const g of GATES.slice(2)) expect(through(g)).toBe(true); // strayed after two of them
    for (const [x, z] of GATES.slice(2)) { at(S, PV, x, z + 2, 6); at(S, PV, x, z - 1, 6); } expect(ring()).toBe(true); at(S, PV, START.x, START.z + 10, 5); expect(S.gpsTarget).toBeNull(); at(S, PV, START.x, START.z, 5);
    S.pressEnter(); at(S, PV, START.x, START.z + LINE, 12); at(S, PV, BOX.x, BOX.z, 0); expect(S.gpsTarget).toBeNull(); S.dispose(); // the second pass has the first one's line
    const b = setup(); b.S.enter(b.PV, b.car); at(b.S, b.PV, START.x, START.z); b.S.pressEnter(); at(b.S, b.PV, START.x, START.z + LINE, 12); at(b.S, b.PV, BOX.x, BOX.z, 0); at(b.S, b.PV, -20, 30, 10); expect(b.S.gpsTarget).toBeNull(); b.S.dispose(); // given up: the way goes with it
  });
  it('driving off ends it: the cones stand again, the first line goes, and it can be begun anew', () => {
    const { S, PV, car, banners } = setup(); S.enter(PV, car); at(S, PV, WARM.START.x, WARM.START.z); S.pressEnter(); pass(S, PV); S.pressEnter(); at(S, PV, WARM.START.x, WARM.START.z + 20, 10); at(S, PV, -20, 30, 10);
    expect(banners[banners.length - 1]).toBe('Warm-up ended'); expect(S.scene.getObjectByName('firstLine')).toBeUndefined(); at(S, PV, WARM.START.x, WARM.START.z); expect(S.promptText()).toBe('Enter · Warm-up · free');
    S.pressEnter(); S.exit(); expect(banners[banners.length - 1]).toBe('Warm-up ended'); S.dispose();
  });
  it('a cone that is hit falls, once', () => {
    const { S, PV, car } = setup(); S.enter(PV, car); at(S, PV, WARM.START.x, WARM.START.z); S.pressEnter(); const cones = S.scene.getObjectByName('warmup')!.children.find(o => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh, up = new THREE.Matrix4(), now = new THREE.Matrix4(); cones.getMatrixAt(0, up);
    const [x, z] = CONES[0]; at(S, PV, x, z, 5); cones.getMatrixAt(0, now); expect(now.equals(up)).toBe(false); expect(new THREE.Vector3(0, 1, 0).transformDirection(now).y).toBeLessThan(1e-6); at(S, PV, x, z + .5, 5); const then = new THREE.Matrix4(); cones.getMatrixAt(0, then); expect(then.equals(now)).toBe(true); S.dispose();
  });
  it('the first lap goes from leg to leg round the loop and ends at the ring', () => {
    const { S, PV, car, banners } = setup(); S.enter(PV, car); S.goTo('lap'); for (const [i, p] of LAP.entries()) { expect(S.gpsTarget).toMatchObject({ target: p, label: 'First lap' }); at(S, PV, p[0], p[1], 10); expect(!!S.gpsTarget).toBe(i < LAP.length - 1); }
    expect(banners[banners.length - 1]).toBe('First lap done: the races are on the map'); S.dispose();
  });
  it('costs at most six draw calls in the hub and few triangles', () => {
    const { S, PV, car } = setup(); S.enter(PV, car); S.draw(1 / 60, true); let calls = 0, tris = 0; S.scene.getObjectByName('warmup')!.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh && !(o as THREE.Sprite).isSprite) return; calls++; const g = m.geometry; tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3 * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1); });
    expect(calls).toBeLessThanOrEqual(5); expect(tris).toBeLessThan(1500); S.dispose(); // (and the first pass's line)
  });
});

describe('a circuit on its way', () => {
  const box = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())); return g; };
  /** a Strip whose files come when they are let through */
  function slow(o: { model?: 'fails' | 'waits' | 'comes'; extra?: object } = {}) {
    const said: [string, boolean, boolean][] = [], asked: string[] = []; let come!: () => void; const gate = new Promise<void>(r => { come = r; });
    const S = new StripScene({ onBanner: (t, bad, hold) => { said.push([t, !!bad, !!hold]); }, onSfx: () => {}, stage: () => 5, trackLib: null, assetBase: undefined, ...o.extra,
      loadModel: async (url: string) => { asked.push(url); if (url.includes('tracks/')) { if (o.model === 'fails') throw new Error('gone'); if (o.model === 'waits') await gate; } return box(); },
      fetchTrack: async (url: string) => { asked.push(url); return readTrackSync(url.match(/tracks\/(\w+)\.json/)![1]); } } as ConstructorParameters<typeof StripScene>[0]);
    S.load(); const PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, STRIP_SPAWN.x, STRIP_SPAWN.z, STRIP_SPAWN.h);
    const town = new THREE.Scene(), car = new THREE.Group(); town.add(car); S.enter(PV, car); return { S, PV, said, asked, come, of: (id: string) => asked.filter(u => u.includes('tracks/' + id)).length };
  }
  it('fetched ahead, it is not fetched again to enter it, and asking twice is asking once', async () => {
    forgetTrack('monza'); const { S, of } = slow(); const a = S.preload('monza'); expect(S.preload('monza')).toBe(a); expect(await a).toBe(true); const n = of('monza'); expect(n).toBe(2);
    await S.enterTrack('monza'); await S.mounted!.modelReady; expect(of('monza')).toBe(n); expect(S.zone.kind).toBe('track'); S.dispose();
  });
  it('driving up to a portal fetches its circuit; the others stay where they are', async () => {
    forgetTrack('suzuka'); const { S, PV, of, asked } = slow(), [x, z] = HUB.portals.suzuka;
    PV.x = x; PV.z = z + 45; for (let i = 0; i < 40; i++) S.draw(1 / 60, true); expect(asked.filter(u => u.includes('tracks/'))).toHaveLength(0);
    PV.z = z + 25; for (let i = 0; i < 40; i++) S.draw(1 / 60, true); await vi.waitFor(() => expect(of('suzuka')).toBe(2)); expect(new Set(asked.filter(u => u.includes('tracks/')).map(u => u.match(/tracks\/(\w+)/)![1]))).toEqual(new Set(['suzuka'])); S.dispose();
  });
  it('a circuit that could not be fetched is asked for once by a car that stands at its gate, and again when it comes back', async () => {
    forgetTrack('suzuka'); const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), { S, PV, asked } = slow({ model: 'fails' }), [x, z] = HUB.portals.suzuka, models = () => asked.filter(u => u.includes('tracks/suzuka.glb')).length;
    const stand = async (at: number) => { PV.x = x; PV.z = z + at; for (let i = 0; i < 300; i++) { S.draw(1 / 60, true); if (i % 30 === 0) await new Promise(r => setTimeout(r)); } };
    await stand(20); expect(models()).toBe(1); await stand(45); expect(models()).toBe(1); await stand(20); expect(models()).toBe(2); S.dispose(); warn.mockRestore();
  });
  it('the count waits for the scenery, and its line stays up until then', async () => {
    const { S, said, come } = slow({ model: 'waits' }), p = S.startEvent(ev('royal_gp')); await vi.waitFor(() => expect(S.zone.kind).toBe('track'));
    expect(S.starting).toBe(true); expect(S.runner.active).toBeNull(); expect(said).toEqual([['Loading the circuit…', false, true]]);
    come(); await p; expect(S.runner.active?.state).toBe('count'); expect(said[1]).toEqual(['', false, false]); S.dispose();
  });
  it('scenery that does not come holds a race back for eight seconds and no longer', async () => {
    const { S } = slow({ model: 'waits' }); vi.useFakeTimers(); try { const p = S.startEvent(ev('royal_gp')); await vi.advanceTimersByTimeAsync(7900); expect(S.runner.active).toBeNull(); await vi.advanceTimersByTimeAsync(200); await p; expect(S.runner.active?.state).toBe('count'); } finally { vi.useRealTimers(); } S.dispose();
  });
  it('a model that failed is said, stays said, and the race starts on the plain road', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), { S, said } = slow({ model: 'fails' }); await S.startEvent(ev('royal_gp'));
    expect(said.at(-1)).toEqual(['The scenery did not load. You can race without it.', true, false]); expect(S.runner.active?.state).toBe('count'); expect(S.mounted!.roads.visible).toBe(true);
    expect(S.loads.list.at(-1)).toMatchObject({ what: 'monza', failed: ['model'] }); S.dispose(); warn.mockRestore();
  });
  it('a player who leaves while it comes gets no race and no line left on the screen', async () => {
    const { S, said, come } = slow({ model: 'waits' }), p = S.startEvent(ev('royal_gp')); await vi.waitFor(() => expect(S.zone.kind).toBe('track'));
    S.exit(); come(); await p; expect(S.runner.active).toBeNull(); expect(said.at(-1)![0]).toBe(''); S.dispose();
  });
  it('notes how long each part took, and that the second time is a warm one', async () => {
    const { S } = slow(); for (let i = 0; i < 2; i++) { await S.enterTrack('monza'); await vi.waitFor(() => expect(S.loads.list.at(-1)!.at.dressed).toBeDefined()); S.returnToHub(); }
    expect(S.loads.list.map(l => [l.what, l.warm, l.open, Object.keys(l.at)])).toEqual([['monza', false, false, ['data', 'drivable', 'model', 'dressed']], ['monza', true, false, ['data', 'drivable', 'model', 'dressed']]]); S.dispose();
  });
  it('the number of lights drawn by is the same on a circuit as in the hub: a different one would build every shader anew', async () => {
    const { S } = slow(), lit = () => { let n = 0; S.scene.traverseVisible(o => { if ((o as THREE.Light).isLight) n++; }); return n; }, hub = lit();
    await S.enterTrack('monza'); expect(lit()).toBe(hub); S.returnToHub(); expect(lit()).toBe(hub); S.dispose();
  });
});
