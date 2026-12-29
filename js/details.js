/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        details.js
 *      #######################.........       The Details panel: contact
 *     #########################.........      times and eclipse facts.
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
/* ── Render inline data panel ────────────────────────────────────────── */

/* Time-display mode for the contact-times table: 'local' (default) or 'ut'.
   Persisted in localStorage so the user's choice survives reload. */
var _timeMode = (function () {
  try { return localStorage.getItem('sc.timeMode') || 'local'; }
  catch (e) { return 'local'; }
})();
function setTimeMode(m) {
  _timeMode = (m === 'ut') ? 'ut' : 'local';
  try { localStorage.setItem('sc.timeMode', _timeMode); } catch (e) {}
  keepScroll(renderData);
  /* The shadow scrubber shows the same clock, so it flips with us. */
  if (typeof shadowOnTimeModeChange === 'function') shadowOnTimeModeChange();
}

/* Run a re-render of the panel without moving the page (user, 2026-12-27: the
   UT/local switch made it jump). renderData() empties and rebuilds the panel; a
   browser that lays the page out part-way finds it too short and pulls the scroll
   up. So the panel keeps its height meanwhile, and every scroller round it is put
   back, now and once more after the next layout. */
function keepScroll(render) {
  var inner = document.getElementById('data-inner'), kept = [];
  for (var e = inner; e; e = e.parentElement) if (e.scrollTop) kept.push([e, e.scrollTop]);
  function back() {
    kept.forEach(function (k) { if (k[0].scrollTop !== k[1]) k[0].scrollTop = k[1]; });
  }
  if (inner) inner.style.minHeight = inner.offsetHeight + 'px';
  try { render(); } finally { if (inner) inner.style.minHeight = ''; }
  back();
  requestAnimationFrame(back);
}

function buildContactRows(rec, res, lbl, tz) {
  var type = res.type ? res.type[0].toUpperCase() : 'P';
  var rows = [];
  /* All event times are decimal-hour UT. fmtTime turns them into HH:MM:SS in
     whichever mode is active, with a (±Nd) suffix for events that fall on a
     different calendar day than tMax. */
  var anchor = res.tMax;
  /* Seconds-long totality/annularity: show tenths on the contacts that bound it,
     or C2 and C3 print the same second (or, rounded apart, a whole second). */
  var _dec = (res.durCentral && res.durCentral < 10) ? 1 : 0;
  function fmtTime(ut, dec) {
    return _timeMode === 'ut'
      ? fmtUTAnchored(ut, anchor, dec)
      : fmtLocalAnchored(ut, tz, anchor, dec);
  }

  function pushContact(phase, c, cls) {
    if (!c || c.ut === null || c.ut === undefined) return;
    var s = c.sun || {};
    rows.push({ ut: c.ut, html:
        '<tr' + (cls ? ' class="' + cls + ' ct-row"' : ' class="ct-row"')
      + ' onclick="scOnContactRow(' + c.ut + ')">'
      + '<td>' + contactIcon(phase, type, c.v) + ' ' + phase + '</td>'
      + '<td>' + fmtTime(c.ut, (phase === 'C2' || phase === 'C3') ? _dec : 0) + '</td>'
      + '<td>' + fmtAng(s.alt)       + '</td>'
      + '<td>' + fmtAng(s.az)        + '</td>'
      + '</tr>' });
  }

  pushContact('C1', res.C1, '');
  pushContact('C2', res.C2, 'row-umbral');
  rows.push({ ut: res.tMax, html:
      '<tr class="row-max ct-row" onclick="scOnContactRow(' + res.tMax + ')"><td>' + (type === 'P' ? contactIcon('MAX', type, res.vMax, res.mag) : contactIcon('MAX', type, null)) + ' MAX</td>'
    + '<td>' + fmtTime(res.tMax, _dec) + '</td>'
    + '<td>' + fmtAng(res.sun.alt)   + '</td>'
    + '<td>' + fmtAng(res.sun.az)    + '</td></tr>' });
  pushContact('C3', res.C3, 'row-umbral');
  pushContact('C4', res.C4, '');

  if (rec) {
    var c = parseCoords();
    if (c) {
      var dT_s = rec.dt;
      var lonW = -c.lon;
      var alt  = _lookedUpAlt || 0;
      var _t0 = (typeof refT0 === 'function') ? refT0(rec) : rec.t0;
      var tMaxRel = res.tMax - _t0 + dT_s / 3600;
      var ss   = computeSunriseSunset(rec, c.lat, c.lon, alt, tMaxRel);
      function toUT(t) { return t !== null ? _t0 + t - dT_s / 3600 : null; }
      function pushHorizon(label, t, ut, rising) {
        if (ut === null) return;
        var az = sunAltAz(fundamentalArgs(rec, t, c.lat, lonW, alt, dT_s), c.lat).az;
        rows.push({ ut: ut, html:
            '<tr class="ct-row" onclick="scOnContactRow(' + ut + ')"><td>' + horizonIcon(rising) + ' ' + label + '</td>'
          + '<td>' + fmtTime(ut)       + '</td>'
          + '<td>0\u00b0</td>'
          + '<td>' + fmtAng(az)        + '</td></tr>' });
      }
      pushHorizon('Rise', ss.rise, toUT(ss.rise), true);
      pushHorizon('Set',  ss.set,  toUT(ss.set),  false);
    }
  }

  rows.sort(function (a, b) { return a.ut - b.ut; });
  return rows.map(function (r) { return r.html; }).join('');
}

