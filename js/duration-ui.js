/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        duration-ui.js
 *      #######################.........       The duration-bands button,
 *     #########################.........      its caption strip, and the
 *     #########################.........      one-overlay-at-a-time rule.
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
/* js/duration-ui.js — controls for the duration bands (user, 2026-12-03).
 *
 * WHAT IT OWNS
 *   The stopwatch button, the caption strip below it, and overlaysOffExcept():
 *   the single place that says which overlays exist and how each is switched
 *   off. The bands themselves are painted by favorability.js (window
 *   .DurationLayer), which already owns the corridor machinery they need.
 *
 * ONE OVERLAY AT A TIME (user, 2026-12-03)
 *   Terrain shadows, cloud, favorability and duration bands: switching any one
 *   on switches every other off. Each module's enable path calls
 *   overlaysOffExcept(its own name). Favorability and the bands share one
 *   engine, which already tears one down before painting the other.
 */
(function () {
  'use strict';

  var BAR = 'durbar', BTN = 'btn-dur';
  function L() { return window.DurationLayer; }
  function btn() { return document.getElementById(BTN); }
  function bar() { return document.getElementById(BAR); }

  /* Switch off every overlay but `keep` ('shadow' | 'cloud' | 'favor' | 'dur').
     Guarded throughout, so a missing module is simply skipped. Terrain that
     favorability has BORROWED as its veto is favorability's, not an overlay of
     its own, so it is left to favorability to hand back. */
  window.overlaysOffExcept = function (keep) {
    try {
      if (keep !== 'cloud' && window.CloudBar && CloudBar.mode && CloudBar.mode()) {
        CloudBar.setMode(null);
      }
    } catch (e) {}
    try {
      var vetoed = (typeof isVetoArmed === 'function') && isVetoArmed();
      if (keep !== 'shadow' && !vetoed && typeof _shadowArmed !== 'undefined' && _shadowArmed
          && typeof disableShadows === 'function') {
        disableShadows();
      }
    } catch (e) {}
    try {
      if (keep !== 'favor' && window.Favorability && Favorability.isOn && Favorability.isOn()) {
        if (window.FavorBar && FavorBar.disable) FavorBar.disable(); else Favorability.disable();
      }
    } catch (e) {}
    try {
      if (keep !== 'dur' && L() && L().isOn()) disable();
    } catch (e) {}
  };

  /* The legend: five steps of the ramp the map uses, short to long, then the
     longest second's own colour (DUR_LIGHT, DUR_DARK, DUR_TOP in favorability.js).
     Without the map's lift of every other band: that only keeps neighbours apart
     on the map, and here it made "long" end lighter than the step before it
     (user, 2026-12-26). Each step must be darker than the last. */
  function swatches() {
    var light = [222, 208, 255], dark = [72, 30, 148], top = [44, 8, 112], out = [];
    for (var i = 0; i < 6; i++) {
      var f = i / 4, c = i === 5 ? top
        : [0, 1, 2].map(function (k) { return Math.round(light[k] + (dark[k] - light[k]) * f); });
      out.push('rgb(' + c.join(',') + ') ' + (i * 100 / 6).toFixed(1) + '% ' + ((i + 1) * 100 / 6).toFixed(1) + '%');
    }
    return 'linear-gradient(90deg,' + out.join(',') + ')';
  }

  function render() {
    var b = bar(), l = L();
    if (!b) return;
    if (!l || !l.isOn()) { b.hidden = true; b.innerHTML = ''; return; }
    b.hidden = false;
    var tc = (typeof selectedEntry !== 'undefined' && selectedEntry
              && (selectedEntry.eclipse_type || 'T')[0].toUpperCase()) || 'T';
    var what = tc === 'A' ? 'Annularity' : tc === 'H' ? 'Totality or annularity' : 'Totality';
    /* user, 2026-12-05: "Totality duration bands" */
    b.innerHTML =
      '<div class="cloudbar-legend">' +
        '<span class="cloudbar-end">short</span>' +
        '<span class="cloudbar-ramp" style="background:' + swatches() + '"></span>' +
        '<span class="cloudbar-end">long</span></div>' +
      '<div class="cloudbar-info"><div class="cloudbar-note">' +
        /* One line (user, 2026-12-04: too wordy); the rest is in the
           Instructions. */
        what + ' duration bands' +
      '</div></div>';
  }

  function sync() {
    var e = btn(), l = L();
    if (!e) return;
    e.setAttribute('aria-pressed', (l && l.isOn()) ? 'true' : 'false');
  }

  function enable() {
    if (!L()) return;
    window.overlaysOffExcept('dur');
    L().enable();
    sync(); render();
  }
  function disable() {
    if (L()) L().disable();
    sync(); render();
  }
  function toggle() { (L() && L().isOn()) ? disable() : enable(); }

  (function wire() {
    var e = btn();
    if (e) e.addEventListener('click', function (ev) { ev.preventDefault(); toggle(); });
    sync();
    if (typeof AppState !== 'undefined') {
      AppState.on('selectedEntry', function () { sync(); render(); });
    }
    if (typeof map !== 'undefined' && map && map.on) {
      map.on('moveend', function () { if (L() && L().isOn()) render(); });
    }
  })();

  window.DurBar = { toggle: toggle, enable: enable, disable: disable, render: render, sync: sync };
})();
