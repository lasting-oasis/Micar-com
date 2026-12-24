/* A circuit made ready before it is seen. Some graphics drivers finish a shader, and take in a mesh and its pictures, only when
   they first draw with them: a whole circuit at once is one very long frame. So each of its meshes is first drawn once into a
   single pixel, a few milliseconds of it a frame, while the player is still choosing or driving on the plain road (the cars do
   the same: scene/carModel.ts precompileStep). All circuits share their materials, so only the first one of a visit costs much. */
import * as THREE from 'three';

/** One drawn frame, or a tenth of a second where none are drawn (a hidden tab). */
export const nextFrame = (): Promise<void> => new Promise(r => { const done = () => { clearTimeout(t); r(); }, t = setTimeout(done, 100); requestAnimationFrame(done); });
/** `p`, or nothing after `ms`: a picture that never comes holds nothing back. */
export const within = (p: Promise<unknown>, ms: number): Promise<void> => new Promise(r => { const t = setTimeout(r, ms), done = () => { clearTimeout(t); r(); }; p.then(done, done); });
export type Gpu = Pick<THREE.WebGLRenderer, 'render' | 'getPixelRatio' | 'getScissor' | 'setScissor' | 'getScissorTest' | 'setScissorTest' | 'autoClear'>;
type Drawn = WeakSet<THREE.BufferGeometry | THREE.Texture>;
/** what each renderer has drawn: a graphics card holds nothing of another's */
const cam = new THREE.PerspectiveCamera(), seen = new WeakMap<Gpu, Drawn>(), drawnBy = (r: Gpu): Drawn => { let d = seen.get(r); if (!d) seen.set(r, d = new WeakSet()); return d; };
/** Its graphics card lost all it held (a phone takes it away for another app): everything has to be made ready again. */
export const forget = (r: Gpu): void => { seen.delete(r); };
/** Draws `s` into the corner pixel only; the next frame draws over it. */
function onePixel(r: Gpu, s: THREE.Scene): void {
  const on = r.getScissorTest(), box = r.getScissor(new THREE.Vector4()), clear = r.autoClear;
  const px = Math.ceil(1 / r.getPixelRatio()); // three takes the box times the ratio, rounded down: below 1 a box of one is empty
  r.setScissorTest(true); r.setScissor(0, 0, px, px); r.autoClear = false;
  try { r.render(s, cam); } finally { r.autoClear = clear; r.setScissor(box); r.setScissorTest(on); }
}

/** An empty scene lit as `like` is now: how many lights there are, the light of the sky and the fog are part of every shader. */
export function litLike(like: THREE.Scene): THREE.Scene {
  const s = new THREE.Scene(); s.environment = like.environment; s.fog = like.fog;
  like.traverseVisible(o => { if ((o as THREE.Light).isLight) s.add(o.clone(false)); }); return s;
}
/** how long it goes on drawing in one frame (ms). A mesh whose shader is there takes a part of one; a new shader takes more than all of it and so gets a frame of its own */
const FILL_MS = 4;
/** Draws each mesh of `root` that was not drawn before into the corner pixel, as many a frame as fit; stops when `off`. Returns how many it drew. */
export async function warm(r: Gpu, root: THREE.Object3D, like: THREE.Scene, off: () => boolean, frame = nextFrame, now = () => performance.now()): Promise<number> {
  const todo: THREE.Mesh[] = [], s = litLike(like); let n = 0; root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !drawnBy(r).has(m.geometry)) todo.push(m); }); let from = now();
  for (const m of todo) {
    if (off()) break; if (drawnBy(r).has(m.geometry)) continue; // (another round of this has drawn it meanwhile)
    const one = m.clone(false); one.frustumCulled = false; one.visible = true;
    s.add(one); onePixel(r, s); s.remove(one); (one as Partial<THREE.InstancedMesh>).dispose?.(); drawnBy(r).add(m.geometry); n++; if (now() - from >= FILL_MS) { await frame(); from = now(); }
  }
  return n;
}
/** The panorama of a sky is turned into a cube of six pictures when it is first drawn: that too, ahead. */
export function warmSky(r: Gpu, sky: THREE.Texture | null): void {
  if (!sky || drawnBy(r).has(sky)) return;
  drawnBy(r).add(sky); const s = new THREE.Scene(); s.background = sky; onePixel(r, s);
}
