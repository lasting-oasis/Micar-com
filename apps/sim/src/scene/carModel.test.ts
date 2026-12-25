import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

// carModel draws its shared textures on canvases and builds the lofted bodies from the atlas: stand-ins for both, so
// the mesh-body path can be checked without a browser
vi.mock('./car/carAtlas', async (orig) => ({ ...(await orig<object>()), getCarAtlas: () => ({ map: null, orm: null, emissive: null }), stepCarAtlas: () => true, disposeCarAtlas: () => {} }));
vi.mock('./car/carStyles', async () => {
    const T = await import('three');
    const box = () => new T.BoxGeometry(1, 1, 1);
    const geo = {
        paint: box(), trim: box(), glass: box(), wheel: box(), wheelBlur: box(), farPaint: box(), farTrim: box(),
        halos: (() => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 1, -4, 0, 1, 4], 3)); g.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1], 3)); g.setAttribute('lampDir', new T.Float32BufferAttribute([-1, 1], 1)); return g; })(),
        beamZ: -4.5, wheelPos: [[-1.5, -2.9], [1.5, -2.9], [-1.5, 2.7], [1.5, 2.7]].map(([x, z]) => new T.Vector3(x, 0.68, z)),
        smokePos: new T.Vector3(0, 1.5, -3.5), length: 9.4, width: 3.6, height: 3,
    };
    return { getStyleGeometry: () => geo, isStyleBuilt: () => true, stepStyle: () => true, disposeStyleGeometries: () => {} };
});
const ctx = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {} });
vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) });

import { CAR_BODY_CHANGE, LAMP_BRAKE, TAIL_LENS_NIGHT, applyCarPaint, buildCarModel, carFrameTick, disposeCarModel, precompileCarsTick, setCarLights, syncCarWheels, updateCarLights, updateCars } from './carModel';
import { makeCarMeshCache, setCarMeshCache, type MicarExtras } from './car/carMeshes';

const EXTRAS: MicarExtras = {
    id: 'toyota-camry', category: 'sedan', length: 4.8, width: 2.0, height: 1.5, belt_height: 1.0, tyre_width: 0.22,
    wheels: { front: { z: -1.4, r: 0.35, y: 0.35, x_out: 0.98 }, rear: { z: 1.3, r: 0.42, y: 0.42, x_out: 0.96 } },
};
const fakeGltf = (id = EXTRAS.id) => {
    const root = new THREE.Group();
    for (const name of ['body', 'far']) {
        const g = new THREE.Group(); g.name = name;
        for (const mat of ['paint', 'glass', 'dark']) { const geo = new THREE.BoxGeometry(2, 1.5, 4.8); geo.translate(0, 0.75, 0); g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name: mat }))); }
        if (name === 'body') g.userData = { micar: JSON.stringify({ ...EXTRAS, id }) };
        root.add(g);
    }
    return root;
};

type Parts = { body: THREE.Mesh; trim: THREE.Mesh; glass: THREE.Mesh; wheelMesh: THREE.InstancedMesh; farBody: THREE.Mesh; farTrim: THREE.Mesh; halos: THREE.Points; lampPatch: THREE.Mesh; farLampPatch: THREE.Mesh; length: number; width: number; mesh: string | null };
const partsOf = (g: THREE.Object3D) => g.userData.car as Parts;
const zLen = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!.max.z - g.boundingBox!.min.z; };
const wheelAt = (p: Parts, i: number) => { const m = new THREE.Matrix4(); p.wheelMesh.getMatrixAt(i, m); const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(pos, q, s); return { pos, q, s }; };

let urls: string[] = [];
let release: () => void = () => {};
/** A loader that waits until the test lets it finish, so the lofted fallback can be seen first. */
const deferred = (id = EXTRAS.id) => makeCarMeshCache(url => { urls.push(url); return new Promise(res => { release = () => res(fakeGltf(id)); }); }, () => '/');
// every test starts with the Camry already loaded (each one runs alone too); a test that needs a load installs its own cache
let loaded: ReturnType<typeof makeCarMeshCache>;
beforeAll(async () => { loaded = makeCarMeshCache(async () => fakeGltf(), () => '/'); await loaded.when('toyota-camry'); });
beforeEach(() => { urls = []; setCarMeshCache(loaded); });

