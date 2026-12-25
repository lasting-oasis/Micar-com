/* The Strip: Night Tuner's night city as a second district. Owns the city scene (its own THREE.Scene),
   the traffic and the rivals (lofted bodies), the event runner and its effects, the event markers,
   the checkpoint mark, the GPS route and the world map. Ported from Night Tuner 05-world.js
   (spawnTraffic, spawnRivals, drawAI), 09-main.js (simulate's AI part, updateMarkers, pressEnter,
   promptText) and 08-hud.js (the world map overlay).
   Units: the AI, the events and the player's Vehicle are in metres, as in Night Tuner; everything in
   the THREE scene is in world units (WORLD_PER_M per metre). Night Tuner's cars face +Z with
   rotation.y = h; the lofted bodies face -Z, so a car's rotation.y is h + PI.
   The player's own physics step is not here: the main scene steps it, and each step moves the Strip on
   by the same step (StripSim, sim.ts: `sim.drive` goes into the driver's options); once a frame the main
   scene places its car group and calls `draw`. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { attachCarShadows, buildCarModel, carShadowScene, disposeCarModel, setCarLights, syncCarWheels } from '../../scene/carModel';
import { getStyleGeometry } from '../../scene/car/carStyles';
import { anchorsFor, attachParts, disposeParts, syncKitLod, type PartsKit } from '../parts';
import { ARCHETYPES, EVENTS, EV_COL, EV_NAME, PALETTE, STOCK_CFG, STYLES, TRACK_NAMES, TUNE_DEF, trackOffer, type BodyStyle, type CarCfg, type EventDef, type VisualCfg } from '../data';
import { carParams, clamp, makeVehicle, resetVehicle, type Vehicle } from '../physics';
import { WORLD_PER_M } from '../units';
import { rnd } from '../random';
import { t, type Lang } from '../../i18n';
import { buildRentalLot } from '../../scene/world/rentalLot';
import { RENTAL_BAY, RENTAL_CAM, RENTAL_KIOSK } from '../rental';
import { buildHub, mountTrack, preloadTrack, sessionTrackLib, nameSprite, rewriteSign, routeRibbon, laneRibbon, gateMeshes, disposeGate, ACCENT, CHROME, GRASS, OVERCAST, SKY, TUBE_BLUE, type Hub, type Loader, type Mounted, type ParkOpts, type SceneMarker, type Weather } from './park';
import { gantryLamps, setLamps, type TrackLib } from './trackMaterials';
import { warm, within } from './warm';
import { LoadMarks, type Load } from '../loadMarks';
import { usesLights } from './lights';
import { HUB, SPAWN, loadTrack, routeFor, trackLoaded, trackOfEvent, type TrackData, type TrackId } from './district';
import { zoneBounds, zoneGround, zoneRoads, zoneWalls, type Zone } from './zone';
import { nearestRoadPoint, routePoint, type Pt, type RoadData, type Route } from './routes';
import { clearOf } from './reset';
import { RacerField } from './field';
import type { Look } from './fieldRules';
import { freest, sideBySide } from '../hudLayout';
import type { Box } from '../raceHud';
import { labelsFor, type Label } from '../raceLabels';
import type { Sample } from './remote';
import { apronPose, NEAR_M, startNav, stepNav, type Nav } from './nav';
import type { Rides } from './racer';
import { bodyOf, makeAI, parkAI, setWallZone, zoneWallHash, type AI } from './ai';
import { onLoop } from './traffic';
import { LAP, leftWarmup, resultOf, startWarmup, stepWarmup, WARM, wayOn, type Run, type Warmup, type WarmNote } from './warmup';
import { WarmupView } from './warmupView';
import { GHOST_DT, decodeGhost, ghostAt, type Ghost, type GhostPose } from './ghost';
import { DRAG_LANES, nearEvent, nearRival, openRoad, outrunRoute, playerAccel, playerTopMs, startOutrun, type ActiveEvent, type EventFx, type EventResults, type EventRunner, type NetField, type Outrun, type Racer } from './events';
import { StripSim } from './sim';
import { Opponents } from './heard';

const W = WORLD_PER_M;
/** a circuit is fetched from this far off its portal (m; they stand 50 apart); a race waits this long for its circuit's scenery (ms); one without lights this long for a word on the scenery to be read (s: as long as the longest of them stays, driveUi.ts bannerMs); one of people this long before it asks again for a road that did not come (ms: before the words that it did not are gone), and for scenery only until this long after it was asked for (ms: its room gives LOAD_TIMEOUT_MS, race.ts, for the car, the road and the scenery together) */
const AHEAD_M = 30, SCENERY_MS = 8000;
export const READ_S = 3.6, AGAIN_MS = 1500, GRID_MS = 20_000;
const RACER_STYLES: BodyStyle[] = ['coupe', 'sports'];
const TRAFFIC_COLS = ['#c8102e', '#e9ecef', '#1f4fbf', '#3d434b', '#0c0c0e', '#b9bec5', '#ffd21f', '#0f8b8d', '#134a32', '#5a0a14'];
const RIVAL_NAMES = ['Kira', 'Dex', 'Mako'];
const RIVAL_NEON = [ACCENT, TUBE_BLUE, CHROME];
/** for looks only, so not from the seeded chance: the same race has the same drivers whatever cars they are drawn in */
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

/** The OpenStreetMap credit the world map shows (the track data is ODbL). */
export const OSM_CREDIT = 'Map data © OpenStreetMap contributors (ODbL)';
const MAP_FONT = "'Barlow',sans-serif";
/** the GPS's ribbon: width and height over the ground (m) */
const GPS_W = 1.1, GPS_Y = .05;
/** Where the player starts in the Strip (metres, Night Tuner's spawnPlayer). */
export const STRIP_SPAWN = SPAWN;
export const STRIP_TRAFFIC = 14, STRIP_RIVALS = 3;
/** the lobby camera's field of view (degrees) */
export const LOBBY_FOV = 44;

/** The way being driven to a portal (nav.ts), and what it leads to: the ribbon, the map, the minimap and the arrow all draw this. */
export type Gps = Nav & { label: string };
/** the two practice goals (warmup.ts): on the map, before the races */
export type Goal = 'warmup' | 'lap';
export type MapItem = { n: string; clear?: true; ev?: EventDef; goal?: Goal };
/** How a race is to be run: from the options (false starts, close racing), or against the people of a room (`net`). */
export type StartOpts = { quick?: boolean; net?: NetField; falseStart?: boolean; close?: boolean };
/** What the driver has asked for and does not have yet: a circuit, through its gate (`ev` null), or a race on one; and what that still waits for: the road, the scenery, that a word on the scenery has been read, or that the driver is back from a pause. */
type Coming = { readonly id: TrackId; readonly ev: EventDef | null; on: 'road' | 'scenery' | 'word' | 'driver' };
/** Something the frames see the end of, and what waits for that. */
type End = { end: () => void; over: Promise<void> };
const ending = (): End => { let end = () => {}; const over = new Promise<void>(ok => { end = ok; }); return { end, over }; };
const evOf = (id: string): EventDef | undefined => EVENTS.find(e => e.id === id);

export type StripSceneOpts = {
  onBanner(txt: string, bad?: boolean, hold?: boolean): void;
  onSfx(name: string): void;
  /** the career stage (1..5); default 1 */
  stage?: () => number;
  /** how often the player has won an event: a drift's rivals slide the same until it is won (drift.ts); default 0 */
  wins?: (eventId: string) => number;
  /** the car is lent for a race of people, which counts on its driver: nothing else is offered on the way to its grid, and Enter does nothing; default no */
  lent?: () => boolean;
  /** the driver is away from the wheel, in a pause: a race they chose does not begin until they are back; default no */
  held?: () => boolean;
  /** the driver's best solo run of an event under today's rules (ghostStore.ts), to race against: its grid place, its trace and the body it was driven in; null: none */
  best?: (ev: EventDef) => BestRun | null;
  /** the player's language, for the words painted on the ground and the map (the prompts and banners are English here and put into words on their way to the screen: world/words.ts); default English */
  lang?: () => Lang;
  /** the cars of a race's rivals, for a player's car on the physics core (core/index.ts ridesOf); null: the old model's */
  rides?: () => Rides | null;
  /** whether the driver wants to see its ghost, asked on every frame (it can be turned off in the middle of a race); default yes */
  ghost?: () => boolean;
  /** the player's style rating (visualRating of their cfg); default 0 */
  styleRating?: () => number;
  /** used once in load() to make the city's reflection map (PMREM); without it the Strip has none */
  renderer?: THREE.WebGLRenderer;
  /** an event just started: the player's car was moved to its grid slot (reset the chase camera's yaw to PV.h) */
  onEventStart?(ev: EventDef, PV: Vehicle): void;
  /** an event is about to line up on its grid, its circuit mounted (lab/live.ts seeds the race here) */
  onBeforeStart?(ev: EventDef): void;
  /** the race did something a recording keeps (EventFx.mark) */
  onMark?: EventFx['mark'];
  /** the event's standings froze (1.4 s after the finish): show the results; `left`: the driver has gone already, so it counts but there is no card */
  onResults?(r: EventResults, left?: boolean): void;
  /** a live event ended without results: quit with R, left the Strip, or replaced by another start (once per event) */
  onEventQuit?(ev: EventDef): void;
  /** the player's run just ended, at the line or by failing (once per event): before the pause that precedes the results */
  onPlayerFinish?(a: ActiveEvent): void;
  /** a challenge race: where another racer's car is now (world/raceNet.ts keeps their poses); null before the first arrives */
  remotePose?: (pid: string, route: Route) => Sample | null;
  /** ... and how long ago its newest pose was made (ms); null before the first */
  remoteQuiet?: (pid: string) => number | null;
  /** an outrun was decided (once per outrun) */
  onOutrun?(won: boolean, rival: AI): void;
  /** a near miss with traffic above 22 m/s (Night Tuner paid $50) */
  onNearMiss?(): void;
  /** the current zone changed (entered a circuit, back at the hub): reset the chase camera to PV.h */
  onZone?(zone: Zone, PV: Vehicle): void;
  /** the models' loader (null: ribbons only); the base URL of the strip/ assets is district's setAssetBase */
  loadModel?: Loader | null;
  /** the circuits' materials (default: the session's, in a browser; null: the glb's flat colours) */
  trackLib?: TrackLib | null;
  /** how a track file is fetched (tests); default fetch() */
  fetchTrack?: (url: string) => Promise<TrackData>;
  seed?: number;
};

