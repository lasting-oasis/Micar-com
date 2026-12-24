import * as THREE from 'three';
import { disposeCarAtlas, getCarAtlas, stepCarAtlas } from './car/carAtlas';
import { disposeStyleGeometries, getStyleGeometry, isStyleBuilt, stepStyle } from './car/carStyles';
import { HALO_HEAD, HALO_TAIL, type StyleGeometry } from './car/carGeometry';
import { carMeshes, disposeMeshDarkMaterial, meshDarkMaterial, type MeshGeometry } from './car/carMeshes';
import { whenCompiled } from './whenCompiled';

// Car models and paint (colour names, rust, mud, smoke), lamps and the per-frame car
// upkeep (far versions, contact shadows, headlight beam).
//
// Near the camera a car is 4 draw calls: its painted body (the only per-car material),
// the trim (lamps, grille, plates, black plastic, chrome, interior — one material shared
// by every car), the glass (shared) and the four wheels (one instanced mesh). Far away
// it is 2: a ~400-triangle version with the same paint and the shared trim material.
// A car with its own 3D model adds its lamp lenses, near and far: one draw while its lamps are off (parked), two
// while they are lit (head and tail lenses, the tail ones with a glow of their own).
// Geometry is built once per body style (see car/carStyles.ts). The model faces -Z,
// the direction the game drives.
// A car model with its own 3D model (car/carMeshes.ts) shows the lofted body of its style
// until that model has loaded, then its own: paint, glass, black trim (the model has no
// UVs for the atlas), lamp lenses fitted to its nose and tail (car/meshLamps.ts) with their
// night glow, the sim's wheels where its wheels are, and its own far version.

// Map the game's colour names to real colours.
export const carColorHex = (c?: string) => {
    if (c === 'Trade-In Silver') return '#C0C0C0';
    if (c === 'Repo Gray') return '#808080';
    if (c === 'Rusted Scrap') return '#6e5446';
    return c || '#4b5563';
};
// Fallback body style for legacy/customer cars that have no bodyStyle set.
export const deriveStyle = (model: string) => {
    const m = (model || '').toLowerCase();
    if (/f-150|silverado|tacoma|tundra|ranger|colorado|ridgeline|truck|pickup/.test(m)) return 'truck';
    if (/rav4|cr-v|explorer|tahoe|x5|x3|pilot|equinox|escape|suv/.test(m)) return 'suv';
    if (/mustang|camaro|corvette|supra|\bz4\b|sport/.test(m)) return 'sports';
    if (/\bm4\b|4 series|coupe/.test(m)) return 'coupe';
    if (/prius|\bfit\b|focus|hatch/.test(m)) return 'hatchback';
    if (/sienna|odyssey|\bvan\b/.test(m)) return 'van';
    return 'sedan';
};

// ---------------------------------------------------------------------------------
// Shared materials (one set for all cars)
type Shared = {
    trim: THREE.MeshStandardMaterial;          // lamps off (parked)
    trimLit: THREE.MeshStandardMaterial;       // lamps on (driven): glow follows the time of day
    trimBrake: THREE.MeshStandardMaterial;     // ... and braking: tail lamps brighter
    trimReverse: THREE.MeshStandardMaterial;   // ... and reversing: white reverse lamps on
    // a mesh body's lit lamp lenses per mode: [head lenses, tail lenses] (meshLamps' two groups). The tail lenses have lamp
    // materials of their own (the same shader program) whose glow does not rise at night: it would tone-map to white.
    // Unlit (every parked car), the lenses take the plain trim alone: one material, so one draw.
    lens: Record<Exclude<LampMode, 'off'>, THREE.MeshStandardMaterial[]>;
    glass: THREE.MeshStandardMaterial;
    glassBroken: THREE.MeshStandardMaterial;
    smoke: THREE.PointsMaterial;
    halo: THREE.PointsMaterial;                // night glow around lit lamps
    shadow: THREE.MeshBasicMaterial;           // soft dark patch under every car
    textures: THREE.Texture[];
};
let shared: Shared | null = null;

const makeCanvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d')!);
    return c;
};
/** A canvas filled per pixel: f(u, v) -> [r, g, b, a] with u, v in -1..1. */
const fieldCanvas = (w: number, h: number, f: (u: number, v: number) => [number, number, number, number]) => makeCanvas(w, h, g => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const px = f((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1), o = (y * w + x) * 4;
        for (let k = 0; k < 4; k++) img.data[o + k] = Math.max(0, Math.min(255, Math.round(px[k] * 255)));
    }
    g.putImageData(img, 0, 0);
});
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Glass whose reflections are not dimmed by its transparency (only what is seen through it is). */
const reflectiveGlass = (m: THREE.MeshStandardMaterial) => {
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
            'gl_FragColor = vec4( ( totalDiffuse + totalEmissiveRadiance ) * diffuseColor.a + totalSpecular, diffuseColor.a );');
    };
    m.customProgramCacheKey = () => 'carGlass1';
};

// Lamps glow through the atlas's emissive map. Deep red texels are tail lamps (scaled
// by lampBrake while braking); the reverse lamps are marked in the red channel of the
// roughness/metalness map (0 = reverse lamp) and glow white with lampReverse.
const LAMP_FRAG = /* glsl */`
#ifdef USE_EMISSIVEMAP
	vec4 lampMap = texture2D( emissiveMap, vEmissiveMapUv );
	float lampTail = smoothstep( 0.8, 0.9, ( lampMap.r - max( lampMap.g, lampMap.b ) ) / max( lampMap.r, 1e-4 ) ) * step( 0.002, lampMap.r );
	totalEmissiveRadiance *= lampMap.rgb * ( 1.0 + lampTail * ( lampBrake - 1.0 ) );
	#ifdef USE_ROUGHNESSMAP
		totalEmissiveRadiance += ( 1.0 - texture2D( roughnessMap, vRoughnessMapUv ).r ) * lampReverse;
	#endif
#endif`;
/** How much brighter the tail lamps glow while braking. */
export const LAMP_BRAKE = 2.6;
/** A mesh body's tail lenses' glow at night (by day 0.7, as every lamp's). The lofted cars' lamps are painted pictures,
 *  bright only in small parts, and rise to 3 at night with the head lamps; a mesh tail lens is the tail swatch over its
 *  whole lamp, and at 3 (x LAMP_BRAKE) the night's exposure tone-maps it to white. At this it stays red, braking too. */
export const TAIL_LENS_NIGHT = 0.38;
const lampTrim = (params: THREE.MeshStandardMaterialParameters, brake: number, reverse: number) => {
    const m = new THREE.MeshStandardMaterial(params);
    const u = { lampBrake: { value: brake }, lampReverse: { value: reverse } };
    m.onBeforeCompile = (sh) => {
        sh.uniforms.lampBrake = u.lampBrake; sh.uniforms.lampReverse = u.lampReverse;
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float lampBrake;\nuniform float lampReverse;')
            .replace('#include <emissivemap_fragment>', LAMP_FRAG);
    };
    m.customProgramCacheKey = () => 'carTrim2';
    return m;
};

