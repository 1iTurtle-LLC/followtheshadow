/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        cloud-photo.js
 *      #######################.........       Live satellite photographs of
 *     #########################.........      the weather.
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
/* cloud-photo.js — LIVE SATELLITE PICTURE ("Photo", #F2d)
 *
 * The third cloud mode. Average is a climatology, Now is a MEASUREMENT of cloud
 * derived from infrared, and this is a PHOTOGRAPH: the geostationary view drawn
 * as imagery rather than as an overlay.
 *
 * WHY IT EXISTS, given Now already does something cleverer. Scored against
 * EUMETSAT's operational mask, Now finds about half the cloud that is there and
 * about a third of it over sea (HANDOFF s10A.8) — infrared cannot see cloud near
 * the temperature of the surface beneath it, and shallow scattered cumulus over
 * warm water is exactly that. Photo COMPLEMENTS Now: the picture is what to look
 * at, Now is what to read a value from. Both stay.
 *
 * ---------------------------------------------------------------------------
 * THIS MODULE DOES NOT COMPOSITE ANYTHING. MAPLIBRE DOES THE WORK.
 *
 * The previous version fetched one large image per view and composited the
 * satellites into a canvas by hand. Every expensive symptom came from that one
 * decision: a pan refetched the whole view (20-second loads), the canvas ended
 * at the requested box (bare basemap at the limb, no wrap), the halves either
 * side of the antemeridian were composed separately (the seam), and every
 * satellite boundary had to be blended in our own code (black wedges, ragged
 * terminator, speckle).
 *
 * A MapLibre `raster` source with a {bbox-epsg-3857} template turns any WMS into
 * a tiled source. Tiling, caching, wrapping past the antemeridian, progressive
 * zoom and pan then belong to the PLATFORM. Measured 2026-08-20, 256 px tiles:
 * GIBS 0.35 s, EUMETSAT 0.16-0.73 s, both cacheable.
 *
 * Photo never needed the canvas. Now genuinely does — it reads pixels to decode
 * infrared into temperature. Photo only ever DISPLAYS pixels. It inherited the
 * compositor by being written as a copy of cloud-now.js, and that inheritance
 * was the bug.
 *
 * HANDOFF's standing rule is to name the platform API before writing per-frame
 * code. The API is map.addSource(id, {type:'raster', tiles:[...]}).
 *
 * DELIBERATELY GONE: compose(), readPixels(), hasContent(), the dateline split,
 * the weight blend, the night-alternate machinery, the lit-fraction gate, the
 * JPEG black test, desaturation, the whole-globe wrap. If a defect from that era
 * reappears it is not in this file — it is in the tiles.
 *
 * WHAT IT COSTS. The basemap is hidden where imagery covers, because clear sky
 * in a picture is a COLOUR, not transparency — approach #1 in s10A.9. That is
 * acceptable only because the track, the umbra and the pin are drawn by deck.gl
 * ABOVE every MapLibre layer, so they survive. Nothing samples a picture either:
 * Cloud.sampleAt() returns a number and this cannot.
 */
