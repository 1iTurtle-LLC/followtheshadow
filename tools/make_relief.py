"""make_relief.py - builds the poster's "Relief" theme backgrounds.

One JPG per poster projection and per central meridian (the #ts-centre
choices), written to data/relief/<proj>_<centre>.jpg: the Natural Earth II
relief the map already ships (data/basemap/ne2_mercator.jpg), its water
darkened to the poster's steel blue, bent into that projection, with country
borders drawn in, at 4x the projection's viewBox - the size tsExportPNG writes,
so a saved poster gets one picture pixel per output pixel.

THE POSTER'S OWN PROJECTION MATHS are used (window._tsInternals.PROJS in the
running app), so the picture lines up with the bands and pins drawn over it by
construction, not through a second copy of the formulas.

METHOD. The browser projects a 0.4-degree grid of (lon', lat) in the poster's
rotated frame; here that is inverted onto every output pixel by linear
interpolation over its triangulation, and each pixel then samples the source at
lon' + centre. The rotated frame is the same for every centre, so the
inversion is done once per projection. Per-pixel sampling has no seams (an
earlier draft drew 1-degree textured triangles and left hairlines). Latitudes
past Mercator's 85.05-degree limit take the mean colour of the image's
outermost rows (ice in the south, sea ice in the north), blended in from 84.

BORDERS: an edge shared by two countries is a border; an edge used once is a
coast, which the relief already shows, so it is not outlined. Drawn by the
browser on a transparent layer and laid over the relief.

RUN from the repo root, with the dev server up (needs Playwright, numpy, scipy,
Pillow):
    php -S 127.0.0.1:8091 &
    python3 tools/make_relief.py
Rerun only if the projections, the centre choices or the source image change.
"""
import base64, io, math, os, sys
import numpy as np
from PIL import Image
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import map_coordinates
from playwright.sync_api import sync_playwright

BASE    = os.environ.get('RELIEF_BASE', 'http://127.0.0.1:8091/')
ROOT    = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT     = os.path.join(ROOT, 'data', 'relief')
CENTRES = [0, 100, -100, 180]           # index.html #ts-centre
SCALE   = 4                             # = tsExportPNG
QUALITY = 80
STEP    = 0.4                           # degrees, forward grid (0.25 ran out of memory)
LIM     = 85.0511                       # Mercator's latitude limit
WATER_SRC = np.array([166, 198, 218], float)   # NE2's water, measured
WATER_OUT = np.array([59, 105, 141], float)    # the poster's steel blue (user's sample)
OUTSIDE   = (255, 255, 255)                     # beyond the globe's edge

FORWARD_JS = """
({pn, step, scale}) => {
  const proj = window._tsInternals.PROJS[pn];
  const vb = proj.viewBox.split(/\\s+/).map(Number);
  const xs = [], ys = [], lons = [], lats = [];
  for (let lat = -90; lat <= 90 + 1e-9; lat += step)
    for (let lon = -180; lon <= 180 + 1e-9; lon += step) {
      const q = proj.project(lon, lat);
      if (!isFinite(q[0]) || !isFinite(q[1])) continue;
      xs.push((q[0] - vb[0]) * scale); ys.push((q[1] - vb[1]) * scale);
      lons.push(lon); lats.push(lat);
    }
  return { vb, xs, ys, lons, lats };
}
"""

BORDERS_JS = """
async ({pn, c, scale}) => {
  if (!window._rlBorders) {
    const bm = await loadBasemapData();
    const count = new Map(), seg = new Map();
    const key = (a) => a[0].toFixed(4) + ',' + a[1].toFixed(4);
    bm.countries.features.forEach((f) => {
      const g = f.geometry; if (!g) return;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      polys.forEach((poly) => poly.forEach((ring) => {
        for (let i = 0; i + 1 < ring.length; i++) {
          const ka = key(ring[i]), kb = key(ring[i + 1]);
          if (ka === kb) continue;
          const k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
          count.set(k, (count.get(k) || 0) + 1);
          seg.set(k, [ring[i], ring[i + 1]]);
        }
      }));
    });
    window._rlBorders = [];
    count.forEach((n, k) => { if (n >= 2) window._rlBorders.push(seg.get(k)); });
  }
  const proj = window._tsInternals.PROJS[pn];
  const vb = proj.viewBox.split(/\\s+/).map(Number);
  const W = Math.round(vb[2] * scale), H = Math.round(vb[3] * scale);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const P = (lon, lat) => { const q = proj.project(lon, lat);
                            return [(q[0] - vb[0]) * scale, (q[1] - vb[1]) * scale]; };
  const rot = (lon) => ((lon - c + 180) % 360 + 360) % 360 - 180;
  g.strokeStyle = 'rgba(30,30,30,0.45)'; g.lineWidth = 0.7; g.lineCap = 'round';
  g.beginPath();
  window._rlBorders.forEach((sg) => {
    const l0 = rot(sg[0][0]), l1 = rot(sg[1][0]);
    if (Math.abs(l1 - l0) > 180) return;
    const q0 = P(l0, sg[0][1]), q1 = P(l1, sg[1][1]);
    g.moveTo(q0[0], q0[1]); g.lineTo(q1[0], q1[1]);
  });
  g.stroke();
  return cv.toDataURL('image/png');
}
"""


