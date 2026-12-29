<?php
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        sat.php
 *      #######################.........       Same-origin proxy for live
 *     #########################.........      satellite imagery.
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
/* sat.php — same-origin satellite imagery proxy for followtheshadow.com
 *
 * WHY THIS EXISTS. Now reads pixels out of the imagery to decode infrared into a
 * temperature, and reading pixels cross-origin requires the provider to send
 * access-control-allow-origin. On 2026-08-20 EUMETSAT stopped sending it on
 * GetMap: the byte-identical URL that carried the header the previous evening
 * returned none, on every endpoint, with and without an Origin header. Nothing
 * client-side can conjure it back, and central Africa went blank in Now.
 *
 * Fetched from followtheshadow.com this file is SAME-ORIGIN, so the browser
 * never applies CORS. What the upstream sends, or stops sending, is irrelevant.
 *
 * IT TAKES WMS PARAMETERS, NOT A URL. Two earlier shapes were refused by
 * Bluehost's mod_security before ever reaching PHP — a full URL in ?u= (it
 * matches on the scheme) and a long base64 blob in ?q= (it matches on the
 * opaque payload; a short ?q=abc passed, so it was the blob, not the file).
 * Ordinary short parameters look like ordinary traffic. They also mean this
 * CANNOT be aimed anywhere: the host and path are chosen here, not supplied.
 *
 * NOT a tile server: no ingest, no reprojection, no storage beyond a file cache.
 */

$SERVICES = array(
  'eum'  => 'https://view.eumetsat.int/geoserver/wms',
  'gibs' => 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi'
);

/* Layers must be named explicitly. An arbitrary LAYERS value would let anyone
   use this to trawl either service through your domain. */
$LAYERS = array(
  'mtg_fd:ir105_hrfi',
  'mtg_fd:rgb_geocolour',
  'msg_iodc:ir108',
  'msg_iodc:rgb_natural',
  'msg_fes:clm',          /* Live's official cloud masks (2026-12-15): Meteosat 0 deg */
  'msg_iodc:clm',         /*   and Indian Ocean; 15-min cadence, categorical PNG       */
  'GOES-East_ABI_Band13_Clean_Infrared',
  'GOES-West_ABI_Band13_Clean_Infrared',
  'Himawari_AHI_Band13_Clean_Infrared',
  'GOES-East_ABI_GeoColor',
  'GOES-West_ABI_GeoColor',
  'Himawari_AHI_Band3_Red_Visible_1km'
);

function bad($code, $msg) { http_response_code($code); header('Content-Type: text/plain'); exit($msg); }

/* ── s=cira — CIRA RAMMB SLIDER, true-colour Himawari GeoColor (2026-10-31) ──
   GIBS has no true-colour Himawari, SLIDER does. Its tiles are in the
   satellite's own fixed-grid view, NOT Mercator; js/cloud-photo.js reprojects
   them. SLIDER sends no CORS header, hence this proxy.
   Fixed allowlist again: one satellite, one product, numeric z/r/c only.
     sat.php?s=cira&f=newest            -> newest frame, 14 digits, as text
     sat.php?s=cira&t=YYYYMMDDhhmmss&z=0..4&r=&c=  -> one 688-px tile
   Tiles arrive as ~1 MB PNGs; if GD is present they are re-encoded as JPEG
   (~6x smaller). Space is black either way and the client masks it. */