(function () {
  'use strict';

  /* ONE ENGINE, TWO LAYERS (2026-12-15). Everything below builds one satellite
     layer from a config K. Pic is makeSatLayer(PIC) exactly as before; Live is
     makeSatLayer(LIVE): the agencies' official CLOUD MASKS through the same
     discs, protocols and clipping, recoloured (cloud -> soft white, clear ->
     transparent). Live used to be cloud-now.js, decoding one infrared channel
     itself; it found about half the cloud, always erring toward clear. Each
     instance has its own layer ids, tile schemes and caches. */
  /* Pic's Meteosat changes source at this zoom: SLIDER below, EUMETSAT from
     here (EUMETSAT renders on request: ~33 s per tile at globe view, 12-20 s
     at z7, 3.5-6 s at z9, measured 2026-12-15). */
  var MTG_SWITCH = 7;

  /* THE SUN, for "is it daytime here". Standard low-precision subsolar point
     (about 0.1 degree; checked 2026-12-15: 12:00 UTC gives 23.28S 1.22W).
     Shared: cloud-ui.js uses it for Pic's night note, Live uses it to skip
     night entirely (eclipses happen in daylight, so night cloud is fetched for
     nobody). Returns radians. */
  function subsolar(ms) {
    var d = ms / 86400000 + 2440587.5 - 2451545.0;
    var g = (357.529 + 0.98560028 * d) * Math.PI / 180;
    var q = 280.459 + 0.98564736 * d;
    var L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * Math.PI / 180;
    var e = (23.439 - 0.00000036 * d) * Math.PI / 180;
    var dec = Math.asin(Math.sin(e) * Math.sin(L));
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * 180 / Math.PI;
    var gmst = (18.697374558 + 24.06570982441908 * d) * 15;
    var lon = ((ra - gmst) % 360 + 540) % 360 - 180;
    return { lat: dec, lon: lon * Math.PI / 180, sl: Math.sin(dec), cl: Math.cos(dec) };
  }
  /* cos of the Sun's zenith angle at lat/lon (degrees); > 0 means the Sun is up. */
  function sunCos(s, latDeg, lonDeg) {
    var la = latDeg * Math.PI / 180;
    return Math.sin(la) * s.sl + Math.cos(la) * s.cl * Math.cos(lonDeg * Math.PI / 180 - s.lon);
  }
  window.ScSun = { subsolar: subsolar, sunCos: sunCos };

  function makeSatLayer(K) {
  K = K || {};

  var GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
  var GIBS_WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
  var EUM  = 'https://view.eumetsat.int/geoserver/wms';
  var CREDIT = K.credit ||
               ('NASA GIBS \u00b7 \u00a9 EUMETSAT ' + new Date().getUTCFullYear());   /* \u00a9 [year]: EUMETSAT's terms */
  var REC = K.recolour || null;   /* (r,g,b,a, photo px|null, 'eum'|'geo') -> [r,g,b,a] or null (= clear) */
  /* Live only: draw (and fetch) daylight alone. Night has no eclipse. */
  var DAY_ONLY = !!K.dayOnly;
  /* NIGHT VEIL (user, 2026-12-16): night left blank read as clear sky and made
     the app look broken, so night is drawn as a light dark veil — the usual
     globe terminator. ONE IMAGE OVER THE WHOLE WORLD, drawn here from the Sun's
     position, never fetched. abe drew it inside each satellite's tiles instead,
     and that showed every seam: no veil over the Arctic beyond the discs, a
     darker wedge where two discs overlapped (user screenshots, 2026-12-16).
     ONE TIME FOR EVERYTHING: the veil and the tiles' day/night cut both use
     _veilMs (set at each build), so cloud stops exactly where the veil starts,
     whatever age each satellite's frame is. Chosen from three mock-ups: blank,
     this (18%), and a darker 32%. */
  /* 46 (18%) was chosen from mock-ups but did not read on the real map (user,
     02:01): 82 (32%), the darker mock-up. */
  var VEIL = [20, 24, 40, 82];
  var _veilMs = Date.now();
  /* DRAWN AS MAP TILES, made here on request (no network). Two earlier forms
     failed on the globe, both checked 2026-12-16: a single world IMAGE stops at
     the Mercator limit (85.05 deg) and left the polar caps bare in the middle
     of the polar night, and a GeoJSON fill does not draw past 85.05 either.
     Raster TILES are the one thing the globe stretches over the poles (it is
     how the basemap reaches them). Tiles also keep the terminator sharp at any
     zoom: each is computed at its own resolution. */
  var VEIL_SCHEME = (K.scheme || 'sctile') + 'veil', VEIL_ID = (K.prefix || 'photo') + '-veil';
  var VEIL_RE = new RegExp('^' + VEIL_SCHEME + ':\\/\\/([0-9]+)\\/([0-9]+)\\/([0-9]+)\\/([0-9]+)');
  function veilTile(ms, z, x, y) {
    var S = 256, n = 1 << z, s = subsolar(ms), i, j, k, c, a;
    var cv = makeCanvas(S, S), cx = cv.getContext('2d'), im = cx.createImageData(S, S), d = im.data;
    var cosL = new Float32Array(S);
    for (i = 0; i < S; i++) cosL[i] = Math.cos(((x + (i + 0.5) / S) / n * 360 - 180) * D2R - s.lon);
    /* a soft edge about a quarter of a degree wide instead of a staircase */
    var edge = 0.004;
    for (j = 0; j < S; j++) {
      var lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / S) / n)));
      var A = Math.sin(lat) * s.sl, B = Math.cos(lat) * s.cl;
      for (i = 0; i < S; i++) {
        c = A + B * cosL[i];                        /* cos of the Sun's zenith angle */
        if (c > edge) continue;                     /* day */
        a = c < -edge ? 1 : (edge - c) / (2 * edge);
        k = (j * S + i) * 4;
        d[k] = VEIL[0]; d[k + 1] = VEIL[1]; d[k + 2] = VEIL[2]; d[k + 3] = Math.round(VEIL[3] * a);
      }
    }
    cx.putImageData(im, 0, 0);
    return canvasPng(cv).then(function (bl) {
      return bl.arrayBuffer ? bl.arrayBuffer() : new Response(bl).arrayBuffer();
    });
  }
  var _veilReady = false;
  function registerVeil() {
    if (_veilReady) return true;
    var gl = window.maplibregl;
    if (!gl || !gl.addProtocol) return false;
    _veilReady = true;
    gl.addProtocol(VEIL_SCHEME, function (params) {
      var m = VEIL_RE.exec(params.url);
      if (!m) return Promise.resolve({ data: clearTile() });
      return veilTile(+m[1], +m[2], +m[3], +m[4]).then(function (b) { return { data: b }; },
        function () { return { data: clearTile() }; });
    });
    return true;
  }
  function dropVeil() {
    if (!_map) return;
    try { if (_map.getLayer(VEIL_ID)) _map.removeLayer(VEIL_ID); } catch (e) {}
    try { if (_map.getSource(VEIL_ID)) _map.removeSource(VEIL_ID); } catch (e) {}
  }
  function addVeil(gen) {
    if (!DAY_ONLY || !_map || !_map.addSource || !registerVeil()) return;
    if (gen !== _buildGen || !_on) return;
    dropVeil();
    /* The time is in the URL, so each build is a new source and MapLibre
       cannot serve last hour's terminator from its cache. */
    _map.addSource(VEIL_ID, { type: 'raster', tileSize: 256, maxzoom: 12,
      tiles: [VEIL_SCHEME + '://' + Math.round(_veilMs) + '/{z}/{x}/{y}'] });
    /* Under the cloud layers, above the basemap. */
    var first = null, i;
    for (i = 0; i < SATS.length && !first; i++) if (_map.getLayer(ids(SATS[i], 0).lyr)) first = ids(SATS[i], 0).lyr;
    _map.addLayer({ id: VEIL_ID, type: 'raster', source: VEIL_ID, minzoom: PIC_MIN_ZOOM,
      layout: { visibility: _hidden ? 'none' : 'visible' },
      paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, first || undefined);
  }

  /* One entry per disc. Layer identifiers are VERIFIED against each service's
     GetCapabilities, not remembered: GIBS carries GeoColor for the two GOES only
     — there is no Himawari GeoColor and no Meteosat in GIBS at all, which is why
     the Pacific is greyscale and Europe comes from EUMETSAT (START-HERE s3).

     `step` is the publication cadence in minutes and `lag` the largest delay
     worth waiting through. GIBS runs 20-60 min behind (s3); EUMETSAT measured
     9-24 min on 2026-08-19. */
  /* GLOBAL BASE — DISABLED. Set USE_BASE true to restore it.
     A daily polar-orbiter mosaic, painted UNDER the geostationary discs. It
     loads first and complete, so the picture snapped to a full clean planet and
     was then overpainted disc by disc as each live layer streamed in — the same
     map redrawn three more times, each pass a different tone where day met
     night. Whole-planet coverage is not worth that if the covering is hours old:
     a stale picture that LOOKS current is worse than an honest gap.
     Kept because it is the right answer if a provider disappears again, as
     EUMETSAT did on 2026-08-20.

     A daily polar-orbiter mosaic, painted UNDER the geostationary discs. It is hours old rather than minutes, so it never wins where a live
     disc exists — but it means a gap in the live coverage shows yesterday's
     cloud instead of bare basemap, and it covers the poles and the whole of the
     Meteosat sector, which no GIBS geostationary layer reaches.

     It earned its place on 2026-08-20, when EUMETSAT stopped sending
     access-control-allow-origin on GetMap (measured: present on
     GetCapabilities, absent on 10 of 10 GetMap calls across four endpoints).
     Their imagery became unusable from a browser with no warning and nothing we
     could do about it. A base layer on a DIFFERENT service is the only thing
     that keeps the picture whole when one provider disappears. */
  var USE_BASE = false;
  var BASE = { id: 'viirs', name: 'VIIRS', svc: 'gibs', zmax: 9, daily: true,
               layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
               alt: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
               ext: 'jpg', span: 180, lon: 0 };

  /* EUMETSAT IS BACK, VIA OUR OWN DOMAIN. They stopped sending
     access-control-allow-origin on GetMap on 2026-08-20, which took Meteosat out
     of both modes. sat.php is same-origin, so CORS no longer applies; it takes
     discrete WMS parameters because Bluehost's mod_security refuses a scheme in
     a query value and refuses a long base64 blob.
     VIIRS stays underneath regardless — it is what covers a gap when any single
     provider disappears, and one of them just did. */
  var SATS = K.sats || [
    /* ORDER IS PAINT ORDER. A pixel inside two discs shows the last layer added
       and a raster layer cannot vary per pixel, so the only control we have is
       which disc sits on top. BASE is always added before all of these. */
    /* Listed WEST TO EAST. Order no longer decides overlaps — the extents are
       clipped at the midpoint between neighbouring nadirs and do not overlap at
       all (see boxesOf) — so this is just the order it is easiest to read.

       HIMAWARI IS BACK IN, and the reason it was out has been overtaken. It was
       dropped as a COLOUR decision: geocolour is true colour and Himawari's only
       GIBS product for this slot is a greyscale visible band (verified against
       WMTSCapabilities on 2026-08-20 — GIBS publishes Air Mass, Band13 infrared
       and Band3 red visible for AHI, and no true-colour product at all), so
       stacked with hard limbs between them the discs read as a mishmash rather
       than one planet.
       But without it there is NO IMAGERY AT ALL from 70E to 153E — a blank slice
       from pole to pole containing China, Japan, Australia and half the Indian
       Ocean. A greyscale panel that shows the weather beats a hole that shows
       none, and the midpoint clipping means it butts its neighbour cleanly
       instead of stacking on it. Its `alt` infrared covers the hours when the
       visible band publishes nothing, desaturated by addOne so the temperature
       palette does not read as confetti.

       IODC stays out: Meteosat already covers its longitudes well and it would
       add a THIRD rendering (rgb_natural paints vegetation cyan and desert pink)
       for a strip Himawari now reaches. One line away if that is ever wanted:
         { id: 'iodc', name: 'Meteosat IODC', lon: 45.5, svc: 'eum', step: 15,
           layer: 'msg_iodc:rgb_natural', span: 55 },
    */
    { id: 'goes-west', name: 'GOES-West', lon: -137.0, svc: 'gibs', step: 10,
      layer: 'GOES-West_ABI_GeoColor',  zmax: 7, span: 70 },
    { id: 'goes-east', name: 'GOES-East', lon: -75.2,  svc: 'gibs', step: 10,
      layer: 'GOES-East_ABI_GeoColor',  zmax: 7, span: 70 },
    /* METEOSAT FROM EUMETSAT AGAIN, AT FIELD ZOOM ONLY (2026-12-15). SLIDER's
       Meteosat feeds were fresh-but-3-km (Meteosat-10, user: "super blurry")
       or sharp-but-2-h-late (Meteosat-12). EUMETSAT's 1 km is fresh; its cost
       is render time, which grows with the area asked for (measured: ~33 s at
       globe view, 12-20 s at z7, 7-16 s at z8, 3.5-6 s at z9 per 512-px
       tile), hence EUMETSAT only from MTG_SWITCH. */
    { id: 'mtg',       name: 'Meteosat',  lon: 0.0,    svc: 'eum',  step: 10,
      layer: 'mtg_fd:rgb_geocolour',    span: 70, minZoom: MTG_SWITCH },
    /* ...and ZOOMED OUT, SLIDER's pre-cut Meteosat (user, 2026-12-15: Pic only
       close in made it "hard to get a sense of what's cloudy"). Its softness
       (Meteosat-10 is 3 km) does not show at that distance, and its tiles are
       files, not renders. Same disc, other zoom range: the two never draw at
       once. The newer of Meteosat-12 / -10 wins, as in aax. */
    { id: 'mtg-wide',  name: 'Meteosat',  lon: 0.0,    svc: 'cira', step: 10,
      layer: 'meteosat/geocolor', slider: ['meteosat-12', 'meteosat-0deg'],
      zmax: 7, span: 70, maxZoom: MTG_SWITCH },
    /* INFRARED, NOT THE VISIBLE BAND, and this is the whole reason the slot is
       usable. Band3 is reflected sunlight: rendered at 19:40Z it filled the
       Pacific with a BLACK RECTANGLE over the basemap, because its nadir was at
       dawn and passed the frame probe while most of the disc was still night.
       Band13 publishes round the clock and shows the same cloud at 03:00 as at
       15:00, so the panel is never a black hole and never changes character
       halfway through the day. `grey` desaturates it: the infrared palette adds
       COLOUR below about -12C, which beside true-colour geocolour reads as
       confetti. */
    { id: 'himawari',  name: 'Himawari', lon: 140.7,  svc: 'gibs', step: 10,
      layer: 'Himawari_AHI_Band13_Clean_Infrared', zmax: 6, grey: true,
      span: 70 },
    /* TRUE-COLOUR HIMAWARI (2026-10-31) — CIRA RAMMB SLIDER GeoColor, through
       sat.php (SLIDER sends no CORS header). Its tiles are in the satellite's
       fixed-grid view, so they are REPROJECTED here, tile by tile, in the
       `scgeo` protocol (see geosTile). A colour disc, so it is clipped at the
       midpoints like the others and the grey infrared disc above stays
       UNDERNEATH as the fallback: any pixel this cannot fill shows grey, never
       a hole. Frames run ~25-35 min behind (measured 2026-09-25). */
    { id: 'himawari-c', name: 'Himawari colour', lon: 140.7, svc: 'cira', step: 10,
      layer: 'himawari/geocolor', slider: ['himawari'], zmax: 7, span: 70,
      credit: 'Himawari GeoColor: CIRA/RAMMB SLIDER, JMA' }
  ];

  /* `span` is how many degrees either side of nadir a disc is allowed to draw,
     applied as the source's `bounds`. Without it every disc paints as a full
     rectangle and the overlaps are enormous — the whole of Africa was IODC
     sitting on top of Meteosat. It also stops MapLibre requesting tiles the
     satellite cannot see. IODC is held tighter than the rest because it is the
     odd one out on colour and is only there to fill the gap Meteosat leaves. */

  var MAX_STEPS = 8;      /* frames to walk back before giving a disc up */
  var EMPTY_MAX = 1500;   /* bytes: an empty PNG measures 116-334, real ones
                             tens of thousands. Probing by SIZE avoids decoding,
                             which would need a canvas — the thing this module
                             exists to stop using. */

  var _map = null, _on = false, _busy = false, _err = '', _hidden = false;
  var _times = {};        /* sat.id -> ISO of the frame in use   */
  var _layers = {};       /* sat.id -> layer actually drawn, primary or alt */
  var _missing = [];
  var _listeners = [];
  /* A whole-layer zoom gate. Pic had one at 8 (aaz) and lost it (aba+): the
     user found Pic only close in "hard to get a sense of what's cloudy", so
     Meteosat now switches source by zoom instead (MTG_SWITCH). Below this zoom
     layers neither draw nor fetch, and the cloud bar asks you to zoom in. */
  var PIC_MIN_ZOOM = (K.minZoom != null) ? K.minZoom : 0;
  var _shadeT = {};       /* sat.id -> the shading picture's frame (Live, EUMETSAT) */
  var _ciraT = {};        /* sat.id -> SLIDER frame id (14 digits) in use */
  var _ciraSat = {};      /* sat.id -> SLIDER satellite key that frame is from */

  /* A disc that crosses the antemeridian needs two sources (see boxesOf), so an
     id carries a part index. Part 0 keeps the original name, so nothing that
     already knows a layer id has to change. */
  var PARTS = 2;
  function ids(sat, k) {
    var sfx = k ? '-' + k : '';
    var pre = K.prefix || 'photo';
    return { src: pre + '-src-' + sat.id + sfx, lyr: pre + '-lyr-' + sat.id + sfx };
  }

  function announce() {
    for (var i = 0; i < _listeners.length; i++) {
      try { _listeners[i](); } catch (e) { /* one bad listener must not stop the rest */ }
    }
  }

  /* ------------------------------------------------------------ frame times */

  /* EUMETSAT keeps the milliseconds and GIBS must not gain them — a stamp in the
     wrong shape returns a blank image with no error, which is the worst possible
     failure because it looks like clear sky. */
  function stamp(sat, ms) {
    var t = new Date(ms);
    /* The polar mosaic is published once a DAY and its TIME is a bare date; ask
       it for an hour-precision stamp and it returns nothing. */
    if (sat.daily) {
      return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
    }
    var s = t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()) +
            'T' + pad2(t.getUTCHours()) + ':' + pad2(t.getUTCMinutes()) + ':00';
    return s + (sat.svc === 'eum' ? '.000Z' : 'Z');
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function base(sat) { return sat.svc === 'gibs' ? GIBS : EUM; }

  /* GIBS IS A TILE CACHE OVER WMTS AND A RENDERER OVER WMS, and using the wrong
     one is what made Photo slow and blanked half the map.
     A WMS GetMap is rendered on demand: MapLibre asks for hundreds of tiles at a
     low zoom, they fill the browser's six-connections-per-host budget, GIBS
     starts returning blanks under the load, and every OTHER request to the same
     host queues behind them — including Now's, which is why a mode this file
     does not touch got slow. Measured 24 tiles at six-way concurrency: WMTS 1.6s
     with zero blanks, WMS 3.3s.
     EUMETSAT stays on WMS because its GeoWebCache endpoint returns an error. */
  function zmaxOf(sat, layer) {
    if (sat.svc !== 'gibs') return 7;
    if (layer && layer === sat.alt && sat.altZmax) return sat.altZmax;
    return sat.zmax;
  }

  function wmtsTile(sat, iso, layer, z, x, y) {
    return GIBS + '/' + (layer || sat.layer) + '/default/' + iso +
      '/GoogleMapsCompatible_Level' + zmaxOf(sat, layer) +
      '/' + z + '/' + y + '/' + x + '.' + (sat.ext || 'png');
  }

  var PROXY = '/php/sat.php';

  /* ------------------------------------------------------ tile retry protocol
     MAPLIBRE NEVER RETRIES A FAILED TILE. One transient failure leaves a hole
     for as long as the source lives, and GIBS drops roughly one request in five
     (START-HERE §3) — measured from a live console log, tiles that 404'd in the
     browser returned 200 from a clean fetch seconds later, including z0/0/0
     which covers the whole world and cannot be a genuine gap. That is the
     blank-patchwork the map fills with.

     addProtocol is MapLibre's own extension point for exactly this: it hands us
     the fetch, so a retry is ours to add without touching how tiles are
     requested, cached, wrapped or drawn. Registered once, globally.

     A tile that is still missing after the retries is answered with a
     TRANSPARENT PNG rather than an error, because most of those are real: a
     geostationary disc covers a circle and the tile grid is square, so the
     corners genuinely have no data. Returning an image keeps them out of the
     console and stops MapLibre marking the tile as errored. */
  var SCHEME = K.scheme || 'sctile';
  /* THIS MUST BE FULLY TRANSPARENT, AND FOR MONTHS IT WAS NOT. The previous
     blob decoded to rgb(0,0,255) at alpha 127 — a HALF-OPAQUE BLUE pixel — while
     the comment above it said "transparent". MapLibre stretches a 1x1 tile
     across the whole tile, and at globe zoom one tile is a quarter of the
     planet, so every tile that ran out of retries painted a translucent blue
     slab over the map: the "whole-continent smears", the repeated rectangles at
     different scales, the washed-out wedges. It looked like a projection or
     compositing fault and was neither.
     Verified on write: decodes to 1x1 RGBA (0,0,0,0). If this line is ever
     edited, decode it and check the alpha — test_imagery does exactly that. */
  var CLEAR_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNg' +
                  'YGBgAAAABQABeqhXUAAAAABJRU5ErkJggg==';
  /* FOUR, NOT TWO. The transparent-PNG fallback is PERMANENT — MapLibre keeps
     the tile it was given — so every attempt that runs out becomes a blank
     square on the map until the next five-minute rebuild. At the measured drop
     rate of roughly one in five, three attempts still leaves about 1 tile in
     125 blank, which is a visible hole on a screen full of tiles; five leaves
     about 1 in 3000. The cost is only paid on tiles that are already failing. */
  var RETRIES = 4, RETRY_MS = 400;
  var _protoReady = false;

  function clearTile() {
    var bin = atob(CLEAR_PNG), n = bin.length, a = new Uint8Array(n), i;
    for (i = 0; i < n; i++) a[i] = bin.charCodeAt(i);
    return a.buffer;
  }

  /* Live: decode a served tile, map every pixel through REC, re-encode.
     CLIPPED TO THE DISC'S EXTENT, pixel by pixel. A WMS tile is drawn whole,
     and `bounds` only limits which tiles are requested — so near a seam two
     discs' tiles both painted. For Pic that is invisible (opaque over opaque);
     for Live's TRANSLUCENT cloud it doubled the white, and one side of the
     Meteosat / IODC seam looked crisp while the other looked veiled (found
     2026-12-15 by hiding the layer: the veil went with it). */
  var RE_M = 6378137;
  /* Pixels of an image buffer as RGBA, or null if it will not decode. */
  function pixelsOf(buf) {
    if (!buf) return Promise.resolve(null);
    return createImageBitmap(new Blob([buf])).then(function (bm) {
      var cv = makeCanvas(bm.width, bm.height), cx = cv.getContext('2d');
      cx.drawImage(bm, 0, 0);
      if (bm.close) bm.close();
      return cx.getImageData(0, 0, cv.width, cv.height);
    }, function () { return null; });
  }

  /* The tile's box (EPSG:3857 metres), read back off its URL. */
  function tileBox(url) {
    var bb = /[?&]b=(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)/.exec(url || '');
    return bb ? [+bb[1], +bb[2], +bb[3], +bb[4]] : null;
  }
  function mLat(yM) { return (2 * Math.atan(Math.exp(yM / RE_M)) - Math.PI / 2) / D2R; }
  /* Any daylight in this tile? A 9 x 9 grid of samples: a tile that is all
     night is not fetched at all. */
  function tileHasDay(url, ms) {                      /* ms: tests only */
    var b = tileBox(url);
    if (!b) return true;                                /* cannot tell: fetch */
    var s = subsolar(ms || _veilMs), i, j;
    for (j = 0; j <= 8; j++) {
      var lat = mLat(b[1] + (b[3] - b[1]) * j / 8);
      for (i = 0; i <= 8; i++) {
        if (sunCos(s, lat, (b[0] + (b[2] - b[0]) * i / 8) / RE_M / D2R) > 0) return true;
      }
    }
    return false;
  }

  function recolourBuf(buf, url, photoBuf) {
    var bb = tileBox(url),
        xw = /[?&]xw=(-?[0-9.]+)/.exec(url || ''), xe = /[?&]xe=(-?[0-9.]+)/.exec(url || '');
    var clip = (bb && xw && xe) ? { x0: bb[0], x1: bb[2], w: +xw[1], e: +xe[1] } : null;
    var sun = (DAY_ONLY && bb) ? subsolar(_veilMs) : null;      /* the veil's time: see VEIL */
    return Promise.all([pixelsOf(buf), pixelsOf(photoBuf)]).then(function (got) {
      var im = got[0];
      if (!im) throw new Error('undecodable');
      var ph = got[1], pd = (ph && ph.width === im.width && ph.height === im.height) ? ph.data : null;
      var W = im.width, Hh = im.height, d = im.data, i, v;
      var cv = makeCanvas(W, Hh), cx = cv.getContext('2d');
      /* Night pixels, per pixel: the tile-level check only spares whole tiles. */
      var dark = null, row, col2, lt, ln;
      if (sun) {
        dark = new Uint8Array(W * Hh);
        for (row = 0; row < Hh; row++) {
          lt = mLat(bb[3] - (row + 0.5) / Hh * (bb[3] - bb[1]));
          for (col2 = 0; col2 < W; col2++) {
            ln = (bb[0] + (col2 + 0.5) / W * (bb[2] - bb[0])) / RE_M / D2R;
            if (sunCos(sun, lt, ln) <= 0) dark[row * W + col2] = 1;
          }
        }
      }
      var keep = null, col, lon;
      if (clip) {                         /* per column: inside the extent? */
        keep = new Uint8Array(W);
        for (col = 0; col < W; col++) {
          lon = (clip.x0 + (col + 0.5) / W * (clip.x1 - clip.x0)) / RE_M / D2R;
          while (lon < clip.w) lon += 360;
          keep[col] = lon <= clip.e ? 1 : 0;
        }
      }
      for (i = 0; i < d.length; i += 4) {
        if ((keep && !keep[(i >> 2) % W]) || (dark && dark[i >> 2])) {
          d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; continue;      /* off-extent, or night */
        }
        v = REC(d[i], d[i + 1], d[i + 2], d[i + 3], pd ? [pd[i], pd[i + 1], pd[i + 2], pd[i + 3]] : null, 'eum');
        if (v) { d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = v[3]; }
        else { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; }
      }
      cx.putImageData(im, 0, 0);
      return canvasPng(cv);
    }).then(function (b) {
      return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer();
    }, function () { return clearTile(); });
  }

  /* Live's shading picture for an EUMETSAT mask tile: the same box from the
     layer named in `sh=`, at the time in `st=`. Its failure is not the tile's
     failure: without it the cloud is drawn unshaded, never dropped. */
  function photoFor(url, signal) {
    var sh = /[?&]sh=([^&]+)/.exec(url), st = /[?&]st=([^&]+)/.exec(url);
    if (!sh || !st) return Promise.resolve(null);
    var pu = url.replace(/([?&]l=)[^&]+/, '$1' + sh[1]).replace(/([?&]t=)[^&]+/, '$1' + st[1])
                .replace(/[?&](sh|st)=[^&]+/g, '');
    /* Never rejects: an abort here is the tile's abort, and the tile's own
       fetch reports it. A rejection nobody waits on is a console error. */
    return fetch(pu, { signal: signal }).then(function (r) { return r.ok ? r.arrayBuffer() : null; })
      .then(null, function () { return null; });
  }

  function registerProtocol() {
    if (_protoReady) return;
    var gl = window.maplibregl;
    if (!gl || !gl.addProtocol) return;      /* older build: tiles still load, just no retry */
    _protoReady = true;
    gl.addProtocol(SCHEME, function (params, abortController) {
      var url = params.url.replace(SCHEME + '://', '');
      var tries = 0, sig = abortController && abortController.signal;
      if (DAY_ONLY && !tileHasDay(url)) return Promise.resolve({ data: clearTile() });   /* night: the veil covers it */
      var photo = REC ? photoFor(url, sig) : null;
      function go() {
        return fetch(url, { signal: sig })
          .then(function (r) {
            if (r.ok) return r.arrayBuffer().then(function (b) {
              if (!REC) return { data: b };
              return photo.then(function (pb) { return recolourBuf(b, url, pb); })
                          .then(function (x) { return { data: x }; });
            });
            if (tries++ < RETRIES) {
              return new Promise(function (res) { setTimeout(res, RETRY_MS * tries); }).then(go);
            }
            return { data: clearTile() };
          }, function (e) {
            if (e && e.name === 'AbortError') throw e;
            if (tries++ < RETRIES) {
              return new Promise(function (res) { setTimeout(res, RETRY_MS * tries); }).then(go);
            }
            return { data: clearTile() };
          });
      }
      return go();
    });
  }

  /* ------------------------------------------- fixed-grid -> Mercator (CIRA)
     SLIDER serves the full disk as the satellite sees it. These are SLIDER's
     OWN navigation constants and formulas (its define-products file,
     `lat_lon_query`, and latLonToScanAngles / bigPixels2LatLon in
     rammb-slider.min.js, read 2026-10-31): scan angles x (E-W) and y (N-S)
     from the satellite, scaled so the disc's radius is 337 x 336 px of the
     688-px z0 image. Checked by reprojecting a frame onto lat/lon: Australia
     lands where it belongs. */
  /* SLIDER's own navigation constants, per satellite (define-products.js,
     full_disk sector; zmax = max_zoom_level - geocolor zoom_level_adjust).
     Himawari's are the values verified on 2026-10-31 and left as they are. */
  var GEOS = {
    'himawari':      { lon0: 140.69,  H: 42171.7, mrx: 0.150618, mry: 0.150485,
                       rx: 337, ry: 336, T: 688, zmax: 4 },
    'meteosat-12':   { lon0: -0.0840, H: 42171.2, mrx: 0.151337, mry: 0.150988,
                       rx: 338, ry: 337, T: 696, zmax: 4 },
    'meteosat-0deg': { lon0: -0.0840, H: 42171.2, mrx: 0.151337, mry: 0.150988,
                       rx: 225, ry: 224, T: 464, zmax: 3 },
    /* GOES for Live's NOAA cloud mask (define-products.js, 2026-12-15) */
    'goes-19':       { lon0: -75.0,   H: 42164.16, mrx: 0.151337, mry: 0.150988,
                       rx: 338, ry: 337, T: 678, zmax: 4 },
    'goes-18':       { lon0: -137.0,  H: 42164.16, mrx: 0.151337, mry: 0.150988,
                       rx: 338, ry: 337, T: 678, zmax: 4 }
  };
  var GEO_SCHEME = K.geoScheme || 'scgeo';
  var D2R = Math.PI / 180, RE = 6378.137, E2 = 0.00669438002301184;

  /* lat/lon (deg) -> pixel in the z0 full-disk image, or null if the point is
     over the satellite's horizon. */
  function geosPx(lat, lon, GEO) {
    var t = lat * D2R, dl = (lon - GEO.lon0) * D2R;
    if (Math.cos(t) * Math.cos(dl) <= RE / GEO.H) return null;
    var sn = Math.sin(t), N = RE / Math.sqrt(1 - E2 * sn * sn);
    var a = N * Math.cos(t), b = N * (1 - E2) * sn;
    var rs = Math.sqrt(a * a + b * b), gl = Math.atan2(b, a);
    var ox = rs * Math.cos(gl) * Math.cos(dl) - GEO.H;
    var oy = -rs * Math.cos(gl) * Math.sin(dl);
    var oz = rs * Math.sin(gl);
    var d = Math.sqrt(ox * ox + oy * oy + oz * oz);
    var sx = Math.asin(-oy / d), sy = Math.atan2(oz, -ox);
    return [GEO.T / 2 + sx / GEO.mrx * GEO.rx, GEO.T / 2 - sy / GEO.mry * GEO.ry];
  }

  /* Decoded SLIDER tiles, shared by every Mercator tile that needs them. A
     688-px tile is ~1.9 MB of RGBA, so the cache is small and LRU. */
  /* 24, was 16: two SLIDER discs now share it, and spinning the globe back
     re-used to fetch and decode tiles it had only just dropped (user). */
  var _geoCache = new Map(), GEO_KEEP = 24;
  var PQ = K.ciraProduct ? '&p=' + K.ciraProduct : '';   /* SLIDER product; none = geocolor */
  function geoSource(sk, t, z, r, c, signal) {
    var key = sk + '/' + t + '/' + z + '/' + r + '/' + c, hit = _geoCache.get(key);
    if (hit) { _geoCache.delete(key); _geoCache.set(key, hit); return hit; }
    var url = PROXY + '?s=cira' + (sk === 'himawari' ? '' : '&sat=' + sk) + PQ +
              '&t=' + t + '&z=' + z + '&r=' + r + '&c=' + c, tries = 0;
    function fetchGeo() {
      return fetch(url, { signal: signal }).then(function (res) {
        if (res.ok) return res.blob();
        throw new Error('HTTP ' + res.status);
      }).then(function (bl) { return createImageBitmap(bl); }).then(function (bm) {
        var cv = makeCanvas(bm.width, bm.height), cx = cv.getContext('2d');
        cx.drawImage(bm, 0, 0);
        if (bm.close) bm.close();
        return cx.getImageData(0, 0, cv.width, cv.height);
      }).catch(function (e) {
        if (e && e.name === 'AbortError') throw e;
        if (tries++ < RETRIES) {
          return new Promise(function (res) { setTimeout(res, RETRY_MS * tries); }).then(fetchGeo);
        }
        return null;          /* those pixels stay transparent: grey shows */
      });
    }
    var p = fetchGeo().then(function (v) { if (!v) _geoCache.delete(key); return v; },
                      function (e) { _geoCache.delete(key); throw e; });
    _geoCache.set(key, p);
    while (_geoCache.size > GEO_KEEP) _geoCache.delete(_geoCache.keys().next().value);
    return p;
  }

  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }

  function canvasPng(cv) {
    if (cv.convertToBlob) return cv.convertToBlob({ type: 'image/png' });
    return new Promise(function (res) { cv.toBlob(res, 'image/png'); });
  }

  /* One 256-px Mercator tile. SLIDER zoom tracks the map: z0 is ~16 km/px at
     nadir and a Mercator tile at z is ~157/2^z km/px at the equator, so
     z - 3 keeps the source just finer than the screen. */
  /* w, e: the disc's own extent (extentOf). A RASTER SOURCE'S `bounds` ONLY
     LIMITS WHICH TILES ARE REQUESTED, NOT WHAT IS DRAWN: at globe zoom one tile
     is half the planet, and the whole of it was painted — Himawari's stretched
     limb over GOES-West's near-nadir pixels, a ladder-striped band with a dark
     beyond-horizon spot on the seam (seen 2026-11-01). So every pixel outside
     the extent is left transparent here, where we own the pixels. */
  function geosTile(sk, t, w, e, z, x, y, signal) {
    var GEO = GEOS[sk];
    if (!GEO) return Promise.resolve({ data: clearTile() });
    var zcap = (K.ciraZmax != null) ? Math.min(GEO.zmax, K.ciraZmax) : GEO.zmax;
    var S = 256, zs = Math.max(0, Math.min(zcap, z - 3)), sc = 1 << zs;
    var n = 1 << z, pos = new Float32Array(S * S * 2), need = {}, keys = [], any = false;
    var i, j, k, lat, lon, p, X, Y, kk;
    var sun = DAY_ONLY ? subsolar(_veilMs) : null;      /* the veil's time: see VEIL */
    for (j = 0; j < S; j++) {
      lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / S) / n))) / D2R;
      for (i = 0; i < S; i++) {
        k = (j * S + i) * 2;
        lon = (x + (i + 0.5) / S) / n * 360 - 180;
        while (lon < w) lon += 360;
        if (lon > e) { pos[k] = -1; continue; }
        p = geosPx(lat, lon, GEO);
        if (!p) { pos[k] = -1; continue; }
        /* Night: neither fetched nor drawn (the veil layer covers it). A tile
           wholly at night asks for nothing (`any` stays false). */
        if (sun && sunCos(sun, lat, lon) <= 0) { pos[k] = -1; continue; }
        X = p[0] * sc; Y = p[1] * sc;
        if (X < 0 || Y < 0 || X >= GEO.T * sc || Y >= GEO.T * sc) { pos[k] = -1; continue; }
        pos[k] = X; pos[k + 1] = Y; any = true;
        kk = Math.floor(Y / GEO.T) + '_' + Math.floor(X / GEO.T);
        if (!need[kk]) { need[kk] = true; keys.push(kk); }
      }
    }
    if (!any) return Promise.resolve({ data: clearTile() });
    return Promise.all(keys.map(function (kk) {
      var rc = kk.split('_');
      return geoSource(sk, t, zs, +rc[0], +rc[1], signal);
    })).then(function (imgs) {
      var src = {}, m;
      for (m = 0; m < keys.length; m++) src[keys[m]] = imgs[m];
      var cv = makeCanvas(S, S), cx = cv.getContext('2d');
      var out = cx.createImageData(S, S), od = out.data, T = GEO.T;
      for (k = 0; k < S * S; k++) {
        X = pos[2 * k];
        if (X < 0) continue;
        Y = pos[2 * k + 1];
        var r = Math.floor(Y / T), c = Math.floor(X / T), im = src[r + '_' + c];
        if (!im) continue;
        var o = ((Math.floor(Y - r * T) * im.width) + Math.floor(X - c * T)) * 4;
        if (REC) {
          var v = REC(im.data[o], im.data[o + 1], im.data[o + 2], im.data[o + 3], null, 'geo');
          if (v) { od[4 * k] = v[0]; od[4 * k + 1] = v[1]; od[4 * k + 2] = v[2]; od[4 * k + 3] = v[3]; }
          continue;
        }
        od[4 * k] = im.data[o]; od[4 * k + 1] = im.data[o + 1];
        od[4 * k + 2] = im.data[o + 2]; od[4 * k + 3] = 255;
      }
      cx.putImageData(out, 0, 0);
      return canvasPng(cv);
    }).then(function (b) {
      return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer();
    }).then(function (buf) { return { data: buf }; });
  }

  var GEO_RE = new RegExp('^' + GEO_SCHEME +
    ':\\/\\/(?:([a-z0-9-]+)\\/)?([0-9]{14})\\/(-?[0-9.]+)\\/(-?[0-9.]+)\\/([0-9]+)\\/([0-9]+)\\/([0-9]+)');
  var _geoReady = false;
  function registerGeoProtocol() {
    if (_geoReady) return;
    var gl = window.maplibregl;
    if (!gl || !gl.addProtocol) return;
    _geoReady = true;
    gl.addProtocol(GEO_SCHEME, function (params, abortController) {
      /* scgeo://[satkey/]frame/w/e/z/x/y — no key = himawari (older URLs) */
      var m = GEO_RE.exec(params.url);
      if (!m) return Promise.resolve({ data: clearTile() });
      return geosTile(m[1] || 'himawari', m[2], +m[3], +m[4], +m[5], +m[6], +m[7],
                      abortController && abortController.signal)
        .catch(function (e) {
          if (e && e.name === 'AbortError') throw e;
          return { data: clearTile() };
        });
    });
  }

  function wms(sat, iso, bbox, w, h, layer) {
    /* Same-origin for EUMETSAT; see the note on SATS above. */
    if (sat.svc === 'eum') {
      /* Live: the disc's extent rides along (sat.php ignores it) so the tile
         handler can clip pixels to it — see clipToExtent. */
      var ex = REC ? extentOf(sat) : null;
      return PROXY + '?s=eum&l=' + encodeURIComponent(layer || sat.layer) +
        '&b=' + bbox + '&w=' + w + '&h=' + h + '&t=' + encodeURIComponent(iso) +
        (ex ? '&xw=' + ex[0].toFixed(2) + '&xe=' + ex[1].toFixed(2) : '') +
        (REC && sat.shade && _shadeT[sat.id] ? '&sh=' + encodeURIComponent(sat.shade) +
                            '&st=' + encodeURIComponent(_shadeT[sat.id]) : '');
    }
    return (sat.svc === 'gibs' ? GIBS_WMS : EUM) +
      '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap' +
      '&LAYERS=' + encodeURIComponent(layer || sat.layer) +
      '&STYLES=&CRS=EPSG%3A3857&FORMAT=image%2Fpng&TRANSPARENT=TRUE' +
      '&WIDTH=' + w + '&HEIGHT=' + h +
      '&BBOX=' + bbox +
      '&TIME=' + encodeURIComponent(iso);
  }

  /* A time floored to a cadence (the shading picture's 10 min). */
  function shadeIso(iso, stepMin) {
    var ms = Date.parse(iso);
    if (!isFinite(ms)) return iso;
    var st = stepMin * 60000;
    return new Date(Math.floor(ms / st) * st).toISOString();
  }

  /* The tile template handed to MapLibre. */
  function template(sat, iso, layer, px) {
    px = px || 256;
    return (sat.svc === 'gibs')
      ? wmtsTile(sat, iso, layer, '{z}', '{x}', '{y}')
      : wms(sat, iso, '{bbox-epsg-3857}', px, px, layer);
  }

  /* One tile at the satellite's nadir: inside the disc, so an empty answer means
     the FRAME is missing rather than that we asked about part of the world this
     satellite cannot see. */
  function probeUrl(sat, iso, layer) {
    if (sat.svc !== 'gibs') return wms(sat, iso, nadirBox(sat), 64, 32, layer);
    var n = 4, x = Math.floor((sat.lon + 180) / 360 * n);
    if (x < 0) x = 0;
    if (x >= n) x = n - 1;
    return wmtsTile(sat, iso, layer, 2, x, n / 2);
  }

  /* A small box at the satellite's nadir: somewhere guaranteed to be inside the
     disc, so an empty answer means the FRAME is missing rather than that we
     asked about part of the world this satellite cannot see. */
  function nadirBox(sat) {
    var R = 6378137.0, d = 6e5;
    var x = R * sat.lon * Math.PI / 180;
    return [(x - d), -d, (x + d), d].map(function (v) { return v.toFixed(1); }).join(',');
  }

  /* Resolve the newest published frame by ASKING, one small image at a time.
     Sequential on purpose: the first answer is usually the first request, and
     firing eight in parallel to discard seven is waste that shows up on a phone
     in a field. */
  /* SLIDER's 14-digit frame id -> the ISO stamp every other disc reports, so
     shownTime() compares like with like. */
  function ciraIso(t) {
    return t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8) + 'T' +
           t.slice(8, 10) + ':' + t.slice(10, 12) + ':' + t.slice(12, 14) + 'Z';
  }

  function newestFrame(sat) {
    if (sat.svc === 'cira') {
      /* Resolved server-side, one cached request per SLIDER feed (sat.php
         checks the z0 tile). Several feeds: ask all at once, keep the NEWEST
         frame; on a tie the earlier-listed (sharper) feed wins. */
      var keys = sat.slider || ['himawari'];
      return Promise.all(keys.map(function (sk) {
        return fetch(PROXY + '?s=cira' + (sk === 'himawari' ? '' : '&sat=' + sk) + PQ + '&f=newest')
          .then(function (r) { return r.ok ? r.text() : ''; })
          .then(function (t) {
            t = String(t || '').trim();
            return /^[0-9]{14}$/.test(t) ? { sk: sk, t: t } : null;
          }, function () { return null; });
      })).then(function (got) {
        var best = null;
        for (var i = 0; i < got.length; i++) {
          if (got[i] && (!best || got[i].t > best.t)) best = got[i];
        }
        if (!best) return null;
        _ciraT[sat.id] = best.t; _ciraSat[sat.id] = best.sk;
        return { iso: ciraIso(best.t), layer: sat.layer };
      });
    }
    if (sat.svc === 'eum') {
      /* Resolved server-side too, as Live does: ONE cached request instead of
         walking back frame by frame through sat.php. Each step of that walk was
         a fresh EUMETSAT render — measured 2026-11-10, the newest slot 502'd after
         16.7 s and the next took 10.8 s, ~28 s before Pic could draw Meteosat.
         The cron warmer (php/sat-warm.php) keeps this answer and the new frame
         warm. If it fails, fall back to the walk below. */
      var mask = fetch(PROXY + '?s=eum&l=' + encodeURIComponent(sat.layer) + '&f=newest')
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) {
          t = String(t || '').trim();
          return /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}\.000Z$/.test(t)
            ? { iso: t, layer: sat.layer } : walk();
        }, function () { return walk(); });
      if (!(REC && sat.shade)) return mask;
      /* Live's shading picture is asked for by ITS OWN newest published frame.
         abd floored the mask's time instead, assuming the picture is never later
         than the mask; it is — at 02:00 UTC 2026-12-16 the 02:00 mask was out and
         the 02:00 picture was not (sat.php 502), so every Meteosat and IODC tile
         fell back to unshaded and drew as one flat red block. */
      var pic = fetch(PROXY + '?s=eum&l=' + encodeURIComponent(sat.shade) + '&f=newest')
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) { t = String(t || '').trim(); return /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}\.000Z$/.test(t) ? t : null; },
              function () { return null; });
      return Promise.all([mask, pic]).then(function (r) {
        if (r[0]) _shadeT[sat.id] = r[1] ? shadeIso(r[1] < r[0].iso ? r[1] : r[0].iso, sat.shadeStep || 10) : null;
        return r[0];
      });
    }
    return walk();

    function walk() {
    var step = sat.daily ? 86400000 : sat.step * 60000;
    /* TODAY'S POLAR MOSAIC IS INCOMPLETE. It is assembled swath by swath as the
       orbits come in, so the longitudes the satellite has not crossed yet are
       simply absent — rendered at z3 it left Europe, Africa and Asia black while
       the Americas were full. A probe at one point cannot detect this because
       the gap is REGIONAL, not global. Start a day back, where every longitude
       has been covered. */
    var start = Math.floor(Date.now() / step) * step - (sat.daily ? step : 0);
    /* Himawari's only GIBS colour product is REFLECTED SUNLIGHT, so after dark
       it publishes nothing at all and the Pacific goes bare — measured, the
       whole right-hand third of a z3 world mosaic. Its clean-infrared layer is
       published around the clock. Try the daylight layer across the whole window
       first, so a lit disc is never given up in favour of infrared. */
    var layers = sat.alt ? [sat.layer, sat.alt] : [sat.layer];
    var li = 0, k = 0;

    function tryOne() {
      if (k >= MAX_STEPS) {
        if (li + 1 < layers.length) { li++; k = 0; return tryOne(); }
        return null;
      }
      var lay = layers[li];
      var iso = stamp(sat, start - (k++) * step);
      return fetch(probeUrl(sat, iso, lay))
        .then(function (r) { return r.ok ? r.blob() : null; })
        .then(function (b) {
          return (b && b.size > EMPTY_MAX) ? { iso: iso, layer: lay } : tryOne();
        }, function () { return tryOne(); });
    }
    return Promise.resolve().then(tryOne);
    }
  }

  /* ------------------------------------------------------------ map plumbing */

  function dropOne(sat) {
    for (var k = 0; k < PARTS; k++) {
      var id = ids(sat, k);
      if (_map.getLayer(id.lyr)) _map.removeLayer(id.lyr);
      if (_map.getSource(id.src)) _map.removeSource(id.src);
    }
  }

  /* ------------------------------------------------------------------ extent
     A raster layer cannot vary per pixel, so where two discs overlap the only
     control is which one is allowed to draw there. `span` alone is not enough:
     every disc is smeared and dark at its limb, and the disc whose limb it is
     was painting OVER a neighbour's crisp near-nadir pixels — Meteosat at 70
     degrees off nadir sat on top of GOES-East all the way across the Atlantic,
     which is the band of mismatched patches this replaced.

     So each disc is CLIPPED AT THE MIDPOINT BETWEEN ITS NADIR AND THE NEXT
     SATELLITE'S. Every longitude is then drawn by whichever satellite sees it
     most squarely, the extents do not overlap at all, and paint order stops
     mattering. Where there is no neighbour the disc keeps its own `span`, so
     the honest gap stays a gap.

     A range that crosses the antemeridian is SPLIT INTO TWO BOXES rather than
     widened to the whole world. Widening is what made GOES-West paint Asia and
     the Indian Ocean with limb smear it cannot see — the opposite of the gap
     that was chosen deliberately. Two sources with real bounds ask for exactly
     the tiles that exist; there is no seam, because both halves are the same
     template at the same resolution and MapLibre butts them at 180. */
  function wrap180(d) { return ((d + 540) % 360) - 180; }

  /* A geostationary view reaches about 81 degrees of arc before the surface
     goes over the horizon. `span` is a QUALITY cutoff well inside that, so
     between two satellites the midpoint always wins even where it is a little
     wider than either span: Meteosat's 70 and Himawari's 70 fall 0.7 degrees
     short of meeting, which left a blank hairline down 70.7E from pole to pole.
     `span` is what a disc uses on a side where it has NO neighbour, which is
     where the honest gap belongs. */
  var HORIZON = 81;

  /* QUALITY DECIDES BOTH THE STACK AND THE EXTENT.
     Two true-colour discs are equally good, so where they overlap the midpoint
     between their nadirs wins: every longitude is drawn by whichever satellite
     sees it most squarely, and neither puts its smeared limb over the other's
     near-nadir pixels.
     A GREYSCALE disc is not equal. GIBS publishes no true-colour product for
     Himawari at all (verified against WMTSCapabilities), so the Pacific slot can
     only be infrared — but there is no reason for it to show anywhere a colour
     disc can reach. It is therefore given its FULL HORIZON and painted
     UNDERNEATH, so the colour discs cover it back to the limit of what they can
     see and the grey survives only in the band nothing else reaches (70E-153E).
     That is the smallest greyscale area the available products allow. */
  function tier(sat) { return sat.grey ? 1 : 0; }

  /* Worst first: MapLibre draws in the order layers are added, so the better
     picture is added last and sits on top. */
  function paintOrder() {
    return SATS.slice().sort(function (a, b) { return tier(b) - tier(a); });
  }

  function extentOf(sat) {
    /* A disc is only clipped against others of its OWN quality. Clipping the
       grey disc at the midpoint too would leave it showing beside a colour disc
       that could have covered it. */
    var reach = (tier(sat) > 0) ? HORIZON : (sat.span || HORIZON);
    var w = -reach, e = reach, i, d, m;
    var haveW = false, haveE = false;
    for (i = 0; i < SATS.length; i++) {
      if (SATS[i] === sat || tier(SATS[i]) !== tier(sat)) continue;
      d = wrap180(SATS[i].lon - sat.lon);
      if (d > 0) {
        m = Math.min(d / 2, HORIZON);
        if (!haveE || m < e) { e = m; haveE = true; }
      } else if (d < 0) {
        m = Math.max(d / 2, -HORIZON);
        if (!haveW || m > w) { w = m; haveW = true; }
      }
    }
    /* A fixed seam overrides the midpoint (Live, 2026-12-16): see Satellite's
       IODC / Himawari entries for why 70E. */
    if (sat.seamW != null) w = wrap180(sat.seamW - sat.lon);
    if (sat.seamE != null) e = wrap180(sat.seamE - sat.lon);
    return [sat.lon + w, sat.lon + e];
  }

  /* One or two [w,s,e,n] boxes, west to east. */
  function boxesOf(sat) {
    var x = extentOf(sat), w = x[0], e = x[1];
    if (e - w >= 360) return [[-180, -85, 180, 85]];
    if (w < -180) return [[-180, -85, e, 85], [w + 360, -85, 180, 85]];
    if (e > 180) return [[-180, -85, e - 360, 85], [w, -85, 180, 85]];
    return [[w, -85, e, 85]];
  }

  function addOne(sat, iso, layer, beforeId) {
    dropOne(sat);
    /* EUMETSAT TILES ARE 512, NOT 256. Every one of them is a separate PHP
       process on shared hosting fetching a fresh render, and a cold tile is
       seconds — a first paint of the Meteosat disc at 256 was ~75s of queued
       requests. Quartering the count is the single biggest lever available
       without giving up the disc. GIBS stays at 256: those are pre-cut cached
       tiles straight from their CDN and cost nothing to ask for. */
    var px = (sat.svc === 'eum') ? 512 : 256;
    registerProtocol();
    if (sat.svc === 'cira') registerGeoProtocol();
    /* Absolute URL first: the protocol handler strips the scheme and fetches
       what remains, and a relative '/sat.php' would not survive that. */
    var tpl = (sat.svc === 'cira') ? null : template(sat, iso, layer, px);
    var origin = (window.location && window.location.origin) || '';
    if (tpl && tpl.charAt(0) === '/' && origin) tpl = origin + tpl;
    var boxes = boxesOf(sat), k;
    /* The infrared alternate arrives in the palette Now decodes to temperature:
       a grey ramp for warm scenes with COLOUR for tops colder than about -12C.
       Beside four true-colour discs that reads as rainbow confetti. MapLibre
       desaturates a raster source itself — no pixel access, no canvas, no second
       decoder. It is not free: the coldest tops are dark blues, so greying them
       makes storm cores darker than the cloud around them rather than brighter.
       That is a presentation compromise on 8% of pixels (measured on a live
       frame), taken because the alternative is confetti. */
    var paint = { 'raster-opacity': 1, 'raster-fade-duration': 0 };
    if (sat.grey || (layer && layer !== sat.layer)) paint['raster-saturation'] = -1;

    for (k = 0; k < boxes.length; k++) {
      var id = ids(sat, k);
      _map.addSource(id.src, {
        type: 'raster',
        tiles: [(sat.svc === 'cira')
                  ? GEO_SCHEME + '://' +
                    (_ciraSat[sat.id] && _ciraSat[sat.id] !== 'himawari' ? _ciraSat[sat.id] + '/' : '') +
                    _ciraT[sat.id] + '/' +
                    extentOf(sat).map(function (v) { return v.toFixed(2); }).join('/') + '/{z}/{x}/{y}'
                  : (_protoReady ? SCHEME + '://' : '') + tpl],
        tileSize: px,
        /* Stop MapLibre asking past the source's real resolution — beyond this
           it stretches the last tile, which is correct and free. Without it
           every zoom-in fires a fresh round of requests that can only 404. */
        maxzoom: zmaxOf(sat, layer),
        bounds: boxes[k],
        attribution: sat.credit || CREDIT
      });
      _map.addLayer({ id: id.lyr, type: 'raster', source: id.src, paint: paint,
                      minzoom: Math.max(PIC_MIN_ZOOM, sat.minZoom || 0),
                      maxzoom: sat.maxZoom || 24,
                      layout: { visibility: _hidden ? 'none' : 'visible' } },
                    beforeId && _map.getLayer(beforeId) ? beforeId : undefined);
    }
  }

  function removeAll() {
    if (!_map) return;
    dropOne(BASE);   /* unconditional: it may be left over from a previous build */
    dropVeil();
    for (var i = 0; i < SATS.length; i++) dropOne(SATS[i]);
  }

  /* EACH SATELLITE IS DRAWN AS SOON AS ITS FRAME IS FOUND. This used to wait
     for every disc (Promise.all) and then add them all at once. Measured
     2026-11-10: NASA's discs and CIRA's resolve in ~1 s, but Meteosat's colour
     frame lookup took 27.5 s (EUMETSAT is slow to render a brand-new frame the
     first time anyone asks: the newest slot came back 502 after 16.7 s through
     sat.php, the one before took 10.8 s) — so the whole world waited ~30 s and
     then flooded in. Now only Meteosat's own disc waits for Meteosat.
     PAINT ORDER IS KEPT: each disc is inserted below the first disc already on
     the map that comes after it in paintOrder(), so the overlap winner is the
     same whatever order the frames arrive in.
     A refresh replaces each disc in place as its new frame lands (addOne drops
     that disc's own layers first), so the others never blank; discs whose frame
     could not be found this time are dropped at the end, as before. */
  var _buildGen = 0;
  function build() {
    _busy = true; announce();
    var gen = ++_buildGen;
    _veilMs = Date.now();
    var all = USE_BASE ? [BASE].concat(paintOrder()) : paintOrder();
    var times = {}, layers = {}, any = false;
    _err = '';

    function beforeOf(idx) {
      for (var j = idx + 1; j < all.length; j++) {
        var id = ids(all[j], 0).lyr;
        if (_map.getLayer(id)) return id;
      }
      return undefined;
    }

    return Promise.all(all.map(function (sat, idx) {
      return newestFrame(sat).then(function (f) {
        if (gen !== _buildGen || !_on || !_map) return { sat: sat, f: null, stale: true };
        if (f) {
          times[sat.id] = f.iso; layers[sat.id] = f.layer; any = true;
          addOne(sat, f.iso, f.layer, beforeOf(idx));
          /* the caption follows each arrival */
          _times[sat.id] = f.iso; _layers[sat.id] = f.layer;
          announce();
        }
        return { sat: sat, f: f };
      }, function () { return { sat: sat, f: null }; });
    })).then(function (res) {
      if (gen !== _buildGen) return any;
      if (!_on) { _busy = false; return any; }   /* switched off meanwhile */
      _times = times; _layers = layers; _missing = [];
      for (var i = 0; i < res.length; i++) {
        if (res[i].f) continue;
        dropOne(res[i].sat);
        /* The base going quiet is not worth naming in the caption — the live
           discs are what the user is looking at. */
        if (res[i].sat !== BASE && !res[i].stale) _missing.push(res[i].sat.name);
      }
      if (!any) _err = 'No satellite imagery available';
      _busy = false; announce();
      addVeil(gen);
      return any;
    }, function (e) {
      if (gen === _buildGen) { _busy = false; _err = String((e && e.message) || e); announce(); }
      return false;
    });
  }

  /* ------------------------------------------------------------- public API */

  /* SWITCHING MODES MUST NOT THROW THE TILES AWAY. Rebuilding means resolving
     every frame again and re-requesting every tile, so coming back to a picture
     that was on screen a moment ago costs seconds. If the sources are still
     there, just unhide them; the five-minute refresh keeps them current. */
  function built() {
    var i;
    for (i = 0; i < SATS.length; i++) {
      if (_map.getLayer(ids(SATS[i], 0).lyr)) return true;
    }
    return !!(_map.getLayer(ids(BASE, 0).lyr));
  }

  /* ARE THE PICTURES STILL ARRIVING? (user, 2026-12-11: on mobile data Pic
     took a while and said nothing.) shownTime() is known as soon as the frame
     LOOKUP answers, long before the tiles themselves land, and an empty region
     reads as clear sky. The map knows when a raster source has every visible
     tile (loaded or failed): until all of Pic's do, the strip shows its spinner.
     Watched on 'sourcedata' and 'idle', announcing only when the answer flips. */
  var _tilesWaiting = false, _watching = false;
  function tilesLoading() {
    if (!_on || !_map || _hidden) return false;
    var all = [BASE].concat(SATS), i, k, id;
    for (i = 0; i < all.length; i++) {
      for (k = 0; k < PARTS; k++) {
        id = ids(all[i], k).src;
        try { if (_map.getSource(id) && !_map.isSourceLoaded(id)) return true; } catch (e) {}
      }
    }
    return false;
  }
  function watchTiles() {
    if (_watching || !_map || typeof _map.on !== 'function') return;   /* test stand-ins have no events */
    _watching = true;
    var check = function () {
      var w = tilesLoading();
      if (w !== _tilesWaiting) { _tilesWaiting = w; announce(); }
    };
    _map.on('sourcedata', check);
    _map.on('dataloading', check);
    _map.on('idle', check);
  }

  function on(m) {
    _map = m || _map;
    if (!_map) return Promise.resolve(false);
    _on = true;
    watchTiles();
    if (built()) { show(); announce(); return Promise.resolve(true); }
    return build();
  }

  function eachLayer(fn) {
    var all = [BASE].concat(SATS), i, k, id;
    for (i = 0; i < all.length; i++) {
      for (k = 0; k < PARTS; k++) {
        id = ids(all[i], k).lyr;
        if (_map.getLayer(id)) { try { fn(id); } catch (e) {} }
      }
    }
    if (_map.getLayer(VEIL_ID)) { try { fn(VEIL_ID); } catch (e) {} }
  }

  function hide() {
    if (!_map) return;
    eachLayer(function (id) { _map.setLayoutProperty(id, 'visibility', 'none'); });
    _hidden = true;
  }

  function show() {
    if (!_map) return;
    eachLayer(function (id) { _map.setLayoutProperty(id, 'visibility', 'visible'); });
    _hidden = false;
  }

  function off() {
    _on = false;
    removeAll();
    _times = {}; _layers = {}; _missing = [];
    announce();
  }

  /* A newer frame is a NEW URL, so the source is rebuilt: MapLibre caches tiles
     by URL and would otherwise serve the old picture forever. Rebuilt layers
     must inherit the CURRENT visibility, or a refresh while Photo is hidden
     makes it reappear over Now. */
  function invalidate() {
    if (!_on || !_map) return Promise.resolve(false);
    return build();
  }

  /* THE AGE OF WHAT YOU ARE LOOKING AT, as Live's caption does (user,
     2026-11-18: Pic read "33 min ago" for the whole planet). The disc that is
     DRAWN at the centre of the view: the top-most disc in paint order whose
     extent (the strip of longitude it is allowed to paint) holds the centre and
     whose horizon reaches it. With nothing there (a pole, the base map only),
     the newest frame of any disc, as before. Live discs only — the daily base
     would report the picture as a day old. */
  function shownTime() {
    var c = null, order, i, sat, v, x, dl, cosc;
    try { c = _map && _map.getCenter(); } catch (e) { c = null; }
    if (c) {
      order = paintOrder();
      for (i = order.length - 1; i >= 0; i--) {                 /* top first */
        sat = order[i]; v = _times[sat.id];
        if (!v) continue;
        x = extentOf(sat);
        dl = wrap180(c.lng - sat.lon);
        if (dl < x[0] - sat.lon || dl > x[1] - sat.lon) continue;
        cosc = Math.cos(c.lat * Math.PI / 180) * Math.cos(dl * Math.PI / 180);
        if (cosc < Math.cos(HORIZON * Math.PI / 180)) continue;  /* past its horizon */
        return v;
      }
    }
    var best = null;
    for (i = 0; i < SATS.length; i++) {
      v = _times[SATS[i].id];
      if (v && (!best || v > best)) best = v;
    }
    return best;
  }

  return {
    version: '2026-12-15',
    CREDIT: CREDIT,
    on: on,
    off: off,
    isOn: function () { return _on; },
    hide: hide,
    show: show,
    isHidden: function () { return _hidden; },
    invalidate: invalidate,
    onFrame: function (fn) { if (typeof fn === 'function') _listeners.push(fn); },
    shownTime: shownTime,
    frames: function () {
      var a = [], k;
      for (k in _times) { if (Object.prototype.hasOwnProperty.call(_times, k)) a.push(_times[k]); }
      return a;
    },
    missing: function () { return _missing.slice(); },
    error: function () { return _err; },
    loading: function () { return _busy; },
    tilesLoading: tilesLoading,
    diagnose: function () {
      var out = [], i, all = USE_BASE ? [BASE].concat(SATS) : SATS.slice();
      for (i = 0; i < all.length; i++) {
        out.push({ sat: all[i].id,
                   layer: _layers[all[i].id] || null,
                   alt: !!(_layers[all[i].id] && _layers[all[i].id] !== all[i].layer),
                   iso: _times[all[i].id] || null,
                   onMap: !!(_map && _map.getLayer(ids(all[i], 0).lyr)) });
      }
      return { on: _on, busy: _busy, missing: _missing.slice(),
               shown: shownTime(), error: _err, slots: out };
    },
    _sats: function () { return USE_BASE ? [BASE].concat(SATS) : SATS.slice(); },
    _wms: wms,
    _geosPx: geosPx,
    minZoom: PIC_MIN_ZOOM,
    _GEOS: GEOS,
    _template: template,
    _recolour: REC,
    _tileHasDay: tileHasDay,
    _extentOf: extentOf,
    shadeStats: K.shadeStats || null,
    _VEIL: VEIL,
    _veilTile: veilTile
  };
  }   /* makeSatLayer */

  /* Pic: the satellite pictures, at field zoom (all settings are the defaults). */
  window.Imagery = makeSatLayer({});

  /* LIVE MAP — RETIRED 2026-12-16 (user: zoomed out "patchy, unreliable,
     amateur"; Live is now Pic alone). The second instance, window.Satellite,
     drew NOAA cloud thickness (GOES/Himawari) and EUMETSAT masks shaded by
     MTG's picture, daylight only, under a generated night veil, from zoom 5.
     Its configuration is kept below, commented out, so it can come back; the
     engine options it used (recolour, dayOnly, shade, the veil) stay in
     makeSatLayer, unused by Pic. Full story: HANDOFF.md, change log abc..abh. */
