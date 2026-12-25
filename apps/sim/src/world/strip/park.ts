/* The Strip's daylight hub and its mountable circuits. The hub (roads, portals, rental lot, exit) is built
   once; each circuit is a group mounted at its offset on demand. Data is in metres (district.ts); geometry
   and positions here are in world units (WORLD_PER_M per metre). Roads are drawn as flat ribbons from the
   data; a Blender model (public/strip/hub.glb, tracks/<id>.glb, metres) replaces them when it loads, and a
   failed load leaves the ribbons; a circuit's model is loaded once a session and cloned per mount. Markers: a ring and a
   beam per event / portal / return spot, and a park-name sign over each portal. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { warm, warmSky, within } from './warm';
import { EVENTS, EV_COL, TRACK_NAMES } from '../data';
import { WORLD_PER_M } from '../units';
import { HUB, getAssetBase, loadTrack, type TrackData, type TrackId } from './district';
import { download } from './download';
import { applyTrackMaterials, makeTrackLib, type TexLoad, type TrackLib } from './trackMaterials';
import type { RoadData, Route } from './routes';

const W = WORLD_PER_M;
export const SKY = 0x9fc5ee;
/** the circuits' overcast sky before its panorama loads (and their reflections' sky) */
export const OVERCAST = 0xaeb2b6;
export const GRASS = 0x5e7a3a;
export const ACCENT = '#ffd23f';
export const TUBE_BLUE = '#79a6ff';
export const CHROME = '#f3f6fb';

export type Loader = (url: string) => Promise<THREE.Object3D>;
/** A marker: x, z in world metres; a portal carries its park's name in English (label) and, in a browser, a sign over the ring (the scene writes it: names, races and stage in the player's language). */
export type SceneMarker = { id: string; kind: 'event' | 'portal' | 'return'; x: number; z: number; ring: THREE.Mesh; beam: THREE.Mesh; label?: string; sign?: THREE.Sprite };
/** setVisible hides or shows the hub's scenery (model, ribbons, portal markers) while a circuit is mounted; cpMark stays.
 *  setWeather: the hub's sunny flat look, or the circuits' overcast day (sky panorama, grey fog, soft light, grass). */
export type Weather = 'hub' | 'circuit';
export type Hub = { scene: THREE.Scene; markers: SceneMarker[]; cpMark: THREE.Group; roads: THREE.Mesh; modelReady: Promise<void>; setVisible(v: boolean): void; setWeather(w: Weather): void; /** the circuits' sky, once it has come */ sky(): THREE.Texture | null; dispose(): void };
export type Mounted = { group: THREE.Group; markers: SceneMarker[]; roads: THREE.Mesh; /** its model is up, or did not come */ modelReady: Promise<void>; model(): THREE.Object3D | null; failed(): boolean; /** its model is still on its way */ coming(): boolean; dispose(): void };
/** assetBase defaults to district's setAssetBase setting. */
/** trackLib: the circuits' materials (default: the session's, in a browser; null keeps the glb's flat colours). */
/** `renderer`: circuits are drawn once, piece by piece, before they are shown (warm.ts). */
export type ParkOpts = { loadModel?: Loader | null; assetBase?: string; trackLib?: TrackLib | null; renderer?: THREE.WebGLRenderer };
const baseOf = (opts: ParkOpts): string => opts.assetBase ?? getAssetBase();

// ---------------------------------------------------------------------------------- textures (browser only)
const hasDom = () => typeof document !== 'undefined';
function ctex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, o: { srgb?: boolean; rep?: boolean } = {}): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); if (!g) return null;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (o.rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** A soft white dot (glows, light pools, rival tags). The caller owns (disposes) it. */
export function radialTexture(): THREE.CanvasTexture | null {
  return ctex(128, 128, g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }, { srgb: false });
}

