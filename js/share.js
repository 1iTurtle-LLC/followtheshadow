/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        share.js
 *      #######################.........       Sharing an eclipse as a link or
 *     #########################.........      text.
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
/* ── Share ───────────────────────────────────────────────────────────── */

function buildShareUrl() {
  var parts = [];   /* the eclipse goes in ?e= (below), not the hash */
  var coords = parseCoords();
  if (coords)
    parts.push('q=' + encodeURIComponent('(' + coords.lat.toFixed(5) + ',' + coords.lon.toFixed(5) + ')'));
  var tz = getTz();
  if (tz !== 'auto') parts.push('tz=' + encodeURIComponent(tz));
  var base = window.location.origin + window.location.pathname;
  /* ?e=N carries the eclipse, and gives index.php its preview; see pushState. */
  if (selectedEntry && selectedEntry.cat_no != null)
    base += '?e=' + Math.round(selectedEntry.cat_no);
  return parts.length ? base + '#' + parts.join('&') : base;
}

/* Plain "Label: value" lines, no tabs: mail and message apps use proportional
   type, where tabbed columns do not line up (user, 2026-12-29). */
function buildShareText() {
  var e = selectedEntry;
  var typeLabel = typeName((e.eclipse_type || 'P')[0]);
  var coords = parseCoords();
  var lines = [];

  lines.push(fmtDate(e) + ' \u2014 ' + typeLabel + ' Solar Eclipse');
  lines.push('');
  lines.push('Greatest Eclipse:');
  if (e.ge[0] > 0) lines.push('Duration: ' + fmtDur(e.ge[0]));
  /* td_ge is Dynamical Time (TD); UT = TD − ΔT, from the record Details has
     loaded for this eclipse (details.js geUT). Without that record, label it
     TD rather than call it UT. */
  var rec = (typeof _currentRec !== 'undefined' && _currentRec && sameDate(_currentRec, e)) ? _currentRec : null;
  if (e.td_ge) lines.push('Time: ' + (rec
      ? (function (h) {
          var off = Math.floor(h / 24);
          return fmtUT(h) + ' UT' + (off < 0 ? ' (previous day)' : off > 0 ? ' (next day)' : '');
        })(geUT(e, rec.dt))
      : e.td_ge + ' TD'));
  lines.push('Location: ' + coordStr(e.ge[1], e.ge[2]));
  if (e.magnitude != null) lines.push('Magnitude: ' + e.magnitude.toFixed(4));
  if (gdShown(e)) {
    lines.push('');
    lines.push('Greatest Duration:');
    lines.push('Duration: ' + fmtDur(e.gd[0]));
    lines.push('Location: ' + coordStr(e.gd[1], e.gd[2]));
  }
  if (e.path_width)                  { lines.push(''); lines.push('Path width: ' + e.path_width.toFixed(0) + ' km'); }

  if (coords && localResult && localResult.visible) {
    var r = localResult;
    var mid = r.type[0].toUpperCase() === 'A' ? 'annular' : 'total';
    lines.push('');
    lines.push('At ' + coordStr(coords.lat, coords.lon) + ':');
    lines.push('Type: ' + typeName(r.type[0].toUpperCase()));
    lines.push('Magnitude: ' + r.mag.toFixed(4));
    lines.push('Obscuration: ' + r.osc.toFixed(1) + '%');
    if (r.C1 && r.C1.ut != null) lines.push('C1 partial: ' + fmtUT(r.C1.ut) + ' UT');
    if (r.C2 && r.C2.ut != null) lines.push('C2 ' + mid + ': ' + fmtUT(r.C2.ut) + ' UT');
    lines.push('Maximum: ' + fmtUT(r.tMax)  + ' UT');
    if (r.C3 && r.C3.ut != null) lines.push('C3 ' + mid + ': ' + fmtUT(r.C3.ut) + ' UT');
    if (r.C4 && r.C4.ut != null) lines.push('C4 partial: ' + fmtUT(r.C4.ut) + ' UT');
  }

  lines.push('');
  lines.push(buildShareUrl());
  return lines.join('\n');
}

function copyShareText() {
  var text = document.getElementById('share-text').value;
  navigator.clipboard.writeText(text).then(function () {
    var btn = document.getElementById('share-copy-btn');
    var orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(function () { btn.textContent = orig; }, 1500);
  }).catch(function () {});
}

function shareEclipse() {
  var text = buildShareText();

  if (navigator.share) {
    navigator.share({ text: text }).catch(function (err) {
      if (err.name !== 'AbortError') openFallbackModal(text);
    });
  } else {
    openFallbackModal(text);
  }
}

function openFallbackModal(text) {
  document.getElementById('share-text').value = text;
  document.getElementById('share-modal-backdrop').classList.add('open');
}

/* Close modal on backdrop click */
document.getElementById('share-modal-backdrop').addEventListener('click', function (e) {
  if (e.target === this) this.classList.remove('open');
});