function renderData(rec, _tz, _lat, _lon) {
  if (!selectedEntry) return;   /* nothing to render yet (init-time only) */
  /* Per-eclipse browser title — helps tabs, history, and shared-link previews. */
  try {
    var _e = selectedEntry;
    var _iso = _e.year + '-' + String(_e.month).padStart(2, '0') + '-' + String(_e.day).padStart(2, '0');
    var _tc = { T: 'TSE', A: 'ASE', H: 'HSE', P: 'PSE' }[(_e.eclipse_type || 'P')[0]] || 'SE';
    document.title = _tc + ' ' + _iso + ' \u2014 followtheshadow';
  } catch (e) {}
  /* Fall back to the cached Besselian record for this eclipse — callers
     that re-render without recomputing (pill toggles, URL restore) don't
     need to know about rec, but the contact-times table needs it. */
  if (!rec && typeof _currentRec !== 'undefined') rec = _currentRec;
  /* The record must be THIS eclipse's: _currentRec is only refreshed when a
     location is set, so without one it can still hold the previous eclipse.
     Without it, load it and render again — ΔT and greatest eclipse in UT need it. */
  if (rec && !sameDate(rec, selectedEntry)) rec = null;
  if (!rec) loadRecFor(selectedEntry);
  var panel = document.getElementById('data-panel');
  var inner = document.getElementById('data-inner');
  var tz    = getTzOffset();
  var tzStr = fmtTzOffset(tz);


  /* ΔT from the eclipse's own Besselian record — the value every computation
     uses. Null for the moment the record is loading: '--', never an estimate
     (a formula used to stand in, 73.9 s for 2024-04-08 against the true 69.2). */
  var dtVal = rec && rec.dt != null ? rec.dt : null;

  /* ── Local Circumstances ───────────────────────────────────────── */
  var coords = parseCoords();
  var f      = parseSearch(document.getElementById('search').value);
  var alt    = _lookedUpAlt || 0;
  var locLine = coords
    ? (coords.lat >= 0 ? coords.lat.toFixed(4)+'\u00b0N' : Math.abs(coords.lat).toFixed(4)+'\u00b0S')
      + '\u2002' + (coords.lon >= 0 ? coords.lon.toFixed(4)+'\u00b0E' : Math.abs(coords.lon).toFixed(4)+'\u00b0W')
      + (alt > 0 ? '\u2002\u00b7\u2002' + alt + '\u2009m' : '')
      + '\u2002\u00b7\u2002' + tzStr
    : '';

  var typeChar = (selectedEntry.eclipse_type||'P')[0].toUpperCase();
  var titleIcon = eclipseIcon({ type: typeChar, magnitude: selectedEntry.magnitude, size: 32 });

  /* The standard share mark (box with an arrow leaving the top) has no Unicode
     codepoint — the old &#x2197; was a plain north-east arrow standing in for
     it. Inline SVG, same approach as the hamburger and person tab icons.
     `currentColor` so it inherits .icon-btn's colour and its hover state. */
  var shareIcon =
    '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"'
  + ' stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M10 2.7V12.3"/>'
  + '<path d="M6.7 6L10 2.7L13.3 6"/>'
  + '<path d="M6.6 8.5H5a1.4 1.4 0 0 0-1.4 1.4v6.1A1.4 1.4 0 0 0 5 17.4h10a1.4 1.4 0'
  +   ' 0 0 1.4-1.4V9.9A1.4 1.4 0 0 0 15 8.5h-1.6"/>'
  + '</svg>';

  /* Graticuled globe: what the file IS, rather than what the button does.
     A download tray would have been the safe pairing with the share icon next
     to it, but every other glyph in this panel names its content, and at 20px a
     meridian-and-parallel globe reads instantly as "Google Earth".
     Four strokes is the ceiling here — the limb, one meridian ellipse, the
     equator, and two parallels. More lines turn to grey mush at this size, so
     the parallels sit at ±3.2 where the limb is still wide enough to hold them
     apart. */
  var kmzIcon =
    '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"'
  + ' stroke-width="1.3" stroke-linecap="round">'
  + '<circle cx="10" cy="10" r="7.3"/>'
  + '<ellipse cx="10" cy="10" rx="3.3" ry="7.3"/>'
  + '<path d="M2.7 10H17.3"/>'
  + '<path d="M4.1 6.2h11.8"/>'
  + '<path d="M4.1 13.8h11.8"/>'
  + '</svg>';

  html = '<div class="detail-title">'
       + '<span class="detail-title-icon">' + titleIcon + '</span>'
       + '<span class="detail-title-date">' + fmtDate(selectedEntry) + '</span>'
       + '<span class="detail-actions">'
       +   '<button class="icon-btn" onclick="downloadKmz()"'
       +     ' title="Download KMZ for Google Earth" aria-label="Download KMZ for Google Earth">'
       +     kmzIcon + '</button>'
       +   '<button class="icon-btn" onclick="shareEclipse()"'
       +     ' title="Share this eclipse" aria-label="Share this eclipse">'
       +     shareIcon + '</button>'
       +   (typeof scLogSaveButtonHtml === 'function' ? scLogSaveButtonHtml() : '')
       + '</span>'
       + '</div>'
       + (typeof historicLine === 'function' ? historicLine(selectedEntry) : '')

       + '<div class="detail-section-h">Local Circumstances</div>'
       + (locLine ? '<div class="detail-subloc">@ ' + locLine + '</div>' : '');

  if (!coords) {
    html += '<div class="no-location">Enter coordinates in the search field, or tap the map to choose a location.</div>';
  } else if (!localResult) {
    /* Only surface "Computing…" when the data chunk is genuinely still loading.
       When it's already cached the result lands within the same frame, so the
       text would just flash — skip it then. */
    var _chunkLoading = !(selectedEntry && selectedEntry._chunk
                          && typeof chunkCache !== 'undefined' && chunkCache[selectedEntry._chunk]);
    if (_chunkLoading) {
      html += '<div class="no-location">Computing\u2026</div>';
    }
  } else if (!localResult.visible) {
    html += '<div class="no-eclipse">\uD83C\uDF11 Not visible from here \u2014 the Sun is below the horizon during this eclipse.</div>';
  } else {
    var res = localResult;
    var durType = (res.type === 'hybrid' && res.localPhase) ? res.localPhase : res.type;
    var lbl = typeName(durType[0].toUpperCase());

    /* Order: Summary → Contact Times → Sky Tracker → Global.
       The summary leads because it answers the one question you open the panel
       with — how long, how deep — in five rows. The contact times are what you
       act on once you've decided the eclipse is worth acting on, and the track
       supports them. Global circumstances are reference, so they stay last.

       No heading on the summary: it sits directly beneath "Local Circumstances"
       and the location line, which already name it. It only needed one back
       when it had been pushed down past the contacts and the track, out of
       reach of that heading. If it ever moves again, give it one back. */
    var localSummary =
      '<div class="circs-grid">'
    +   (res.durCentral ? row('Duration (' + lbl.toLowerCase() + ')', fmtDur(res.durCentral)) : '')
    +   (res.durPartial ? row('Partial duration', fmtDur(res.durPartial)) : '')
    +   row('Magnitude',           res.mag.toFixed(4))
    +   row('Obscuration',         res.osc.toFixed(1) + '%')
    +   row('Sun alt / az at max', fmtAng(res.sun.alt) + ' / ' + fmtAng(res.sun.az))
    /* CLEAR SKY, not cloud cover — the inverse of what the climatology stores.
       Every other number in this block is one you want to be HIGH (duration,
       magnitude, obscuration, altitude); a cloud figure would be the only one
       you want low, and mixing the two directions in a column of percentages
       is how a 90% gets read as good news when it means the opposite.
       Filled asynchronously, and last in the block because it is the one row
       that says nothing about the eclipse itself. */
    +   row('Clear sky',
                '<span id="cloud-odds" class="circ-tip" tabindex="0">\u2026</span>')
    /* FAVORABILITY last, because it summarises the rows above rather than adding
       another measurement. Filled asynchronously like Clear sky and by the same
       route: it works with the overlay switched OFF, so the number is there for
       someone who has never pressed that button. The hover gives the three
       inputs, because a bare percentage with no provenance invites more trust
       than it has earned.

       Gated on durCentral, exactly as the Duration row above is. The score only
       means something inside the central path, and outside it the row is not a
       dash worth reading — it is a row worth not drawing. Using the SAME test as
       Duration matters: two different ideas of "is this point central" would let
       the panel show a duration with no score, or the reverse. */
    +   (res.durCentral
          ? row('Favorability',
                '<span id="favor-score" class="circ-tip" tabindex="0">\u2026</span>')
          : '')
    + '</div>';

    html +=
      localSummary
    + '<div class="detail-sub-h">Contact Times</div>'
    + '<table class="contacts-table"><thead><tr>'
    + '<th>Event</th>'
    + '<th class="time-mode-toggle" onclick="setTimeMode(\''
    +   (_timeMode === 'ut' ? 'local' : 'ut') + '\')" '
    +   'title="Switch between local time and UT">'
    +   (_timeMode === 'ut' ? 'UT' : 'Local')
    + '</th>'
    + '<th>Alt</th><th>Az</th>'
    + '</tr></thead><tbody>'
    + buildContactRows(rec, res, lbl, tz)
    + '</tbody></table>'
    + '<div class="contacts-note">'
    +   '<span class="tm-switch" onclick="setTimeMode(\''
    +   (_timeMode === 'ut' ? 'local' : 'ut') + '\')">'
    +   (_timeMode === 'ut' ? 'Switch to local time' : 'Switch to UT')
    +   '</span>'
    +   (_timeMode === 'ut'
          ? ''
          : (tz === 0 ? ' \u00b7 local = UT here' : ' \u00b7 local time (' + tzStr + ')'))
    + '</div>'

    + '<div class="detail-sub-h">Sky Tracker</div>'
    + '<div id="suntrack"></div>';
  }

  /* ── Global Circumstances (reference data — least actionable, so last) ── */
  html += '<div class="detail-section-h">Global Circumstances</div>'
       + '<div class="circs-grid">'
       +   row(GE_MARK + 'Greatest eclipse (UT)', fmtUTAnchored(geUT(selectedEntry, dtVal), 12))
       +   row('GE location',           coordStr(selectedEntry.ge[1], selectedEntry.ge[2]))
       +   row('Sun alt / az at GE',    fmtAng(selectedEntry.sun_alt) + ' / ' + fmtAng(selectedEntry.sun_azm))
       +   row('Magnitude',             selectedEntry.magnitude != null ? selectedEntry.magnitude.toFixed(4) : '--')
       +   (selectedEntry.path_width      ? row('Path width',   selectedEntry.path_width.toFixed(0) + '\u2009km') : '')
       +   durationRows(selectedEntry)
       +   row('Saros', selectedEntry.saros
                       + (selectedEntry.nSeq && selectedEntry.nSer
                          ? ': ' + selectedEntry.nSeq + '/' + selectedEntry.nSer : ''))
       +   row('\u0394T', dtVal != null ? dtVal.toFixed(1) + '\u2009s' : '--')
       + '</div>';

  inner.innerHTML = html;

  if (coords && localResult && localResult.visible && rec) {
    /* buildSunTrack lives in starmap-ui.js. If that file did not load, say so
       in the panel instead of throwing — an exception here takes out the whole
       Local Circumstances section, which is far more than the diagram. */
    if (typeof buildSunTrack === 'function') {
      buildSunTrack(rec, coords.lat, coords.lon, alt, localResult, tz);
    } else {
      var _st = document.getElementById('suntrack');
      if (_st) _st.innerHTML = '<div class="note">Sky Tracker unavailable '
                             + '(js/starmap-ui.js did not load).</div>';
    }
    fillCloudOdds(coords.lat, coords.lon);
    if (res.durCentral) fillFavorability(coords.lat, coords.lon);
  }
}