/** A sign's face (dark rounded box, paint-yellow text), with a smaller white line under the name when there is one; grey: nothing here is open yet. */
function signTex(text: string, sub: string, grey: boolean): THREE.CanvasTexture | null {
  return ctex(512, 128, (g, w, h) => {
    g.fillStyle = '#0e1217'; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, w, h, 18); else g.rect(0, 0, w, h); g.fill();
    const ink = grey ? '#9aa6b8' : ACCENT; g.strokeStyle = ink; g.lineWidth = 6; g.stroke();
    // a long name (a racer's, up to 24 characters) is set smaller so that it fits the box
    const face = (px: number) => `italic 900 ${px}px 'Barlow Condensed','Arial Narrow',sans-serif`;
    const line = (s: string, size: number, y: number, col: string) => {
      let px = size; g.fillStyle = col; g.font = face(px); const wide = g.measureText(s).width;
      if (wide > w - 48) { px = Math.max(26, Math.floor(px * (w - 48) / wide)); g.font = face(px); }
      g.fillText(s, w / 2, y + px * 28 / 74);
    };
    g.textAlign = 'center';
    if (!sub) line(text, 74, h / 2, ink); else { line(text, 62, 44, ink); line(sub, 38, 97, '#f3f6fb'); }
  });
}
/** A name sign: a park's at 12 x 3 m, 6 m up (the scene resizes it for a racer's name tag); null without a DOM. The caller owns it (disposeSign). */
export function nameSprite(text: string, sub = '', grey = false): THREE.Sprite | null {
  const tex = signTex(text, sub, grey); if (!tex) return null;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(12 * W, 3 * W, 1); s.position.y = 6 * W; s.name = 'sign';
  return s;
}
/** Write a sign anew (the language or the driver's stage changed, a rival has a new destination). */
export function rewriteSign(s: THREE.Sprite | undefined, text: string, sub = '', grey = false): void {
  const tex = s && signTex(text, sub, grey); if (!s || !tex) return; s.material.map?.dispose(); s.material.map = tex;
}
function disposeSign(s: THREE.Sprite | undefined): void { if (!s) return; s.material.map?.dispose(); s.material.dispose(); }

// ---------------------------------------------------------------------------------- road ribbons
/** Every road as a flat strip at its width, y = .01 m, in world units; loops close. */
export function roadRibbons(roads: RoadData[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const road of roads) {
    let pts = road.pts;
    if (road.loop && pts.length > 1) { const a = pts[0], b = pts[pts.length - 1]; if (a[0] === b[0] && a[1] === b[1]) pts = pts.slice(0, -1); }
    const n = pts.length; if (n < 2) continue;
    const hw = road.width / 2, y = .01 * W;
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const seg = (i: number): [number, number] => {
      const a = pts[i], b = pts[(i + 1) % n]; const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
    };
    for (let i = 0; i < n; i++) {
      const prev = i > 0 || road.loop ? seg((i - 1 + n) % n) : seg(0), next = i < n - 1 || road.loop ? seg(i) : seg(n - 2);
      let tx = prev[0] + next[0], tz = prev[1] + next[1]; const l = Math.hypot(tx, tz);
      if (l < 1e-6) { tx = next[0]; tz = next[1]; } else { tx /= l; tz /= l; }
      const nx = -tz, nz = tx; // left of travel
      pos.push((pts[i][0] + nx * hw) * W, y, (pts[i][1] + nz * hw) * W, (pts[i][0] - nx * hw) * W, y, (pts[i][1] - nz * hw) * W);
      nor.push(0, 1, 0, 0, 1, 0);
    }
    const last = road.loop ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n, l0 = 2 * i, r0 = 2 * i + 1, l1 = 2 * j, r1 = 2 * j + 1;
      idx.push(l0, l1, r0, r0, l1, r1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    parts.push(g);
  }
  if (!parts.length) { const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute([], 3)); return e; }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('strip park: road ribbons do not merge');
  merged.computeBoundingSphere(); merged.computeBoundingBox();
  return merged;
}