/*
  /* LIVE (Map): HOW MUCH CLOUD, NOT JUST WHETHER (2026-12-15, build abd).
     The yes/no masks of aba painted thin high cloud and the gaps between small
     clouds the same solid rust as a thick deck (user: "very thin cloud is as
     red as thick stuff"). Tested the same day against the satellite photos:
       - GOES-East/West and Himawari: NOAA's CLOUD THICKNESS (optical depth,
         CLAVR-x via SLIDER, 2 km, ~1 h old). Over the Marshall Islands it
         followed the photo closely; the mask painted 67% of the box, thickness
         38%. Measured in reflected sunlight, so daytime only.
       - Meteosat 0 deg and IODC: EUMETSAT publishes no thickness. Its yes/no
         mask (15-min) is SHADED BY HOW WHITE the cloud is in MTG's own
         GeoColour picture of the same moment. Checked where GOES and Meteosat
         overlap (tropical Atlantic, 13:00 UTC): median thickness rose 1.8 ->
         3.0 -> 4.7 -> 10.7 across the four quarters of that shade. Weak spot:
         over desert and snow, which are white already, thin cloud reads
         stronger than it is; Pic is the check there.
     BOTH ARE PUT ON ONE SCALE, so a given cloud looks the same either side of a
     seam: thickness grade = ln(1 + tau) / ln(16), which maps those four
     Atlantic medians onto the four whiteness quarters (0.37 0.50 0.63 0.89 vs
     0.125 0.375 0.625 0.875 — close above the bottom quarter).
     DAYLIGHT ONLY (user: night is irrelevant for eclipses): night tiles are
     not fetched, night pixels are not drawn.
     Rust, not white: white vanished on the Street and Topo maps (aba). * /
  var RUST = [198, 74, 58], A_MIN = 40, A_SPAN = 170;
  function cloudPx(g) {
    g = g < 0 ? 0 : g > 1 ? 1 : g;
    return [RUST[0], RUST[1], RUST[2], Math.round(A_MIN + A_SPAN * g)];
  }
  /* SLIDER's colour table for cloud optical thickness, read off its own colour
     bar (/data/color_bar/<sat>/color_bar_1920_cloud_optical_thickness_cira_
     clavr-x_and_cloud_effective_radius_cira_clavr-x.png, identical for GOES and
     Himawari): 0-150, linear. Fine steps below 30, where the shading lives. * /
  var COT_BAR = [
    [164,109,169,0],[163,108,169,0.5],[161,108,170,1],[157,107,172,1.5],[154,106,174,2],
    [150,104,176,2.5],[146,103,178,3],[143,102,180,3.5],[142,101,180,4],[139,100,182,4.5],
    [135,99,184,5],[132,98,186,5.5],[128,97,188,6],[124,95,190,6.5],[123,94,190,7],
    [121,94,191,7.5],[117,93,193,8],[113,91,195,8.5],[110,90,197,9],[106,89,199,9.5],
    [103,88,199,10],[102,87,201,10.5],[99,86,203,11],[95,85,205,11.5],[92,84,207,12],
    [88,82,209,12.5],[84,81,210,13],[81,80,211,13.5],[81,80,212,14],[77,79,214,14.5],
    [73,77,216,15],[70,76,218,15.5],[66,75,220,16],[62,73,221,16.5],[62,73,222,17],
    [59,72,224,17.5],[55,71,226,18],[52,70,228,18.5],[48,68,230,19],[44,67,231,19.5],
    [41,66,232,20],[41,66,233,20.5],[37,64,235,21],[33,63,237,21.5],[30,62,239,22],
    [26,61,241,22.5],[22,59,242,23],[22,59,243,23.5],[19,58,245,24],[15,57,247,24.5],
    [11,55,249,25],[8,54,251,25.5],[4,53,253,26],[3,52,253,26.5],[0,51,255,27],[0,55,255,27.5],
    [0,59,255,28],[0,63,255,28.5],[0,67,255,29],[0,69,255,29.5],[0,71,255,30],[0,91,255,32.5],
    [0,107,255,35],[0,123,255,37.5],[0,139,255,40],[0,158,255,42.5],[0,175,255,45],
    [0,191,255,47.5],[0,207,255,50],[0,223,255,52.5],[0,243,255,55],[0,255,255,57.5],
    [15,255,239,60],[31,255,223,62.5],[50,255,203,65],[67,255,187,67.5],[83,255,171,70],
    [99,255,155,72.5],[115,255,137,75],[135,255,119,77.5],[151,255,103,80],[167,255,87,82.5],
    [186,255,67,85],[203,255,51,87.5],[219,255,35,90],[235,255,19,92.5],[251,255,2,95],
    [255,239,0,97.5],[255,223,0,100],[255,207,0,102.5],[255,191,0,105],[255,171,0,107.5],
    [255,155,0,110],[255,139,0,112.5],[255,123,0,115],[255,106,0,117.5],[255,87,0,120],
    [255,71,0,122.5],[255,55,0,125],[255,36,0,127.5],[255,19,0,130],[255,3,0,132.5],
    [241,0,0,135],[224,0,0,137.5],[202,0,0,140],[184,0,0,142.5],[167,0,0,145],[149,0,0,147.5],
    [131,0,0,150]
  ];
  var _cotCube = null;      /* 5-bit RGB -> tau, built on first use * /
  function cotOf(r, g, b) {
    if (!_cotCube) {
      _cotCube = new Float32Array(32768);
      for (var R = 0; R < 32; R++) for (var G = 0; G < 32; G++) for (var B = 0; B < 32; B++) {
        var r8 = R * 8 + 4, g8 = G * 8 + 4, b8 = B * 8 + 4, bi = 0, bd = 1e9;
        for (var k = 0; k < COT_BAR.length; k++) {
          var c = COT_BAR[k], dd = (c[0] - r8) * (c[0] - r8) + (c[1] - g8) * (c[1] - g8) + (c[2] - b8) * (c[2] - b8);
          if (dd < bd) { bd = dd; bi = k; }
        }
        _cotCube[(R << 10) | (G << 5) | B] = COT_BAR[bi][3];
      }
    }
    return _cotCube[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
  }
  var LN16 = Math.log(16);
  /* `src` says which kind of tile the pixel came from, because the colours
     overlap: EUMETSAT's clear sea is pure blue, and blue is also mid-range
     thickness on SLIDER's scale.
       'eum': EUMETSAT mask — white (255,255,255) = cloud, green (0,192,0) =
              clear land, blue (0,0,255) = clear sea, transparent = off disc.
              `ph` is the same pixel of MTG's GeoColour picture, or null.
       'geo': SLIDER thickness — transparent = clear, any colour = cloud. * /
  /* How much EUMETSAT cloud had no picture to shade it (drawn flat). Read by
     the tests and by Satellite.diagnose(); flat cloud is the failure the user
     saw at 02:00 on 2026-12-16, so it is counted, not guessed. * /
  var SHADE_STATS = { shaded: 0, flat: 0 };
  function liveRecolour(r, g, b, a, ph, src) {
    if (a < 128) return null;                              /* clear / off disc     * /
    if (src === 'eum') {
      if (r < 200 || g < 200 || b < 200) return null;     /* green / blue: clear  * /
      if (!ph || ph[3] < 128) { SHADE_STATS.flat++; return cloudPx(1); }   /* no picture * /
      SHADE_STATS.shaded++;
      return cloudPx((Math.min(ph[0], ph[1], ph[2]) / 255 - 0.2) / 0.6);
    }
    return cloudPx(Math.log(1 + cotOf(r, g, b)) / LN16);
  }
  window.Satellite = makeSatLayer({
    shadeStats: SHADE_STATS,
    /* FIELD ZOOM ONLY (user, 2026-12-16 02:49: zoomed out it looked "patchy,
       unreliable, amateur"). The globe stitches five satellites, two kinds of
       measurement and frames up to an hour apart, and the joins show however
       they are tuned. From zoom 5 (about 57 deg of longitude across a desktop
       screen, 17 on a phone) the view is usually one satellite. User: "not
       too close". Map is for cloud at a spot, which is a zoomed-in question. * /
    prefix: 'live', scheme: 'smtile', geoScheme: 'smgeo', minZoom: 5, dayOnly: true,
    ciraProduct: 'cloud_optical_thickness_cira_clavr-x', ciraZmax: 2,
    credit: 'Cloud: \u00a9 EUMETSAT ' + new Date().getUTCFullYear() +
            ' \u00b7 NOAA CLAVR-x via CIRA/RAMMB SLIDER',
    recolour: liveRecolour,
    sats: [
      { id: 'goes-west', name: 'GOES-West', lon: -137.0, svc: 'cira', step: 10,
        layer: 'goes-18/cloud_thickness', slider: ['goes-18'], zmax: 7, span: 70 },
      { id: 'goes-east', name: 'GOES-East', lon: -75.0,  svc: 'cira', step: 10,
        layer: 'goes-19/cloud_thickness', slider: ['goes-19'], zmax: 7, span: 70 },
      { id: 'mtg',       name: 'Meteosat',  lon: 0.0,    svc: 'eum',  step: 15,
        layer: 'msg_fes:clm', span: 70, shade: 'mtg_fd:rgb_geocolour', shadeStep: 10 },
      /* IODC hands over to Himawari at 70E, not at the midpoint (93E): its
         cloud is shaded by MTG's picture, and MTG cannot see that far east —
         measured 2026-12-15 09:00, MTG GeoColour covers 100% of latitudes to
         60E, 96% at 65E, 88% at 70E, 69% at 75E, none at 80E. Beyond the
         picture the cloud had nothing to shade it and drew as one flat block
         (user, 02:00). Himawari's measured thickness takes 70-93E instead; its
         own quality limit (span 70) is 70.7E. * /
      { id: 'iodc',      name: 'Meteosat IODC', lon: 45.5, svc: 'eum', step: 15,
        layer: 'msg_iodc:clm', span: 55, shade: 'mtg_fd:rgb_geocolour', shadeStep: 10, seamE: 70 },
      { id: 'himawari',  name: 'Himawari',  lon: 140.7,  svc: 'cira', step: 10,
        layer: 'himawari/cloud_thickness', slider: ['himawari'], zmax: 7, span: 70, seamW: 70 }
    ]
  });
*/
}());
