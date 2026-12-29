#!/usr/bin/env node
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        ge_results.js
 *      #######################.........       Greatest eclipse as the app
 *     #########################.........      computes it, for apply_ge.py.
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
 * ======================================================================= */
/* ge_results.js — greatest eclipse as the APP computes it, for every record:
   one JSON line {cat_no, secs, lat, lon} into ge_results.jsonl.

   WHY: Espenak's lat_dd_ge / lng_dd_ge / duration_secs use HIS ΔT. The app
   uses its own (delta_t.py), which slides the Earth under the shadow: his GE
   point sat a median 22 km (worst 745 km) from the app's own central line,
   and for 2027-08-02 his 382.6 s read 6m23s beside a local 6m22s at the same
   spot. Restoring his ΔT puts the app's GE on his to a median 65 m, so the
   gap is ΔT and nothing else (HANDOFF §9.11).

   The point is js/pathgen.js compute_ge() — the very point the map's GE
   diamond is drawn at (4 dp) — and the duration is js/eclipse.js at that
   point, sea level: the same code the Local Circumstances panel runs. Where
   the axis misses the Earth compute_ge() returns the catalogue point and secs
   is 0, as Espenak's is (no central line).

   RUN (repo root; assistant tool — needs Node, ~1 min):
     node "data build tools/ge_results.js"
     python3 "data build tools/apply_ge.py"                                 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const E = require(path.join(ROOT, 'js/eclipse.js'));
const P = require(path.join(ROOT, 'js/pathgen.js'));

const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/index.json'), 'utf8'));
const chunks = {};
function besselian(e) {
  const c = chunks[e._chunk] || (chunks[e._chunk] =
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/besselian', e._chunk + '.json'), 'utf8')));
  return c.find(r => r.year === e.year && r.month === e.month && r.day === e.day);
}

const out = [];
for (const e of index) {
  const r = besselian(e), g = P.compute_ge(r);          // [lon, lat], 4 dp
  const central = e.duration_secs > 0;
  const secs = central ? (E.computeEclipse(r, g[1], g[0], 0).durCentral || 0) : 0;
  if (central && !(secs > 0)) throw new Error('no central phase at GE: cat_no ' + e.cat_no);
  out.push(JSON.stringify({ cat_no: Math.round(e.cat_no), secs: Math.round(secs * 1000) / 1000,
                            lat: g[1], lon: g[0] }));
}
fs.writeFileSync(path.join(__dirname, 'ge_results.jsonl'), out.join('\n') + '\n');
console.log('ge_results.jsonl: ' + out.length + ' records');