function getShared(): Shared {
    if (shared) return shared;
    const atlas = getCarAtlas();
    const trimParams: THREE.MeshStandardMaterialParameters = {
        map: atlas.map, roughnessMap: atlas.orm, metalnessMap: atlas.orm, roughness: 1, metalness: 1,
        emissiveMap: atlas.emissive, emissive: 0xffffff, emissiveIntensity: 0,
    };
    const trim = lampTrim(trimParams, 1, 0);
    const trimLit = lampTrim({ ...trimParams, emissiveIntensity: 1 }, 1, 0);
    const trimBrake = lampTrim({ ...trimParams, emissiveIntensity: 1 }, LAMP_BRAKE, 0);
    const trimReverse = lampTrim({ ...trimParams, emissiveIntensity: 1 }, 1, 3);
    const lens = {
        on: [trimLit, lampTrim({ ...trimParams, emissiveIntensity: 1 }, 1, 0)],
        brake: [trimBrake, lampTrim({ ...trimParams, emissiveIntensity: 1 }, LAMP_BRAKE, 0)],
        reverse: [trimReverse, lampTrim({ ...trimParams, emissiveIntensity: 1 }, 1, 3)],
    };
    // Tinted glass: you see the dark cabin and headrests, not the world behind the car
    const glassParams: THREE.MeshStandardMaterialParameters = {
        color: '#24343f', roughness: 0.11, metalness: 0.12, transparent: true, opacity: 0.72,
        side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true,
    };
    // (a plain white map, so the clean and the cracked glass share one shader program)
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
    const glass = new THREE.MeshStandardMaterial({ ...glassParams, map: white });
    reflectiveGlass(glass);
    // Wrecked bodies: cloudy, cracked glass
    const crackTex = new THREE.CanvasTexture(makeCanvas(256, 256, g => {
        g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
        g.strokeStyle = 'rgba(40,46,52,0.85)'; g.lineWidth = 1.4;
        const cx = 120, cy = 140;
        for (let i = 0; i < 14; i++) {
            const a = i / 14 * Math.PI * 2 + (i % 3) * 0.13;
            g.beginPath(); g.moveTo(cx, cy);
            let x = cx, y = cy;
            for (let k = 0; k < 6; k++) { x += Math.cos(a + (k % 2 ? 0.2 : -0.15)) * 26; y += Math.sin(a + (k % 2 ? 0.2 : -0.15)) * 26; g.lineTo(x, y); }
            g.stroke();
        }
        for (const r of [22, 48, 80]) { g.beginPath(); for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2; const rr = r * (0.85 + 0.3 * ((i * 7) % 5) / 5); i ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.stroke(); }
    }));
    crackTex.wrapS = crackTex.wrapT = THREE.RepeatWrapping;
    crackTex.colorSpace = THREE.SRGBColorSpace;
    const glassBroken = new THREE.MeshStandardMaterial({ ...glassParams, color: '#8d98a3', map: crackTex, roughness: 0.55, metalness: 0, opacity: 0.86 });
    reflectiveGlass(glassBroken);
    // Soft round puff: engine smoke and the lamps' night glow
    const puffTex = new THREE.CanvasTexture(makeCanvas(64, 64, g => {
        const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
        gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }));
    const smoke = new THREE.PointsMaterial({ color: 0x8a8a8a, size: 1.3, map: puffTex, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
    const halo = new THREE.PointsMaterial({ size: 1.5, map: puffTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    // a lamp's glow is seen from in front of the lamp only (head lamps from ahead, tail lamps from
    // behind); smoke (lampDir 0) from everywhere. Smoke and glow share one shader program.
    smoke.onBeforeCompile = halo.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float lampDir;')
            .replace('#include <fog_vertex>', `#include <fog_vertex>
	float lampFacing = lampDir == 0.0 ? 1.0 : smoothstep( 0.0, 0.5, dot( normalize( ( modelViewMatrix * vec4( 0.0, 0.0, lampDir, 0.0 ) ).xyz ), normalize( - mvPosition.xyz ) ) );
	gl_PointSize *= 0.3 + 0.7 * lampFacing;
	#ifdef USE_COLOR
		vColor *= lampFacing;
	#endif`);
    };
    smoke.customProgramCacheKey = halo.customProgramCacheKey = () => 'carPoints1';
    // Contact shadow: darkest under the middle of the car, fading out past its edges
    const shadowTex = new THREE.CanvasTexture(fieldCanvas(32, 64, (u, v) => [0, 0, 0, (1 - smooth(0.45, 1, Math.abs(u))) * (1 - smooth(0.62, 1, Math.abs(v)))]));
    const shadow = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    shared = { trim, trimLit, trimBrake, trimReverse, lens, glass, glassBroken, smoke, halo, shadow, textures: [crackTex, puffTex, shadowTex, white] };
    return shared;
}

// ---------------------------------------------------------------------------------
// The shared atlas and each body style are built in small steps spread over frames
// (a few milliseconds of car building per frame), so filling a lot never stalls the game.
let frameNo = 0, frameStart = 0, stepsThisFrame = 0;
const STEP_BUDGET_MS = 3;
/** Call once per frame, before creating cars. */
export const carFrameTick = () => { frameNo++; frameStart = performance.now(); stepsThisFrame = 0; };
const mayStep = () => stepsThisFrame === 0 || performance.now() - frameStart < STEP_BUDGET_MS;
/** True if cars of this style can be created now; otherwise builds a little more of it (call again next frame). */
export const carStyleReady = (style: string) => {
    if (shared && isStyleBuilt(style)) return true;
    while (mayStep()) {
        stepsThisFrame++;
        if (!shared) { if (stepCarAtlas()) getShared(); continue; }
        if (stepStyle(style)) return true;
    }
    return false;
};

// ---------------------------------------------------------------------------------
// Paint: metallic car paint, plus patchy rust (badly damaged body) and caked mud
// (dirty car) worked out in the shader from the car-space position. All paint
// materials share one shader program.
const PAINT_PARS = /* glsl */`
varying vec3 vCarPos;
uniform float carDirt;
uniform float carRust;
float carHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float carNoise( vec3 x ) {
	vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( carHash( i ), carHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ), mix( carHash( i + vec3( 0.0, 1.0, 0.0 ) ), carHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
		mix( mix( carHash( i + vec3( 0.0, 0.0, 1.0 ) ), carHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ), mix( carHash( i + vec3( 0.0, 1.0, 1.0 ) ), carHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ), f.z );
}`;
const PAINT_FRAG = /* glsl */`
if ( carRust > 0.0 ) {
	float rn = carNoise( vCarPos * 2.7 ) * 0.62 + carNoise( vCarPos * 8.3 ) * 0.38;
	float low = 1.0 - smoothstep( 0.4, 1.8, vCarPos.y );
	float spots = smoothstep( 0.6, 0.68, rn + low * 0.3 + carRust * 0.34 - 0.24 );
	vec3 rustCol = mix( vec3( 0.1, 0.022, 0.006 ), vec3( 0.24, 0.06, 0.012 ), carNoise( vCarPos * 13.0 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, rustCol, spots );
	roughnessFactor = mix( roughnessFactor, 0.95, spots );
	metalnessFactor = mix( metalnessFactor, 0.0, spots );
}
if ( carDirt > 0.0 ) {
	float dn = carNoise( vCarPos * 1.9 ) * 0.6 + carNoise( vCarPos * 6.5 ) * 0.4;
	float caked = 1.0 - smoothstep( 0.6, 1.5, vCarPos.y + ( dn - 0.5 ) * 0.9 );
	float film = 0.58 + 0.25 * dn;
	float m = carDirt * max( caked, film );
	vec3 mudCol = mix( vec3( 0.05, 0.03, 0.017 ), vec3( 0.14, 0.09, 0.055 ), smoothstep( 0.6, 2.4, vCarPos.y ) * ( 0.7 + 0.3 * dn ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, mudCol, m );
	roughnessFactor = mix( roughnessFactor, 1.0, m );
	metalnessFactor = mix( metalnessFactor, 0.0, m );
}`;
type PaintUniforms = { carDirt: { value: number }; carRust: { value: number } };
const makePaintMaterial = () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.3 });
    const u: PaintUniforms = { carDirt: { value: 0 }, carRust: { value: 0 } };
    mat.userData.carPaint = u;
    mat.onBeforeCompile = (sh) => {
        sh.uniforms.carDirt = u.carDirt; sh.uniforms.carRust = u.carRust;
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCarPos = position;');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\n' + PAINT_PARS)
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + PAINT_FRAG);
    };
    mat.customProgramCacheKey = () => 'carPaint1';
    // the body is an open shell: put every face in the sun's shadow map, not only the back faces
    mat.shadowSide = THREE.DoubleSide;
    return mat;
};