// ---------------------------------------------------------------------------------- route ribbon and gates
function ribbonMesh(g: THREE.BufferGeometry): THREE.Mesh {
  g.translate(0, .05 * W, 0); // roadRibbons sits at .01 W: lift to .06 W
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.name = 'routeRibbon'; m.renderOrder = 1; return m;
}
/** The event's route as a translucent accent strip `width` metres wide just above the road. */
export function routeRibbon(route: Route, width = 2): THREE.Mesh {
  return ribbonMesh(roadRibbons([{ id: 'route', pts: route.pts, loop: route.loop, width }]));
}
/** A drag strip: 0.3 m edge lines at each lane centre ± 2 m, from p0 along fwd for len metres (right = fwd rotated to the right). */
export function laneRibbon(p0: { x: number; z: number }, fwd: [number, number], right: [number, number], len: number, lanes: number[]): THREE.Mesh {
  const roads: RoadData[] = [];
  for (const l of lanes) for (const e of [-2, 2]) {
    const o = l + e;
    roads.push({ id: `lane${roads.length}`, pts: [[p0.x + right[0] * o, p0.z + right[1] * o], [p0.x + right[0] * o + fwd[0] * len, p0.z + right[1] * o + fwd[1] * len]], loop: false, width: .3 });
  }
  return ribbonMesh(roadRibbons(roads));
}
/** A checkpoint gate `width` metres across (local x), facing local z: two posts and a beam, in world units. */
export function gateMeshes(width: number): THREE.Group {
  const g = new THREE.Group(); g.name = 'cpGate';
  const mat = new THREE.MeshBasicMaterial({ color: ACCENT });
  const post = new THREE.BoxGeometry(.3 * W, 6 * W, .3 * W), beam = new THREE.BoxGeometry(width * W, .4 * W, .3 * W);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(post, mat); p.position.set(sx * width / 2 * W, 3 * W, 0); g.add(p); }
  const b = new THREE.Mesh(beam, mat); b.position.y = 6 * W; g.add(b);
  return g;
}
export function disposeGate(g: THREE.Object3D): void {
  g.removeFromParent();
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
  g.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) { geos.add(m.geometry); mats.add(m.material as THREE.Material); } });
  geos.forEach(x => x.dispose()); mats.forEach(x => x.dispose());
}

// ---------------------------------------------------------------------------------- markers
let ringGeo: THREE.RingGeometry | null = null, beamGeo: THREE.CylinderGeometry | null = null;
const sharedRing = (): THREE.RingGeometry => ringGeo ??= (() => { const g = new THREE.RingGeometry(5.5 * W, 7 * W, 48); g.rotateX(-Math.PI / 2); return g; })();
const sharedBeam = (): THREE.CylinderGeometry => beamGeo ??= new THREE.CylinderGeometry(.5 * W, 1.4 * W, 46 * W, 12, 1, true);