/* Fill the "Typical cloud" row once the climatology slices are in.
 *
 * ASYNC because the cloud data is only loaded when something asks for it, and
 * the details panel must render immediately rather than wait on four image
 * decodes. The row shows "…" until this lands, then the figure or an em dash.
 *
 * The number is HISTORICAL AVERAGE CLOUD COVER, not a forecast: this spot, this
 * time of day, this time of year, averaged over the satellite record. For an
 * eclipse in 2085 that is the only kind of answer there is, and for one next
 * month it is still not a forecast — so the label says "typical" and the note
 * says what it is. Overstating this would be the worst thing the row could do:
 * someone books a trip on it.
 *
 * Guarded against a stale fill: the panel can re-render while the slices are
 * loading (tap a different eclipse, move the pin), so the element is looked up
 * AFTER the await and the coordinates are re-checked. Without that, an old
 * request lands on the new panel and quietly shows the wrong place's weather.
 */
function fillCloudOdds(lat, lon) {
  var el = document.getElementById('cloud-odds');
  if (!el) return;
  if (typeof Cloud === 'undefined' || !Cloud.ensureAt) { el.textContent = '\u2013'; return; }

  var want = lat.toFixed(4) + ',' + lon.toFixed(4);
  el.setAttribute('data-for', want);

  Cloud.ensureAt(lon, lat).then(function (v) {
    var now = document.getElementById('cloud-odds');
    if (!now || now.getAttribute('data-for') !== want) return;   /* superseded */
    if (v == null || !isFinite(v)) {
      now.textContent = '\u2013';
      now.removeAttribute('data-tip');   /* no value, no explanation */
      return;
    }
    /* The climatology stores CLOUD fraction; the row shows its inverse. */
    now.textContent = Math.round((1 - v) * 100) + '%';
    /* data-tip, matching the Favorability row below. `title` is delayed about a
       second, unmarked, and invisible on touch, so the caveat that this is a
       long-run average and NOT a forecast was the least likely part of the panel
       to be read — which is exactly backwards. */
    now.setAttribute('data-tip',
                'Historically clear sky here at this time of day and year, from '
              + 'the satellite record \u2014 a long-run average, NOT a forecast.');
  }).catch(function () {
    var now = document.getElementById('cloud-odds');
    if (now && now.getAttribute('data-for') === want) {
      now.textContent = '\u2013';
      now.removeAttribute('data-tip');
    }
  });
}


