/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        search-list.js
 *      #######################.........       The list of matching eclipses.
 *     #########################.........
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
/* ── Eclipse list ────────────────────────────────────────────────────── */

var _listItems = [];   /* the current filtered+ordered list, for arrow nav */
var _lastListSig = null;   /* what the list last CONTAINED — see the scroll note */

function currentYear() { return new Date().getFullYear(); }

function renderList() {
  var list = document.getElementById('eclipse-list');

  /* Coords set but scan not yet complete — show neutral waiting state */
  if (currentFilter.coords && locationResults === null) {
    list.innerHTML = '<div class="list-status" style="color:var(--text-dim)">Finding eclipses at this location\u2026</div>';
    return;
  }

  var source = locationResults !== null ? locationResults : eclipseIndex;

  /* The "Search range" dropdown was removed on 2026-08-29v, and with it the
     whole range restriction and the "None in 1500–2500, widen it below" message
     that existed to explain it. It was a DISPLAY filter only — it skipped no
     chunks and no computation, saving 0.206 ms against 0.058 ms — while its
     default silently hid every eclipse outside 1500–2500. That was actively
     misleading: St. Louis has 12 total eclipses and the default showed none,
     because the last was 1442 and the next is 2505. A year in the search box
     does the same job and says so: "1500-2500". */
  var items  = applyFilter(source, currentFilter);
  _listItems = items;   /* keep in sync for arrow-key navigation */

  if (items.length === 0) {
    list.innerHTML = '<div class="list-status">No eclipses match</div>';
    return;
  }

  /* Anchor = the first eclipse from today onwards, in EVERY list, filtered or
     not. Previously only unfiltered lists were anchored, so "total" opened on
     eclipses from 1999 BC and you had to scroll for years to reach anything you
     could actually go and see. -1 means the whole list is in the past. */
  var now = new Date();
  var cy = now.getFullYear(), cm = now.getMonth() + 1, cd = now.getDate();
  var anchor = -1;
  for (var i = 0; i < items.length; i++) {
    var e = items[i];
    if (e.year > cy || (e.year === cy && e.month > cm) ||
        (e.year === cy && e.month === cm && e.day >= cd)) { anchor = i; break; }
  }

  /* Keep 250 rows of history above the anchor so the past is still reachable by
     scrolling up, and cap the window at 500 rows. */
  var start = anchor < 0 ? Math.max(0, items.length - 500)
                         : Math.max(0, anchor - 250);
  var shown = items.slice(start, start + 500);

  var html = shown.map(function (e, idx) {
    /* The icon is the ECLIPSE'S OWN TYPE, always: 1999-08-11 is a total eclipse
       even read from Paris, where it was a 99% partial. (It showed the local
       type from 2026-09-13 to fix a real contradiction — from St. Louis the
       list drew 115 hybrid icons while "hybrid" returned 0 — but the cure was
       worse: it renamed the eclipse. The contradiction is instead resolved by
       the row SHOWING what the location saw, below.) */
    var tc  = typeCode(e.eclipse_type || 'P');
    var ico = typeIcon(tc, e.magnitude);
    var sel = selectedEntry
           && selectedEntry.year===e.year
           && selectedEntry.month===e.month
           && selectedEntry.day===e.day;
    /* Third column: with a location set, what that location gets — its own
       totality/annularity if the central path crosses it, else the obscuration
       it sees. Without a location, the eclipse's own central duration. */
    var dur;
    if (e.local_osc != null) {
      var lt = typeCode(e.local_type || 'P');
      /* The location's OWN duration (local.js local_dur). It showed the
         eclipse's longest anywhere until 2026-11-22, contrary to this note. */
      dur = (lt === 'T' || lt === 'A' || lt === 'H') && e.local_dur > 0
          ? fmtDur(e.local_dur)
          : fmtObsc(e.local_osc);
    } else {
      dur = maxDurSecs(e) > 0 ? fmtDur(maxDurSecs(e)) : '--';
    }
    /* The row's action is a real <button> on the date, stretched over the whole
       row by css (.eclipse-pick::after), so it is reachable by keyboard and
       screen reader. The row itself cannot be the button: it may hold the
       historic LINK, and a link inside a button is invalid (user, 2026-12-23).
       tabindex -1: one row at a time is in the Tab order (see the keydown handler below). */
    var label = typeName(tc) + ', ' + fmtDate(e) + (dur === '--' ? '' : ', ' + dur);
    return '<div class="eclipse-item' + (sel ? ' selected' : '') + '"'
         + (start + idx === anchor ? ' data-anchor="1"' : '')
         + '>'
         + '<span style="display:flex;align-items:center;justify-content:center">' + ico + '</span>'
         + '<span><button type="button" class="eclipse-pick" tabindex="-1" aria-label="' + label + '"'
         + (sel ? ' aria-current="true"'
                : ' onclick="selectEclipse(' + e.year + ',' + e.month + ',' + e.day + ')"')
         + '>' + fmtDate(e) + '</button>'
         +   (typeof historicIcon === 'function' ? historicIcon(e) : '')   /* historic.js */
         + '</span>'
         + '<span style="text-align:right;padding-right:.25rem">' + dur + '</span>'
         + '</div>';
  }).join('');

  /* Rows cut off by the 500 window, each noted on ITS OWN side: the hidden rows
     are the older ones above the window as well as the later ones below it
     (a "before 1999" list shows its newest 500, so all its hidden rows are
     above). One combined count at the bottom pointed the wrong way. */
  var above = start, below = items.length - start - shown.length;
  var more = function (n, which) {
    return '<div class="list-status" style="color:var(--gold-dim)">' + n + ' ' + which
         + ' \u2014 narrow your search to see them</div>';
  };
  if (above > 0) html = more(above, 'earlier') + html;
  if (below > 0) html += more(below, 'later');

  var prevScroll = list.scrollTop;
  /* innerHTML destroys the focused row. Without putting the focus back, Enter on
     a row dropped a keyboard user out of the list. */
  var hadFocus = list.contains(document.activeElement);
  list.innerHTML = html;
  var pick = list.querySelector('.selected .eclipse-pick') ||
             list.querySelector('[data-anchor="1"] .eclipse-pick') ||
             list.querySelector('.eclipse-pick');
  if (pick) {
    pick.tabIndex = 0;
    if (hadFocus) pick.focus({ preventScroll: true });
  }

  /* Put the next eclipse from today at the top.

     ⚠ ONLY WHEN THE LIST ITSELF CHANGED. renderList() also runs on every
     selection — clicking a row re-renders to move the highlight — so scrolling
     unconditionally would yank the user back to today the moment they clicked
     an eclipse in 1850. The signature below deliberately ignores which row is
     selected and tracks only what the list CONTAINS. */
  var sig = items.length + '|' + start + '|' + anchor + '|'
          + (items[0] ? items[0].year + '.' + items[0].month + '.' + items[0].day : '')
          + '|' + (locationResults !== null);
  if (sig !== _lastListSig) {
    _lastListSig = sig;
    var a = list.querySelector('[data-anchor="1"]');
    /* Measure against the list's own box. offsetTop is relative to the nearest
       POSITIONED ancestor, which is not this container, so it overshot — the
       next eclipse was 2027 and the list opened on 2029. Rects are exact
       regardless of where the positioning context happens to be. */
    /* No row from today onward (anchor -1): the whole list is in the past.
       For an open-ended backward search ("1999-", "before 1999", which the
       parser makes min -1999) the year typed is the END of the list, so open
       there, not 3,000 years earlier; scroll up to go further back. The list
       still reads oldest → newest. A closed range ("1500-1600") opens at its
       start as before. */
    var backward = anchor < 0 && currentFilter.years && !currentFilter.today &&
                   !currentFilter.years.exactPair && currentFilter.years.min === -1999;
    if (a)             list.scrollTop += a.getBoundingClientRect().top - list.getBoundingClientRect().top;
    else if (backward) list.scrollTop = list.scrollHeight;
    else               list.scrollTop = 0;
  } else {
    /* Same contents, so no re-anchoring — but innerHTML above has just reset
       scrollTop to 0, which threw the user to the top of the list on every
       re-render that did not change what the list holds (moving the selection
       highlight, or country data arriving a moment after the first paint).
       With a country search that top is 250 rows of history back, so "france"
       opened on 1118 CE instead of today. Put the scroll back where it was. */
    list.scrollTop = prevScroll;
  }
}


