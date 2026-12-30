# Blender helper for build-cars.ts: turns the cars' own textures into small raw files to take colours from, and makes
# the one texture all the traffic cars share (alpha = where the body paint goes).
# blender -b -P scripts/car-textures.py -- <folder with name_index.png/jpg> <public/cars folder>
import bpy, sys, os
import numpy as np
SRC, OUT = sys.argv[sys.argv.index('--') + 1:]
def load(path, size):
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'
    if im.size[0] != size or im.size[1] != size: im.scale(size, size)
    a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(size, size, 4)[::-1]
for f in sorted(os.listdir(SRC)):
    n, e = os.path.splitext(f)
    if e in ('.png', '.jpg') and '_' in n and n.split('_')[1].isdigit() and not n.startswith('pack'):
        (load(f'{SRC}/{f}', 256) * 255).astype(np.uint8).tofile(f'{SRC}/{n}.raw')
CELL, BODY, PLAIN = 512, [4, 11, 17, 25, 27, 37, 7], [6, 2, 9, 13, 15, 23, 29]
atlas = np.zeros((CELL * 4, CELL * 4, 4), np.float32)
for k, i in enumerate(BODY + PLAIN):
    p = next(f'{SRC}/pack_{i}{e}' for e in ('.png', '.jpg') if os.path.exists(f'{SRC}/pack_{i}{e}'))
    a = load(p, CELL).copy(); hi, lo = a[..., :3].max(-1), a[..., :3].min(-1)
    if k < len(BODY):
        m = np.clip(((hi - lo) / np.maximum(hi, .02) - .22) / .2, 0, 1) * np.clip((hi - .05) / .06, 0, 1); ref = np.percentile(hi[m > .5], 88)
        g = np.clip(hi / ref, 0, 1.0)[..., None]; a[..., :3] = a[..., :3] * (1 - m[..., None]) + g * m[..., None]; a[..., 3] = 1 - m
    else: a[..., 3] = 1
    y, x = divmod(k, 4); atlas[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = a
# alpha travels in its own picture: WebP may throw away the colour under see-through pixels
for name, px in (('traffic', np.dstack([atlas[..., :3], np.ones(atlas.shape[:2], np.float32)])), ('traffic-paint', np.dstack([np.repeat(1 - atlas[::2, ::2, 3:], 3, 2), np.ones((CELL * 2, CELL * 2), np.float32)]))):
    im = bpy.data.images.new(name, px.shape[1], px.shape[0]); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(px[::-1].astype(np.float32).ravel())
    im.file_format = 'WEBP'; im.filepath_raw = f'{OUT}/{name}.webp'; im.save(quality=82)