/* Favorability row. Same shape and the same stale-fill guard as fillCloudOdds:
 * the panel can re-render while the data loads (another eclipse, a moved pin),
 * so the element is looked up AFTER the await and the coordinates re-checked.
 * Without that an old request lands on the new panel and shows the wrong place's
 * score — and this one is a single unitless number, so a wrong value is
 * completely undetectable by eye.
 *
 * Shows a dash outside the central path, which is honest: the score only means
 * something where totality or annularity is actually visible.
 */
function fillFavorability(lat, lon) {
  var el = document.getElementById('favor-score');
  if (!el) return;
  if (typeof Favorability === 'undefined' || !Favorability.ensureAt) {
    el.textContent = '\u2013'; return;
  }

  var want = lat.toFixed(4) + ',' + lon.toFixed(4);
  el.setAttribute('data-for', want);

  Favorability.ensureAt(lon, lat).then(function (d) {
    var now = document.getElementById('favor-score');
    if (!now || now.getAttribute('data-for') !== want) return;   /* superseded */
    if (!d || d.score == null || !isFinite(d.score)) {
      /* The row is only drawn when res.durCentral exists, so reaching here means
         the panel and the score layer disagree about whether this point is
         central — they agree on 99.8% of the globe, the rest being limb cells
         where one finds a sliver of totality and the other does not. A dash is
         the honest answer in that sliver. */
      now.textContent = '\u2013';
      now.setAttribute('data-tip', 'Right on the edge of the path \u2014 too marginal to score.');
      return;
    }
    now.textContent = Math.round(d.score * 100) + '%';

    /* The inputs, so the number can be argued with. Duration and altitude are
       this point's own; pathMax is what the duration term is measured against;
       cloud is shown as CLEAR sky to match the row above rather than flipping
       direction halfway down a column of percentages. */
    var bits = [];
    if (d.duration != null && isFinite(d.duration)) {
      bits.push('Totality ' + Math.round(d.duration) + 's, best on this path '
                + Math.round(d.pathMax) + 's');
    }
    if (d.altitude != null && isFinite(d.altitude)) {
      bits.push('Sun ' + d.altitude.toFixed(1) + '\u00b0 above the horizon');
    }
    if (d.cloud != null && isFinite(d.cloud)) {
      bits.push('Clear sky ' + Math.round((1 - d.cloud) * 100) + '%');
    }
    /* data-tip, not title. The browser delays `title` about a second, gives no
       hint that anything is there, and never shows it at all on touch — so the
       explanation may as well not exist. The CSS bubble is instant, underlined
       so it is visibly there, and focusable so a tap opens it. */
    now.setAttribute('data-tip',
                'How good this spot is for THIS eclipse, compared with the rest '
              + 'of its path \u2014 not an absolute score.'
              + (bits.length ? '\n\n' + bits.join('\n') : '')
              + '\n\nNo terrain: a ridge blocking the sun is not counted here.');
  }).catch(function () {
    var now = document.getElementById('favor-score');
    if (now && now.getAttribute('data-for') === want) {
      now.textContent = '\u2013';
      now.removeAttribute('data-tip');
    }
  });
}


