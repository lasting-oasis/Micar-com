import type * as THREE from 'three';

/* Shaders made ready ahead of time. three's own wait (compileAsync, r160) looks every 10 ms at the program of each material it
   compiled. One disposed meanwhile has none: the look throws from its timer, where nothing catches it, and the wait never ends.
   This is the same wait without that. */
const LOOK_MS = 10;

/** Compile what is in the scene, and call `done` once: when every program is ready (a material that is gone is not waited
 *  for), or with the error that ended the wait. A lost context never gets there. */
export function whenCompiled(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera, done: (err?: unknown) => void): void {
  const left = new Set((renderer.compile(scene, camera) as unknown as Iterable<THREE.Material> | undefined) ?? []);
  const look = () => {
    try { for (const m of left) { const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram; if (!p || p.isReady()) left.delete(m); } }
    catch (err) { return done(err); }
    if (left.size) setTimeout(look, LOOK_MS); else done();
  };
  look();
}
