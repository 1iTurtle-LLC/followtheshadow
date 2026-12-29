/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        historic.js
 *      #######################.........       Historic eclipses: the link
 *     #########################.........      icon and map badge.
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
/* ── Historic eclipses ─────────────────────────────────────────────────────
   A few dozen eclipses of the ~11,900 carry a link to their story: an icon on
   their row in the search list and, on desktop, a small badge in the map's
   lower-left corner. The story itself is left to the historians — every link
   opens in a NEW TAB, so the app stays exactly where it is.
   On a phone or tablet (user, 2026-12-29) the map has no room for the badge, so
   the date label itself becomes the link, with the mark in front of the date, and
   the words are a line under the title in Details.

   The list lives in data/historic.json, hand-edited (one line per eclipse,
   keyed by catalogue number). Loaded once, after the catalogue; nothing waits
   for it — until it arrives, rows simply have no icon.

   Hooks: historicIcon(e) is called by renderList() for each row;
   updateHistBadge() by updateHeaderSelection() on every selection.       */

var _historic = null;          /* { catNo: {label, url} } once loaded */

/* A classical pediment and columns: "antiquity / history" at a glance, drawn in
   the same stroke style as the app's other icons. */
var HIST_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"'
             + ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
             + '<path d="M3 9l9-5 9 5z"/><path d="M6 9v8M10 9v8M14 9v8M18 9v8"/>'
             + '<path d="M4 17h16M3 20h18"/></svg>';

function _histEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
                  .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function historicFor(e) {
  return (_historic && e) ? (_historic[Math.round(e.cat_no)] || null) : null;
}

/* Row icon: a real link. Its click must not also select the row. */
function historicIcon(e) {
  var h = historicFor(e);
  if (!h) return '';
  return '<a class="hist-link" href="' + _histEsc(h.url) + '" target="_blank" rel="noopener"'
       + ' title="' + _histEsc(h.label) + '" aria-label="' + _histEsc(h.label) + ' (opens a new tab)"'
       + ' onclick="event.stopPropagation()">' + HIST_SVG + '</a>';
}

/* The date label on the map, as a link to the story: null for any other eclipse. */
function historicPill(e, text) {
  var h = historicFor(e);
  if (!h) return null;
  return '<a class="map-status-story" href="' + _histEsc(h.url) + '" target="_blank" rel="noopener"'
       + ' aria-label="' + _histEsc(text + '. ' + h.label) + ' (opens a new tab)">' + HIST_SVG
       + '<span>' + _histEsc(text) + '</span></a>';
}

/* The line under the title in Details. */
function historicLine(e) {
  var h = historicFor(e);
  if (!h) return '';
  return '<a class="hist-line" href="' + _histEsc(h.url) + '" target="_blank" rel="noopener">' + HIST_SVG
       + '<span>' + _histEsc(h.label) + '</span><span aria-hidden="true">\u2197</span></a>';
}

/* Desktop badge in the map's lower-left corner (CSS hides it on phones). */
function updateHistBadge() {
  var el = document.getElementById('hist-badge');
  if (!el) return;
  var h = historicFor(typeof selectedEntry !== 'undefined' ? selectedEntry : null);
  if (!h) { el.hidden = true; el.removeAttribute('href'); return; }
  el.href = h.url;
  el.title = h.label + ' (opens a new tab)';
  el.innerHTML = HIST_SVG + '<span>' + _histEsc(h.label) + '</span><span aria-hidden="true">\u2197</span>';
  el.hidden = false;
}

fetch(DATA_BASE + '/historic.json?v=' + BUILD)
  .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
  .then(function (d) {
    var map = {};
    (d && d.eclipses || []).forEach(function (x) {
      if (x && x.cat != null && x.url) map[Math.round(x.cat)] = { label: x.label || 'History', url: x.url };
    });
    _historic = map;
    if (typeof renderList === 'function' && typeof eclipseIndex !== 'undefined' && eclipseIndex.length) renderList();
    updateHistBadge();
    if (typeof selectedEntry !== 'undefined' && historicFor(selectedEntry)) {
      if (typeof _renderMapStatus === 'function') _renderMapStatus();
      if (typeof renderData === 'function') renderData();
    }
  })
  .catch(function (err) { console.warn('historic.json:', err); });