describe('a car with its own model', () => {
    it('loads the Corvette exterior and fits its wheels after selection', async () => {
        const id = 'chevrolet-corvette';
        setCarMeshCache(deferred(id));
        const { group } = buildCarModel('sports', '#aaaaaa', 100, 100, id);
        try {
            const c = group.userData.car;
            expect(c.mesh).toBeNull();
            expect(urls).toEqual(['/cars/chevrolet-corvette.glb?v=exteriors2']);
            release(); await new Promise(r => setTimeout(r, 0));
            expect(c.mesh).toBe(id);
            expect(c.body.parent).toBe(c.tilt);
            expect(c.farBody.parent).toBe(c.tilt);
            expect(c.pivots[0].position.y).toBeCloseTo(EXTRAS.wheels.front.y * 2);
            expect(c.wheelScale[2].y).toBeCloseTo(EXTRAS.wheels.rear.r / EXTRAS.wheels.front.r);
        } finally { disposeCarModel(group); }
    });
    it('shows the lofted body while its model loads, then its own body, glass, dark trim, wheels and far version', async () => {
        setCarMeshCache(deferred());
        const { group } = buildCarModel('sedan', '#ff0000', 100, 100, 'toyota-camry');
        const c = partsOf(group);
        let changed = 0; group.addEventListener(CAR_BODY_CHANGE as never, () => { changed++; });
        expect(c.mesh).toBeNull();
        expect(zLen(c.body.geometry)).toBeCloseTo(1); // the stand-in lofted sedan
        expect(urls).toEqual(['/cars/toyota-camry.glb?v=exteriors2']);
        release(); await new Promise(r => setTimeout(r, 0));
        expect(c.mesh).toBe('toyota-camry');
        expect(changed).toBe(1); // so the Garage and the driven car fit their kit again
        expect(zLen(c.body.geometry)).toBeCloseTo(9.6, 4);
        expect(zLen(c.glass.geometry)).toBeCloseTo(9.6, 4);
        expect(zLen(c.trim.geometry)).toBeCloseTo(9.6, 4);
        expect(zLen(c.farBody.geometry)).toBeCloseTo(9.6, 4);
        expect(c.length).toBeCloseTo(9.6); expect(c.width).toBeCloseTo(4); // the contact shadow follows the model
        // the dark parts have no UVs: a plain black material, not the atlas trim
        const dark = c.trim.material as THREE.MeshStandardMaterial;
        expect(dark.map).toBeNull(); expect(dark.color.getHex()).toBeLessThan(0x202020);
        expect(c.farTrim.material).toBe(dark);
        // the per-car paint is kept on the new body and the far version
        expect((c.body.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('ff0000');
        expect(c.farBody.material).toBe(c.body.material);
        disposeCarModel(group);
    });

    it('a second car of the same model gets it at once, without a second fetch', () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        expect(partsOf(group).mesh).toBe('toyota-camry');
        expect(urls).toEqual([]);
        disposeCarModel(group);
    });

    it('keeps paint colour, rust, mud and broken glass working', () => {
        const { group, body } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group), mat = body.material as THREE.MeshStandardMaterial;
        const u = mat.userData.carPaint as { carDirt: { value: number }; carRust: { value: number } };
        const clean = c.glass.material;
        applyCarPaint(body, '#3366cc', 20, true);
        expect(u.carRust.value).toBeGreaterThan(0); expect(u.carDirt.value).toBe(1);
        expect(c.glass.material).not.toBe(clean); // cracked glass on a wreck
        applyCarPaint(body, '#3366cc', 100, false);
        expect(u.carRust.value).toBe(0); expect(u.carDirt.value).toBe(0); expect(c.glass.material).toBe(clean);
        disposeCarModel(group);
    });

    it('places the wheels from the model, and they still roll and steer', () => {
        const { group, wheels, frontPivots } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group);
        const fr = wheelAt(c, 1).pos, rl = wheelAt(c, 2);
        expect(fr.x).toBeCloseTo(0.98 * 2 - 0.22); expect(fr.z).toBeCloseTo(-2.8); expect(fr.y).toBeCloseTo(0.7);
        expect(rl.pos.x).toBeCloseTo(-(0.96 * 2 - 0.22)); expect(rl.pos.y).toBeCloseTo(0.84);
        expect(rl.s.x).toBeCloseTo(0.42 / 0.35); // the bigger rear tyres
        // the culling sphere is built from the placed wheels: it holds all four
        const sphere = c.wheelMesh.boundingSphere!;
        for (const i of [0, 1, 2, 3]) expect(sphere.containsPoint(wheelAt(c, i).pos)).toBe(true);
        frontPivots[0].rotation.y = 0.4; wheels[0].rotateX(0.3); syncCarWheels(group);
        const fl = wheelAt(c, 0);
        expect(fl.q.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.3);
        expect(fl.pos.z).toBeCloseTo(-2.8);
        disposeCarModel(group);
    });

    it('lights its own lamp lenses as a lofted car lights its trim, in every mode (the tail ones with their own glow); its black trim stays black', () => {
        const lofted = buildCarModel('sedan', '#00ff00', 100, 100).group, L = partsOf(lofted);
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group), dark = c.trim.material;
        expect(c.lampPatch.visible).toBe(true); expect(c.lampPatch.parent).toBe(c.trim); // (the far switch hides it with the trim)
        expect(c.lampPatch.geometry.getIndex()!.count).toBeGreaterThan(0);
        const key = (L.trim.material as THREE.Material).customProgramCacheKey();
        for (const m of ['on', 'brake', 'reverse', 'off'] as const) {
            setCarLights(lofted, m); setCarLights(group, m);
            if (m === 'off') { // unlit (every parked car): the plain trim, one material, so the lenses are one draw (three draws a
                expect(c.lampPatch.material).toBe(L.trim.material); // single material over the whole geometry, groups or not)
                expect(Array.isArray(c.farLampPatch.material)).toBe(false); expect(c.farLampPatch.material).toBe(L.trim.material);
                continue;
            }
            const [head, tail] = c.lampPatch.material as THREE.Material[]; // meshLamps' two groups: head lenses, tail lenses
            expect(head).toBe(L.trim.material); // the same lamp material (and shader) as the lofted trim
            {
                expect(tail).not.toBe(head); expect(tail.customProgramCacheKey()).toBe(key); // its own glow...
                // ...on the same shader program: everything three builds the program from is the head material's, all but the glow
                const program = (x: THREE.Material) => { const j = x.toJSON() as Record<string, unknown>; delete j.uuid; delete j.emissiveIntensity; return j; };
                expect(program(tail)).toEqual(program(head));
                // and the same lamp uniforms for the mode: braking brightens the tail lamps, reversing lights the reverse lamps
                const uniforms = (x: THREE.Material) => { const sh = { uniforms: {} as Record<string, { value: number }>, fragmentShader: '#include <common> #include <emissivemap_fragment>' };
                    x.onBeforeCompile(sh as never, null as never); return [sh.uniforms.lampBrake.value, sh.uniforms.lampReverse.value]; };
                expect(uniforms(tail)).toEqual(uniforms(head));
                expect(uniforms(tail)).toEqual(m === 'brake' ? [LAMP_BRAKE, 0] : m === 'reverse' ? [1, 3] : [1, 0]);
            }
            expect(c.trim.material).toBe(dark); expect(c.farTrim.material).toBe(dark);
        }
        disposeCarModel(group); disposeCarModel(lofted);
    });

    it("reads red at night: its tail lenses' glow does not rise with the head lamps' (it falls to TAIL_LENS_NIGHT), so braking does not tone-map to white", () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group), glow = (m: 'on' | 'brake') => { setCarLights(group, m); return (c.lampPatch.material as THREE.MeshStandardMaterial[]).map(x => x.emissiveIntensity); };
        updateCarLights(0); // by day: as before, head and tail alike
        expect(glow('on')).toEqual([0.7, 0.7]); expect(glow('brake')).toEqual([0.7, 0.7]);
        updateCarLights(1); // at night the head lamps brighten; the tail lenses do not
        const [head, tail] = glow('brake');
        expect(head).toBeCloseTo(3); expect(tail).toBeCloseTo(TAIL_LENS_NIGHT);
        // what the screen shows (three's ACES filmic, at the night sky's exposure, atmosphere.ts: 1.55) for the tail lamp
        // swatch's glow (#ff2020, linear), braking (LAMP_BRAKE) and not: the tail lenses' glow reads red; the head lamps' would not
        const shown = (k: number, brake: number) => {
            const lin = (s: number) => ((s / 255 + 0.055) / 1.055) ** 2.4, x = [1, lin(0x20), lin(0x20)].map(v => v * k * brake * 1.55 / 0.6);
            const a = [0.59719 * x[0] + 0.35458 * x[1] + 0.04823 * x[2], 0.076 * x[0] + 0.90834 * x[1] + 0.01566 * x[2], 0.0284 * x[0] + 0.13383 * x[1] + 0.83777 * x[2]]
                .map(v => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081));
            return [1.60475 * a[0] - 0.53108 * a[1] - 0.07367 * a[2], -0.10208 * a[0] + 1.10813 * a[1] - 0.00605 * a[2], -0.00327 * a[0] - 0.07276 * a[1] + 1.07602 * a[2]]
                .map(v => { const y = Math.min(1, Math.max(0, v)); return Math.round(255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055)); });
        };
        const red = shown(tail, LAMP_BRAKE), dim = shown(tail, 1), white = shown(head, LAMP_BRAKE);
        expect(red[0]).toBe(255); expect(red[1]).toBeLessThan(100); expect(red[2]).toBeLessThan(80); // braking: bright red
        expect(dim[0]).toBeGreaterThan(150); expect(dim[1]).toBeLessThan(40); // on: a deeper red
        expect(white[1]).toBeGreaterThan(170); // (what they had: the head lamps' glow on a tail lens is near white)
        updateCarLights(0);
        disposeCarModel(group);
    });

    it('glows at night in front of its own lamps: tail red, brighter when braking, whitish reversing; none by day or parked', async () => {
        const { updateCarLights } = await import('./carModel');
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group), p = c.halos.geometry.getAttribute('position'), dir = c.halos.geometry.getAttribute('lampDir');
        expect(p.count).toBe(4);
        for (let i = 0; i < 4; i++) expect(Math.sign(p.getZ(i))).toBe(dir.getX(i) < 0 ? -1 : 1); // head lamps at the nose, tail lamps at the tail
        setCarLights(group, 'on');
        expect(c.halos.visible).toBe(false); // by day
        updateCarLights(1);
        expect(c.halos.visible).toBe(true);
        const tail = () => { const col = c.halos.geometry.getAttribute('color'); for (let i = 0; i < 4; i++) if (dir.getX(i) > 0) return [col.getX(i), col.getY(i), col.getZ(i)]; return []; };
        const on = tail(); setCarLights(group, 'brake'); const brake = tail(); setCarLights(group, 'reverse'); const rev = tail();
        expect(brake[0]).toBeGreaterThan(on[0]); expect(rev[1]).toBeGreaterThan(.5); // brighter red; whitish
        setCarLights(group, 'off'); expect(c.halos.visible).toBe(false); // parked
        updateCarLights(0);
        disposeCarModel(group);
    });

    it('lamps set before its model arrives are lit on the model once it does (the Garage and the town order)', async () => {
        const { updateCarLights } = await import('./carModel');
        setCarMeshCache(deferred());
        const lofted = buildCarModel('sedan', '#00ff00', 100, 100).group;
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group);
        setCarLights(group, 'on'); setCarLights(lofted, 'on'); updateCarLights(1);
        release(); await new Promise(r => setTimeout(r, 0));
        expect(c.mesh).toBe('toyota-camry');
        expect((c.lampPatch.material as THREE.Material[])[0]).toBe(partsOf(lofted).trim.material);
        expect(c.halos.visible).toBe(true); expect(c.halos.geometry.getAttribute('position').count).toBe(4);
        updateCarLights(0);
        disposeCarModel(group); disposeCarModel(lofted);
    });

    it('lays the headlight beam on the road ahead of its own nose when driven at night', () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group) as Parts & { tilt: THREE.Group };
        updateCarLights(1);
        updateCars(new THREE.Vector3(0, 5, 10), true, group);
        const beam = c.tilt.children.find(o => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry) as THREE.Mesh;
        expect(beam).toBeTruthy(); expect(beam.visible).toBe(true);
        expect(beam.position.z).toBeCloseTo(-4.8 - 16.4, 4); // the model's nose (-4.8), not the lofted sedan's (-4.5)
        updateCarLights(1); // (the next frame's: the beam is made on the first night frame)
        expect((beam.material as THREE.MeshBasicMaterial).opacity).toBeGreaterThan(0);
        updateCarLights(0); updateCars(new THREE.Vector3(0, 5, 10), true, group);
        expect(beam.parent).toBeNull();
        disposeCarModel(group);
    });

    it('keeps its lamps lit on its far version (the lenses seated on the far body, under the far trim, lit by the same mode)', async () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group), mg = (await loaded.when('toyota-camry'))!;
        expect(c.farLampPatch.parent).toBe(c.farTrim); expect(c.farLampPatch.visible).toBe(true);
        expect(c.lampPatch.geometry).toBe(mg.lamps); expect(c.farLampPatch.geometry).toBe(mg.farLamps);
        for (const m of ['on', 'brake', 'reverse', 'off'] as const) { setCarLights(group, m); expect(c.farLampPatch.material).toBe(c.lampPatch.material); }
        setCarLights(group, 'brake');
        const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5e5); // (below the next test's +1e6: the LOD check runs 4x a second)
        updateCars(new THREE.Vector3(500, 0, 0), true, null); // far away
        now.mockRestore();
        expect(c.farTrim.visible).toBe(true); expect(c.trim.visible).toBe(false); // the far version, with its lit lenses
        disposeCarModel(group);
    });

    it('switches to its far version away from the camera', () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group);
        const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1e6); // past the 4-a-second LOD check
        updateCars(new THREE.Vector3(500, 0, 0), true, null);
        now.mockRestore();
        expect(c.body.visible).toBe(false); expect(c.wheelMesh.visible).toBe(false);
        expect(c.farBody.visible).toBe(true); expect(c.farTrim.visible).toBe(true);
        disposeCarModel(group);
    });

    it('a model arriving under a kit (wheel count 0) still culls its wheels by all four', async () => {
        setCarMeshCache(deferred());
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group);
        c.wheelMesh.count = 0; // what the Night Tuner kit's replaceWheels does
        release(); await new Promise(r => setTimeout(r, 0));
        expect(c.mesh).toBe('toyota-camry'); // the model did arrive
        expect(c.wheelMesh.count).toBe(0); // left as the kit set it
        c.wheelMesh.count = 4; // the kit comes off (removeWheels)
        const sphere = c.wheelMesh.boundingSphere!;
        expect(sphere.radius).toBeGreaterThan(2); // not empty (-1): it spans the axles, 2.8 world units from the middle
        for (const i of [0, 1, 2, 3]) expect(sphere.containsPoint(wheelAt(c, i).pos)).toBe(true);
        disposeCarModel(group);
    });

    it('a car disposed before its model arrives is left alone', async () => {
        let done: () => void = () => {};
        setCarMeshCache(makeCarMeshCache(() => new Promise(res => { done = () => res(fakeGltf()); }), () => '/'));
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'honda-fit');
        const before = partsOf(group).body.geometry;
        disposeCarModel(group);
        done(); await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).body.geometry).toBe(before);
        expect(partsOf(group).mesh).toBeNull();
    });
});