const RUST_FADE = new THREE.Color('#7a5a48');
const tmpColor = new THREE.Color();
/** Paint a car: its colour, rust and a dull finish when the body is badly damaged, mud when dirty, cracked glass when wrecked. */
export const applyCarPaint = (body: THREE.Mesh, hex: string, bodyCond: number, dirty: boolean) => {
    const mat = body.material as THREE.MeshStandardMaterial;
    const u = mat.userData.carPaint as PaintUniforms;
    mat.color.set(hex);
    // light colours read best as solid paint, darker ones as metallic
    const lum = tmpColor.copy(mat.color).getHSL({ h: 0, s: 0, l: 0 }).l;
    const rust = bodyCond < 50 ? 1 - bodyCond / 50 : 0;
    if (rust > 0) {
        mat.color.lerp(RUST_FADE, rust * 0.4);
        mat.roughness = 0.55 + 0.35 * rust; mat.metalness = 0.3 * (1 - rust);
    } else {
        mat.roughness = 0.28; mat.metalness = lum > 0.8 ? 0.25 : 0.55;
    }
    u.carRust.value = rust;
    u.carDirt.value = dirty ? 1 : 0;
    const glass = body.userData.glass as THREE.Mesh | undefined;
    if (glass && shared) glass.material = bodyCond < 25 ? shared.glassBroken : shared.glass;
};

// ---------------------------------------------------------------------------------
export type LampMode = 'off' | 'on' | 'brake' | 'reverse';
type CarParts = {
    style: string; length: number; width: number;
    mesh: string | null;  // the mesh body shown (its model id), or null: the lofted body of the style
    loft: StyleGeometry;  // the lofted body of the style (shown until the model arrives, and with the Car models setting off)
    want: string | null;  // the model asked for (buildCarModel's meshId)
    hold: boolean | (() => boolean); // buildCarModel's afterPrecompile
    wheelGeo: { wheel: THREE.BufferGeometry; wheelBlur: THREE.BufferGeometry }; wheelScale: THREE.Vector3[];
    meshWheel: { r: number; w: number; design?: MeshGeometry['wheelDesign'] } | null; // a mesh body's front tyre (radius, width); the rear ones are scaled by wheelScale
    beamZ: number;
    tilt: THREE.Group; // carries everything but the wheels; the driving code pitches/rolls it
    body: THREE.Mesh; trim: THREE.Mesh; glass: THREE.Mesh; wheelMesh: THREE.InstancedMesh;
    farBody: THREE.Mesh; farTrim: THREE.Mesh; halos: THREE.Points;
    lampPatch: THREE.Mesh; // a mesh body's lamp lenses (a child of the trim, so the far switch hides it); hidden on a lofted body
    farLampPatch: THREE.Mesh; // the same lenses seated on the far body (a child of the far trim), so the lamps do not pop at the switch
    pivots: THREE.Object3D[]; wheels: THREE.Object3D[]; smoke: THREE.Points;
    lamps: LampMode; far: boolean;
    blur: boolean; lastRoll: THREE.Quaternion; syncFrame: number; // blurred rims while the wheels spin fast
    // contact shadow bookkeeping: the transform last written to the instanced mesh
    sx: number; sz: number; sqy: number; sqw: number; ss: number; sv: boolean;
};
const CAR_LIFT = 0.03; // the paving's top, above y = 0
const NO_LAMPS = new THREE.BufferGeometry(); // the lamp lenses of a car without any (shared, empty)
const cars: THREE.Object3D[] = []; // every car built and not yet disposed (also CPU racers)
const partsOf = (g: THREE.Object3D) => g.userData.car as CarParts | undefined;
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

/**
 * Build a car. `wheels` are the four wheel nodes (FL, FR, RL, RR: rotateX rolls them)
 * and `frontPivots` the two steering pivots (rotation.y steers); call syncCarWheels
 * after changing them. Dispose with disposeCarModel (shared parts stay alive).
 * `meshId` (carMeshId of the car's make and model): the car's own 3D model, shown once
 * loaded (at once if it already is); the lofted body of `style` until then, or if it fails.
 * `afterPrecompile` (or a function asked when the model arrives): for a world that runs precompileCarsTick, put the model in only once
 * that is done, so its first draw compiles no shader (a frame of ~200 ms otherwise).
 */
