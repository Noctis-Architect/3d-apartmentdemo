"""Bake ambient occlusion for apartment 2 in Blender (Cycles).

    blender -b --python bake/bake_ao.py -- <scene.glb> <out_dir> [size=4096] [samples=160]

Input : scene.glb exported from the running app with  __tour.exportBake()  (static walls, floors,
        ceilings, cabinets; one mesh per material bucket, named bk0, bk1, …).
Output: <out_dir>/ao.glb        same meshes with a second UV set (TEXCOORD_1) packed into one atlas
        <out_dir>/ao_raw.png    the baked AO atlas (the app loads downscaled JPGs made from it)
"""
import bpy, sys, os, math

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
size = int(argv[2]) if len(argv) > 2 else 4096
samples = int(argv[3]) if len(argv) > 3 else 160
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
print('meshes', len(objs), 'faces', sum(len(o.data.polygons) for o in objs))

# second UV set, packed for all objects into one atlas
for o in objs:
    uv = o.data.uv_layers.new(name='AO')
    o.data.uv_layers.active = uv
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(rotate=True, margin=6 / size)
bpy.ops.object.mode_set(mode='OBJECT')

# one image shared by every material
img = bpy.data.images.new('AO', size, size, alpha=False, float_buffer=False)
for m in {s.material for o in objs for s in o.material_slots if s.material}:
    m.use_nodes = True
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img
    m.node_tree.nodes.active = n
for o in objs:
    if not o.material_slots:
        m = bpy.data.materials.new('bake'); m.use_nodes = True
        n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n
        o.data.materials.append(m)

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = samples
sc.world = bpy.data.worlds.new('w')
sc.world.light_settings.distance = 1.2          # AO reach in metres
sc.render.bake.margin = 6
sc.render.bake.use_clear = True
bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
img.filepath_raw = os.path.join(out, 'ao_raw.png'); img.file_format = 'PNG'; img.save()

# geometry back out (positions, normals, both UV sets; no materials)
for o in objs: o.data.uv_layers.active_index = 0
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'ao.glb'), export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_normals=True, export_yup=True, use_selection=False)
print('done')