/** A marker's ring (flat on the ground) and beam; materials are per marker, geometries shared. Position them yourself (x, z). */
export function markerMeshes(_kind: SceneMarker['kind'], color: THREE.ColorRepresentation): { ring: THREE.Mesh; beam: THREE.Mesh } {
  const ring = new THREE.Mesh(sharedRing(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }));
  ring.position.y = .06 * W;
  const beam = new THREE.Mesh(sharedBeam(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.y = 23 * W;
  return { ring, beam };
}

// ---------------------------------------------------------------------------------- model loading
// circuit glb files are Draco-compressed (tools/blender/export_strip.py); the decoder ships in public/draco
type Gltf = Pick<typeof import('three-stdlib'), 'GLTFLoader' | 'DRACOLoader'>;
/** A glb loader sharing one Draco decoder (two workers) across loads; a failed load drops the decoder when no other
 *  load uses it, so a later mount starts it afresh instead of meeting the same failure. `read`: how the file is fetched (default: three's way). */
export function gltfLoader(mod: () => Promise<Gltf>, base: () => string): (url: string, read?: (url: string) => Promise<Blob>) => Promise<THREE.Object3D> {
  let draco: InstanceType<Gltf['DRACOLoader']> | null = null, users = 0;
  return async (url, read) => {
    const { GLTFLoader, DRACOLoader } = await mod();
    const gl = new GLTFLoader();
    if (!draco) { const d = new DRACOLoader(); d.setDecoderPath(base() + 'draco/'); d.setDecoderConfig({ type: 'wasm' }); d.setWorkerLimit(2); draco = d; }
    const d = draco; gl.setDRACOLoader(d); users++;
    try { return (await (read ? gl.parseAsync(await (await read(url)).arrayBuffer(), THREE.LoaderUtils.extractUrlBase(url)) : gl.loadAsync(url))).scene; }
    catch (err) { if (draco === d && users === 1) { d.dispose(); draco = null; } throw err; }
    finally { users--; }
  };
}
/** Only the two loaders, three's own, as the cars' (scene/car/carMeshes.ts): asked for by name, the whole three-stdlib comes along (2.4 MB). */
const threeLoaders = () => Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/loaders/DRACOLoader.js')])
  .then(([g, d]) => ({ GLTFLoader: g.GLTFLoader, DRACOLoader: d.DRACOLoader }) as unknown as Gltf);
const defaultLoader = gltfLoader(threeLoaders, getAssetBase);
/** A circuit's: a model whose line falls silent is given up, as its road is, or it would be the one that every later visit waits for (cachedLoader). The hub is built once, so its own may take its time. */
const circuitLoader: Loader = url => defaultLoader(url, download);
/** The session's circuit materials (textured from public/strip/tex), made on first use in a browser. */
let trackLib: TrackLib | null = null;
export function sessionTrackLib(): TrackLib | null {
  if (!hasDom()) return null;
  if (!trackLib) {
    const tl = new THREE.TextureLoader();
    trackLib = makeTrackLib((url, ok, fail) => {
      try { tl.load(url, ok, undefined, () => { console.warn('strip texture', url); fail(); }); } catch { fail(); }
    }, getAssetBase(), { aniso: 4 });
  }
  return trackLib;
}
/** A circuit loader that swaps the model's trk_* materials for the session's textured ones, once, before it is cached
 *  (so every mount's clone shares them). Kept per loader so the model cache (keyed by loader) still hits. */
const withMats = new WeakMap<Loader, Loader>();
function trackMaterialLoader(loader: Loader, lib: TrackLib | null): Loader {
  if (!lib) return loader;
  let w = withMats.get(loader);
  if (!w) { w = async url => { const root = await loader(url); applyTrackMaterials(root, lib); return root; }; withMats.set(loader, w); }
  return w;
}
const libOf = (opts: ParkOpts): TrackLib | null => opts.trackLib === undefined ? sessionTrackLib() : opts.trackLib;
function loaderOf(opts: ParkOpts, own: Loader): Loader | null {
  if (opts.loadModel === null) return null;
  if (opts.loadModel) return opts.loadModel;
  return hasDom() ? own : null;
}
function disposeObject(root: THREE.Object3D): void {
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.geometry) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat) continue;
      for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}
/** The circuits' loaded models, per loader and URL, kept for the session: a mount adds a clone (shared geometries and
 *  materials), never the original. A failed load is dropped, so the next entry tries again. */
const modelCache = new WeakMap<Loader, Map<string, Promise<THREE.Object3D>>>();
function cachedLoader(loader: Loader): Loader {
  return async url => {
    let m = modelCache.get(loader); if (!m) modelCache.set(loader, m = new Map());
    const cache = m; let p = cache.get(url);
    if (!p) { const q = loader(url); p = q; cache.set(url, q); q.catch(() => { if (cache.get(url) === q) cache.delete(url); }); }
    return (await p).clone();
  };
}
/** Load a model into `parent` (scaled to world units); hide `roads` on success, warn and keep them on failure.
 *  `shared`: the model is a clone of a cached original, so it owns no geometry or material (nothing to dispose).
 *  `hidden`: the owner is hidden, so the model arrives hidden. `before`: what to wait for before it is shown. */
