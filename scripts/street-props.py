# Blender helper: lightens the street objects (Poly Haven, CC0), gives them one shared picture and saves them as one .glb.
# blender -b -P scripts/street-props.py -- <folder with name/name.gltf> <public/tex folder> <output .glb>
import bpy, sys
import numpy as np
SRC, TEX, OUT = sys.argv[sys.argv.index('--') + 1:]
ITEMS = [('barrier', 'concrete_road_barrier_02', 700), ('tyre', 'old_tyre', 700), ('bag', 'trashbag', 600), ('box', 'utility_box_01', 500), ('manhole', 'water_manhole_cover', 500)]
bpy.ops.wm.read_factory_settings(use_empty=True); C = 512
sheets = {'diff': np.zeros((C * 2, C * 4, 4), np.float32), 'nor_gl': np.full((C * 2, C * 4, 4), .5, np.float32)}
for k, (name, src, most) in enumerate(ITEMS):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{SRC}/{src}/{src}.gltf'); obs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o.name = o.data.name = name
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, most / len(o.data.polygons)); bpy.ops.object.modifier_apply(modifier='d')
    x, y = k % 4, k // 4
    for d in o.data.uv_layers.active.data: d.uv = ((x + min(.997, max(.003, d.uv[0] % 1.0))) / 4, 1 - (y + 1 - min(.997, max(.003, d.uv[1] % 1.0))) / 2)
    for kind, sheet in sheets.items():
        im = bpy.data.images.load(f'{SRC}/{src}/textures/{src}_{kind}_1k.jpg'); im.colorspace_settings.name = 'Non-Color'; im.scale(C, C); a = np.empty(C * C * 4, np.float32); im.pixels.foreach_get(a); sheet[y * C:(y + 1) * C, x * C:(x + 1) * C] = a.reshape(C, C, 4)[::-1]
for kind, sheet in sheets.items():
    sheet[..., 3] = 1; im = bpy.data.images.new(kind, C * 4, C * 2); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(sheet[::-1].ravel()); im.file_format = 'WEBP'; im.filepath_raw = f'{TEX}/{"furniture_c" if kind == "diff" else "furniture_n"}.webp'; im.save(quality=85)
for o in list(bpy.data.objects):
    if o.name not in [i[0] for i in ITEMS]: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_materials='NONE')
