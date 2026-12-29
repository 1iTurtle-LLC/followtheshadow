/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        pathgen-worker.js
 *      #######################.........       Runs the path computation off
 *     #########################.........      the main thread.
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
 *  EYE SAFETY: Never look at the Sun with the naked eye, or through
 *  binoculars, a camera, or a telescope, without a certified solar
 *  filter. Use ISO 12312-2 eclipse glasses, except during totality
 *  itself.
 *  NO WARRANTY: provided "as is", just for fun, without warranty of any
 *  kind; accuracy of times, paths and weather is not guaranteed. Use at
 *  your own risk.
 * ======================================================================= */
/* pathgen-worker.js — Follow the Shadow — https://followtheshadow.com
   Computes eclipse paths off the main thread, so the page never freezes.
   Message in:  { id, rec, what }   rec: one Besselian record; what: 'mag' for the
                                    equal-magnitude curves, otherwise the path
   Message out: { id, path }  or  { id, error } */
var v = (self.location.search.match(/[?&]v=([^&]+)/) || [])[1];
importScripts('pathgen.js' + (v ? '?v=' + v : ''));
console.warn = function () {};            /* validation notes are for the build tools, not the field */
self.onmessage = function (e) {
  var m = e.data;
  try {
    self.postMessage({ id: m.id, path: m.what === 'mag' ? PathGen.eclipse_magnitude_curves(m.rec)
                                                         : PathGen.eclipse_path(m.rec) });
  }
  catch (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); }
};