function attachModel(loader: Loader | null, url: string, parent: THREE.Object3D, roads: THREE.Mesh, label: string, isDisposed: () => boolean, o: { shared?: boolean; hidden?: () => boolean; before?: (root: THREE.Object3D) => Promise<unknown> } = {}): { ready: Promise<void>; model(): THREE.Object3D | null; failed(): boolean; coming(): boolean } {
  let model: THREE.Object3D | null = null, failed = false;
  if (!loader) return { ready: Promise.resolve(), model: () => null, failed: () => false, coming: () => false };
  const ready = (async () => {
    try {
      const root = await loader(url); if (o.before) await o.before(root);
      if (isDisposed()) { if (!o.shared) disposeObject(root); return; }
      if (o.hidden?.()) root.visible = false;
      root.scale.setScalar(W);
      root.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
      root.name = 'model'; parent.add(root); roads.visible = false; model = root;
    } catch (err) { failed = true; console.warn(label, err); }
  })();
  return { ready, model: () => model, failed: () => failed, coming: () => !model && !failed };
}

/** The circuits' look: the CC0 overcast panorama (public/strip/tex/sky.jpg, Poly Haven overcast_soil_puresky) for
 *  their sky, its horizon for their fog, and the grass texture tiled every 4 m over their ground (`size`: the ground's
 *  side in world units). A failed load keeps the flat colours. */
export const HORIZON = 0x72706c;
export type CircuitLook = { sky: THREE.Texture | null; ground: THREE.MeshStandardMaterial; changed(): void };
export function dressSky(look: CircuitLook, size: number, load: TexLoad, base: string, aniso = 1): void {
  load(base + 'strip/tex/sky.jpg', t => {
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;   // no mip line down the sky at the panorama's seam
    t.needsUpdate = true; look.sky = t; look.changed();
  }, () => {});
  load(base + 'strip/tex/grass.jpg', t => {
    const m = look.ground, r = size / W / 4;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(r, r); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.needsUpdate = true;
    m.map = t; m.color.setHex(0xa79f86); m.needsUpdate = true;
  }, () => {});
}

