"""Writes src/lib/coast.ts: the Hawaiian coastline for the Map page.

Source: GSHHG full resolution (about 100 m detail), Wessel and Smith, LGPL.
Get it from the PyPI package basemap-data-hires, which carries
mpl_toolkits/basemap_data/gshhs_f.dat and gshhsmeta_f.dat, then:

    pip install shapely
    python build-coast.py <folder with the two files>

Coordinates are the map's own units (see src/lib/mapView.ts) times 100.
"""
import array, json, math, pathlib, sys
from shapely.geometry import Polygon

src = pathlib.Path(sys.argv[1])
K = math.cos(math.radians(20.7)) * 100

def mercator(lat):
    return math.degrees(math.log(math.tan(math.radians(45 + lat / 2))))

def unit(x, y):
    return (x + 161) * K, (mercator(23) - mercator(y)) * K

W, S, E, N = -160.7, 18.7, -154.6, 22.5  # the eight main islands

land = []
with open(src / 'gshhs_f.dat', 'rb') as f:
    for line in open(src / 'gshhsmeta_f.dat'):
        kind, _, _, south, north, offset, size = line.split()[:7]
        if kind != '1' or float(north) < S or float(south) > N:
            continue
        f.seek(int(offset))
        a = array.array('f')
        a.frombytes(f.read(int(size)))
        pts = [(x - 360 if x > 180 else x, y) for x, y in zip(a[0::2], a[1::2])]
        if all(W < x < E for x, _ in pts):
            land.append(pts)

def path(pts, tolerance):
    """SVG path with whole-number relative steps, or None when it shrinks to nothing."""
    p = Polygon(pts).simplify(tolerance)
    ring = [tuple(round(v * 100) for v in unit(x, y)) for x, y in list(p.exterior.coords)[:-1]]
    if p.area < tolerance ** 2 * 4 or len(ring) < 3:
        return None
    out, at = f'M{ring[0][0]} {ring[0][1]}l', ring[0]
    steps = []
    for q in ring[1:]:
        if q != at:
            steps.append(f'{q[0] - at[0]} {q[1] - at[1]}')
            at = q
    return out + ' '.join(steps).replace(' -', '-') + 'z'

shapes = []
for pts in sorted(land, key=lambda p: -Polygon(p).area):
    xs, ys = zip(*(unit(x, y) for x, y in pts))
    d = [path(pts, t) for t in (0.004, 0.0012, 0.0003)]
    if d[2]:
        shapes.append({'box': [round(v, 2) for v in (min(xs), min(ys), max(xs), max(ys))], 'd': d})

out = pathlib.Path(__file__).parent.parent / 'src/lib/coast.ts'
out.write_text(
    '// Made by scripts/build-coast.py. Do not edit by hand.\n'
    '// Coastline: GSHHG, Wessel and Smith, GNU LGPL. https://www.soest.hawaii.edu/pwessel/gshhg/\n'
    '/** `box` is x0, y0, x1, y1 in map units. `d` is the outline from coarse to fine, in hundredths of a unit. */\n'
    'export const COAST: { box: [number, number, number, number]; d: [string | null, string | null, string] }[] = '
    + json.dumps(shapes, separators=(',', ':')) + ';\n')
print(len(shapes), [sum(len(s['d'][i] or '') for s in shapes) for i in range(3)])