describe('a car without its own model', () => {
    it('keeps the lofted body and asks for no file', () => {
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100);
        const c = partsOf(group);
        expect(c.mesh).toBeNull(); expect(zLen(c.body.geometry)).toBeCloseTo(1);
        setCarLights(group, 'on');
        expect(c.trim.material).not.toBe(c.farBody.material);
        expect(urls).toEqual([]);
        disposeCarModel(group);
    });
});

describe('in a world that precompiles the car shaders', () => {
    it('a car with its own model keeps the lofted body until the precompile is done, so its first draw compiles nothing', async () => {
        setCarMeshCache(makeCarMeshCache(async () => fakeGltf(), () => '/'));
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry', true);
        await new Promise(r => setTimeout(r, 0)); // the model has loaded
        expect(partsOf(group).mesh).toBeNull();
        // a stand-in renderer: the precompile builds its probe, compiles, then draws it once
        const renderer = { compile() {}, render() {}, getScissorTest: () => false, getScissor: (v: THREE.Vector4) => v, setScissor() {}, setScissorTest() {}, shadowMap: { enabled: true, needsUpdate: false } } as unknown as THREE.WebGLRenderer;
        const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
        carFrameTick(); precompileCarsTick(renderer, scene, cam); // build + compile
        expect(partsOf(group).mesh).toBeNull();
        carFrameTick(); precompileCarsTick(renderer, scene, cam); // draw: done
        expect(partsOf(group).mesh).toBe('toyota-camry');
        // and once it is done, the next car gets its model at once
        const next = buildCarModel('sedan', '#0000ff', 100, 100, 'toyota-camry', true).group;
        expect(partsOf(next).mesh).toBe('toyota-camry');
        disposeCarModel(group); disposeCarModel(next);
    });
});