// ---------------------------------------------------------------------------------- the hub
export function buildHub(opts: ParkOpts = {}): Hub {
  const scene = new THREE.Scene(); scene.name = 'strip';
  const sky = new THREE.Color(SKY), fog = new THREE.FogExp2(SKY, .0009 / W);
  scene.background = sky; scene.fog = fog;
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x7a8a5a, .9 * Math.PI); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4); sun.position.set(200 * W, 300 * W, 100 * W); sun.castShadow = false; scene.add(sun);

  const geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [], texs: THREE.Texture[] = [];
  const hubDisposed = () => disposed;
  const keepG = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const keepM = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };

  // The ground: a square of 416-unit cells reaching past the far plane (6500) that follows the camera, snapped to whole
  // 4 m grass tiles so the grass never slides. One plane 60 km across lost depth precision far from the origin and
  // hid the circuits' asphalt and run-off (2 cm above it) from some cameras.
  const GROUND = 32 * 416, TILE = 4 * W;
  const flatGrass = keepM(new THREE.MeshStandardMaterial({ color: GRASS, roughness: .95 }));
  const ground = new THREE.Mesh(keepG(new THREE.PlaneGeometry(GROUND, GROUND, 32, 32)), flatGrass);
  ground.rotation.x = -Math.PI / 2; ground.name = 'ground'; ground.frustumCulled = false; scene.add(ground);
  ground.onBeforeRender = (_r, _s, cam) => {
    const x = Math.round(cam.matrixWorld.elements[12] / TILE) * TILE, z = Math.round(cam.matrixWorld.elements[14] / TILE) * TILE;
    if (x !== ground.position.x || z !== ground.position.z) { ground.position.set(x, 0, z); ground.updateMatrixWorld(); }
  };
  // Two looks. The hub keeps its sunny flat colours. The circuits get an overcast day, as at the clone's: the sky
  // panorama with the fog turned to its horizon, most of the light from the grey sky and a weak, soft sun, and grass.
  let weather: Weather = 'hub';
  const look: CircuitLook = { sky: null, ground: keepM(new THREE.MeshStandardMaterial({ color: GRASS, roughness: .95 })), changed: () => setWeather(weather) };
  const setWeather = (w: Weather) => {
    weather = w; const c = w === 'circuit';
    scene.background = c ? (look.sky ?? sky.setHex(OVERCAST)) : sky.setHex(SKY);
    fog.color.setHex(c ? (look.sky ? HORIZON : OVERCAST) : SKY);
    hemi.color.setHex(c ? 0xe2e6ea : 0xcfe3ff); hemi.groundColor.setHex(c ? 0x5d5a4c : 0x7a8a5a); hemi.intensity = (c ? 1.15 : .9) * Math.PI;
    sun.color.setHex(c ? 0xf4efe6 : 0xfff1dc); sun.intensity = c ? 1.1 : 2.4;
    ground.material = c ? look.ground : flatGrass;
  };
  if (hasDom()) {
    const tl = new THREE.TextureLoader();
    dressSky(look, GROUND, (url, ok, fail) => {
      try { tl.load(url, t => { if (hubDisposed()) { t.dispose(); return; } texs.push(t); ok(t); }, undefined, fail); } catch { fail(); }   // a page without images keeps the colours
    }, baseOf(opts), 8);
  }
  const roads = new THREE.Mesh(keepG(roadRibbons(HUB.roads)), keepM(new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: .7 })));
  roads.name = 'roads'; scene.add(roads);

  const markers: SceneMarker[] = [];
  for (const [id, p] of Object.entries(HUB.portals)) {
    const { ring, beam } = markerMeshes('portal', ACCENT);
    ring.position.x = beam.position.x = p[0] * W; ring.position.z = beam.position.z = p[1] * W;
    scene.add(ring, beam);
    const label = TRACK_NAMES[id]?.en ?? id, sign = nameSprite(label) ?? undefined;
    if (sign) { sign.position.x = p[0] * W; sign.position.z = p[1] * W; scene.add(sign); }
    markers.push({ id, kind: 'portal', x: p[0], z: p[1], ring, beam, label, sign });
  }

  const cpMark = new THREE.Group(); cpMark.name = 'cpMark';
  const cpRing = new THREE.Mesh(keepG(new THREE.RingGeometry(6 * W, 7.5 * W, 48)), keepM(new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false })));
  cpRing.rotation.x = -Math.PI / 2; cpRing.position.y = .07 * W; cpMark.add(cpRing);
  const cpBeam = new THREE.Mesh(keepG(new THREE.CylinderGeometry(.6 * W, 1.6 * W, 40 * W, 12, 1, true)), keepM(new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })));
  cpBeam.position.y = 20 * W; cpMark.add(cpBeam);
  cpMark.visible = false; scene.add(cpMark);

  let disposed = false, hidden = false;
  const att = attachModel(loaderOf(opts, defaultLoader), baseOf(opts) + 'strip/hub.glb', scene, roads, 'strip hub model', () => disposed, { hidden: () => hidden });
  return {
    scene, markers, cpMark, roads, modelReady: att.ready,
    setVisible(v) {
      hidden = !v;
      const m = att.model(); if (m) m.visible = v;
      roads.visible = v && !m; // the model replaces the ribbons once it is in
      for (const mk of markers) { mk.ring.visible = mk.beam.visible = v; if (mk.sign) mk.sign.visible = v; }
    },
    setWeather, sky: () => look.sky,
    dispose() {
      if (disposed) return; disposed = true;
      const m = att.model(); if (m) disposeObject(m);
      for (const mk of markers) { (mk.ring.material as THREE.Material).dispose(); (mk.beam.material as THREE.Material).dispose(); disposeSign(mk.sign); }
      sharedRing().dispose(); sharedBeam().dispose();
      for (const g of geos) g.dispose();
      for (const x of mats) x.dispose();
      for (const t of texs) t.dispose();
      scene.clear();
    },
  };
}