/* Two durations, two different points, both the app's own (index.json).
   `ge` = [secs, lat, lon] is GREATEST ECLIPSE: the point the map's GE diamond
   marks and the duration this app computes there (ge_results.js). NOT
   Espenak's duration_secs / lat_dd_ge: those are at his ΔT, a median 22 km
   off our central line, and for 2027-08-02 read 6m23s against a local 6m22s
   at the same spot (§9.11). `gd` is the
   Greatest DURATION: where and when the central phase is longest ANYWHERE on
   Earth (user 2026-10-20; NASA uses the best point ON the central line, which is
   shorter by median 0.004 s, 99% <= 0.21 s, worst 3.7 s) — usually within a second of GE, but annular paths can
   be longest at a sunrise/sunset end, thousands of km away (2002-06-10: 22.8 s at
   GE, 72.6 s at GD). gd = [secs, lat, lon, UT hours from 0h of the catalogue date,
   sun altitude], written by data build tools/apply_gd.py. Both times on this
   panel are anchored to 0h UT of the catalogue date, so a day marker means the
   UT date differs from the date shown (common in antiquity, where ΔT is hours).
   94 eclipses have NO central line (the axis misses the Earth): the catalogue
   serialises their duration as 00m00s, though they have totality, sometimes for
   minutes. Their `gd` is the longest anywhere (noncentral_durations.py).
   GD appears only where gdShown() (format.js) says it adds something. */