if (isset($_GET['s']) && $_GET['s'] === 'cira') {
  $CIRA = 'https://slider.cira.colostate.edu/data';
  /* SATELLITE ALLOWLIST (2026-12-15): Meteosat-12 joins Himawari, so Pic's
     Meteosat disc comes from SLIDER's pre-cut tiles instead of EUMETSAT's
     on-demand renders (~33 s for a cold 512-px tile, measured on the live site;
     SLIDER tiles are files). No `sat` = himawari, so existing clients are
     unchanged. Values: SLIDER key => highest z0-based level served for GeoColor
     (sector max_zoom_level minus the product's zoom_level_adjust, from
     define-products.js: 5 - 1, 5 - 1, 3 - 0). */
  /* PRODUCT ALLOWLIST (2026-12-15): Live is rebuilt on official cloud masks,
     and SLIDER carries NOAA's (CLAVR-x) for GOES-East/West and Himawari:
     2 km, zoom_level_adjust 2 => levels 0..2 (level 3 exists but is empty,
     probed). `p` absent = geocolor, so existing clients are unchanged.
     Masks stay PNG: their transparency IS the answer (clear = transparent). */
  $CIRA_PROD = array(
    'geocolor'                => array('himawari' => 4, 'meteosat-12' => 4, 'meteosat-0deg' => 3),
    'cloud_mask_cira_clavr-x' => array('goes-19' => 2, 'goes-18' => 2, 'himawari' => 2),
    /* Cloud thickness (optical depth), 2026-12-15: what Live's Map draws over
       the Americas and Asia-Pacific, faint where thin and strong where thick.
       Daytime only by nature (it is measured in reflected sunlight), which is
       all an eclipse needs. Same 2 km grid and levels as the mask. */
    'cloud_optical_thickness_cira_clavr-x' => array('goes-19' => 2, 'goes-18' => 2, 'himawari' => 2)
  );
  $PROD = isset($_GET['p']) ? (string) $_GET['p'] : 'geocolor';
  if (!isset($CIRA_PROD[$PROD])) bad(400, 'bad p');
  $CIRA_SATS = $CIRA_PROD[$PROD];
  $SAT = isset($_GET['sat']) ? (string) $_GET['sat'] : 'himawari';
  if (!isset($CIRA_SATS[$SAT])) bad(400, 'bad sat');
  /* Cache-name tag per product, so two products never share a file. Geocolor
     keeps its untagged names; the mask keeps 'mask_'. */
  $PTAGS = array('geocolor' => '', 'cloud_mask_cira_clavr-x' => 'mask_',
                 'cloud_optical_thickness_cira_clavr-x' => 'cot_');
  $PTAG = $PTAGS[$PROD];
  $dir = sys_get_temp_dir() . '/satcache';
  if (!is_dir($dir)) { @mkdir($dir, 0700, true); }
  $get = function ($u, $timeout) {
    $c = curl_init($u);
    curl_setopt_array($c, array(
      CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
      CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => $timeout,
      CURLOPT_USERAGENT => 'ShadowChaser/1.0 (+https://followtheshadow.com)'
    ));
    $b = curl_exec($c);
    $code = (int) curl_getinfo($c, CURLINFO_HTTP_CODE);
    $ct = (string) curl_getinfo($c, CURLINFO_CONTENT_TYPE);
    curl_close($c);
    return array($b, $code, $ct);
  };
  $tileUrl = function ($t, $z, $r, $c) use ($CIRA, $SAT, $PROD) {
    return $CIRA . '/imagery/' . substr($t, 0, 4) . '/' . substr($t, 4, 2) . '/' . substr($t, 6, 2)
         . '/' . $SAT . '---full_disk/' . $PROD . '/' . $t . '/' . sprintf('%02d', $z) . '/'
         . sprintf('%03d_%03d', $r, $c) . '.png';
  };

  if (isset($_GET['f']) && $_GET['f'] === 'newest') {
    $nkey = $dir . '/t_cira_' . $PTAG . $SAT;
    if (is_file($nkey) && (time() - filemtime($nkey)) < 240) {
      header('Content-Type: text/plain'); header('X-Sat-Cache: hit'); readfile($nkey); exit;
    }
    list($js, $code) = $get($CIRA . '/json/' . $SAT . '/full_disk/' . $PROD . '/latest_times.json', 15);
    $d = ($js !== false && $code === 200) ? json_decode($js, true) : null;
    $ts = ($d && isset($d['timestamps_int'])) ? $d['timestamps_int'] : array();
    /* Listed is not the same as fully cut: confirm the z0 tile exists. */
    for ($k = 0; $k < count($ts) && $k < 4; $k++) {
      $t = (string) $ts[$k];
      if (!preg_match('/^[0-9]{14}$/', $t)) continue;
      list($b, $code, $ct) = $get($tileUrl($t, 0, 0, 0), 20);
      if ($b !== false && $code === 200 && strpos($ct, 'image/') === 0 && strlen($b) > 1500) {
        @file_put_contents($nkey, $t, LOCK_EX);
        header('Content-Type: text/plain'); header('X-Sat-Cache: miss'); echo $t; exit;
      }
    }
    http_response_code(404); header('Content-Type: text/plain'); exit('none');
  }

  $t = isset($_GET['t']) ? $_GET['t'] : '';
  $z = isset($_GET['z']) ? (int) $_GET['z'] : -1;
  $r = isset($_GET['r']) ? (int) $_GET['r'] : -1;
  $c = isset($_GET['c']) ? (int) $_GET['c'] : -1;
  if (!preg_match('/^[0-9]{14}$/', $t)) bad(400, 'bad t');
  if ($z < 0 || $z > $CIRA_SATS[$SAT]) bad(400, 'bad z');
  $n = 1 << $z;
  if ($r < 0 || $r >= $n || $c < 0 || $c >= $n) bad(400, 'bad rc');

  $key = $dir . '/cira_' . $PTAG . ($SAT === 'himawari' ? '' : $SAT . '_') . $t . '_' . $z . '_' . $r . '_' . $c;
  if (is_file($key) && (time() - filemtime($key)) < 3600) {   /* frames are immutable */
    $raw = file_get_contents($key);
    header('Content-Type: ' . (substr($raw, 0, 2) === "\xFF\xD8" ? 'image/jpeg' : 'image/png'));
    header('Cache-Control: public, max-age=3600'); header('X-Sat-Cache: hit');
    echo $raw; exit;
  }
  list($b, $code, $ct) = $get($tileUrl($t, $z, $r, $c), 45);
  if ($b === false || $code < 200 || $code >= 300 || strpos($ct, 'image/') !== 0) {
    bad($code >= 400 ? $code : 502, 'upstream ' . $code);
  }
  if ($PROD === 'geocolor' && function_exists('imagecreatefromstring') && function_exists('imagejpeg')) {
    $im = @imagecreatefromstring($b);
    if ($im) {
      ob_start(); imagejpeg($im, null, 85); $j = ob_get_clean(); imagedestroy($im);
      if ($j) { $b = $j; $ct = 'image/jpeg'; }
    }
  }
  @file_put_contents($key, $b, LOCK_EX);
  header('Content-Type: ' . $ct);
  header('Cache-Control: public, max-age=3600'); header('X-Sat-Cache: miss');
  echo $b; exit;
}

