#!/usr/bin/env node
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        set_build.js
 *      #######################.........       Bumps BUILD everywhere it
 *     #########################.........      appears, in one command.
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

   WHY THIS EXISTS
   ---------------
   index.html calls `var BUILD` "THE single source", but it isn't: the ?v= on
   the stylesheet and on all 18 <script src> tags are separate literals. Bumping
   BUILD alone renames the service-worker cache while every asset URL still
   points at the old string, and — because sw.js matches with ignoreSearch:true
   — the stale copies keep being served. A whole session's changes can appear to
   do nothing. That has now happened once, for real.

   WHY NOT MAKE THE TAGS DERIVE FROM BUILD AT RUNTIME
   --------------------------------------------------
   The obvious fix is to document.write the tags with '?v=' + BUILD. Don't.
   Chrome intervenes against parser-blocking scripts injected by document.write
   on slow connections and simply refuses to load them — which for a field app
   on a bad network means a blank page in exactly the conditions it exists for.
   Static tags stay; the typing becomes mechanical instead.

   USAGE
   -----
     node tools/set_build.js 2026-08-09c   set an explicit build
     node tools/set_build.js               next build: today's date + the next
                                           letters of the running count

   tools/test_hygiene.js asserts that every stamp matches BUILD, so drift is
   caught by the suite whether or not this tool was used.
*/

'use strict';
const fs   = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'index.html');

const html = fs.readFileSync(FILE, 'utf8');
const cur  = (html.match(/var BUILD\s*=\s*'([^']+)'/) || [])[1];
if (!cur) { console.error('No `var BUILD` found in index.html — aborting.'); process.exit(1); }

/* Next build: the argument, or today's date + the RUNNING BUILD COUNT in
   bijective base 26 (a=1 ... z=26, aa=27 ... zo=691). Since 2026-11-23 the
   letters no longer restart each day (user): they count every build ever made.
   691 was the first, from an estimate of the builds before (the highest letter
   of each day in the docs and git history, summed). An older daily letter is
   below that, so the count starts there. */
const COUNT_START = 691;
function toLetters(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(97 + r) + s; n = (n - 1 - r) / 26; } return s; }
function toCount(s)   { let n = 0; for (const c of s) n = n * 26 + (c.charCodeAt(0) - 96); return n; }
function nextBuild() {
  const d     = new Date();
  const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
                                + '-' + String(d.getDate()).padStart(2, '0');
  const m = cur.match(/^(\d{4}-\d{2}-\d{2})([a-z]*)$/);
  const n = m && m[2] ? toCount(m[2]) : 0;
  return today + toLetters(Math.max(n + 1, COUNT_START));
}

const next = process.argv[2] || nextBuild();
if (next === cur) { console.log('BUILD already ' + cur + ' — nothing to do.'); process.exit(0); }

/* Two forms to replace: the declaration, and every ?v=<something> stamp. The
   stamp pattern is deliberately blind to the old value — a file left behind at
   an older build is exactly the failure this tool exists to end. */
let out   = html.replace(/var BUILD(\s*)=(\s*)'[^']+'/, "var BUILD$1=$2'" + next + "'");
let count = 0;
out = out.replace(/(\?v=)[^"'&\s]+/g, (m, p) => { count++; return p + next; });

fs.writeFileSync(FILE, out);
console.log('BUILD ' + cur + ' → ' + next + '  (' + count + ' asset stamps rewritten)');