function durationRows(e) {
  var g = gdShown(e) ? e.gd : null, rows = '';
  var noLine = g && !(e.ge[0] > 0);
  if (noLine) rows += row('Central line', '\u2013:\u2013\u2013');
  /* The exact figure, not the catalogue's text field: that is whole seconds,
     so a 0.4 s hybrid (-1747-11-10) read "00m00s". */
  else if (e.ge[0] > 0) rows += row(g ? 'Duration at GE' : 'Max duration', fmtDur(e.ge[0]));
  /* A partial has no central phase; the catalogue writes that as "00m00s". No row
     (user, 2026-12-23): Magnitude says how deep it goes. */
  else if (e.central_duration && e.central_duration !== '00m00s')
    rows += row('Max duration', e.central_duration);
  if (g) {
    rows += row(GD_MARK + 'Greatest duration', fmtDur(g[0]))
         +  row('GD time (UT)', fmtUTAnchored(g[3], 12))
         +  row('GD location', coordStr(g[1], g[2]));
  }
  return rows;
}


/* Greatest eclipse in UT, hours from 0h of the catalogue date. `td_ge` is
   Espenak's time in Dynamical Time (TD); UT = TD − ΔT. Null until ΔT is known. */
function geUT(e, dtVal) {
  var p = (e.td_ge || '').split(':');
  if (p.length !== 3 || dtVal == null) return null;
  return +p[0] + p[1] / 60 + p[2] / 3600 - dtVal / 3600;
}

function sameDate(rec, e) {
  return rec.year === e.year && rec.month === e.month && rec.day === e.day;
}