$s = isset($_GET['s']) ? $_GET['s'] : '';
$l = isset($_GET['l']) ? $_GET['l'] : '';
$b = isset($_GET['b']) ? $_GET['b'] : '';
$t = isset($_GET['t']) ? $_GET['t'] : '';
$w = isset($_GET['w']) ? (int) $_GET['w'] : 0;
$h = isset($_GET['h']) ? (int) $_GET['h'] : 0;

if (!isset($SERVICES[$s]))              bad(400, 'bad s');
if (!in_array($l, $LAYERS, true))       bad(400, 'bad l');
$findOnly = (isset($_GET['f']) && $_GET['f'] === 'newest');
if (!$findOnly) {
  if (!preg_match('/^-?[0-9.]+,-?[0-9.]+,-?[0-9.]+,-?[0-9.]+$/', $b)) bad(400, 'bad b');
  if (!preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{3})?Z)?$/', $t)) bad(400, 'bad t');
  if ($w < 1 || $w > 2048 || $h < 1 || $h > 2048) bad(400, 'bad size');
}

/* ?f=newest — RESOLVE THE FRAME TIME SERVER-SIDE, and return it as text.
   The client used to probe eight candidate timestamps in parallel to find the
   newest published frame. Direct to GIBS that is one round trip and fine. Through
   this proxy it is eight PHP processes per satellite, sixteen for the two
   Meteosat discs, and shared hosting runs only a handful at once — so they
   queue, and Now took ~15s to draw. Done here it is ONE request, and the answer
   is cached, so the second viewer pays nothing.
   The client still fetches the image itself; this only answers "which frame". */