/* Keyboard: the list is ONE Tab stop, landing on the selected row (else the next
   eclipse from today); Up/Down move between rows, Enter or Space selects. With
   every row a Tab stop, the first Tab opened 250 rows back and leaving the list
   took 500 presses. */
document.getElementById('eclipse-list').addEventListener('keydown', function (ev) {
  if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
  if (!ev.target.classList.contains('eclipse-pick')) return;
  var rows = Array.prototype.slice.call(this.querySelectorAll('.eclipse-pick'));
  var next = rows[rows.indexOf(ev.target) + (ev.key === 'ArrowDown' ? 1 : -1)];
  ev.preventDefault();
  if (!next) return;
  ev.target.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});


/* ── Eclipse selection ───────────────────────────────────────────────── */

function selectEclipse(y, m, d) {
  var found = null;
  for (var i = 0; i < eclipseIndex.length; i++) {
    var e = eclipseIndex[i];
    if (e.year===y && e.month===m && e.day===d) { found = e; break; }
  }
  if (!found) return;
  /* A different eclipse starts with a clean map: every overlay goes off (user,
     2026-12-30). Before the selection changes, so none redraws for the new one.
     Tapping the eclipse already chosen leaves them alone. */
  if (found !== selectedEntry && window.overlaysOffExcept) window.overlaysOffExcept(null);
  selectedEntry = found;
  _currentRec   = null;             /* invalidate old eclipse's Besselian rec */
  updateHeaderSelection();
  renderList();
  computeLocal();
  /* Mobile: jump to the MAP, which recentres on the chosen location (or the eclipse's
     greatest-eclipse point) — seeing the path land on the globe is the point of picking.
     Desktop: stay where the user is; the map is always visible beside the list anyway. */
  if (!window.matchMedia('(min-width: 900px)').matches)
    switchTab(typeof _mapFailed !== 'undefined' && _mapFailed ? 'eclipse' : 'map');   /* no map on this browser: go to the details */
  if (window.offerInstall) window.offerInstall();   /* phones, once (tabs.js) */
}

