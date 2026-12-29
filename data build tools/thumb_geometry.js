#!/usr/bin/env node
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        pathdump.js
 *      #######################.........       Writes the path catalogue for
 *     #########################.........      check_regen.py.
 *     #########################.........
 *     #########################.........
 *      #######################.........       Copyright (C) 2026
 *       #####################.........        1iTurtle LLC
 *        ###################.........         followtheshadow.com
 *           #############..........
 *
 *  SPDX-License-Identifier: AGPL-3.0-or-later   (full text: LICENSE)
 * =======================================================================
 *  Source:   github.com/1iTurtle-LLC/followtheshadow
 *  Contact:  app@followtheshadow.com
 *  EYE SAFETY: never look at the Sun through binoculars, a camera or a
 *  telescope without a certified solar filter. Use ISO 12312-2 eclipse
 *  glasses, except during totality itself.
 *  NO WARRANTY: provided "as is", just for fun, without warranty of any
 *  kind; accuracy of times, paths and weather is not guaranteed. Use at
 *  your own risk.
/* thumb_geometry.js — the outline each share-link thumbnail draws (2026-11-08).
   php/thumb.php cannot run the path engine, so the shapes are computed here, once,
   with the app's own js/pathgen.js, and written one small file per eclipse:
     data/thumbs/<cat_no>.json  {t:'T'|'A'|'H'|'P', c:[[[lon,lat],...]], n:[...], s:[...], l:[...]}
       central (T/A/H): c = centreline segments, n/s = umbral limits (filled between)
       partial (P):     l = visibility outline: penumbral limits + sunrise/sunset curves
   Points are Douglas-Peucker simplified (TOL degrees) and rounded to 2 dp.
   RESUMABLE: an existing file is skipped. Priority order: 1900-2100 first, then
   outward. ~1.4 s an eclipse (all 11,898 ~ 4.7 h on one core).
     node "data build tools/thumb_geometry.js" [fromYear toYear]   (Assistant tool, needs Node)
     node "data build tools/thumb_geometry.js" --paths <dir>
       uses PRECOMPUTED path files (paths_A_B.json.gz, the retired data/paths/ format, kept on the
       server under vestigial/) instead of the engine: identical output for 2027-08-02, index for
       index, and seconds instead of hours. Eclipses not in those files are left for an engine run. */
'use strict';
const fs = require('fs'), path = require('path');
const P = require(path.join(__dirname, '..', 'js', 'pathgen.js'));
const BES = path.join(__dirname, '..', 'data', 'besselian');
const OUT = path.join(__dirname, '..', 'data', 'thumbs');
const TOL = 0.05;
const argv = process.argv.slice(2);
const PATHS = argv[0] === '--paths' ? argv[1] : null;
const [from, to] = PATHS ? [NaN, NaN] : argv.map(Number);
fs.mkdirSync(OUT, { recursive: true });

function dp(pts, tol) {               /* Douglas-Peucker, iterative */
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      /* A CLOSED loop has first == last: the line is a point, every distance
         came out 0 and the whole loop collapsed to two points. */
      const d = L > 1e-9 ? Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L
                         : Math.hypot(pts[i][0] - x1, pts[i][1] - y1);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const r2 = v => Math.round(v * 100) / 100;
const segs = arr => (arr || []).filter(s => s && s.length > 1).map(s => dp(s, TOL).map(p => [r2(p[0]), r2(p[1])]));

let recs = [];
for (const f of fs.readdirSync(BES).filter(f => /^-?\d+_-?\d+\.json$/.test(f)))
  for (const r of JSON.parse(fs.readFileSync(path.join(BES, f), 'utf8'))) recs.push(r);
if (!isNaN(from)) recs = recs.filter(r => r.year >= from && r.year <= to);
const pri = y => (y >= 1900 && y <= 2100) ? 0 : Math.min(Math.abs(y - 1900), Math.abs(y - 2100));
recs.sort((a, b) => pri(a.year) - pri(b.year) || a.year - b.year);

function write(catNo, p, fallbackType) {
  const t = String(p.type || fallbackType || 'P')[0];
  const o = { t };
  if (t === 'P') o.l = segs([].concat(p.penumbra_n || [], p.penumbra_s || [], p.terminator_first || [], p.terminator_last || []));
  else { o.c = segs(p.centreline); o.n = segs(p.umbra_n); o.s = segs(p.umbra_s); }
  const f = path.join(OUT, catNo + '.json'), tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, f);
}

if (PATHS) {
  const zlib = require('zlib'); let made = 0, skip = 0;
  for (const fn of fs.readdirSync(PATHS).filter(f => /^paths_-?\d+_-?\d+\.json\.gz$/.test(f))) {
    let d;
    try { d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(PATHS, fn)))); }
    catch (e) { console.log('unreadable, skipped:', fn); continue; }
    for (const k of Object.keys(d)) {
      if (!d[k] || typeof d[k].cat_no !== 'number') continue;   /* the files' __meta entry */
      if (fs.existsSync(path.join(OUT, d[k].cat_no + '.json'))) { skip++; continue; }
      write(d[k].cat_no, d[k]); made++;
    }
  }
  console.log('from path files:', made, 'written,', skip, 'already there');
  process.exit(0);
}

let done = 0, made = 0; const t0 = Date.now();
for (const r of recs) {
  const f = path.join(OUT, r.cat_no + '.json');
  done++;
  if (fs.existsSync(f)) continue;
  write(r.cat_no, P.eclipse_path(JSON.parse(JSON.stringify(r))), r.eclipse_type);
  made++;
  if (made % 50 === 0) console.log(done + '/' + recs.length, 'year', r.year, ((Date.now() - t0) / 60000).toFixed(1) + ' min');
}
console.log('done:', made, 'written,', recs.length - made, 'already there');