export type BestRun = { slot?: number; g?: string; style?: string };
/** a car with one of these looks has its driver's name over it: a see-through one is out of touch, and the tower says so */
const NAMED: ReadonlySet<Look> = new Set(['near', 'far']), NO_LABELS: readonly Label[] = [], labelAt = new THREE.Vector3();
type CarRec = { style: BodyStyle; wheelR: number };
const recOf = (g: THREE.Object3D) => g.userData.strip as CarRec;
type ModelNodes = { pivots: THREE.Object3D[]; wheels: THREE.Object3D[] };


/** A rival's sign over its car: its name, and under that where it is going (null without a DOM). It is sized for the
 *  camera that draws it, a frame behind: about one size on the screen, but never more than a car's length. */
function rivalSign(car: THREE.Group, name: string): THREE.Sprite | null {
  const tag = nameSprite(name); if (!tag) return null;
  const fit = (dist: number): void => { const w = clamp(dist * .19, 1.5, 5); tag.scale.set(w * W, w / 4 * W, 1); tag.position.set(0, (1.875 + w / 8) * W, 0); };
  tag.onBeforeRender = (_r, _s, cam) => { const c = cam.matrixWorld.elements, at = car.matrixWorld.elements; fit(Math.hypot(c[12] - at[12], c[13] - at[13], c[14] - at[14]) / W); };
  fit(Infinity); car.add(tag); return tag;
}
/** The driver's ghost: one mesh of a car's far shape (some 330 to 410 triangles), see-through, unlit, casting nothing. */
const GHOST_TINT = '#bfe6ff', GHOST_ALPHA = .38, GHOST_NEAR = 3, GHOST_FULL = 9, GHOST_FAR = 300; // metres: not drawn over the player's own car, and not at all past GHOST_FAR
function ghostMesh(style: BodyStyle): THREE.Mesh {
  const g = getStyleGeometry(style), bare = (b: THREE.BufferGeometry) => { const q = b.index ? b.toNonIndexed() : b.clone(); for (const k of Object.keys(q.attributes)) if (k !== 'position') q.deleteAttribute(k); return q; };
  const parts = [bare(g.farPaint), bare(g.farTrim)], m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ color: GHOST_TINT, transparent: true, opacity: 0, depthWrite: false }));
  for (const p of parts) p.dispose(); m.name = 'ghost'; m.visible = false; m.renderOrder = 2; return m;
}
export class StripScene {
  ready = false;
  scene: THREE.Scene = new THREE.Scene();
  zone: Zone = { kind: 'hub' };
  hub: Hub | null = null;
  mounted: Mounted | null = null;
  /** the cars, the event and the outrun: everything here that moves, without its drawing */
  readonly sim: StripSim;
  /** the current zone's markers (world metres) */
  markers: SceneMarker[] = [];
  gpsTarget: Gps | null = null;
  mapOpen = false;
  mapSel = 0;
  PV: Vehicle;
  entered = false;
  /** the rental lobby: the camera on the bay, no car (lobby()) */
  inLobby = false;

  private readonly opts: StripSceneOpts;
  private readonly kitted = new Set<THREE.Group>();
  /** reflections for each look: the hub's sunny day, the circuits' overcast one */
  private env: Record<Weather, THREE.WebGLRenderTarget> | null = null;
  private gpsMesh: THREE.Mesh | null = null;
  private gpsMat: THREE.MeshBasicMaterial | null = null;
  private ribbon: THREE.Mesh | null = null;
  /** the best run, driven again beside the player: a picture, in no list of cars */
  private ghost: { m: THREE.Mesh; g: Ghost; at: GhostPose } | null = null;
  private outrunMesh: THREE.Mesh | null = null;
  private offer: { r: AI; x: number; z: number; route: Route | null } | null = null;
  private gate: THREE.Group | null = null; private gateW = -1;
  private carGroup: THREE.Group | null = null;
  private prevParent: THREE.Object3D | null = null;
  private prevShadow: THREE.Object3D | null = null;
  private readonly fx: EventFx;
  private lot: ReturnType<typeof buildRentalLot> | null = null;
  /** bumped by exit(), returnToHub() and dispose(): a circuit being fetched ahead is not got ready to draw any more */
  private gen = 0;
  /** What is on its way: the newest thing asked for, and only that. Whatever the driver does instead (leaves, begins a race, an outrun or the warm-up, asks for something else) puts another in its place, or none, and then
   *  what comes late is for nobody: it moves no car, says nothing and starts nothing. So everything that waits asks, when it wakes, whether it is still this. */
  private coming: Coming | null = null;