/* Load the selected eclipse's Besselian record (chunks are precached, so this
   works offline), keep it as _currentRec, and render again if the selection has
   not moved on. One request per eclipse, however many renders ask. */
var _recLoading = null;
function loadRecFor(e) {
  if (!e || _recLoading === e || typeof loadChunk !== 'function') return;
  _recLoading = e;
  loadChunk(e._chunk).then(function (chunk) {
    for (var i = 0; i < chunk.length; i++) {
      if (sameDate(chunk[i], e)) {
        if (selectedEntry === e) { _currentRec = chunk[i]; renderData(); }
        break;
      }
    }
  }).catch(function (err) {
    console.error('details: record for', e.year, e.month, e.day, err);
  }).then(function () { if (_recLoading === e) _recLoading = null; });
}

/* The map's two markers in miniature, before the label each one belongs to,
   so the table and the globe read as one key (user, 2026-09-30). */
var GE_MARK = '<span class="gc-mark gc-mark-ge" aria-hidden="true"></span>';
var GD_MARK = '<span class="gc-mark gc-mark-gd" aria-hidden="true"></span>';

function row(label, value) {
  return '<div class="circ-row"><span class="l">' + label + '</span><span class="v">' + value + '</span></div>';
}


/* Contact-time row / MAX row click: jump the SUNTRACK slider AND (if terrain
   shadows are on) the shadow time to that instant. Module-level so it exists
   even when the sun-track panel didn't render. */
window.scOnContactRow = function (ut) {
  if (typeof window.sunTrackJump === 'function') window.sunTrackJump(ut);
  if (typeof shadowTimeFromSunTrack === 'function') shadowTimeFromSunTrack(ut);
};

function contactIcon(phase, type, v, mag) {
  /* Thin wrapper over eclipseIcon for the contact-times table. v is the
     position angle from local zenith, clockwise (Jubier's V convention). */
  return eclipseIcon({ type: type, phase: phase, angle: v, magnitude: mag, size: 26 });
}

function coordStr(lat, lon) {
  if (lat == null || lon == null) return '--';
  var ls = lat >= 0 ? lat.toFixed(2)+'\u00b0N' : Math.abs(lat).toFixed(2)+'\u00b0S';
  var ms = lon >= 0 ? lon.toFixed(2)+'\u00b0E' : Math.abs(lon).toFixed(2)+'\u00b0W';
  return ls + ' ' + ms;
}


/* ── Elevation + timezone auto-fill ──────────────────────────────────── */

var _lastLookupCoords = null;

function lookupElevationAndTz(lat, lon) {
  var key = lat.toFixed(3) + ',' + lon.toFixed(3);
  if (key === _lastLookupCoords) return;
  _lastLookupCoords = key;
  _lookedUpAlt = null;   // clear stale altitude from previous location

  /* Timezone — tz_lookup.js (offline, polygon-based, single bundled file) */
  if (typeof tzlookup === 'function') {
    var tzName = tzlookup(lat, lon);
    if (tzName) {
      window._deviceTz = tzName;
      if (localResult) renderData();
    }
  }

  /* Elevation — Open-Meteo, with Open-Elevation as the fallback (online only).
     Skip entirely when offline: the request would just fail and surface a
     network error on map click. The tz lookup above is fully local and has
     already run. Open-Elevation was primary until 2026-09-20: it reissues its
     certificate every few hours and is briefly invalid each time, so every
     other map click logged ERR_CERT_DATE_INVALID even though the fallback
     answered. */
  if (isOffline()) return;
  function openElevation() {
    return fetch('https://api.open-elevation.com/api/v1/lookup?locations=' + lat + ',' + lon)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return d && d.results && d.results[0] ? d.results[0].elevation : null; })
      .catch(function () { return null; });
  }
  fetch('https://api.open-meteo.com/v1/elevation?latitude=' + lat + '&longitude=' + lon)
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { return d && d.elevation && d.elevation.length ? d.elevation[0] : null; },
          function () { return null; })
    .then(function (e) { return e != null ? e : openElevation(); })
    .then(function (e) {
      if (e == null || key !== _lastLookupCoords) return;   /* nothing, or the user moved on */
      var elev = Math.round(e);
      if (elev <= 0) return;
      _lookedUpAlt = elev;
      updateCoordsStatus();
      computeLocal();
    })
    .catch(function () {});
}