export const buildCarModel = (style: string, rawColor: string, bodyCond: number = 100, mechCond: number = 100, meshId?: string | null, afterPrecompile: boolean | (() => boolean) = false) => {
    const S = getShared();
    const geo = getStyleGeometry(style);
    const group = new THREE.Group();
    group.userData.dynamic = true;

    const paint = makePaintMaterial();
    const body = new THREE.Mesh(geo.paint, paint);
    body.castShadow = true; body.receiveShadow = true;
    const trim = new THREE.Mesh(geo.trim, S.trim);
    trim.receiveShadow = true;
    const glass = new THREE.Mesh(geo.glass, S.glass);
    body.userData.glass = glass;
    applyCarPaint(body, rawColor, bodyCond, false);

    // Four wheels in one instanced draw; pivots/wheels are plain nodes the game turns
    const wheelMesh = new THREE.InstancedMesh(geo.wheel, S.trim, 4);
    wheelMesh.castShadow = true; wheelMesh.receiveShadow = true;
    const pivots: THREE.Object3D[] = [], wheels: THREE.Object3D[] = [];
    geo.wheelPos.forEach(p => {
        const pivot = new THREE.Object3D(); pivot.position.copy(p);
        const wheel = new THREE.Object3D(); pivot.add(wheel);
        pivots.push(pivot); wheels.push(wheel);
    });
    // Far version: same paint, shared trim material; no shadows
    const farBody = new THREE.Mesh(geo.farPaint, paint);
    const farTrim = new THREE.Mesh(geo.farTrim, S.trim);
    farBody.visible = farTrim.visible = false;
    // Night glow around the lamps (shown while the lamps are on at night); its own colours
    // (a few points) so braking and reversing can tint the tail glow
    const halos = new THREE.Points(geo.halos.clone(), S.halo);
    halos.visible = false;
    // a mesh body's lamp lenses, drawn with the trim's lamp materials (no shader of their own); none on a lofted body
    const lampPatch = new THREE.Mesh(NO_LAMPS, S.trim);
    lampPatch.visible = false; lampPatch.receiveShadow = true;
    trim.add(lampPatch);
    const farLampPatch = new THREE.Mesh(NO_LAMPS, S.trim);
    farLampPatch.visible = false;
    farTrim.add(farLampPatch);
    // the tilt node (at the car's origin) holds the body so it can pitch and roll; the wheels
    // stay on the group, placed from the pivots' world matrices
    const tilt = new THREE.Group();
    tilt.add(body, trim, glass, farBody, farTrim, halos);
    group.add(tilt, wheelMesh);

    // Smoke for poor mechanical condition. Always built; its visibility tracks the
    // car's CURRENT condition, so it clears on a repair.
    const partGeo = new THREE.BufferGeometry();
    const partCount = 40;
    const pPos = new Float32Array(partCount * 3);
    for (let i = 0; i < partCount; i++) {
        pPos[i * 3] = (Math.random() - 0.5) * 1.6; pPos[i * 3 + 1] = Math.random() * 3; pPos[i * 3 + 2] = (Math.random() - 0.5) * 1.6;
    }
    partGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    partGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(partCount * 3).fill(1), 3));
    partGeo.setAttribute('lampDir', new THREE.BufferAttribute(new Float32Array(partCount), 1));
    const smokeParticles = new THREE.Points(partGeo, S.smoke);
    smokeParticles.position.copy(geo.smokePos);
    smokeParticles.visible = mechCond < 50;
    tilt.add(smokeParticles);
    // the paving's top is 3 cm up: lift the whole model so the tyres stand on it
    for (const o of [...tilt.children, wheelMesh]) o.position.y += CAR_LIFT;

    const parts: CarParts = {
        style, length: geo.length, width: geo.width, mesh: null, loft: geo, want: meshId ?? null, hold: afterPrecompile, meshWheel: null, wheelGeo: geo, wheelScale: geo.wheelPos.map(() => ONE.clone()), beamZ: geo.beamZ, tilt, body, trim, glass, wheelMesh, farBody, farTrim, halos, lampPatch, farLampPatch, pivots, wheels, smoke: smokeParticles,
        lamps: 'off', far: false, blur: false, lastRoll: new THREE.Quaternion(), syncFrame: 0,
        sx: NaN, sz: NaN, sqy: NaN, sqw: NaN, ss: NaN, sv: false,
    };
    group.userData.car = parts;
    syncCarWheels(group);
    wheelMesh.computeBoundingSphere();
    cars.push(group);
    shadowsDirtyFrom = Math.min(shadowsDirtyFrom, cars.length - 1);
    wantMeshBody(group);
    return { group, tilt, wheels, body, frontPivots: pivots.slice(0, 2), smokeParticles };
};

// The Car models setting (Garage, Options; the world sets it from the saved options at start): off, every car keeps or
// goes back to its lofted body and no model file is asked for.
let meshBodiesOn = true;
/** Turn the cars' own 3D models on or off, for the cars built from now on and, in place, for those already built. */
export const setCarModels = (on: boolean) => {
    if (on === meshBodiesOn) return;
    meshBodiesOn = on;
    if (!on) {
        heldFits.length = 0;
        for (const g of cars) if (partsOf(g)!.mesh) setBody(g, null);
        carMeshes().dispose(); // their GPU copies (the parsed models stay, for turning them on again)
    } else for (const g of cars) wantMeshBody(g);
};
/** Ask for the car's own model (buildCarModel's meshId) and put it in when it is there, held for the precompile if asked. */
const wantMeshBody = (group: THREE.Object3D) => {
    const c = partsOf(group)!, id = c.want;
    if (!id || !meshBodiesOn || c.mesh) return;
    const fit = (m: MeshGeometry) => {
        // (not after the setting went off, nor twice, nor for a car disposed or given another model meanwhile)
        if (!meshBodiesOn || c.mesh || c.want !== id || !cars.includes(group)) return;
        const hold = typeof c.hold === 'function' ? c.hold() : c.hold;
        if (!hold || pre.state === 'done') return setBody(group, m);
        if (!heldFits.some(([g]) => g === group)) heldFits.push([group, m]);
    };
    const mg = carMeshes().request(id);
    if (mg) fit(mg);
    else void carMeshes().when(id).then(m => { if (m) fit(m); });
};

/** Put a car's own model (`mg`), or its lofted body (null), in place of the one shown: the same nodes, so the game's
 *  references to them stay good. One function both ways, so neither direction can miss a part. */