/* Pick the next upcoming total or annular eclipse from today's date.
   Used at cold start, and as fallback when a URL hash references an
   eclipse we don't have in the catalogue. Returns the entry, or null
   only if the catalogue is empty / has nothing after today. */
function selectNextEclipse() {
  var now = new Date();
  var ty = now.getFullYear(), tm = now.getMonth() + 1, td = now.getDate();
  for (var i = 0; i < eclipseIndex.length; i++) {
    var e  = eclipseIndex[i];
    var tc = (e.eclipse_type || '')[0].toUpperCase();
    if (tc !== 'T' && tc !== 'A') continue;
    if (e.year  <  ty)                                    continue;
    if (e.year === ty && e.month <  tm)                   continue;
    if (e.year === ty && e.month === tm && e.day < td)    continue;
    selectedEntry = e;
    updateHeaderSelection();
    renderList();
    computeLocal();
    return e;
  }
  return null;
}

function updateHeaderSelection() {
  _renderMapStatus();
  if (typeof updateHistBadge === 'function') updateHistBadge();   /* historic.js */
}

/* ── Arrow-key navigation ────────────────────────────────────────────────
   Left/Right step to the previous/next eclipse in the CURRENT filtered list
   (chronological), so you can walk a search result quickly. Right = later. */
function stepEclipse(delta) {
  var items = _listItems;
  if (!items || !items.length || !selectedEntry) return;
  var idx = -1;
  for (var i = 0; i < items.length; i++) {
    if (items[i].year === selectedEntry.year &&
        items[i].month === selectedEntry.month &&
        items[i].day === selectedEntry.day) { idx = i; break; }
  }
  if (idx < 0) return;
  var next = idx + delta;
  if (next < 0 || next >= items.length) return;
  var e = items[next];
  selectEclipse(e.year, e.month, e.day);
  var row = document.querySelector('#eclipse-list .eclipse-item.selected');
  if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
}

document.addEventListener('keydown', function (ev) {
  if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  var t = ev.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
            t.tagName === 'SELECT' || t.isContentEditable)) return;
  if (ev.key === 'ArrowRight')      { ev.preventDefault(); stepEclipse(1); }
  else if (ev.key === 'ArrowLeft')  { ev.preventDefault(); stepEclipse(-1); }
});