describe('when the player leaves the town before the precompile', () => {
    it('a model that arrives after the player left the town goes in at once (the hold is asked on arrival)', async () => {
        const { disposeSharedCarAssets } = await import('./carModel');
        disposeSharedCarAssets(); // no precompile done
        setCarMeshCache(deferred());
        let inTown = true;
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'honda-civic', () => inTown);
        inTown = false; // into the Strip while the model still loads
        release(); await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).mesh).not.toBeNull();
        disposeCarModel(group);
    });
    it('a held model waits for the precompile however long it takes, and goes in when the player leaves the town', async () => {
        const { disposeSharedCarAssets, releaseHeldCarBodies } = await import('./carModel');
        disposeSharedCarAssets(); // the precompile starts over: not done
        setCarMeshCache(makeCarMeshCache(async () => fakeGltf(), () => '/'));
        const t0 = performance.now();
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'honda-civic', true);
        await new Promise(r => setTimeout(r, 0));
        // a slow machine: a minute of frames and still no precompile done: no model yet (no shader stall)
        const s = vi.spyOn(performance, 'now').mockReturnValue(t0 + 60000); updateCars(new THREE.Vector3(), true, null); s.mockRestore();
        expect(partsOf(group).mesh).toBeNull();
        releaseHeldCarBodies(); // into the Strip: the town's precompile will not come
        expect(partsOf(group).mesh).not.toBeNull(); // (the stand-in model's extras name it toyota-camry)
        disposeCarModel(group);
    });
});

