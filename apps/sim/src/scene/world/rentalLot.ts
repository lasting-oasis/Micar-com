import * as THREE from 'three';
import { RENTAL_BAY, RENTAL_KIOSK } from '../../world/rental';
import { WORLD_PER_M } from '../../world/units';

// The Strip's rental lot, in the hub (HUB.rental):
// a low slab, a lit canopy over the bay where a rented car waits (RENTAL_BAY) and the counter kiosk
// with its RENT sign. Laid out in metres, built in world units (×WORLD_PER_M), like the Strip's city.
// Add `group` to the Strip's scene after load (as buildStripExit's ring).

const PAINT = '#ffd23f', NIGHT = '#0e1217';
const W = WORLD_PER_M;
/** the slab's top (metres) */
const SLAB = .02;

function rentSign(): { mesh: THREE.Mesh; dispose(): void } {
    let tex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas'); c.width = 512; c.height = 192;
        const g = c.getContext('2d');
        if (g) {
            g.fillStyle = NIGHT; g.fillRect(0, 0, 512, 192);
            g.strokeStyle = PAINT; g.lineWidth = 10; g.strokeRect(10, 10, 492, 172);
            g.fillStyle = PAINT; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.font = "italic 900 132px 'Barlow Condensed','Arial Narrow',sans-serif";
            g.fillText('RENT', 256, 100);
        }
        tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    }
    const geo = new THREE.PlaneGeometry(5 * W, 1.875 * W);
    // bright enough to bloom a little under the Strip's tone mapping
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: tex ? new THREE.Color(1.6, 1.6, 1.6) : PAINT, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'rentSign';
    return { mesh, dispose: () => { geo.dispose(); mat.dispose(); tex?.dispose(); } };
}

export function buildRentalLot(): { group: THREE.Group; lamp: THREE.Group; setVisible(v: boolean): void; dispose(): void } {
    const group = new THREE.Group(); group.name = 'rentalLot';
    const geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
    const geo = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
    const mat = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
        const mesh = new THREE.Mesh(geo(new THREE.BoxGeometry(w * W, h * W, d * W)), m);
        mesh.position.set(x * W, y * W, z * W); mesh.rotation.y = ry; group.add(mesh); return mesh;
    };

    // the slab: 40 x 30 m, centred 6 m behind the bay (nearly flush: cars are drawn at y = 0, so their wheels stay on top of it)
    const SLAB_W = 40, SLAB_D = 30, BEHIND = 6;
    const sx = RENTAL_BAY.x - Math.sin(RENTAL_BAY.h) * BEHIND, sz = RENTAL_BAY.z - Math.cos(RENTAL_BAY.h) * BEHIND;
    box(SLAB_W, SLAB, SLAB_D, mat(new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: .85, metalness: .1 })), sx, SLAB / 2, sz, RENTAL_BAY.h);

    // the bay: painted outline on the slab, under a canopy on four posts, lit from the underside
    const { x: bx, z: bz, h } = RENTAL_BAY, ry = h; // the bay's long side runs along the car's heading
    const paint = mat(new THREE.MeshBasicMaterial({ color: PAINT }));
    const bay = new THREE.Group(); bay.position.set(bx * W, 0, bz * W); bay.rotation.y = ry; group.add(bay);
    const local = (w: number, hh: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geo(new THREE.BoxGeometry(w * W, hh * W, d * W)), m);
        mesh.position.set(x * W, y * W, z * W); bay.add(mesh); return mesh;
    };
    const BW = 4.4, BD = 7.2, CH = 6.4; // bay width (across) and depth (along the heading), canopy height, metres
    for (const s of [-1, 1]) local(.18, .02, BD, paint, s * BW / 2, SLAB + .01, 0);
    local(BW, .02, .18, paint, 0, SLAB + .01, -BD / 2);
    const postMat = mat(new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: .6, metalness: .5 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) local(.3, CH - .2, .3, postMat, sx * (BW / 2 + .6), (CH - .2) / 2 + SLAB, sz * (BD / 2 + .2));
    local(BW + 2, .35, BD + 1.4, mat(new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: .7, metalness: .3 })), 0, CH + SLAB, 0);
    // a yellow fascia round the roof, and the glowing panel underneath
    for (const s of [-1, 1]) { local(.08, .3, BD + 1.4, paint, s * (BW / 2 + 1.04), CH + SLAB, 0); local(BW + 2.16, .3, .08, paint, 0, CH + SLAB, s * (BD / 2 + .74)); }
    // (two light bars, not a whole glowing ceiling: the chase camera sits under it)
    const barMat = mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .97, .9).multiplyScalar(1.5) }));
    for (const s of [-1, 1]) local(.35, .08, BD, barMat, s * BW / 4, CH - .22 + SLAB, 0);
    // the light: one spot down onto the bay (added at load, so the Strip's light count stays fixed after)
    const GLOW = 90 * W * W, spot = new THREE.SpotLight(0xfff1d6, GLOW, 16 * W, Math.PI / 3, .55, 2);
    spot.position.set(bx * W, (CH - .4) * W, bz * W); spot.target.position.set(bx * W, 0, bz * W); const lamp = new THREE.Group(); lamp.add(spot, spot.target);
    // and a warm pool on the slab (additive, like the street lamps' pools)
    const pool = new THREE.Mesh(geo(new THREE.CircleGeometry(5.5 * W, 40)), mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .82, .45), transparent: true, opacity: .2, blending: THREE.AdditiveBlending, depthWrite: false })));
    pool.rotation.x = -Math.PI / 2; pool.position.y = (SLAB + .03) * W; pool.renderOrder = 2; bay.add(pool);

    // the counter kiosk: a small booth facing the bay, its RENT sign on a post above
    const { x: kx, z: kz } = RENTAL_KIOSK;
    const face = Math.atan2(bx - kx, bz - kz); // +Z of the kiosk looks at the bay
    const booth = mat(new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: .6, metalness: .3 }));
    const kiosk = new THREE.Group(); kiosk.position.set(kx * W, 0, kz * W); kiosk.rotation.y = face; group.add(kiosk);
    const k = (w: number, hh: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geo(new THREE.BoxGeometry(w * W, hh * W, d * W)), m);
        mesh.position.set(x * W, y * W, z * W); kiosk.add(mesh); return mesh;
    };
    k(3.6, 2.8, 2.4, booth, 0, 1.4 + SLAB, 0);
    k(3.8, .14, .8, paint, 0, 1.1 + SLAB, 1.5);                        // the counter top
    k(3.2, 1.2, .05, mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .85, .5).multiplyScalar(1.2) })), 0, 1.95 + SLAB, 1.22); // the lit window
    k(4, .2, 3, booth, 0, 2.9 + SLAB, .3);                             // the roof
    k(.18, 2.4, .18, postMat, 0, 4.2 + SLAB, 0);
    const sign = rentSign(); sign.mesh.position.set(0, 5.6 * W, 0); kiosk.add(sign.mesh);

    let disposed = false;
    return {
        group, lamp,
        setVisible(v: boolean) { group.visible = v; spot.intensity = v ? GLOW : 0; },
        dispose() {
            if (disposed) return; disposed = true;
            group.removeFromParent(); lamp.removeFromParent();
            for (const g of geos) g.dispose(); for (const m of mats) m.dispose();
            sign.dispose(); spot.dispose();
        },
    };
}
