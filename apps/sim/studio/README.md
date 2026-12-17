# MiCar Studio

Run `pnpm site` to build the public viewer under `site/studio/`. Serve `site/` over HTTP. The main page and the Garage both link to the viewer. The static build uses the Vite mode `pages` and relative paths for its ten meshes and the Draco decoder. It can run without a game server.

Run `pnpm --filter @micar/sim build`. The simulator serves both the World entry at `/?app=game` and the standalone viewer at `/studio/?lang=es&car=ronin`. The entry page loads a poster. The 3D viewer runs inside a dialog only when requested, keeping the game form intact.

The five earlier bodies in `public/studio/cars/` are byte-for-byte copies from `apps/sim/public/cars/` at commit `8d9aedf9c1c88a41d0e26ae06dddb978c7fc69d7`. MiCar prepared them for the game after the early Tripo workflow. The rebuilt versions are the five current rentals in `public/cars/`. The mapping follows `assets/cars/exteriors/references.py`. The test in `src/studio/models.test.ts` checks each pair against the reference recorded in the rebuilt file. Both versions use the same Garage renderer.

## Release checks

- Open the homepage and Garage under the project subdirectory. Check the Studio links in English and Spanish. Each return link should restore the originating page and selected language.
- Open the game entry in English and Spanish. Choose a business and type a name. Open Studio, then return by button or Escape and check that both values remain.
- Check the Tripo sponsor links on the homepage, in World and in Studio. On the game server, check the model paths. Verify that the five earlier bodies load from `/studio/cars/` and rebuilt bodies from `/cars/`.
- Change paint, rotate by pointer or arrows and try each camera. Save a photo and check the file name and dimensions.
- Block the mesh request or disable WebGL. Expect the labeled Ronin GT still, a retry action and disabled export.