const setBody = (group: THREE.Object3D, mg: MeshGeometry | null) => {
    const c = partsOf(group)!, b = mg ?? c.loft;
    c.mesh = mg ? mg.id : null;
    c.body.geometry = b.paint; c.glass.geometry = b.glass;
    c.trim.geometry = mg ? mg.dark : c.loft.trim; c.farBody.geometry = b.farPaint; c.farTrim.geometry = mg ? mg.farDark : c.loft.farTrim;
    // a model's trim is plain black (no UVs for the atlas) and casts shadows; the lofted trim follows the lamps
    c.trim.castShadow = !!mg;
    if (mg) c.trim.material = c.farTrim.material = meshDarkMaterial();
    // the remixed shells are open in places: paint both faces (as the models' own materials do)
    const paint = c.body.material as THREE.Material, side = mg ? THREE.DoubleSide : THREE.FrontSide;
    if (paint.side !== side) { paint.side = side; paint.needsUpdate = true; }
    c.halos.geometry.dispose(); c.halos.geometry = b.halos.clone();
    c.lampPatch.geometry = mg?.lamps ?? NO_LAMPS; c.farLampPatch.geometry = mg?.farLamps ?? mg?.lamps ?? NO_LAMPS;
    c.lampPatch.visible = c.farLampPatch.visible = !!mg?.lamps;
    showLamps(c);
    c.smoke.position.set(b.smokePos.x, b.smokePos.y + CAR_LIFT, b.smokePos.z);
    c.wheelGeo = b; c.wheelMesh.geometry = c.blur ? b.wheelBlur : b.wheel;
    b.wheelPos.forEach((p, i) => { c.pivots[i].position.copy(p); c.wheelScale[i].setScalar(mg ? mg.wheelScale[i] : 1); });
    c.meshWheel = mg ? { r: mg.wheelR, w: mg.tyreW, design: mg.wheelDesign } : null;
    c.length = b.length; c.width = b.width; c.beamZ = b.beamZ;
    if (beam && beam.parent === c.tilt) beam.position.z = c.beamZ - 16.4;
    syncCarWheels(group);
    // the culling sphere from the new wheel matrices, all four (a kit may have set the count to 0: replaceWheels)
    const n = c.wheelMesh.count; c.wheelMesh.count = 4; c.wheelMesh.computeBoundingSphere(); c.wheelMesh.count = n;
    shadowsDirtyFrom = 0; // the contact shadow takes the model's size
    // whoever fitted a kit (Garage, the driven car) fits it again to the new body
    group.dispatchEvent({ type: CAR_BODY_CHANGE } as never);
};
/** Dispatched on a car's group when its own model replaces the lofted body, or the lofted body comes back (refit
 *  anything placed on the old body). */
export const CAR_BODY_CHANGE = 'carbodychange';

const setBlur = (c: CarParts, blur: boolean) => {
    if (blur === c.blur) return;
    c.blur = blur;
    c.wheelMesh.geometry = blur ? c.wheelGeo.wheelBlur : c.wheelGeo.wheel;
};
/**
 * Copy the wheel nodes' roll and steer into the instanced wheel mesh (call after turning
 * them). Wheels that turn more than ~1/4 of a spoke per frame show a blurred rim, so the
 * spokes never seem to stand still or turn backwards at speed.
 */
export const syncCarWheels = (group: THREE.Object3D) => {
    const c = partsOf(group);
    if (!c) return;
    const q = c.wheels[2].quaternion, p = c.lastRoll; // a rear wheel: roll only
    const turned = 2 * Math.acos(Math.min(1, Math.abs(q.x * p.x + q.y * p.y + q.z * p.z + q.w * p.w)));
    p.copy(q);
    c.syncFrame = frameNo;
    setBlur(c, c.blur ? turned > 0.2 : turned > 0.28);
    for (let i = 0; i < 4; i++) {
        const pivot = c.pivots[i];
        tmpQ.copy(pivot.quaternion).multiply(c.wheels[i].quaternion);
        if (pivot.position.x < 0) tmpQ.multiply(FLIP); // left wheels: rim faces outward (-X)
        c.wheelMesh.setMatrixAt(i, tmpM.compose(pivot.position, tmpQ, c.wheelScale[i]));
    }
    c.wheelMesh.instanceMatrix.needsUpdate = true;
};

// ---------------------------------------------------------------------------------
// Lamps
let nightOn = false;
const trimFor = (m: LampMode) => !shared ? null : m === 'off' ? shared.trim : m === 'brake' ? shared.trimBrake : m === 'reverse' ? shared.trimReverse : shared.trimLit;
/** Head and tail lamps: off (parked), on (driven), or on and braking / reversing. */
export const setCarLights = (group: THREE.Object3D, mode: LampMode | boolean) => {
    const c = partsOf(group);
    const m: LampMode = mode === true ? 'on' : mode === false ? 'off' : mode;
    if (!c || c.lamps === m) return;
    c.lamps = m;
    showLamps(c);
};
/** The lamps as the car's mode says: the lit trim (a mesh body: its lamp lenses; its trim stays black) and the night glow. */
const showLamps = (c: CarParts) => {
    const m = c.lamps;
    const mat = trimFor(m);
    if (mat) { if (c.mesh) c.lampPatch.material = c.farLampPatch.material = m === 'off' ? mat : shared!.lens[m]; else { c.trim.material = mat; c.farTrim.material = mat; } }
    c.halos.visible = m !== 'off' && nightOn;
    // tail glow: dim red when on, bright red when braking, whitish when reversing
    const col = c.halos.geometry.getAttribute('color') as THREE.BufferAttribute, dir = c.halos.geometry.getAttribute('lampDir') as THREE.BufferAttribute;
    const tail = m === 'brake' ? HALO_TAIL.map(v => v * 1.3) : m === 'reverse' ? [1, 0.8, 0.75] : HALO_TAIL.map(v => v * 0.7);
    for (let i = 0; i < col.count; i++) { const v = dir.getX(i) < 0 ? HALO_HEAD : tail; col.setXYZ(i, v[0], v[1], v[2]); }
    col.needsUpdate = true;
};

