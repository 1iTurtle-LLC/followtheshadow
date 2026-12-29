/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        init.js
 *      #######################.........       Start-up: loads the catalogue
 *     #########################.........      and opens the map.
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
/* ── Initialisation ──────────────────────────────────────────────────── */

initMap(); /* Map is the default tab — initialise immediately */

fetch(DATA_BASE + '/index.json?v=' + BUILD)
  .then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  })
  .then(function (data) {
    eclipseIndex = data.sort(function (a,b) {
      if (a.year!==b.year)   return a.year-b.year;
      if (a.month!==b.month) return a.month-b.month;
      return a.day-b.day;
    });
    /* Restore from URL hash if present, else apply default search.
       A link that names an eclipse is there to show THAT eclipse: it must not
       be pulled to the device's location, so it skips the silent locate below. */
    var fromEclipseLink = false;
    if ((window.location.hash && window.location.hash.length > 1) ||
        /[?&]e=\d/.test(window.location.search)) {
      fromEclipseLink = !!readHash().catNo;
      restoreFromHash();
    } else {
      onSearchChanged();
      selectNextEclipse();
    }
    /* Paths are computed on the device (paths.js). Once the page has settled,
       compute and cache in idle time the eclipses a user is likeliest to open,
       so they are instant, offline too: the logged ones, the next six, then the
       eclipses the Info panel's About text links to (infoLinkEntries, tabs.js). */
    setTimeout(function () {
      if (typeof warmPaths !== 'function') return;
      var now = new Date(), y = now.getUTCFullYear(), m = now.getUTCMonth() + 1, d = now.getUTCDate();
      var next = eclipseIndex.filter(function (e) {
        return e.year > y || (e.year === y && (e.month > m || (e.month === m && e.day >= d)));
      }).slice(0, 6);
      var logged = (typeof scLogRows === 'function') ? scLogRows().map(function (r) { return r.rec; }) : [];
      /* ONE queue, in priority order: warmPaths computes one at a time. */
      var info = (typeof infoLinkEntries === 'function') ? infoLinkEntries() : [];
      warmPaths(logged.concat(next, info));
    }, 4000);
    /* Silently request geolocation to pre-populate coords */
    if (navigator.geolocation && !currentFilter.coords && !fromEclipseLink) {
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (window._showHerePill) window._showHerePill();   /* url.js */
        try { window._deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e) {}
        var lat = pos.coords.latitude, lon = pos.coords.longitude;
        var search = document.getElementById('search');
        var f = parseSearch(search.value);
        if (!parseCoords()) {
          search.value = filterToString(Object.assign({}, f, { coords: { lat: lat, lon: lon } }));
          onSearchChanged();
          lookupElevationAndTz(lat, lon);
        }
      }, function () { /* silently ignore denial */ });
    }
  })
  .catch(function (err) {
    document.getElementById('eclipse-list').innerHTML =
      '<div class="list-status" style="color:var(--red)">Failed to load catalogue: ' + err.message + '</div>';
  });
