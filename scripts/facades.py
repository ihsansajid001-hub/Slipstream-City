# Blender helper: stacks the building fronts (ambientCG, CC0) into three tall pictures the game cuts into layers.
# blender -b -P scripts/facades.py -- <folder with Facade.../ folders> <public/tex folder>
import bpy, sys, os
import numpy as np
SRC, OUT = sys.argv[sys.argv.index('--') + 1:]
NAMES = ['001', '006', '023A', '018A', '019A', '020A', '021A', '022A', '024A', '025A']
def load(n, kind, size):
    p = f'{SRC}/Facade{n}/Facade{n}_1K-JPG_{kind}.jpg'
    if not os.path.exists(p): return None
    im = bpy.data.images.load(p); im.colorspace_settings.name = 'Non-Color'
    if im.size[0] != size: im.scale(size, size)
    a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(size, size, 4)[..., :3]
def save(name, layers, q):
    px = np.concatenate(layers, 0); px = np.dstack([px, np.ones(px.shape[:2], np.float32)]).astype(np.float32)
    im = bpy.data.images.new(name, px.shape[1], px.shape[0]); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(px.ravel()); im.file_format = 'WEBP'; im.filepath_raw = f'{OUT}/{name}.webp'; im.save(quality=q)
def period(v):
    f = np.abs(np.fft.rfft(v - v.mean())); return [(int(i), round(float(f[i] / f.max()), 2)) for i in np.argsort(-f)[:4]]
color, relief, mask = [], [], []
for n in NAMES:
    c = load(n, 'Color', 1024); color.append(c); nm = load(n, 'NormalGL', 512); ao = load(n, 'AmbientOcclusion', 512); relief.append(np.dstack([nm[..., 0], nm[..., 1], ao[..., 0] if ao is not None else np.ones((512, 512), np.float32)]))
    r = load(n, 'Roughness', 512)[..., 0]; e = load(n, 'Emission', 512); mask.append(np.dstack([1 - r, e.max(-1) if e is not None else np.zeros_like(r), np.zeros_like(r)]))
    print('FACADE', n, 'columns', period(r.mean(0)), 'rows', period(r.mean(1)), 'mean', c.mean((0, 1)).round(2), 'rough', np.percentile(r, [5, 50, 95]).round(2), 'emit', mask[-1][..., 1].mean().round(3))
save('facade_c', color, 82); save('facade_n', relief, 88); save('facade_m', mask, 85)
