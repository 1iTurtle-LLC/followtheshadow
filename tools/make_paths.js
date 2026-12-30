#!/usr/bin/env node
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        make_paths.js
 *      #######################.........       Stores ready-made paths
 *     #########################.........      for the server.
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
/* Bump BUILD everywhere it appears in index.html, in one command.
/* Writes data/paths/<catalogue number>.json for the range PATH_STORED in
   js/paths.js, so the first visit shows its path without calculating it.
   Run it again whenever js/pathgen.js, its VERSION, the Besselian data or
   PATH_STORED changes:   node tools/make_paths.js
   The app ignores a file whose "v" is not its own PathGen.VERSION. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const ctx = { console: { log() {}, warn() {}, error() {} } };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(read('js/pathgen.js'), ctx);

const range = read('js/paths.js').match(/PATH_STORED = \[(\d+), (\d+)\]/).slice(1).map(Number);
const out = path.join(ROOT, 'data', 'paths');
fs.mkdirSync(out, { recursive: true });

const recs = JSON.parse(read('data/besselian/2001_2100.json'));
for (const r of recs) {
  const cat = Math.round(parseFloat(r.cat_no));
  if (cat < range[0] || cat > range[1]) continue;
  const copy = () => JSON.parse(JSON.stringify(r));
  const text = JSON.stringify({ v: ctx.PathGen.VERSION, cat, path: ctx.PathGen.eclipse_path(copy()),
                                mag: ctx.PathGen.eclipse_magnitude_curves(copy()) });
  fs.writeFileSync(path.join(out, cat + '.json'), text);
  console.log(cat, r.year, r.month, r.day, Math.round(text.length / 1024) + ' KB');
}