  constructor(opts: StripSceneOpts) {
    this.opts = opts;
    this.PV = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); // until enter()
    const stage = () => opts.stage?.() ?? 1;
    this.fx = {
      banner: (t, bad, hold) => opts.onBanner(t, bad, hold),
      sfx: n => opts.onSfx(n),
      // a person in a challenge drives the car the room lends, stock, under their name; the computer's racers are kitted coupes
      spawnRacerMesh: (cfg, who, style) => who
        ? this.spawnPerson((STYLES as string[]).includes(who.style) ? who.style as BodyStyle : 'coupe', cfg.color, who.meshId ?? null)
        : this.spawnCar((style as BodyStyle | undefined) ?? pick(RACER_STYLES), cfg.color, cfg),
      disposeMesh: m => this.disposeCar(m as THREE.Group),
      placeCp: (p, t) => this.placeCp(p, t),
      mark: (kind, v, why) => opts.onMark?.(kind, v, why),
      stage,
      styleRating: () => opts.styleRating?.() ?? 0,
    };
    this.sim = new StripSim(this.PV, {
      fx: this.fx, params: () => this.PV.P, roads: () => zoneRoads(this.zone), ground: () => zoneGround(this.zone), hub: () => this.zone.kind === 'hub', entered: () => this.entered, rides: () => opts.rides?.() ?? null,
      onResults: r => opts.onResults?.(r), onOutrun: (won, rival) => opts.onOutrun?.(won, rival), onOutrunOver: () => this.clearOutrun(), onNearMiss: () => opts.onNearMiss?.(),
    });
    this.runner.onCleanup = () => { this.dropRibbon(); this.dropGhost(); };
    this.runner.onAbandon = ev => opts.onEventQuit?.(ev);
    this.runner.onLate = r => opts.onResults?.(r, true);
    this.runner.onFinish = a => opts.onPlayerFinish?.(a);
  }
  private stage(): number { return this.fx.stage(); }
  get runner(): EventRunner { return this.sim.runner; }
  get ais(): AI[] { return this.sim.ais; }
  get outrun(): Outrun | null { return this.sim.outrun; }
  set outrun(o: Outrun | null) { this.sim.outrun = o; }

  private get parkOpts(): ParkOpts { return { loadModel: this.opts.loadModel, trackLib: this.opts.trackLib, renderer: this.opts.renderer }; }

  /** Build the hub and its cars (synchronous; idempotent). */
  load(): void {
    if (this.ready) return;
    const hub = this.hub = buildHub(this.parkOpts);
    this.scene = hub.scene;
    this.lot = buildRentalLot(); this.scene.add(this.lot.group, this.lot.lamp);
    this.warmView = new WarmupView(); this.scene.add(this.warmView.group);
    this.markers = hub.markers;
    setWallZone(zoneWalls(this.zone));
    if (this.opts.renderer) { this.env = { hub: makeEnv(this.opts.renderer, 'hub'), circuit: makeEnv(this.opts.renderer, 'circuit') }; this.scene.environment = this.env.hub.texture; }
    for (const st of STYLES) getStyleGeometry(st); // every body style now, so a race start never builds one
    this.gpsMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .45, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.spawnTraffic(STRIP_TRAFFIC);
    this.spawnRivals();
    this.sim.traffic.scatter();
    this.ready = true;
  }

  // ------------------------------------------------------------------------------ cars
  /** A lofted car in the Strip; with `cfg`, Night Tuner's kit on it (its neon light left out: the light count stays fixed). */
  private spawnCar(style: BodyStyle, color: string, cfg?: VisualCfg): THREE.Group {
    const g = buildCarModel(style, color, 100, 100).group;
    g.userData.strip = { style, wheelR: anchorsFor(style).wheelR } satisfies CarRec;
    setCarLights(g, 'on');
    if (cfg) {
      const kit: PartsKit = attachParts(g, cfg, style, (cfg as Partial<CarCfg>).perf?.brakes ?? 0);
      if (kit.neonLight) { kit.neonLight.removeFromParent(); kit.neonLight.dispose(); kit.neonLight = null; }
      this.kitted.add(g);
    }
    g.position.set(-1e4, 0, -1e4); g.visible = false;
    this.scene.add(g);
    return g;
  }
  /** Another person's car in a challenge: a place in the field (one car, one draw a part: field.ts). Their name is on the HUD (labels). */
  private field: RacerField | null = null;
  private spawnPerson(style: BodyStyle, color: string, meshId: string | null): THREE.Group {
    this.field ??= new RacerField(this.scene, style, meshId);
    const g = this.field.take(color);
    g.userData.strip = { style, wheelR: this.field.car.wheelR() } satisfies CarRec;
    g.position.set(-1e4, 0, -1e4); g.visible = false;
    this.scene.add(g);
    return g;
  }
  /** The other people's cars into this frame, for the camera that draws it (called where the page calls updateCars). */
  drawField(cam: THREE.Vector3, high: boolean): void { this.field?.draw(cam, high); }
  /** how each of them was drawn last (the smoke) */
  fieldLooks(): Look[] { return (this.runner.active?.racers ?? []).filter(R => R.remote).map(R => this.field?.look(R.m as THREE.Group) ?? 'none'); }
  /** The other cars the sound is told of, once per frame after draw(); and the engine of a rival who may be raced soon (heard.ts). */
  private readonly opponents = new Opponents(); private readonly drawnAs = (A: AI): BodyStyle => recOf(A.m as THREE.Group).style;
  heard(dt: number): ReturnType<Opponents['now']> { return this.opponents.now(this.sim, dt, this.drawnAs); }
  soonHeard(): ReturnType<Opponents['soon']> { return this.opponents.soon(this.sim, this.PV, this.drawnAs); }
  /** Their names over their cars, for the HUD's canvas: `w` x `h` px, its top `top` px down the page the 3D view fills.
   *  None over a car that has gone quiet or is not drawn. */
  labels(cam: THREE.PerspectiveCamera, { w, h, top }: { w: number; h: number; top: number }): readonly Label[] {
    const a = this.runner.active, field = this.field; if (!a?.net || !field) return NO_LABELS;
    cam.updateMatrixWorld(); // the chase has just moved it: the renderer does this only when it draws
    const cars = a.racers.filter(R => R.remote && NAMED.has(field.look(R.m as THREE.Group))).map(R => ({ x: R.x, z: R.z, num: R.num ?? 0, name: R.name, color: R.color ?? ACCENT, parked: R.parked }));
    return labelsFor(cars, (x, y, z) => {
      const depth = -labelAt.set(x * W, y * W, z * W).applyMatrix4(cam.matrixWorldInverse).z / W; if (depth < .5) return null;
      labelAt.applyMatrix4(cam.projectionMatrix); return { x: (labelAt.x + 1) / 2 * w, y: (1 - labelAt.y) / 2 * (h + top) - top, depth };
    }, w, h);
  }
  private disposeCar(g: THREE.Group | undefined): void {
    if (!g) return;
    if (g.userData.seat && this.field) {
      this.field.free(g);
      if (!this.field.size) { this.field.dispose(); this.field = null; }
      return;
    }
    const kit = g.userData.ntParts as PartsKit | undefined;
    if (kit) disposeParts(kit);
    this.kitted.delete(g);
    const tag = g.userData.tag as THREE.Sprite | null | undefined; if (tag) { tag.removeFromParent(); tag.material.map?.dispose(); tag.material.dispose(); g.userData.tag = undefined; }
    disposeCarModel(g);
  }
  private spawnTraffic(count: number): void {
    for (let k = 0; k < count; k++) {
      const style = pick(STYLES), m = this.spawnCar(style, pick(TRAFFIC_COLS));
      this.ais.push(makeAI({ m, ...bodyOf(style), vmax: 11 + rnd() * 5, acc: 4, brk: 7, kind: 'traffic' }));
    }
  }
  private spawnRivals(): void {
    for (let k = 0; k < STRIP_RIVALS; k++) {
      const c = clone(STOCK_CFG); c.color = pick(PALETTE)[0]; c.spoiler = (2 + k) as CarCfg['spoiler']; c.rim = 'mesh'; c.neon = RIVAL_NEON[k]; c.finish = 'candy';
      const style = pick(STYLES), m = this.spawnCar(style, c.color, c), tag = m.userData.tag = rivalSign(m, RIVAL_NAMES[k]);
      this.ais.push(makeAI({ m, ...bodyOf(style), vmax: 16, acc: 6, brk: 8, kind: 'rival', name: RIVAL_NAMES[k], tag: tag ?? undefined }));
    }
  }
  /** roll the wheels `v` m/s for dt, steer the front ones */
  private roll(m: THREE.Group, v: number, dt: number, steer: number): void {
    const c = m.userData.car as ModelNodes | undefined; if (!c) return;
    if (dt > 0) { const a = -v * W / recOf(m).wheelR * dt; for (const w of c.wheels) w.rotateX(a); }
    c.pivots[0].rotation.y = c.pivots[1].rotation.y = steer;
    syncCarWheels(m);
  }
  /** Night Tuner's drawAI: place an AI car from its state (hidden while parked) */
  drawAI(A: AI, dt: number): void {
    const m = A.m as THREE.Group | undefined; if (!m) return;
    m.visible = !A.parked;
    if (A.parked) return;
    m.position.set(A.x * W, 0, A.z * W); m.rotation.y = A.h + (A.slip ?? 0) + Math.PI; // a drifting car hangs its tail out and steers against it
    if (m.userData.seat) { const R = A as Racer; this.field?.drive(m, dt > 0 ? A.v * W * dt : 0, A.steer, R.quiet ?? null); return; }
    this.roll(m, A.v, dt, A.steer - (A.slip ?? 0));
  }
  private placeCp(p: { x: number; z: number } | null, t?: { tx: number; tz: number }): void {
    const cp = this.hub?.cpMark; if (!cp) return;
    // a lap race needs no gate or beam: the circuit (barriers, kerbs) shows the way, and the HUD's arrow points to it
    const a = this.runner.active;
    if (!p || (a && usesLights(a.type))) { cp.visible = false; return; }
    cp.visible = true; cp.position.set(p.x * W, 0, p.z * W);
    if (t) cp.rotation.y = Math.atan2(t.tx, t.tz);
    const roads = zoneRoads(this.zone), w = roads.length ? nearestRoadPoint(p.x, p.z, roads).road.width : 12;
    if (!this.gate || this.gateW !== w) { this.dropGate(); this.gate = gateMeshes(w); this.gateW = w; cp.add(this.gate); }
  }
  private dropGate(): void { if (this.gate) disposeGate(this.gate); this.gate = null; this.gateW = -1; }
  /** The live event's route ribbon (a drag strip draws its four lane edges instead); removed by the runner's onCleanup, which every end path goes through. */
  private dropRibbon(): void {
    const r = this.ribbon; if (!r) return;
    r.removeFromParent(); r.geometry.dispose(); (r.material as THREE.Material).dispose(); this.ribbon = null;
  }
  private addRibbon(): void {
    this.dropRibbon();
    const a = this.runner.active; if (!a || usesLights(a.type)) return;   // a lap race: the circuit is the route
    const d = a.drag;
    const m = a.type === 'drag' && d.p0 ? laneRibbon(d.p0, d.fwd, d.right, a.route.len, DRAG_LANES) : routeRibbon(a.route, 2);
    this.ribbon = m; this.scene.add(m);
  }
  private addGhost(b: BestRun | null): void {
    this.dropGhost(); const g = b?.g ? decodeGhost(b.g) : null; if (!g) return;
    this.ghost = { m: ghostMesh((STYLES as string[]).includes(b!.style ?? '') ? b!.style as BodyStyle : 'coupe'), g, at: { x: 0, z: 0, h: 0 } }; this.scene.add(this.ghost.m);
  }
  /** the ghost is on the screen's list of things to draw (the smoke) */
  get ghostShown(): boolean { return !!this.ghost?.m.visible; }
  private dropGhost(): void { const o = this.ghost; if (!o) return; o.m.removeFromParent(); o.m.geometry.dispose(); (o.m.material as THREE.Material).dispose(); this.ghost = null; }
  /** Where the best run was at this moment of the race: faint up close (it starts where the player does), gone once it is home. */
  private drawGhost(): void {
    const o = this.ghost, a = this.runner.active; if (!o) return;
    if (!a || a.state !== 'race' || a.time > (o.g.n - 1) * GHOST_DT || this.opts.ghost?.() === false) { o.m.visible = false; return; }
    const p = ghostAt(o.g, a.time, o.at), d = Math.hypot(p.x - this.PV.x, p.z - this.PV.z), f = d > GHOST_FAR ? 0 : clamp((d - GHOST_NEAR) / (GHOST_FULL - GHOST_NEAR), 0, 1);
    o.m.visible = f > 0; (o.m.material as THREE.MeshBasicMaterial).opacity = GHOST_ALPHA * f; o.m.position.set(p.x * W, .03, p.z * W); o.m.rotation.y = p.h + Math.PI;
  }
  /** the event markers of the current zone with their events (metres: what nearEvent and the HUD use) */
  hudMarkers(): { ev: EventDef; x: number; z: number }[] {
    const out: { ev: EventDef; x: number; z: number }[] = [];
    for (const m of this.markers) { if (m.kind !== 'event') continue; const ev = evOf(m.id); if (ev) out.push({ ev, x: m.x, z: m.z }); }
    return out;
  }
  hudRoads(): RoadData[] { return zoneRoads(this.zone); }
  /** R with no event on: stopped on the nearest road, where there is room for it; on the paddock's apron, which has no road, where it stands or as near to that as there is room. */
  snap(): void {
    const V = this.PV, p = this.zone.kind === 'hub' ? apronPose(V.x, V.z, V.h, clearOf(V.P.hull, zoneWallHash(), this.ais.filter(A => !A.parked))) : null;
    if (p) resetVehicle(V, p.x, p.z, p.h); else this.runner.toRoad();
  }

  // ------------------------------------------------------------------------------ zones
  private placePlayer(x: number, z: number, h: number): void {
    resetVehicle(this.PV, x, z, h);
    if (this.carGroup) { this.carGroup.position.set(x * W, 0, z * W); this.carGroup.rotation.y = h + Math.PI; }
  }
  /** To a circuit, through its gate. */
  async enterTrack(id: TrackId): Promise<void> { const c: Coming = this.coming = { id, ev: null, on: 'road' }; try { await this.mount(c); } finally { this.come(c); } }
  /** It is here, or will not be: nothing is on its way, unless something newer is. */
  private come(c: Coming): void { if (this.coming === c) this.coming = null; }
  private isOn(id: TrackId): boolean { return this.zone.kind === 'track' && this.zone.track.id === id; }
  /** Mount the circuit of what is on its way (fetching its file if needed) and put the player at its lobby; the hub's traffic is parked. False: it did not come, or nobody waits for it any more. */
  private async mount(c: Coming): Promise<boolean> {
    this.load(); if (this.isOn(c.id)) return true;
    const id = c.id, l = this.loads.begin(id);
    let track: TrackData;
    try { track = await loadTrack(id, this.opts.fetchTrack); }
    catch (err) { this.loads.fail(l, 'data'); if (this.coming === c) { console.warn('strip: could not load circuit', id, err); this.opts.onBanner('Could not load the circuit', true); } return false; }
    if (this.coming !== c) { this.loads.leave(l); return false; }
    this.loads.mark(l, 'data');
    if (this.zone.kind === 'track') { if (this.runner.active) this.runner.cleanup(); this.sim.reported = null; this.unmount(); }
    this.mounted = mountTrack(this.scene, track, this.parkOpts); this.loads.mark(l, 'drivable'); void this.dress(this.mounted, l);
    this.showHub(false);
    this.zone = { kind: 'track', track };
    this.markers = this.mounted.markers;
    setWallZone(zoneWalls(this.zone));
    for (const A of this.ais) { if (A.kind === 'traffic' || A.kind === 'rival') { A.hold = true; parkAI(A); } }
    this.sim.endOutrun();
    this.setGps(null); this.endWarmup(true);
    if (this.entered) this.placePlayer(track.lobby.x + track.offset[0], track.lobby.z + track.offset[1], track.lobby.h);
    this.opts.onZone?.(this.zone, this.PV); return true;
  }
  /** Follows a circuit's scenery in: when it is up, and when it has all its pictures. The player is told if it does not come; there is a road to race on without it (one who races on it by now has been told that it was late). */
  private async dress(m: Mounted, l: Load): Promise<void> {
    await m.modelReady; if (this.mounted !== m) return this.loads.leave(l);
    if (m.failed()) { this.loads.fail(l, 'model'); if (!this.runner.active) this.say('The scenery did not load. You can race without it.'); } else this.loads.mark(l, 'model');
    const lib = this.opts.trackLib === undefined ? sessionTrackLib() : this.opts.trackLib, bad = await lib?.settled?.() ?? 0;
    if (this.mounted !== m) return this.loads.leave(l);
    if (bad) this.loads.fail(l, 'texture'); this.loads.mark(l, 'dressed');
  }
  /** a word on the scenery is on the screen: the time left to read it (s; it stands still in a pause, as the word itself does), and what waits for its end */
  private reading: End & { left: number } | null = null;
  private say(txt: string): void { this.opts.onBanner(txt, true); this.read(); this.reading = { left: READ_S, ...ending() }; }
  private read(): void { this.reading?.end(); this.reading = null; }
  /** a race waits for its driver to come back from a pause */
  private away: End | null = null;
  /** the time the mounted circuit's scenery gets to come: one for every race asked for there, and once it is over nobody waits for it again */
  private patience: { over: boolean; end: Promise<void> } | null = null;
  /** How long each circuit took to come, part by part (the load smoke reads it). */
  readonly loads = new LoadMarks(() => performance.now()); private drawnAt = 0;
  private ahead: { id: TrackId; done: Promise<boolean> } | null = null; private looked = 0; /** the circuit whose portal the car is at */ private near: TrackId | null = null;
  /** Fetch a circuit before the player is on it (its map is on the screen, its portal is near) and get it ready to draw. The last one asked for wins. */
  preload(id: TrackId): Promise<boolean> {
    if (this.ahead?.id === id) return this.ahead.done;
    this.load(); const gen = this.gen, mine = this.ahead = { id, done: Promise.resolve(false) };
    return mine.done = preloadTrack(id, this.scene, { ...this.parkOpts, fetchTrack: this.opts.fetchTrack, sky: () => this.hub?.sky() ?? null }, () => this.ahead !== mine || gen !== this.gen)
      .then(ok => { if (!ok && this.ahead === mine) this.ahead = null; return ok; });
  }
  /** Drop the mounted circuit and make the hub the current zone (markers, walls). */
  private unmount(): void {
    if (this.mounted) { this.mounted.dispose(); this.mounted = null; } this.patience = null; this.read();
    this.showHub(true);
    this.zone = { kind: 'hub' };
    this.markers = this.hub?.markers ?? [];
    setWallZone(zoneWalls(this.zone));
  }
  /** The mounted circuit as drawn (the smoke checks it): its trk_* meshes and whether the asphalt has its picture;
   *  null in the hub or before the model lands. */
  circuitModel(): { id: string; meshes: number; asphaltMap: boolean } | null {
    const m = this.zone.kind === 'track' ? this.mounted?.model() : null; if (!m || this.zone.kind !== 'track') return null;
    let meshes = 0, asphaltMap = false;
    m.traverse(o => {
      const mat = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).material as THREE.MeshStandardMaterial : null;
      if (mat?.name?.startsWith('trk_')) { meshes++; if (mat.name === 'trk_asphalt' && mat.map) asphaltMap = true; }
    });
    return { id: this.zone.track.id, meshes, asphaltMap };
  }
  /** How brightly the driven cars' lamps glow (0 to 1): a circuit is an overcast day, the hub keeps them lit. */
  carLampGlow(): number { return this.zone.kind === 'track' ? 0 : 1; }
  /** The hub's scenery (model, ribbons, portals, rental lot) shows only while the hub is the zone; its sunny look too
   *  (a circuit has the overcast day: sky, fog, light, grass and reflections). */
  private showHub(v: boolean): void {
    this.hub?.setVisible(v); this.lot?.setVisible(v);
    const w: Weather = v ? 'hub' : 'circuit';
    this.hub?.setWeather(w); if (this.env) this.scene.environment = this.env[w].texture;
  }
  /** Back to the hub: abandons a live event, unmounts the circuit, brings the traffic back; the car goes to the spawn when `place`. */
  returnToHub(place = true): void {
    this.gen++; this.coming = null;
    if (this.runner.active) this.runner.cleanup();
    this.sim.reported = null;
    this.sim.endOutrun();
    this.unmount();
    if (place) this.placePlayer(SPAWN.x, SPAWN.z, SPAWN.h);
    this.sim.traffic.scatter(this.PV);
    this.opts.onZone?.(this.zone, this.PV);
  }

  // ------------------------------------------------------------------------------ in / out
  /** Put the player's car group (and the cars' contact shadows) in the Strip; PV is the player's vehicle (metres). */
  enter(PV: Vehicle, carGroup: THREE.Group): void {
    if (this.entered) this.exit();
    this.load(); this.drawnAt = 0;
    this.PV = PV; this.runner.PV = PV;
    this.carGroup = carGroup; this.prevParent = carGroup.parent;
    this.scene.add(carGroup);
    carGroup.position.set(PV.x * W, 0, PV.z * W); carGroup.rotation.y = PV.h + Math.PI;
    this.prevShadow = carShadowScene();
    attachCarShadows(this.scene);
    this.entered = true;
    // while the counter is open: or the first car of the traffic that comes close builds its shaders (the wheels') in the middle of a drive
    const r = this.opts.renderer, car = this.ais.find(A => A.m)?.m as THREE.Group | undefined; if (r && car) warm(r, car, this.scene, () => !this.entered).catch(() => {});
  }
  /** Leave: ends any event or outrun, clears the GPS and the map, gives the car group back to where it was. */
  exit(): void {
    this.gen++; this.coming = null; // also when not entered: a quick race started from the Garage may be loading its circuit
    if (!this.entered) return;
    if (this.zone.kind === 'track') this.returnToHub(false);
    if (this.runner.active) this.runner.cleanup();
    this.sim.reported = null;
    this.sim.endOutrun();
    this.setGps(null); this.endWarmup(true); this.mapOpen = false;
    const g = this.carGroup;
    if (g) { if (this.prevParent) this.prevParent.add(g); else g.removeFromParent(); }
    if (this.prevShadow) attachCarShadows(this.prevShadow);
    this.carGroup = this.prevParent = this.prevShadow = null;
    this.entered = false;
  }

  /** The rental lobby: no car in the Strip, `cam` fixed at RENTAL_CAM looking at the bay (world units). Leaves first if a car is in. */
  lobby(cam: THREE.PerspectiveCamera): void {
    if (this.entered) this.exit();
    this.load();
    cam.position.set(RENTAL_CAM.x * W, RENTAL_CAM.y * W, RENTAL_CAM.z * W);
    cam.up.set(0, 1, 0);
    cam.fov = LOBBY_FOV; cam.updateProjectionMatrix(); // closer on the bay (the chase camera sets its own again)
    // between the bay and the kiosk, nearer the bay: the car on the left of the counter menu, the RENT sign in view
    // (a portrait phone, the counter below: straight at the bay)
    const k = cam.aspect < 1 ? 0 : .3;
    cam.lookAt((RENTAL_BAY.x * (1 - k) + RENTAL_KIOSK.x * k) * W, 1.6 * W, (RENTAL_BAY.z * (1 - k) + RENTAL_KIOSK.z * k) * W);
    this.inLobby = true;
  }
  leaveLobby(): void { this.inLobby = false; }

  // ------------------------------------------------------------------------------ events, outrun
  private nearMarker(kind: 'portal' | 'return'): SceneMarker | null {
    for (const m of this.markers) if (m.kind === kind && Math.hypot(this.PV.x - m.x, this.PV.z - m.z) < NEAR_M) return m;
    return null;
  }
  /** A portal's sign, in the player's language: the circuit's name, then the kinds of race open there at this stage, or the stage the first one needs (then grey). */
  signOf(id: TrackId): [name: string, sub: string, grey: boolean] {
    const l = this.opts.lang?.() ?? 'en', o = trackOffer(id, this.stage()); return [TRACK_NAMES[id]?.[l] ?? id, o.from ? t(l, 'races.stage').replace('{n}', String(o.from)) : o.types.map(k => t(l, 'ev.' + k)).join(' · '), !!o.from];
  }
  /** A rival's destination, in the player's language: "to Royal Park". */
  private bound(A: AI): string { const l = this.opts.lang?.() ?? 'en', to = A.trip?.to; return to ? t(l, 'city.to').replace('{place}', TRACK_NAMES[to]?.[l] ?? to) : ''; }
  private signKey = '';
  /** The portals' signs, written again when the language or the stage has changed; and a rival's, when it has somewhere else to go. */
  private writeSigns(): void {
    if (this.zone.kind !== 'hub') return;
    for (const A of this.ais) { const tag = A.tag as THREE.Sprite | undefined, to = tag && A.trip ? this.bound(A) : ''; if (to && tag!.userData.to !== to) { tag!.userData.to = to; rewriteSign(tag, A.name, to); } }
    const key = (this.opts.lang?.() ?? 'en') + this.stage(); if (key === this.signKey) return; this.signKey = key;
    for (const m of this.markers) if (m.kind === 'portal' && m.sign) rewriteSign(m.sign, ...this.signOf(m.id));
    const l = this.opts.lang?.() ?? 'en'; this.warmView?.write(t(l, 'warm.name'), t(l, 'warm.free'));
  }
  /** What Enter does here, in words and in deed: starts the event, takes the portal or the way back, begins the warm-up or an outrun with the rival alongside. Null: nothing, also while an event or an outrun runs, in a car lent
   *  for a race of people, and at the ring of what is on its way already (a driver who goes to the gate they are led to does not lose their race by it). */
  private here(): { txt: string; go(o: StartOpts): void } | null {
    if (!this.entered || this.runner.active || this.outrun || this.opts.lent?.()) return null; const c = this.coming;
    const ev = nearEvent(this.PV, this.hudMarkers(), this.stage()); if (ev) return c?.ev === ev ? null : { txt: EV_NAME[ev.type] + ': ' + ev.name, go: o => void this.startEvent(ev, o) };
    const p = this.nearMarker('portal'); if (p) { const from = trackOffer(p.id, this.stage()).from; return c?.id === p.id ? null : { txt: (p.label ?? p.id) + (from ? ' · races from stage ' + from : ''), go: () => void this.enterTrack(p.id) }; }
    if (this.nearMarker('return')) return { txt: 'Back to the paddock', go: () => this.returnToHub() };
    if (this.atWarmup()) return { txt: this.firstRun ? 'Second pass, beside your first line' : 'Warm-up · free', go: () => this.beginWarmup() };
    const q = this.offered(); return q && { txt: 'Outrun ' + q.r.name, go: () => this.beginOutrun(q.r, q.route) };
  }
  /** What Enter would do here ('' when nothing). */
  promptText(): string { const h = this.here(); return h ? 'Enter · ' + h.txt : ''; }
  /** Enter pressed while driving; `o`: how a race that starts is to be run. */
  pressEnter(o: StartOpts = {}): boolean { const h = this.here(); h?.go(o); return !!h; }
  private beginOutrun(r: AI, route: Route): void {
    const P = this.PV.P; this.coming = null; this.outrun = startOutrun(r, playerTopMs(P), playerAccel(P), this.stage(), this.fx, { mu: P.mu, v: this.PV.u, route }); this.markOutrun(this.outrun);
  }
  /** The rival alongside and the road an outrun would be run on; null without a rival, or when no road leads on from here (the paddock's own ends after 60 m). Looked up again every 25 m the rival drives. */
  private offered(): { r: AI; route: Route } | null {
    const r = this.zone.kind === 'hub' ? nearRival(this.PV, this.ais) : null; if (!r) { this.offer = null; return null; }
    if (this.offer?.r !== r || Math.hypot(r.x - this.offer.x, r.z - this.offer.z) > 25) { const q = outrunRoute(r); this.offer = { r, x: r.x, z: r.z, route: openRoad(r, q) ? q : null }; }
    return this.offer.route ? { r, route: this.offer.route } : null;
  }
  /** The agreed road on the ground and the gate at its end. */
  private markOutrun(o: Outrun): void {
    const path: Pt[] = []; for (let s = Math.max(0, o.A.s - 10); s < o.finish; s += 6) { const p = routePoint(o.route, s); path.push([p.x, p.z]); } const e = routePoint(o.route, o.finish); path.push([e.x, e.z]);
    if (this.gpsMat) { this.outrunMesh = new THREE.Mesh(ribbon(path, 1.6, .05), this.gpsMat); this.outrunMesh.name = 'outrunRibbon'; this.outrunMesh.renderOrder = 1; this.scene.add(this.outrunMesh); }
    this.placeCp(e, e);
  }
  /** The gantry's five lamps follow the start lights (the circuits share the lamp materials, so this sets them all). */
  private lamps = '';
  private lightGantry(): void {
    const lib = this.opts.trackLib === undefined ? sessionTrackLib() : this.opts.trackLib; if (!lib) return;
    const a = this.runner.active, on = gantryLamps(a ? a.lit : null, !!a && a.state === 'count' && usesLights(a.type)), key = on.join();
    if (key === this.lamps) return;
    this.lamps = key;
    setLamps(lib, on);
  }
  /** a race is on its way (the race menu stays shut meanwhile) */
  get starting(): boolean { return !!this.coming?.ev; }
  /** the driver waits for a circuit: the page says so for as long as it is true */
  get loading(): boolean { return this.coming?.on === 'road' || this.coming?.on === 'scenery'; }
  /** Start an event, mounting its circuit first when the player is not on it. The newest start wins, and the one it replaces never begins: starting both would end the first as abandoned,
   *  which tells the server to hand a guest's rental back. With nothing to wait for it has begun when this returns: the page counts on that for a restart, which has a live run and so never waits. */
  async startEvent(ev: EventDef, o: StartOpts = {}): Promise<void> {
    const c: Coming = this.coming = { id: trackOfEvent(ev.id), ev, on: 'road' }, late = o.net ? new Promise<void>(ok => { setTimeout(ok, GRID_MS); }) : null;
    this.endWarmup(true);
    try {
      // the driver of a race of people cannot ask again for a road that did not come, and the room waits for them: it is asked for until the server takes the car back (race.ts, LOAD_TIMEOUT_MS)
      while (!this.isOn(c.id) && !await this.mount(c)) { if (!o.net || this.coming !== c) return; await new Promise(ok => { setTimeout(ok, AGAIN_MS); }); if (this.coming !== c) return; }
      const m = this.mounted;
      if (m && !this.runner.active) { // its scenery gets a while to come before the count
        if (m.coming() && !this.patience?.over) {
          c.on = 'scenery'; const p = this.patience ??= { over: false, end: within(m.modelReady, SCENERY_MS) }; await (late ? Promise.race([p.end, late]) : p.end); if (this.coming !== c) return;
          p.over = true; if (m.coming()) this.say('The scenery is still on its way. You can race without it.');
        }
        // a race without lights counts in the place of that word, so it is read first; not in a room, which waits for its slowest driver and counts later anyway
        while (this.reading && !o.net && !usesLights(ev.type)) { c.on = 'word'; await this.reading.over; if (this.coming !== c) return; }
      }
      // one the driver chose begins with them at the wheel: the pause card has other buttons in a race, and a finger on its way to "Options" would come down on "Leave race"
      while (!o.net && this.opts.held?.()) { c.on = 'driver'; await (this.away ??= ending()).over; if (this.coming !== c) return; }
      if (!this.entered) return;
      this.sim.endOutrun();
      this.sim.reported = null;
      if (this.runner.active) this.runner.cleanup(); // the run this one replaces ends first: whatever chances that takes are not this race's
      this.opts.onBeforeStart?.(ev);
      const best = o.net ? null : this.opts.best?.(ev) ?? null;
      this.runner.start(ev, { ...o, round: this.opts.wins?.(ev.id) ?? 0, slot: best?.slot });
      this.addRibbon(); this.addGhost(best);
      this.opts.onEventStart?.(ev, this.PV);
    } finally { this.come(c); }
  }
  /** The outrun is over, however it ended: its road and its gate go. */
  private clearOutrun(): void {
    this.offer = null;
    if (this.outrunMesh) { this.outrunMesh.removeFromParent(); this.outrunMesh.geometry.dispose(); this.outrunMesh = null; }
    if (!this.runner.active) this.placeCp(null);
  }

  // ------------------------------------------------------------------------------ practice goals: they cost, pay and record nothing, and the server hears nothing of them
  private warmView: WarmupView | null = null; private warm: Warmup | null = null;
  /** the first pass, while the second is to be driven beside its line */
  private firstRun: Run | null = null;
  /** the leg of the first lap being driven (-1: none) */
  private lap = -1;
  /** for how much longer a pass's result stays up (s): on a phone no Enter button shows under a banner */
  private told = 0;
  /** the warm-up is on, or a pass's result up: what it holds on the screen it takes down itself */
  get warming(): boolean { return !!this.warm || this.told > 0; }
  private atWarmup(): boolean { return this.zone.kind === 'hub' && !this.warm && Math.hypot(this.PV.x - WARM.START.x, this.PV.z - WARM.START.z) < NEAR_M; }
  /** The way to a practice goal: to the warm-up's ring, or out on the first lap. */
  goTo(goal: Goal): void {
    this.setGps(null); if (this.zone.kind !== 'hub') return;
    if (goal === 'lap') { this.lap = 0; this.leadTo(LAP[0], 'First lap'); } else this.leadTo([WARM.START.x, WARM.START.z], 'Warm-up');
  }
  private leadTo(to: Pt, label: string): void { this.gpsTarget = Object.assign(startNav(this.PV.x, this.PV.z, to), { label }); this.drawWay(); }
  /** The way's end: the first lap's next leg, or the Enter prompt takes over. */
  private arrived(): void {
    if (this.lap >= 0 && ++this.lap < LAP.length) { this.leadTo(LAP[this.lap], 'First lap'); return; }
    if (this.lap >= 0) this.opts.onBanner('First lap done: the races are on the map'); this.setGps(null);
  }
  private beginWarmup(): void {
    this.coming = null; this.setGps(null); this.warmView?.stand(); this.placePlayer(WARM.START.x, WARM.START.z, WARM.START.h); this.opts.onZone?.(this.zone, this.PV);
    this.warm = startWarmup(); this.warmSays('launch'); this.opts.onSfx('go');
  }
  /** what to do at each stage of it: said until the next */
  private warmSays(at: WarmNote | 'launch'): void {
    const say = (txt: string, bad = false): void => { this.opts.onBanner(txt, bad, true); if (at !== 'launch') this.opts.onSfx(bad ? 'no' : 'cp'); };
    if (at === 'launch') say('Full throttle to the white line'); else if (at === 'brake') say('Brake: stop inside the box'); else if (at === 'over') say('Too far: back up into the box', true);
    else if (at === 'slalom') say('Off again: between the cones'); else if (at === 'home') say('Back to the ring');
  }
  /** The warm-up ends unfinished (the driver went elsewhere); `all`: and the first pass is forgotten with it. */
  private endWarmup(all = false): void {
    if (this.warm) { this.warm = null; this.warmView?.stand(); if (this.gpsTarget?.label === 'Warm-up') this.setGps(null); this.opts.onBanner(this.loading ? '' : 'Warm-up ended'); } // (no line of it over the wait for a race they have chosen)
    if (all && this.firstRun) { this.firstRun = null; this.warmView?.trace(null); } if (all && this.told > 0) { this.told = 0; this.opts.onBanner(''); }
  }
  /** The GPS is the warm-up's to use: the driver has not chosen a goal of their own on the map meanwhile. */
  private free(): boolean { return !this.gpsTarget || this.gpsTarget.label === 'Warm-up'; }
  /** After the box the GPS leads round and through the gates, and home; on the second pass the first one's line does. */
  private leadOn(w: Warmup): void { this.gpsTarget = Object.assign(startNav(this.PV.x, this.PV.z, [WARM.START.x, WARM.START.z], wayOn(w, this.PV)), { label: 'Warm-up' }); this.drawWay(); }
  private stepWarm(dt: number): void {
    const w = this.warm, V = this.PV; if (this.told > 0) { if (w || this.runner.active || this.outrun) this.told = 0; else if (this.loading || (this.told -= dt) <= 0) { this.told = 0; this.opts.onBanner(''); } }
    if (!w) return; if (this.runner.active || this.outrun || leftWarmup(V)) { this.endWarmup(true); return; }
    const n = w.down.size, note = stepWarmup(w, V, dt); if (w.down.size > n) { for (const i of [...w.down].slice(n)) this.warmView?.fall(i, V.h); this.opts.onSfx('no'); }
    if (note === 'again') { this.endWarmup(); return; } if (note) this.warmSays(note); if (note === 'slalom' && !this.firstRun && this.free()) this.leadOn(w); if (note !== 'done') return;
    const r = resultOf(w), first = this.firstRun, line = (first ? 'Second pass ' : 'First pass ') + r.t.toFixed(1) + ' s' + (r.cones ? ' · cones down ' + r.cones : '') + (r.missed ? ' · gates missed ' + r.missed : '') + (first ? ' · first ' + first.t.toFixed(1) + ' s' : ''); this.warm = null; this.told = WARM.TOLD_S; this.opts.onBanner(line, false, true); this.opts.onSfx('finish');
    if (!first) { this.firstRun = r; this.warmView?.trace(r.line); return; }
    this.firstRun = null; this.warmView?.trace(null); if (this.free()) this.goTo('lap');
  }

  // ------------------------------------------------------------------------------ frame
  /** A frame with no car of the player's to step it (the rental lobby): the Strip's own time, then the drawing. */
  update(dt: number, live: boolean): void { if (!this.ready) return; if (live) this.sim.run(dt); this.draw(dt, live); }
  /** Once per frame, after the player's physics: place and draw what the steps left. `dt`: the time that was driven; `live`: the Strip was moving. */
  draw(dt: number, live: boolean): void {
    if (!this.ready) return;
    const PV = this.PV, run = this.runner, t0 = performance.now(); if (this.drawnAt) this.loads.frame(t0 - this.drawnAt); this.drawnAt = t0;
    if (this.away && !this.opts.held?.()) { this.away.end(); this.away = null; }
    if (live) {
      if (this.reading && (this.reading.left -= dt) <= 0) this.read();
      if (this.zone.kind === 'hub' && !this.outrun && ++this.looked % 30 === 0) { const p = this.markers.find(m => m.kind === 'portal' && Math.hypot(PV.x - m.x, PV.z - m.z) < AHEAD_M), id = p?.kind === 'portal' ? p.id : null; if (id !== this.near) { this.near = id; if (id) void this.preload(id); } }
      this.placePeople(run.active);
      run.people();
      this.lightGantry();
      const g = this.gpsTarget, at = g && !run.active ? stepNav(g, PV.x, PV.z, PV.u, dt) : null;
      if (at === 'there' && (this.lap >= 0 || !this.outrun)) this.arrived(); // (an outrun that runs along the first lap drives its legs too)
      else if (at === 'new' && this.warm?.stage === 'slalom' && g!.label === 'Warm-up') this.leadOn(this.warm); // strayed: on through the gates that are left
      this.drawWay(); this.stepWarm(dt);
    }
    const d = live ? dt : 0;
    for (const A of this.ais) this.drawAI(A, d);
    const a = run.active;
    if (a && a.type === 'drag') for (const o of a.drag.ai) {
      const m = o.m as THREE.Group; m.visible = true;
      m.position.set(o.V.x * W, 0, o.V.z * W); m.rotation.y = a.drag.dir + Math.PI;
      this.roll(m, o.V.u, d, 0);
    }
    const now = performance.now(); this.updateMarkers(now); this.warmView?.frame(now, this.zone.kind === 'hub' && !a && !this.outrun, !this.warm || this.warm.stage === 'home'); this.writeSigns();
    this.drawGhost();
    if (this.gpsMesh) this.gpsMesh.visible = !a && !this.outrun;
    for (const g of this.kitted) syncKitLod(g);
    if (this.carGroup) syncKitLod(this.carGroup);
  }
  /** A challenge: the other racers stand where their own browsers put them. One who is home rolls on from its poses but
   *  keeps the distance and score it finished with; one who is out of the race (parked) stays off the track. */
  private placePeople(a: ActiveEvent | null): void {
    const where = this.opts.remotePose;
    if (!a?.net || !where) return;
    for (const R of a.racers) {
      if (!R.remote || !R.pid || R.parked) continue;
      const p = where(R.pid, a.route);
      R.quiet = this.opts.remoteQuiet?.(R.pid) ?? (a.go === null ? undefined : Math.max(0, a.net.now() - a.go)); // one who has sent nothing at all has been quiet since the green, also for a driver who is home
      if (!p) continue; // no pose yet: on its grid place
      R.x = p.x; R.z = p.z; R.h = p.h; R.v = p.v;
      if (!R.done) { R.s = p.s; R.score = p.sc; }
    }
  }
  /** Night Tuner's updateMarkers: pulse the open markers, dim the locked ones, hide all during an event; the rivals' names */
  private updateMarkers(t: number): void {
    const a = this.runner.active, st = this.stage();
    for (const m of this.markers) {
      const locked = m.kind === 'event' && (evOf(m.id)?.stage ?? 0) > st;
      (m.ring.material as THREE.MeshBasicMaterial).opacity = locked ? .15 : .5 + .3 * Math.sin(t / 300 + m.x);
      (m.beam.material as THREE.MeshBasicMaterial).opacity = locked ? .04 : .14 + .06 * Math.sin(t / 400);
      m.ring.visible = m.beam.visible = !a;
    }
    for (const A of this.ais) {
      const tag = A.tag as THREE.Sprite | undefined; if (!tag) continue;
      tag.visible = !a && !A.parked; (tag.material as THREE.SpriteMaterial).opacity = A === this.outrun?.A || (A.cool <= 0 && onLoop(A)) ? 1 : .45; // faint while it cannot be challenged
    }
  }

  // ------------------------------------------------------------------------------ GPS and the world map
  /** In the hub, route the GPS from the player to the portal of this event's circuit (null clears it; on a circuit it clears). */
  setGps(ev: EventDef | null): void {
    this.lap = -1;
    this.gpsTarget = ev && this.zone.kind === 'hub' ? Object.assign(startNav(this.PV.x, this.PV.z, HUB.portals[trackOfEvent(ev.id)]), { label: (EV_NAME[ev.type] + ': ' + ev.name).toUpperCase() }) : null;
    this.drawWay();
  }
  /** The GPS's ribbon on the tarmac: a mesh for each new way, from then on cut to what is left of it, with its first piece drawn from the car. */
  private drawWay(): void {
    const g = this.gpsTarget;
    if (this.gpsMesh && this.gpsMesh.userData.way !== g?.way) { this.gpsMesh.removeFromParent(); this.gpsMesh.geometry.dispose(); this.gpsMesh = null; }
    if (!g || !this.gpsMat) return;
    if (!this.gpsMesh) { const m = this.gpsMesh = new THREE.Mesh(ribbon(g.way, GPS_W, GPS_Y), this.gpsMat); m.name = 'gpsRibbon'; m.userData.way = g.way; m.renderOrder = 1; m.frustumCulled = false; this.scene.add(m); }
    const geo = this.gpsMesh.geometry, at = geo.getAttribute('position') as THREE.BufferAttribute, k = g.next - 1;
    (at.array as Float32Array).set(quad(g.path[0], g.path[1], GPS_W, GPS_Y), k * 12); at.needsUpdate = true; geo.setDrawRange(k * 6, Infinity);
  }
  toggleMap(force?: boolean): void { this.mapOpen = force ?? !this.mapOpen; if (this.mapOpen) this.mapSel = 0; }
  /** What can be chosen on the map: a goal in the city. On a circuit nothing: the GPS leads nowhere from there. */
  mapItems(): MapItem[] { const st = this.stage(); return this.zone.kind !== 'hub' ? [] : [{ n: 'Clear GPS', clear: true }, { n: 'Warm-up', goal: 'warmup' }, { n: 'First lap', goal: 'lap' }, ...EVENTS.filter(e => e.stage <= st).map(e => ({ n: EV_NAME[e.type] + ': ' + e.name, ev: e }))]; }
  mapMove(dir: -1 | 1): void { const n = this.mapItems().length || 1; this.mapSel = (this.mapSel + dir + n) % n; }
  /** Enter on the map: set (or clear) the GPS and close the map (all it does where there is nothing to choose). */
  mapActivate(): void { const it = this.mapItems()[this.mapSel]; this.toggleMap(false); if (!it) return; if (it.goal) this.goTo(it.goal); else this.setGps(it.ev ?? null); this.opts.onSfx('ok'); }
  /** The zone's map into a 2D context sized w x h (CSS pixels; the caller sets up the device-pixel transform and clears). */
  drawMapInto(g: CanvasRenderingContext2D, w: number, h: number): void {
    const PV = this.PV, st = this.stage(), z = this.zone;
    const b = zoneBounds(z), M = 40, bw = b.maxX - b.minX + 2 * M, bh = b.maxZ - b.minZ + 2 * M;
    const sc = Math.min(w / bw, h / bh);
    const px = (n: number) => n / sc, ox = (w - bw * sc) / 2 - (b.minX - M) * sc, oy = (h - bh * sc) / 2 - (b.minZ - M) * sc; g.save(); g.textBaseline = 'alphabetic'; g.translate(ox, oy); g.scale(sc, sc);
    // what a rival's name keeps clear of: words, and what is above and below the map; and as well as it can of the squares, the dots and the arrow
    const CREDIT = '11px ' + MAP_FONT, taken: Box[] = [b.minZ - M - 999, b.maxZ + M].map(y => ({ x: b.minX - M, y, w: bw, h: 999 })), marks: Box[] = [], mark = (x: number, y: number, r: number): void => { marks.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }); };
    g.font = CREDIT; { const long = px(g.measureText(OSM_CREDIT).width); taken.push({ x: px(w / 2 - ox) - long / 2, y: px(h - 18 - oy), w: long, h: px(13) }); }
    /** words on the map, round x: edged in the dark, as they may lie on a road, and inside it (inside the screen, where they are longer than the map is wide); of several heights at the freest */
    const words = (text: string, x: number, ...ys: number[]): void => {
      const long = g.measureText(text).width, half = long / 2, fits = long <= bw - px(12), lo = (fits ? b.minX - M + px(6) : px(6 - ox)) + half, hi = (fits ? b.maxX + M - px(6) : px(w - 6 - ox)) - half, at = clamp(x, lo, Math.max(lo, hi));
      const q = freest(ys.map(y => ({ x: at - half, y: y - px(9), w: long, h: px(12) })), taken, marks), y = q.y + px(9); taken.push(q); g.textAlign = 'center'; g.strokeStyle = 'rgba(5,7,10,.85)'; g.lineWidth = px(3); g.strokeText(text, at, y); g.fillText(text, at, y);
    };
    g.fillStyle = '#1b2a1b'; g.fillRect(b.minX - M, b.minZ - M, bw, bh);
    g.strokeStyle = 'rgba(200,205,215,.8)'; g.lineJoin = 'round';
    for (const r of zoneRoads(z)) {
      g.lineWidth = r.width; g.beginPath();
      r.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      if (r.loop) g.closePath();
      g.stroke();
    }
    const sel = this.mapOpen ? this.mapItems()[this.mapSel] : undefined;
    if (z.kind === 'hub') {
      g.fillStyle = ACCENT;
      for (const m of this.markers) { if (m.kind !== 'portal') continue; const hot = !!sel?.ev && trackOfEvent(sel.ev.id) === m.id, r = hot ? 22 : 14; g.fillRect(m.x - r / 2, m.z - r / 2, r, r); mark(m.x, m.z, r / 2); }
    }
    if (sel?.goal === 'warmup') { g.fillStyle = CHROME; g.beginPath(); g.arc(WARM.START.x, WARM.START.z, 9, 0, 7); g.fill(); }
    for (const m of this.hudMarkers()) {
      if (m.ev.stage > st) continue; const hot = !!sel && sel.ev === m.ev;
      g.fillStyle = EV_COL[m.ev.type]; g.beginPath(); g.arc(m.x, m.z, Math.max(hot ? 16 : 10, px(hot ? 8 : 5)), 0, 7); g.fill();
      if (hot && trackLoaded(trackOfEvent(m.ev.id))) { const r = routeFor(m.ev.id); g.strokeStyle = EV_COL[m.ev.type]; g.lineWidth = 6; g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (r.loop) g.closePath(); g.stroke(); }
    }
    const gps = this.gpsTarget;
    if (gps && gps.path.length) { g.strokeStyle = ACCENT; g.lineWidth = 5; g.setLineDash([10, 8]); g.beginPath(); gps.path.forEach((n, i) => i ? g.lineTo(n[0], n[1]) : g.moveTo(n[0], n[1])); g.stroke(); g.setLineDash([]); }
    if (z.kind === 'hub') { // what each portal leads to: all of them where there is room, else the chosen one
      const chosen = sel?.ev && trackOfEvent(sel.ev.id), signs = this.markers.filter(m => m.kind === 'portal' && (m.id === chosen || sc >= 1.3)).map(m => ({ x: m.x, z: m.z, r: m.id === chosen ? 11 : 7, sign: this.signOf(m.id as TrackId) })).sort((a, b) => a.x - b.x);
      for (const z of new Set(signs.map(q => q.z))) { // side by side in two rows of five, 60 m apart
        const row = signs.filter(q => q.z === z), set = (font: string, k: 0 | 1, by: string, join: string) => { g.font = font + MAP_FONT; return sideBySide(row.map(q => ({ x: q.x, parts: q.sign[k].split(by) })), join, s => g.measureText(s).width, px(6)); };
        set(`700 ${px(12)}px `, 0, ' ', ' ').forEach((lines, i) => { const q = row[i]; g.fillStyle = q.sign[2] ? '#9aa6b8' : ACCENT; lines.forEach((s, n) => words(s, q.x, z - q.r - px(5 + 12 * (lines.length - 1 - n)))); });
        g.fillStyle = 'rgba(223,231,242,.8)'; set(`600 ${px(10)}px `, 1, ' · ', ' · ').forEach((lines, i) => lines.forEach((s, n) => words(s, row[i].x, z + row[i].r + px(13 + 11 * n))));
      }
    }
    const k = Math.max(1, px(.75)), dot = Math.max(7, px(4)), seen = this.ais.filter(c => !c.parked && c.kind !== 'traffic'); mark(PV.x, PV.z, 12 * k); for (const c of seen) { mark(c.x, c.z, dot); g.fillStyle = c.kind === 'rival' ? TUBE_BLUE : CHROME; g.beginPath(); g.arc(c.x, c.z, dot, 0, 7); g.fill(); } // the arrow 18 px long at least, on a circuit of kilometres too
    for (const c of seen) if (c.kind === 'rival' && c.trip) { const under = c.z + dot + px(14), over = c.z - dot - px(8); g.fillStyle = TUBE_BLUE; g.font = `600 ${px(11)}px ` + MAP_FONT; words(c.name + ' ' + this.bound(c), c.x, ...[0, 7, 14, 21, 28, 35, 42].flatMap(n => [under + px(n), over - px(n)])); }
    g.save(); g.translate(PV.x, PV.z); g.rotate(Math.PI - PV.h); g.scale(k, k); g.fillStyle = ACCENT; g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill(); g.restore();
    g.restore();
    // the circuits and the hub are drawn from OpenStreetMap data (ODbL): credited on the map in both zones
    g.save(); g.font = CREDIT; g.fillStyle = 'rgba(223,231,242,.8)'; g.strokeStyle = 'rgba(5,7,10,.7)'; g.lineWidth = 3; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.strokeText(OSM_CREDIT, w / 2, h - 6); g.fillText(OSM_CREDIT, w / 2, h - 6); g.restore();
  }

  /** Free everything the Strip made (leaves first if the player is in it). */
  dispose(): void {
    this.exit();
    this.gen++;
    if (this.runner.active) this.runner.cleanup();
    for (const A of this.ais) this.disposeCar(A.m as THREE.Group | undefined);
    this.ais.length = 0;
    this.dropRibbon(); this.dropGate();
    this.setGps(null); this.gpsMat?.dispose(); this.gpsMat = null; this.warmView?.dispose(); this.warmView = null;
    if (this.env) { this.env.hub.dispose(); this.env.circuit.dispose(); this.env = null; }
    this.lot?.dispose(); this.lot = null; this.inLobby = false;
    if (this.mounted) { this.mounted.dispose(); this.mounted = null; }
    this.hub?.dispose(); this.hub = null;
    this.zone = { kind: 'hub' }; setWallZone(zoneWalls(this.zone));
    this.scene = new THREE.Scene(); this.markers = [];
    this.ready = false;
  }
}