if (isset($_GET['f']) && $_GET['f'] === 'newest') {
  /* MSG products (IODC, and the 0-degree cloud mask) are every 15 min; MTG 10. */
  $step = ($s === 'eum' && strpos($l, 'msg_') === 0) ? 900 : 600;
  $ms   = ($s === 'eum') ? '.000Z' : 'Z';

  $ckey = $dirN = sys_get_temp_dir() . '/satcache';
  if (!is_dir($dirN)) { @mkdir($dirN, 0700, true); }
  $nkey = $dirN . '/t_' . sha1($s . '|' . $l);
  /* The cron warmer (sat-warm.php) passes refresh=<token> to skip the cached
     answer and re-resolve. Without it a run every 4 min found the previous run's
     answer still "fresh" (< 240 s), did nothing, and the answer then expired
     seconds later — misses for most of every other window (found 2026-11-11).
     The token is a random file the warmer creates beside this script, named
     .ht* so Apache never serves it; only something on this host can read it. */
  $force = false;
  if (isset($_GET['refresh'])) {
    $tf = __DIR__ . '/.htwarmtoken';
    $force = is_file($tf) && hash_equals(trim((string) @file_get_contents($tf)), (string) $_GET['refresh']);
  }
  if (!$force && is_file($nkey) && (time() - filemtime($nkey)) < 240) {
    header('Content-Type: text/plain');
    header('X-Sat-Cache: hit');
    readfile($nkey);
    exit;
  }
  /* "NONE" IS REMEMBERED TOO (2026-12-15). A layer with no recent frame took
     135 s to say so (8 slots x up to 20 s, measured on the live site), held one
     of shared hosting's few PHP processes the whole time, and the next visitor
     paid it again. Now the search stops after SEARCH_S, and a "none" is kept
     for NONE_TTL so everyone else hears it at once. The warmer's forced refresh
     still re-asks, so a layer that comes back is found within one cron run. */
  $SEARCH_S = 25; $NONE_TTL = 600;
  $nonekey = $nkey . '_none';
  if (!$force && is_file($nonekey) && (time() - filemtime($nonekey)) < $NONE_TTL) {
    header('Content-Type: text/plain');
    header('X-Sat-Cache: hit-none');
    http_response_code(404);
    exit('none');
  }
  $deadline = time() + $SEARCH_S;

  $now = (int) (floor(time() / $step) * $step);
  for ($k = 0; $k < 8 && time() < $deadline; $k++) {
    $iso = gmdate('Y-m-d\\TH:i:s', $now - $k * $step) . $ms;
    $try = $SERVICES[$s]
         . '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
         . '&LAYERS=' . rawurlencode($l)
         . '&STYLES=&CRS=EPSG%3A3857&FORMAT=image%2Fpng&TRANSPARENT=TRUE'
         . '&WIDTH=64&HEIGHT=32&BBOX=0%2C-1000000%2C1000000%2C1000000'
         . '&TIME=' . rawurlencode($iso);
    $c = curl_init($try);
    curl_setopt_array($c, array(
      CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
      CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => max(3, min(15, $deadline - time())),
      CURLOPT_USERAGENT => 'ShadowChaser/1.0 (+https://followtheshadow.com)'
    ));
    $bd = curl_exec($c);
    $ct2 = (string) curl_getinfo($c, CURLINFO_CONTENT_TYPE);
    curl_close($c);
    if ($bd !== false && strpos($ct2, 'image/') === 0 && strlen($bd) > 900) {
      @file_put_contents($nkey, $iso, LOCK_EX);
      @unlink($nonekey);
      header('Content-Type: text/plain');
      header('X-Sat-Cache: miss');
      echo $iso;
      exit;
    }
  }
  @file_put_contents($nonekey, 'none', LOCK_EX);
  header('Content-Type: text/plain');
  http_response_code(404);
  exit('none');
}