describe('when the precompile fails', () => {
    const heldCamry = async () => {
        const { disposeSharedCarAssets } = await import('./carModel');
        disposeSharedCarAssets();
        setCarMeshCache(makeCarMeshCache(async () => fakeGltf(), () => '/'));
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry', true);
        await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).mesh).toBeNull(); // held for the precompile
        return group;
    };
    /** a renderer whose one program is not ready until `program` says so (an error thrown there ends the wait) */
    const compiling = (program: () => boolean, lost = () => false) => ({ compile: () => new Set([{}]), properties: { get: () => ({ currentProgram: { isReady: program } }) }, getContext: () => ({ isContextLost: lost }), render() {}, getScissorTest: () => false, getScissor: (v: THREE.Vector4) => v, setScissor() {}, setScissorTest() {}, shadowMap: { enabled: false, needsUpdate: false } }) as unknown as THREE.WebGLRenderer;
    it('a compile that fails while it is waited for gives up the same way', async () => {
        const group = await heldCamry(), warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const scene = new THREE.Scene();
        carFrameTick(); precompileCarsTick(compiling(() => { throw new Error('context lost'); }), scene, new THREE.PerspectiveCamera());
        await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).mesh).toBe('toyota-camry'); expect(warn).toHaveBeenCalledTimes(1); expect(scene.children.length).toBe(0);
        warn.mockRestore(); disposeCarModel(group);
    });
    it('a slow compile is waited for however long it takes; a lost context (which never finishes it) is given up', async () => {
        const group = await heldCamry(), warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let lost = false;
        const scene = new THREE.Scene(), r = compiling(() => false, () => lost), cam = new THREE.PerspectiveCamera(), t0 = performance.now();
        carFrameTick(); precompileCarsTick(r, scene, cam);
        const at = (ms: number) => { const s = vi.spyOn(performance, 'now').mockReturnValue(t0 + ms); carFrameTick(); precompileCarsTick(r, scene, cam); s.mockRestore(); };
        at(60000); expect(partsOf(group).mesh).toBeNull(); expect(warn).not.toHaveBeenCalled(); // a minute in: still compiling, still held
        lost = true; // the context goes
        at(61000); expect(partsOf(group).mesh).toBe('toyota-camry'); expect(warn).toHaveBeenCalledTimes(1); expect(scene.children.length).toBe(0);
        warn.mockRestore(); disposeCarModel(group);
    });
    it('a draw that throws still gives the renderer its whole view back, and gives up', async () => {
        const group = await heldCamry(), warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const box0 = new THREE.Vector4(0, 0, 1280, 720), calls: string[] = [];
        let scissorOn = false; const box = box0.clone();
        const r = { compile() {}, render() { throw new Error('draw failed'); }, getScissorTest: () => scissorOn, getScissor: (v: THREE.Vector4) => v.copy(box),
            setScissor: (v: THREE.Vector4 | number, y?: number, w?: number, h?: number) => { if (typeof v === 'number') box.set(v, y!, w!, h!); else box.copy(v); calls.push('box'); },
            setScissorTest: (on: boolean) => { scissorOn = on; calls.push('test ' + on); }, shadowMap: { enabled: false, needsUpdate: false } } as unknown as THREE.WebGLRenderer;
        const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
        carFrameTick(); precompileCarsTick(r, scene, cam); // build + compile (nothing to wait for): on to the draw
        carFrameTick(); precompileCarsTick(r, scene, cam); // the draw throws
        expect(scissorOn).toBe(false); expect(box.equals(box0)).toBe(true); expect(calls.at(-1)).toBe('test false');
        expect(partsOf(group).mesh).toBe('toyota-camry'); expect(warn).toHaveBeenCalledTimes(1); expect(scene.children.length).toBe(0);
        warn.mockRestore(); disposeCarModel(group);
    });
    it('gives it up once, warns, and puts the held models in (the town is not left on lofted bodies)', async () => {
        const { disposeSharedCarAssets } = await import('./carModel');
        disposeSharedCarAssets();
        setCarMeshCache(makeCarMeshCache(async () => fakeGltf(), () => '/'));
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry', true);
        await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).mesh).toBeNull(); // held for the precompile
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const broken = { compile() { throw new Error('context lost'); }, render() {}, getScissorTest: () => false, getScissor: (v: THREE.Vector4) => v, setScissor() {}, setScissorTest() {}, shadowMap: { enabled: false, needsUpdate: false } } as unknown as THREE.WebGLRenderer;
        const scene = new THREE.Scene();
        carFrameTick(); precompileCarsTick(broken, scene, new THREE.PerspectiveCamera());
        expect(partsOf(group).mesh).toBe('toyota-camry');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(scene.children.length).toBe(0); // the probe car is gone again
        carFrameTick(); precompileCarsTick(broken, scene, new THREE.PerspectiveCamera()); // done: no second try, no second warning
        expect(warn).toHaveBeenCalledTimes(1);
        // and it really is done (not stuck mid-way): the next town car gets its model at once
        const next = buildCarModel('sedan', '#0000ff', 100, 100, 'toyota-camry', true).group;
        expect(partsOf(next).mesh).toBe('toyota-camry');
        disposeCarModel(next);
        warn.mockRestore();
        disposeCarModel(group);
    });
});