/** One piece of a ribbon, from a to b (metres): its four corners in world units. It runs past both ends by half a width so the turns close. */
function quad([ax, az]: Pt, [bx, bz]: Pt, width: number, y: number): number[] {
  const hw = width / 2, L = Math.hypot(bx - ax, bz - az) || 1, ex = (bx - ax) / L * hw, ez = (bz - az) / L * hw, nx = -ez, nz = ex;
  return [(ax - ex + nx) * W, y * W, (az - ez + nz) * W, (ax - ex - nx) * W, y * W, (az - ez - nz) * W, (bx + ex + nx) * W, y * W, (bz + ez + nz) * W, (bx + ex - nx) * W, y * W, (bz + ez - nz) * W];
}
/** A flat strip along a path in metres, `width` m wide, `y` m up; the geometry is in world units: four corners and two triangles for each piece, in order. */
export function ribbon(path: Pt[], width: number, y: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < path.length - 1; k++) { const o = k * 4; pos.push(...quad(path[k], path[k + 1], width, y)); idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

/** A look's reflection map: sky above, grass below; the hub's one bright sun box, or the circuits' grey overcast with a
 *  broad soft patch of brighter cloud. */
function makeEnv(renderer: THREE.WebGLRenderer, w: Weather): THREE.WebGLRenderTarget {
  const s = new THREE.Scene(); s.background = new THREE.Color(w === 'hub' ? SKY : OVERCAST);
  const g = new THREE.BoxGeometry(1, 1, 1); const ms: THREE.Material[] = [];
  const P = (c: THREE.ColorRepresentation, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) }); ms.push(mat); const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); s.add(m); };
  P(GRASS, 1, 0, -4, 0, 60, .2, 60);
  if (w === 'hub') P(0xfff1dc, 6, 12, 14, 6, 6, .4, 6); else P(0xf4efe6, 3, 12, 14, 6, 12, .4, 12);
  const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(s, .035); pm.dispose();
  g.dispose(); ms.forEach(m => m.dispose());
  return t;
}