/* THE BOX IS NORMALISED TO WHOLE METRES before it is used anywhere, so the
   cache key does not depend on how a client happened to format its floats
   (MapLibre's tile corners carry ~10 digits of noise). A metre is ~1e-4 of a
   pixel at any zoom this serves. */
$b = implode(',', array_map(function ($v) { return sprintf('%.0f', round((float) $v)); },
                            explode(',', $b)));

$u = $SERVICES[$s]
   . '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
   . '&LAYERS=' . rawurlencode($l)
   . '&STYLES=&CRS=EPSG%3A3857&FORMAT=image%2Fpng&TRANSPARENT=TRUE'
   . '&WIDTH=' . $w . '&HEIGHT=' . $h
   . '&BBOX=' . rawurlencode($b)
   . '&TIME=' . rawurlencode($t);

/* A published frame is immutable — the same TIME always yields the same image —
   so caching costs nothing in accuracy and spares both your bandwidth and the
   upstream. 15 min is longer than any frame cadence but short enough that a
   mis-cached failure clears itself. */
$dir = sys_get_temp_dir() . '/satcache';
if (!is_dir($dir)) { @mkdir($dir, 0700, true); }
$key = $dir . '/' . sha1($u);
$TTL = 900;

/* PRUNE. Nothing else ever deletes these files, so the cache grew without limit
   in the host's temp folder. Every file is useless after its TTL (15 min for
   imagery, 4 min for ?f=newest answers), so on roughly one request in fifty,
   delete anything over an hour old. Cheap: one directory listing, now and then. */
if (mt_rand(1, 50) === 1) {
  foreach ((array) glob($dir . '/*') as $f) {
    if (is_file($f) && time() - @filemtime($f) > 3600) @unlink($f);
  }
}

if (is_file($key) && (time() - filemtime($key)) < $TTL) {
  header('Content-Type: image/png');
  header('Cache-Control: public, max-age=300');
  header('X-Sat-Cache: hit');
  readfile($key);
  exit;
}

/* ONE RETRY on an upstream 5xx that came back quickly enough. Measured
   2026-11-10: a brand-new Meteosat frame answered 502 after 16.7 s, and the same
   request minutes later took 2.8 s — the first render had warmed EUMETSAT. The
   retry gets that second answer instead of handing the browser a hole. Not
   after a timeout (status 0): that already used the whole budget. */
$t0 = microtime(true);
$fetchUp = function ($u, $timeout) {
  $ch = curl_init($u);
  curl_setopt_array($ch, array(
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS      => 3,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT        => $timeout,
    CURLOPT_USERAGENT      => 'ShadowChaser/1.0 (+https://followtheshadow.com)'
  ));
  $r = array(curl_exec($ch), (int) curl_getinfo($ch, CURLINFO_HTTP_CODE),
             (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE), curl_error($ch));
  curl_close($ch);
  return $r;
};
list($body, $code, $ct, $err) = $fetchUp($u, 45);
$tries = 1;
$spent = microtime(true) - $t0;
if (($body === false || $code >= 500) && $code !== 0 && $spent < 25) {
  list($body, $code, $ct, $err) = $fetchUp($u, (int) max(10, 45 - $spent));
  $tries = 2;
}
/* Upstream time and attempts, readable in the browser's DevTools (Timing tab)
   and with curl -D -. What is left of the total is this host's own share. */
header('Server-Timing: upstream;dur=' . round((microtime(true) - $t0) * 1000) . ', tries;dur=' . $tries);

if ($body === false || $code < 200 || $code >= 300) {
  bad($code >= 400 ? $code : 502, 'upstream ' . $code . ($err !== '' ? ' ' . $err : ''));
}

/* Only cache real imagery. A WMS ServiceException is a 200 with an XML body;
   caching one would pin the failure in place for the whole TTL. */
if (strpos($ct, 'image/') === 0 && strlen($body) > 1500) {
  @file_put_contents($key, $body, LOCK_EX);
}

header('Content-Type: ' . ($ct !== '' ? $ct : 'image/png'));
header('Cache-Control: public, max-age=300');
header('X-Sat-Cache: miss');
echo $body;