describe('the Car models setting (Garage, Options)', () => {
    afterEach(async () => { (await import('./carModel')).setCarModels(true); });
    it('is read with the other options as the world runs, not only at start: a visitor has the Options card alone, which sets no model itself', () => {
        const scene = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8'), i = scene.indexOf('const readOptions = ');
        expect(i).toBeGreaterThan(0); expect(scene.slice(i, scene.indexOf('\n        };', i))).toContain('setCarModels(o.models);');
    });
    it('off: a car is built on its lofted body and no model file is asked for', async () => {
        const { setCarModels } = await import('./carModel');
        setCarModels(false);
        setCarMeshCache(deferred());
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        expect(urls).toEqual([]);
        expect(partsOf(group).mesh).toBeNull();
        disposeCarModel(group);
    });
    it('turned off, a car on its model goes back to its lofted body, whole; turned on, its model comes back without a second fetch', async () => {
        const { setCarModels } = await import('./carModel');
        const lofted = buildCarModel('sedan', '#00ff00', 100, 100).group, L = partsOf(lofted) as Parts & { pivots: THREE.Object3D[]; beamZ: number };
        setCarLights(lofted, 'on');
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry');
        const c = partsOf(group) as Parts & { pivots: THREE.Object3D[]; beamZ: number };
        setCarLights(group, 'on');
        expect(c.mesh).toBe('toyota-camry');
        let changed = 0; group.addEventListener(CAR_BODY_CHANGE as never, () => { changed++; });
        setCarModels(false);
        expect(c.mesh).toBeNull(); expect(changed).toBe(1); // the kit and the Garage camera fit again
        // every part as on a car built lofted: geometry, trim material (lit), shadows, paint side, wheels, sizes
        for (const k of ['body', 'trim', 'glass', 'farBody', 'farTrim'] as const) expect(c[k].geometry).toBe(L[k].geometry);
        expect(c.trim.material).toBe(L.trim.material); expect(c.farTrim.material).toBe(L.farTrim.material);
        expect(c.trim.castShadow).toBe(false);
        expect((c.body.material as THREE.Material).side).toBe(THREE.FrontSide);
        expect(c.wheelMesh.geometry).toBe(L.wheelMesh.geometry);
        for (const i of [0, 1, 2, 3]) { expect(c.pivots[i].position).toEqual(L.pivots[i].position); expect(wheelAt(c, i).s.x).toBeCloseTo(1); }
        expect(c.length).toBe(L.length); expect(c.width).toBe(L.width); expect(c.beamZ).toBe(L.beamZ);
        expect(c.halos.geometry.getAttribute('position').count).toBe(L.halos.geometry.getAttribute('position').count);
        expect((c as unknown as { meshWheel: unknown }).meshWheel).toBeNull(); // the kit sizes its wheels from the lofted body again
        expect(c.wheelMesh.boundingSphere!.center).toEqual(L.wheelMesh.boundingSphere!.center); // culled by the lofted wheels
        expect(c.wheelMesh.boundingSphere!.radius).toBeCloseTo(L.wheelMesh.boundingSphere!.radius, 6);
        expect(c.lampPatch.visible).toBe(false); expect(c.lampPatch.geometry.getIndex()).toBeNull(); // no model lenses on the lofted body
        expect(c.farLampPatch.visible).toBe(false); expect(c.farLampPatch.geometry.getIndex()).toBeNull();
        expect(L.lampPatch.visible).toBe(false); // (as on a car built lofted)
        urls = [];
        setCarModels(true);
        expect(c.mesh).toBe('toyota-camry'); expect(changed).toBe(2); expect(urls).toEqual([]);
        expect((c.body.material as THREE.Material).side).toBe(THREE.DoubleSide);
        expect(c.lampPatch.visible).toBe(true); expect(c.lampPatch.geometry.getIndex()!.count).toBeGreaterThan(0); // its lenses back
        disposeCarModel(group); disposeCarModel(lofted);
    });
    it('a model that arrives after the setting went off is not put in, and turning it on again puts it in once', async () => {
        const { setCarModels } = await import('./carModel');
        setCarMeshCache(deferred());
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'honda-civic');
        let changed = 0; group.addEventListener(CAR_BODY_CHANGE as never, () => { changed++; });
        setCarModels(false); setCarModels(true); setCarModels(false); setCarModels(true); // flipped while the file loads
        release(); await new Promise(r => setTimeout(r, 0));
        expect(partsOf(group).mesh).not.toBeNull(); expect(changed).toBe(1); // put in once, not once per flip
        setCarMeshCache(deferred());
        const late = buildCarModel('sedan', '#00ff00', 100, 100, 'honda-fit').group;
        setCarModels(false);
        release(); await new Promise(r => setTimeout(r, 0));
        expect(partsOf(late).mesh).toBeNull();
        disposeCarModel(group); disposeCarModel(late);
    });
    it('a model held for the precompile is dropped when the setting goes off', async () => {
        const { disposeSharedCarAssets, setCarModels, releaseHeldCarBodies } = await import('./carModel');
        disposeSharedCarAssets();
        const { group } = buildCarModel('sedan', '#00ff00', 100, 100, 'toyota-camry', true);
        expect(partsOf(group).mesh).toBeNull(); // held
        setCarModels(false);
        releaseHeldCarBodies();
        expect(partsOf(group).mesh).toBeNull();
        disposeCarModel(group);
    });
});