// ---------------------------------------------------------------------------------- a circuit
/** A circuit on its way before it is entered: its road, model and pictures into the session's caches, then on to the GPU.
 *  An entry that comes meanwhile waits for the same files, not for new ones. Says whether its model came; never rejects. */
export async function preloadTrack(id: TrackId, scene: THREE.Scene, opts: ParkOpts & { fetchTrack?: (url: string) => Promise<TrackData>; sky?: () => THREE.Texture | null }, off: () => boolean): Promise<boolean> {
  const loader = loaderOf(opts, circuitLoader), lib = libOf(opts);
  try {
    const [, root] = await Promise.all([loadTrack(id, opts.fetchTrack), loader ? cachedLoader(trackMaterialLoader(loader, lib))(baseOf(opts) + 'strip/tracks/' + id + '.glb') : null]);
    if (!root || off()) return false; lib?.again?.(); await within(lib?.settled?.() ?? Promise.resolve(), 8000);
    if (opts.renderer) { warmSky(opts.renderer, opts.sky?.() ?? null); await warm(opts.renderer, root, scene, off); } return !off();
  } catch (err) { console.warn('strip: could not fetch circuit ahead', id, err); return false; }
}
export function mountTrack(scene: THREE.Scene, track: TrackData, opts: ParkOpts = {}): Mounted {
  const [ox, oz] = track.offset;
  const group = new THREE.Group(); group.name = 'track:' + track.id; group.position.set(ox * W, 0, oz * W);
  const geo = roadRibbons([{ id: 'centre', pts: track.centre.pts, loop: true, width: track.centre.width }]);
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: .7 });
  const roads = new THREE.Mesh(geo, roadMat); roads.name = 'roads'; group.add(roads);

  const markers: SceneMarker[] = [];
  const put = (id: string, kind: SceneMarker['kind'], local: [number, number], color: THREE.ColorRepresentation) => {
    const { ring, beam } = markerMeshes(kind, color);
    ring.position.x = beam.position.x = local[0] * W; ring.position.z = beam.position.z = local[1] * W;
    group.add(ring, beam); markers.push({ id, kind, x: local[0] + ox, z: local[1] + oz, ring, beam });
  };
  for (const [id, p] of Object.entries(track.markers)) {
    const ev = EVENTS.find(e => e.id === id);
    put(id, 'event', p, (ev && EV_COL[ev.type]) || ACCENT);
  }
  put(track.id, 'return', track.return, CHROME);
  scene.add(group);

  let disposed = false;
  const loader = loaderOf(opts, circuitLoader), lib = libOf(opts), r = opts.renderer; lib?.again?.(); // (what did not come for the circuit before is asked for once more)
  // the plain road is there to drive on meanwhile: the pictures get a moment to come with the model, so it is not built twice
  const before = r && (async (root: THREE.Object3D) => { await within(lib?.settled?.() ?? Promise.resolve(), 1500); await warm(r, root, scene, () => disposed); });
  const att = attachModel(loader && cachedLoader(trackMaterialLoader(loader, lib)), baseOf(opts) + 'strip/tracks/' + track.id + '.glb', group, roads, 'strip track model ' + track.id, () => disposed, { shared: true, before });
  return {
    group, markers, roads, modelReady: att.ready, model: att.model, failed: att.failed, coming: att.coming,
    dispose() {
      if (disposed) return; disposed = true;
      group.removeFromParent();
      // the model is a clone of the session's cached original: its geometries and materials stay for the next entry,
      // and so do the markers' shared ring and beam geometries (the hub's portals use them too)
      for (const mk of markers) { (mk.ring.material as THREE.Material).dispose(); (mk.beam.material as THREE.Material).dispose(); }
      geo.dispose(); roadMat.dispose();
      group.clear();
    },
  };
}
