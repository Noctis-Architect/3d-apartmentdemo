# Baked ambient occlusion

The soft darkening in corners, under cabinets and along skirting comes from an ambient-occlusion atlas
baked in Blender (Cycles), not computed at runtime, so it costs nothing on weak devices.

Re-bake after changing walls / cabinets / ceilings (anything in the `base` or `ceil` groups):

1. Open the tour with `?nobake` and, in the browser console, export the static geometry:
   ```js
   const buf = await __tour.exportBake();      // GLB ArrayBuffer
   ```
   Save it as `scene.glb` (e.g. POST it to a local receiver, or download a Blob of it).
2. Bake (about 10–20 min on CPU):
   ```bash
   blender -b --python bake/bake_ao.py -- scene.glb /tmp/aobake 4096 160
   ```
3. Copy `/tmp/aobake/ao.glb` to `assets/bake/ao.glb`, and make the two atlases from `ao_raw.png`
   (light blur, JPG): `assets/bake/ao_4k.jpg` (high quality) and `assets/bake/ao_2k.jpg` (low / medium).

Mesh names (`bk0`, `bk1`, …) follow the order the scene is built in, so the bake must be redone whenever
the static geometry changes; otherwise the app skips meshes whose geometry no longer matches.