// The driven car's headlight beam on the road at night: one additive patch on the ground.
let beam: THREE.Mesh | null = null;
const getBeam = () => {
    if (beam) return beam;
    const tex = new THREE.CanvasTexture(fieldCanvas(64, 128, (u, v) => {
        const d = (1 - v) / 2; // 0 at the nose, 1 far ahead (canvas rows run top to bottom)
        const w = 0.22 + 0.7 * d; // the fan widens ahead
        let a = Math.exp(-((u / w) ** 2) * 1.6);
        a *= smooth(0.02, 0.3, d) * (1 - smooth(0.6, 1, d));
        return [a, a * 0.95, a * 0.84, 1];
    }));
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(14, 34);
    geo.rotateX(-Math.PI / 2);
    beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    beam.renderOrder = -1;
    beam.visible = false;
    return beam;
};
/** Lamp glow for the time of day (0 = day, 1 = night). Call once per frame. */
export const updateCarLights = (nightFactor: number) => {
    if (!shared) return;
    const k = 0.7 + 2.3 * nightFactor, kTail = 0.7 + (TAIL_LENS_NIGHT - 0.7) * nightFactor;
    shared.trimLit.emissiveIntensity = k; shared.trimBrake.emissiveIntensity = k; shared.trimReverse.emissiveIntensity = k;
    for (const m of ['on', 'brake', 'reverse'] as const) shared.lens[m][1].emissiveIntensity = kTail;
    const on = nightFactor > 0.05;
    shared.halo.opacity = 0.75 * nightFactor;
    if (beam) (beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * nightFactor;
    if (on !== nightOn) { nightOn = on; for (const g of cars) { const c = partsOf(g)!; c.halos.visible = c.lamps !== 'off' && on; } }
};

// ---------------------------------------------------------------------------------
// Per-frame upkeep: far versions and contact shadows
let shadowMesh: THREE.InstancedMesh | null = null, shadowScene: THREE.Object3D | null = null;
let shadowsDirtyFrom = 0, lastLodCheck = -1e9;
const tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
const SHADOW_Y = 0.05; // just above the paving (top at 0.03, paint 0.038, driveway aprons 0.045); polygonOffset does the rest

/**
 * Add the shared contact-shadow mesh (one draw for every car) to the scene. Call once, and again
 * to move the shadows to another scene (e.g. a second district): only cars in that scene cast them.
 */
export const attachCarShadows = (scene: THREE.Object3D) => {
    shadowScene = scene;
    if (shadowMesh) scene.add(shadowMesh);
    shadowsDirtyFrom = 0;
};
/** The scene the contact shadows are drawn in (null before attachCarShadows). */
export const carShadowScene = () => shadowScene;
const rootOf = (o: THREE.Object3D) => { while (o.parent) o = o.parent; return o; };
const ensureShadowMesh = (n: number) => {
    if (!shadowScene || !shared) return null;
    if (shadowMesh && shadowMesh.instanceMatrix.count >= n) return shadowMesh;
    const cap = Math.max(32, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    if (shadowMesh) { shadowMesh.removeFromParent(); shadowMesh.geometry.dispose(); shadowMesh.dispose(); }
    shadowMesh = new THREE.InstancedMesh(plane, shared.shadow, cap);
    shadowMesh.frustumCulled = false;   // spans every car; 2 triangles each
    shadowMesh.renderOrder = -1;        // before the cars' glass
    shadowMesh.userData.dynamic = true;
    shadowMesh.count = 0;
    shadowScene.add(shadowMesh);
    shadowsDirtyFrom = 0;
    return shadowMesh;
};

/**
 * Once per frame, after the cars have moved: switch distant cars to their far version
 * (checked 4x a second, with hysteresis; never the car being driven), move the contact
 * shadows of cars that moved, and put the headlight beam under the driven car at night.
 * `high`: High graphics (far versions beyond 120 units, lighter shadows) or Low (90).
 */
export const updateCars = (camPos: THREE.Vector3, high: boolean, driven: THREE.Object3D | null) => {
    const now = performance.now();
    if (now - lastLodCheck > 250) {
        lastLodCheck = now;
        const farAt = high ? 120 : 90, nearAt = high ? 108 : 80;
        for (const g of cars) {
            const c = partsOf(g)!;
            const d = g.position.distanceTo(camPos);
            const far = g !== driven && (c.far ? d > nearAt : d > farAt);
            if (far !== c.far) {
                c.far = far;
                c.body.visible = c.trim.visible = c.glass.visible = c.wheelMesh.visible = !far;
                c.farBody.visible = c.farTrim.visible = far;
            }
            if (c.blur && frameNo - c.syncFrame > 2) setBlur(c, false); // stopped turning the wheels
        }
    }
    // headlight beam on the road ahead of the car being driven, at night
    if (driven && nightOn && partsOf(driven)) {
        const b = getBeam();
        const tiltNode = partsOf(driven)!.tilt;
        if (b.parent !== tiltNode) { b.removeFromParent(); tiltNode.add(b); b.position.set(0, 0.12, partsOf(driven)!.beamZ - 16.4); }
        b.visible = true;
    } else if (beam && beam.parent) { beam.removeFromParent(); beam.visible = false; }
    if (shared) shared.shadow.opacity = high ? 0.38 : 0.6;
    const sm = ensureShadowMesh(cars.length);
    if (!sm) return;
    let changed = false;
    for (let i = 0; i < cars.length; i++) {
        const g = cars[i], c = partsOf(g)!;
        const vis = g.visible && !!g.parent && rootOf(g) === shadowScene, q = g.quaternion, s = g.scale.x;
        if (i < shadowsDirtyFrom && vis === c.sv && g.position.x === c.sx && g.position.z === c.sz && q.y === c.sqy && q.w === c.sqw && s === c.ss) continue;
        c.sx = g.position.x; c.sz = g.position.z; c.sqy = q.y; c.sqw = q.w; c.ss = s; c.sv = vis;
        tmpQ.set(0, q.y, 0, q.w).normalize(); // cars only turn about the vertical
        tmpS.set(vis ? (c.width + 0.7) * s : 0, 1, vis ? (c.length + 0.9) * s : 0);
        sm.setMatrixAt(i, tmpM.compose(tmpV.set(g.position.x, SHADOW_Y, g.position.z), tmpQ, tmpS));
        changed = true;
    }
    shadowsDirtyFrom = cars.length;
    if (sm.count !== cars.length) { sm.count = cars.length; changed = true; }
    if (changed) sm.instanceMatrix.needsUpdate = true;
};
/**
 * Get every car shader program ready ahead of time, a little per frame, without holding
 * up joining: call once per frame from a second or two after the first frame. Builds the
 * shared atlas and the sedan in steps, then one hidden car with every variant shown (body,
 * trim, both glasses, wheels, far version, glow, smoke, beam, contact shadows), compiles
 * the scene (whenCompiled: off the main thread where the GPU driver supports it), and
 * in a later frame draws it once into a single pixel: some drivers, and software
 * rendering, only finish a shader (and upload textures) on its first draw.
 */
type Precompile = { state: 'build' | 'compiling' | 'draw' | 'done'; probe?: THREE.Group; broken?: THREE.Mesh; idleFrames: number };
const pre: Precompile = { state: 'build', idleFrames: 0 };
let keptPaint: THREE.Material | null = null, keptPaintDouble: THREE.Material | null = null;
const FAR_AWAY = 1e5; // the probe waits out of sight (and its contact shadow with it)
export const precompileCarsTick = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => {
    if (pre.state === 'done') return;
    if (pre.state === 'compiling') {
        // a slow compile is waited for however long it takes; a lost context never finishes it
        if (renderer.getContext?.()?.isContextLost?.()) giveUpPrecompile(new Error('the WebGL context was lost'));
        return;
    }
    try { precompileStep(renderer, scene, camera); } catch (err) { giveUpPrecompile(err); }
};
/** The precompile failed (a step threw, the compile was rejected or never finished): never leave the town's cars on
 *  their lofted bodies for good. Warn once, take the probe car away, call it done and put the held models in. */
const giveUpPrecompile = (err: unknown) => {
    if (pre.state === 'done') return;
    console.warn('car shader precompile failed; the car models go in without it', err);
    const g = pre.probe;
    if (g) { ((pre.broken?.children[1] as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.dispose(); pre.broken?.removeFromParent(); disposeCarModel(g); }
    pre.state = 'done'; pre.probe = pre.broken = undefined;
    releaseHeldCarBodies();
};
const precompileStep = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => {
    if (pre.state === 'build') {
        if (!carStyleReady('sedan')) return;
        const g = buildCarModel('sedan', '#808080', 100, 20).group, c = partsOf(g)!;
        g.position.set(FAR_AWAY, -500, FAR_AWAY);
        const broken = new THREE.Mesh(c.glass.geometry, shared!.glassBroken);
        // the mesh bodies' black trim and their double-sided paint
        // (both cast shadows, as on a mesh body, so their shadow-map variants are compiled too)
        const dsPaint = makePaintMaterial(); dsPaint.side = THREE.DoubleSide;
        const darkProbe = new THREE.Mesh(c.glass.geometry, meshDarkMaterial()), paintProbe = new THREE.Mesh(c.glass.geometry, dsPaint);
        darkProbe.castShadow = paintProbe.castShadow = true;
        broken.add(darkProbe, paintProbe);
        const b = getBeam();
        c.farBody.visible = c.farTrim.visible = c.halos.visible = c.smoke.visible = true;
        g.add(broken, b); b.visible = true;
        scene.add(g);
        ensureShadowMesh(1);
        pre.probe = g as THREE.Group; pre.broken = broken; pre.state = 'compiling';
        whenCompiled(renderer, scene, camera, err => {
            if (pre.probe !== g) return; // the world closed meanwhile
            if (err) giveUpPrecompile(err); else { pre.state = 'draw'; pre.idleFrames = 0; }
        });
        return;
    }
    // 'draw': wait for a quiet frame (no car building this frame), then draw the probe once
    if (stepsThisFrame > 0 && ++pre.idleFrames < 30) return;
    const g = pre.probe!, c = partsOf(g)!, b = getBeam();
    camera.updateMatrixWorld();
    g.position.copy(camera.position).add(tmpV.set(0, 0, -12).applyQuaternion(camera.quaternion));
    g.position.y = 0;
    const sc = renderer.getScissorTest(), box = renderer.getScissor(new THREE.Vector4());
    renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
    try {
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true; // the shadow-casting variants too
        renderer.render(scene, camera);
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true; // and redraw the real shadows without the probe
    } finally { renderer.setScissor(box); renderer.setScissorTest(sc); } // (also when the draw throws: the world draws whole again)
    // Take the probe away again, but keep its paint material: disposing it would release the
    // shared paint program (and its shadow variant), which the next car would compile again.
    b.removeFromParent(); b.visible = false; pre.broken!.removeFromParent(); g.removeFromParent();
    const i = cars.indexOf(g); if (i >= 0) { cars.splice(i, 1); shadowsDirtyFrom = Math.min(shadowsDirtyFrom, i); }
    keptPaint?.dispose(); keptPaint = c.body.material as THREE.Material;
    keptPaintDouble?.dispose(); keptPaintDouble = (pre.broken!.children[1] as THREE.Mesh).material as THREE.Material;
    c.smoke.geometry.dispose(); c.halos.geometry.dispose(); c.wheelMesh.dispose();
    pre.state = 'done'; pre.probe = pre.broken = undefined;
    releaseHeldCarBodies();
};
/** Mesh bodies waiting for the precompile (buildCarModel's afterPrecompile). */
const heldFits: [THREE.Object3D, MeshGeometry][] = [];
/** Put the held models in now: when the precompile is done, and when the player leaves the town before it (the
 *  precompile runs in the town only, so it would not come). */
export const releaseHeldCarBodies = () => { for (const [car, mg] of heldFits.splice(0)) if (meshBodiesOn && cars.includes(car) && !partsOf(car)!.mesh) setBody(car, mg); };

// ---------------------------------------------------------------------------------
/** The other cars of a race of people: up to `cap` of one car, each in a colour of its own, drawn together (one draw a part,
 *  however many cars). begin(), then put() and wheel() for every car, then end(): what was not put this frame is not drawn. */
export type CarField = {
    group: THREE.Group;
    /** a rolling wheel's radius (world units): the model's own once it has loaded */
    wheelR(): number;
    begin(): void;
    /** one car at `at`: whole, as its far version, or see-through (its browser has gone quiet) */
    put(look: 'near' | 'far' | 'ghost', at: THREE.Matrix4, color: THREE.Color): void;
    /** wheel `i` (FL, FR, RL, RR) of the car at `at`, steered by `steer`, rolled to `spin`; `fast`: with the blurred rim */
    wheel(i: number, at: THREE.Matrix4, steer: THREE.Quaternion, spin: number, fast: boolean): void;
    end(high: boolean): void;
    dispose(): void;
};
const AXLE = new THREE.Vector3(1, 0, 0), LIFT = new THREE.Matrix4().makeTranslation(0, CAR_LIFT, 0), WHITE = new THREE.Color(0xffffff);
export const buildCarField = (style: string, meshId: string | null, cap: number): CarField => {
    const S = getShared(), loft = getStyleGeometry(style), group = new THREE.Group();
    group.userData.dynamic = true;
    // one paint for every car (white: the colour is the instance's), and see-through copies for the quiet ones
    const paint = makePaintMaterial(); paint.metalness = 0.45; paint.roughness = 0.28;
    const ghostPaint = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.2, roughness: 0.5, transparent: true, opacity: 0.35, depthWrite: false });
    const ghostDark = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.75, transparent: true, opacity: 0.35, depthWrite: false });
    const buf = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], at: THREE.InstancedBufferAttribute, tinted = false) => {
        const m = new THREE.InstancedMesh(geo, mat, at.count);
        m.instanceMatrix = at; m.count = 0; m.visible = false; m.frustumCulled = false; // they span the circuit: what is out of view is a few hundred triangles
        if (tinted) { for (let i = 0; i < at.count; i++) m.setColorAt(i, WHITE); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); }
        group.add(m);
        return m;
    };
    // the parts of one look share one set of matrices (one upload), and are drawn as many times as cars have that look
    const nearAt = buf(cap), farAt = buf(cap), ghostAt = buf(cap);
    const body = part(loft.paint, paint, nearAt, true), trim = part(loft.trim, S.trimLit, nearAt), glass = part(loft.glass, S.glass, nearAt), lamps = part(NO_LAMPS, S.lens.on, nearAt);
    const farBody = part(loft.farPaint, paint, farAt, true), farTrim = part(loft.farTrim, S.trimLit, farAt), farLamps = part(NO_LAMPS, S.trimLit, farAt);
    const ghostBody = part(loft.farPaint, ghostPaint, ghostAt, true), ghostTrim = part(loft.farTrim, ghostDark, ghostAt);
    const wheels = part(loft.wheel, S.trim, buf(cap * 4)), blurred = part(loft.wheelBlur, S.trim, buf(cap * 4));
    const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    const shadow = part(plane, S.shadow, buf(cap)); shadow.renderOrder = -1;
    body.castShadow = wheels.castShadow = blurred.castShadow = true;
    body.receiveShadow = trim.receiveShadow = lamps.receiveShadow = wheels.receiveShadow = blurred.receiveShadow = true;
    const looks = { near: { at: nearAt, tint: body, all: [body, trim, glass, lamps], n: 0 }, far: { at: farAt, tint: farBody, all: [farBody, farTrim, farLamps], n: 0 }, ghost: { at: ghostAt, tint: ghostBody, all: [ghostBody, ghostTrim], n: 0 } };
    let wheelPos = loft.wheelPos as THREE.Vector3[], wheelScale = loft.wheelPos.map(() => 1), wheelR = anchorR(loft), size = { w: loft.width, l: loft.length }, gone = false, still = 0, fast = 0;
    const fit = (mg: MeshGeometry) => {
        if (gone || !meshBodiesOn) return;
        body.geometry = mg.paint; trim.geometry = mg.dark; glass.geometry = mg.glass; farBody.geometry = ghostBody.geometry = mg.farPaint; farTrim.geometry = ghostTrim.geometry = mg.farDark;
        trim.material = farTrim.material = meshDarkMaterial(); trim.castShadow = true;
        paint.side = THREE.DoubleSide; paint.needsUpdate = true;
        lamps.geometry = mg.lamps ?? NO_LAMPS; farLamps.geometry = mg.farLamps ?? mg.lamps ?? NO_LAMPS;
        wheels.geometry = mg.wheel; blurred.geometry = mg.wheelBlur;
        wheelPos = mg.wheelPos; wheelScale = mg.wheelScale; wheelR = mg.wheelR; size = { w: mg.width, l: mg.length };
    };
    if (meshId && meshBodiesOn) { const mg = carMeshes().request(meshId); if (mg) fit(mg); else void carMeshes().when(meshId).then(m => { if (m) fit(m); }); }
    const at = new THREE.Matrix4(), wq = new THREE.Quaternion(), wp = new THREE.Vector3(), ws = new THREE.Vector3(), sp = new THREE.Vector3(), sq = new THREE.Quaternion();
    return {
        group, wheelR: () => wheelR,
        begin: () => { looks.near.n = looks.far.n = looks.ghost.n = still = fast = 0; shadow.count = 0; },
        put: (look, m, color) => {
            const L = looks[look]; if (L.n >= cap) return;
            at.multiplyMatrices(m, LIFT).toArray(L.at.array, L.n * 16); L.tint.setColorAt(L.n++, color);
            sp.setFromMatrixPosition(m); sp.y = SHADOW_Y; sq.setFromRotationMatrix(m);
            shadow.setMatrixAt(shadow.count++, at.compose(sp, sq, ws.set(size.w + 0.7, 1, size.l + 0.9)));
        },
        wheel: (i, m, steer, spin, quick) => {
            wq.copy(steer).multiply(sq.setFromAxisAngle(AXLE, spin)); if (wheelPos[i].x < 0) wq.multiply(FLIP);
            at.compose(wp.copy(wheelPos[i]).setY(wheelPos[i].y + CAR_LIFT), wq, ws.setScalar(wheelScale[i])).premultiply(m);
            if (quick) blurred.setMatrixAt(fast++, at); else wheels.setMatrixAt(still++, at);
        },
        end: () => {
            for (const L of Object.values(looks)) { for (const x of L.all) { x.count = L.n; x.visible = L.n > 0 && x.geometry !== NO_LAMPS; } L.at.needsUpdate = true; L.tint.instanceColor!.needsUpdate = true; }
            wheels.count = still; blurred.count = fast; wheels.visible = still > 0; blurred.visible = fast > 0; shadow.visible = shadow.count > 0;
            wheels.instanceMatrix.needsUpdate = blurred.instanceMatrix.needsUpdate = shadow.instanceMatrix.needsUpdate = true;
        },
        dispose: () => { gone = true; group.removeFromParent(); for (const m of group.children as THREE.InstancedMesh[]) m.dispose(); plane.dispose(); paint.dispose(); ghostPaint.dispose(); ghostDark.dispose(); },
    };
};
const anchorR = (g: StyleGeometry) => g.wheelPos[0].y;