def source_with_water():
    """NE2 with its water recoloured. Coast pixels are part water, part land,
    so they are blended by how far they sit from the water colour."""
    src = np.asarray(Image.open(os.path.join(ROOT, 'data', 'basemap', 'ne2_mercator.jpg')).convert('RGB')).astype(float)
    d = np.sqrt(((src - WATER_SRC) ** 2).sum(-1))
    w = np.clip(1 - (d - 10) / 30, 0, 1)[..., None]          # 1 = water, 0 = land
    return (src + w * (WATER_OUT - WATER_SRC)).astype(np.float32)


def main():
    os.makedirs(OUT, exist_ok=True)
    src = source_with_water()
    IH, IW = src.shape[:2]
    top = src[:12].reshape(-1, 3).mean(0)          # mean of the outermost rows
    bot = src[-12:].reshape(-1, 3).mean(0)
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        p = b.new_page()
        p.goto(BASE, wait_until='load')
        p.wait_for_function("() => window._tsInternals && typeof loadBasemapData === 'function'")
        names = p.evaluate('() => Object.keys(window._tsInternals.PROJS)')
        if len(sys.argv) > 1: names = [n for n in names if n in sys.argv[1:]]   # just these
        for pn in names:
            f = p.evaluate(FORWARD_JS, {'pn': pn, 'step': STEP, 'scale': SCALE})
            vb = f['vb']
            W, H = round(vb[2] * SCALE), round(vb[3] * SCALE)
            xy = np.column_stack([f['xs'], f['ys']])
            ll = np.column_stack([f['lons'], f['lats']])
            inv = LinearNDInterpolator(xy, ll)
            gx, gy = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
            res = inv(gx.ravel(), gy.ravel()).reshape(H, W, 2)
            del inv, xy, ll, gx, gy
            lonr, lat = res[..., 0], res[..., 1]
            inside = np.isfinite(lonr) & np.isfinite(lat)
            lat_c = np.clip(np.nan_to_num(lat), -LIM, LIM) * math.pi / 180
            sy = (1 - np.log(np.tan(math.pi / 4 + lat_c / 2)) / math.pi) / 2 * IH - 0.5
            for c in CENTRES:
                lon = (np.nan_to_num(lonr) + c + 180) % 360 - 180
                sx = (lon + 180) / 360 * IW - 0.5
                img = np.empty((H, W, 3))
                for ch in range(3):
                    img[..., ch] = map_coordinates(src[..., ch], [sy, sx], order=1, mode='grid-wrap')
                # POLAR CAPS: past 85.05 deg the source has no rows, and reusing its
                # last row per column smeared vertical streaks to the pole. The
                # caps take the mean colour of the outermost rows instead, blended
                # in from 84 deg so there is no edge.
                for cap, sel in ((top, lat > 0), (bot, lat < 0)):
                    t = np.clip((np.abs(np.nan_to_num(lat)) - 84) / (LIM - 84), 0, 1)[..., None] * sel[..., None]
                    img = img * (1 - t) + cap * t
                img[~inside] = OUTSIDE
                out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
                bd = p.evaluate(BORDERS_JS, {'pn': pn, 'c': c, 'scale': SCALE})
                layer = Image.open(io.BytesIO(base64.b64decode(bd.split(',')[1]))).convert('RGBA')
                out = Image.alpha_composite(out.convert('RGBA'), layer).convert('RGB')
                name = '%s_%d.jpg' % (pn, c)
                out.save(os.path.join(OUT, name), quality=QUALITY, optimize=True, progressive=True)
                print(name, round(os.path.getsize(os.path.join(OUT, name)) / 1024), 'KB', flush=True)
        b.close()


if __name__ == '__main__':
    sys.exit(main())