/** Remove a car and free what belongs to it alone (shared geometry/materials stay). */
export const disposeCarModel = (group: THREE.Object3D) => {
    group.removeFromParent();
    const c = partsOf(group);
    if (!c) return;
    if (beam && beam.parent === group) { beam.removeFromParent(); beam.visible = false; }
    const i = cars.indexOf(group);
    if (i >= 0) { cars.splice(i, 1); shadowsDirtyFrom = Math.min(shadowsDirtyFrom, i); }
    (c.body.material as THREE.Material).dispose();
    c.smoke.geometry.dispose();
    c.halos.geometry.dispose();
    c.wheelMesh.dispose();
};

/** Free the shared car geometry, materials and textures (when the 3D world closes). */
export const disposeSharedCarAssets = () => {
    disposeStyleGeometries();
    carMeshes().dispose(); disposeMeshDarkMaterial();
    if (shadowMesh) { shadowMesh.removeFromParent(); shadowMesh.geometry.dispose(); shadowMesh.dispose(); shadowMesh = null; }
    shadowScene = null;
    if (beam) { beam.removeFromParent(); beam.geometry.dispose(); const m = beam.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); beam = null; }
    if (shared) {
        [shared.trim, shared.trimLit, shared.trimBrake, shared.trimReverse, shared.lens.on[1], shared.lens.brake[1], shared.lens.reverse[1], shared.glass, shared.glassBroken, shared.smoke, shared.halo, shared.shadow].forEach(m => m.dispose());
        shared.textures.forEach(t => t.dispose());
        shared = null;
    }
    disposeCarAtlas();
    keptPaint?.dispose(); keptPaint = null; keptPaintDouble?.dispose(); keptPaintDouble = null;
    pre.state = 'build'; pre.probe = pre.broken = undefined; heldFits.length = 0;
    cars.length = 0;
    nightOn = false; frameNo = 0; stepsThisFrame = 0;
};
