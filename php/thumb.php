<?php
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        report.php
 *      #######################.........       Online check, and emails the
 *     #########################.........      owner when map tiles fail.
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
/* thumb.php — the per-eclipse link-preview image (2026-11-08, TODO §6 level 3).
   thumb.php?e=<cat_no> → a 1200x630 PNG: dark land, the eclipse in orange
   (central: the umbral path filled + centreline; partial: the visibility
   outline), the corona mark and the wordmark. Zoomed to the shape, which is
   fitted ABOVE a bottom strip kept for the wordmark.
   The outline is NOT computed here (the path engine is JavaScript): it comes
   from data/thumbs/<cat_no>.json, written by `data build tools/thumb_geometry.js`.
   Drawn ONCE per eclipse, on first request, then served from php/cache/thumbs/.
   Unknown or not-yet-built eclipse → 302 to the generic card. PHP 8.0 (Bluehost):
   imagefilledpolygon keeps its 4-argument form. Drawn at 2x and scaled down,
   because GD does not antialias filled polygons or thick lines. */

$e = isset($_GET['e']) ? $_GET['e'] : '';
$ROOT = dirname(__DIR__);
$generic = function () { header('Location: /icons/og-image.png', true, 302); exit; };
if (!preg_match('/^\d{1,5}$/', $e)) $generic();
$geomFile = $ROOT . '/data/thumbs/' . $e . '.json';
if (!is_file($geomFile)) $generic();

$cacheDir = __DIR__ . '/cache/thumbs';
$cacheFile = $cacheDir . '/' . $e . '.png';
$send = function ($f) {
  header('Content-Type: image/png');
  header('Cache-Control: public, max-age=2592000');
  header('Content-Length: ' . filesize($f));
  readfile($f); exit;
};
if (is_file($cacheFile) && filemtime($cacheFile) >= filemtime($geomFile)) $send($cacheFile);

$g = json_decode(file_get_contents($geomFile), true);
if (!is_array($g) || !isset($g['t'])) $generic();
$partial = ($g['t'] === 'P');

/* Segments, each unwrapped across the dateline so a path that crosses it stays
   one piece; land is drawn three times (-360, 0, +360) to sit under it. */
$unwrap = function ($seg) {
  $o = array(); $prev = null; $off = 0;
  foreach ($seg as $p) {
    $x = $p[0];
    if ($prev !== null) {
      while ($x + $off - $prev > 180) $off -= 360;
      while ($x + $off - $prev < -180) $off += 360;
    }
    $o[] = array($x + $off, $p[1]); $prev = $x + $off;
  }
  return $o;
};
$S = function ($k) use ($g, $unwrap) {
  $o = array();
  if (isset($g[$k])) foreach ($g[$k] as $s) if (count($s) > 1) $o[] = $unwrap($s);
  return $o;
};
$shape = $partial ? $S('l') : $S('c');
if (!$shape) $generic();
$north = $S('n'); $south = $S('s');

/* Keep every segment in one longitude window, near the first. */
$ref = $shape[0][0][0];
$shift = function (&$segs) use ($ref) {
  foreach ($segs as &$s) {
    $m = 0; foreach ($s as $p) $m += $p[0]; $m /= count($s);
    $d = 0; while ($m + $d - $ref > 180) $d -= 360; while ($m + $d - $ref < -180) $d += 360;
    if ($d) foreach ($s as &$p) $p[0] += $d;
    unset($p);
  }
  unset($s);
};
$shift($shape); $shift($north); $shift($south);

/* Drawing clamps at 85 (land reaches the frame edge, no dark band); FRAMING
   clamps at 72, so a partial zone that covers a pole does not shrink the map
   to fit a pole Mercator cannot show — its polar run sits at or past the edge. */
$merc = function ($lat) { $lat = max(-85, min(85, $lat)); return log(tan(M_PI / 4 + deg2rad($lat) / 2)); };
$mercF = function ($lat) use ($merc) { return $merc(max(-72, min(72, $lat))); };
$W = 1200; $H = 630; $K = 2;
/* THE LOGO STRIP (2026-11-18, user: "the logo on the preview is not very clear").
   Previews are shown at about half size, so a 64-px mark ended up ~30 px wide
   and its rays blurred into a smudge. Mark and wordmark are now 1.45x as big;
   $RES, the strip kept clear for them below the map, grows to match.
   CHANGING THE LOOK: delete php/cache/thumbs/ on the server afterwards, or the
   old pictures keep being served (each is drawn once, then cached). */
$MK = 92; $TS = 55; $MG = 36;                     /* mark px, text px, margin */
$RES = $MK + $MG + 14;
$w0 = 1e9; $e0 = -1e9; $yb = 1e9; $yt = -1e9;
foreach ($shape as $s) foreach ($s as $p) {
  $w0 = min($w0, $p[0]); $e0 = max($e0, $p[0]);
  $y = $mercF($p[1]); $yb = min($yb, $y); $yt = max($yt, $y);
}
$cx = ($w0 + $e0) / 2;
/* WHOLE-WORLD MODE: an outline 330°+ wide (1,830 of 11,898 — partial zones
   around a pole) is cut off by any window. Show one full world centred on the
   outline's circular-mean longitude, wrap every point into it and break a
   segment wherever the wrap makes it jump across the frame. */
if ($e0 - $w0 >= 330) {
  $sx = 0; $sy = 0;
  foreach ($shape as $s) foreach ($s as $p) { $sx += cos(deg2rad($p[0])); $sy += sin(deg2rad($p[0])); }
  $cx = rad2deg(atan2($sy, $sx));
  $wrapSegs = function ($segs) use ($cx) {
    $out = array();
    foreach ($segs as $s) {
      $cur = array(); $prev = null;
      foreach ($s as $p) {
        $x = $p[0]; while ($x < $cx - 180) $x += 360; while ($x >= $cx + 180) $x -= 360;
        if ($prev !== null && abs($x - $prev) > 180) { if (count($cur) > 1) $out[] = $cur; $cur = array(); }
        $cur[] = array($x, $p[1]); $prev = $x;
      }
      if (count($cur) > 1) $out[] = $cur;
    }
    return $out;
  };
  $shape = $wrapSegs($shape); $north = $wrapSegs($north); $south = $wrapSegs($south);
  $w0 = $cx - 180 / 1.10; $e0 = $cx + 180 / 1.10;   /* exactly one world wide after the margin */
}
$needY = ($yt - $yb) / 2 * 1.10 * $H / ($H - $RES);
$needX = min(180, ($e0 - $w0) / 2 * 1.10) / 360 * 2 * M_PI * $H / $W;
$span = max($needY, $needX, 0.15);
$ex = $span * $W / $H / (2 * M_PI) * 360;
$west = $cx - $ex; $east = $cx + $ex;
$yn = ($yb + $yt) / 2 + 2 * $span * (($H - $RES) / 2 / $H); $ys = $yn - 2 * $span;
/* Never frame past ±85° (the map has nothing there: a flat dark band). */
$lim = $merc(85);
if (2 * $span < 2 * $lim) {
  if ($ys < -$lim) { $yn += -$lim - $ys; $ys = -$lim; }
  if ($yn > $lim)  { $ys -= $yn - $lim; $yn = $lim; }
}
$P = function ($lon, $lat) use ($west, $east, $yn, $ys, $merc, $W, $H, $K) {
  return array((int) round(($lon - $west) / ($east - $west) * $W * $K),
               (int) round(($yn - $merc($lat)) / ($yn - $ys) * $H * $K));
};

$im = imagecreatetruecolor($W * $K, $H * $K);
imagealphablending($im, true);
imagefilledrectangle($im, 0, 0, $W * $K, $H * $K, imagecolorallocate($im, 14, 17, 22));
$landC = imagecolorallocate($im, 38, 44, 54);
$land = json_decode(file_get_contents($ROOT . '/data/thumbs/land.json'), true);
foreach (array(-360, 0, 360) as $dx) {
  if ($west > 180 + $dx || $east < -180 + $dx) continue;
  foreach ($land as $ring) {
    $pts = array(); $n = count($ring);
    for ($i = 0; $i < $n; $i += 2) { $q = $P($ring[$i] + $dx, $ring[$i + 1]); $pts[] = $q[0]; $pts[] = $q[1]; }
    if (count($pts) >= 6) @imagefilledpolygon($im, $pts, count($pts) / 2, $landC);
  }
}

$orange = imagecolorallocatealpha($im, 232, 93, 48, 0);
$draw = function ($segs, $th) use ($im, $P, $orange) {
  imagesetthickness($im, $th);
  foreach ($segs as $s) {
    $prev = null;
    foreach ($s as $p) {
      $q = $P($p[0], $p[1]);
      if ($prev) imageline($im, $prev[0], $prev[1], $q[0], $q[1], $orange);
      $prev = $q;
    }
    /* round the joints: a dot at every vertex hides the gaps thick GD lines leave */
    foreach ($s as $p) { $q = $P($p[0], $p[1]); imagefilledellipse($im, $q[0], $q[1], $th, $th, $orange); }
  }
  imagesetthickness($im, 1);
};
if ($partial) {
  $draw($shape, 5 * $K);
} else {
  /* the umbral path, filled: north limit out, south limit back */
  if ($north && $south) {
    $fill = imagecolorallocatealpha($im, 232, 93, 48, 27);
    $pts = array();
    foreach ($north[0] as $p) { $q = $P($p[0], $p[1]); $pts[] = $q[0]; $pts[] = $q[1]; }
    foreach (array_reverse($south[0]) as $p) { $q = $P($p[0], $p[1]); $pts[] = $q[0]; $pts[] = $q[1]; }
    if (count($pts) >= 6) @imagefilledpolygon($im, $pts, count($pts) / 2, $fill);
  }
  /* the centreline, fat, so a path only a few km wide still shows */
  $draw($shape, 6 * $K);
}

$out = imagecreatetruecolor($W, $H);
imagecopyresampled($out, $im, 0, 0, 0, 0, $W, $H, $W * $K, $H * $K);
imagedestroy($im);

/* corona mark + wordmark, drawn at final size */
imagealphablending($out, true);
$mark = @imagecreatefrompng($ROOT . '/icons/thumb-mark.png');
$my = $H - $MG - $MK;
if ($mark) { imagecopyresampled($out, $mark, $MG, $my, 0, 0, $MK, $MK, imagesx($mark), imagesy($mark)); imagedestroy($mark); }
$font = $ROOT . '/fonts/CormorantGaramond-Light-wordmark.ttf';
$gold = imagecolorallocate($out, 232, 201, 142);
if (function_exists('imagettftext') && is_file($font)) {
  $x = $MG + $MK + 0.28 * $MK; $size = $TS * 0.75;   /* px -> pt at GD's 96 dpi */
  $base = (int) round($my + $MK / 2 + 0.36 * $TS);     /* caps centred on the mark */
  foreach (str_split('FOLLOWTHESHADOW') as $ch) {
    $bb = imagettftext($out, $size, 0, (int) round($x), $base, $gold, $font, $ch);
    $x = $bb[2] + 0.12 * $TS;
  }
}

if (!is_dir($cacheDir)) @mkdir($cacheDir, 0755, true);
$tmp = $cacheFile . '.' . getmypid() . '.tmp';
if (@imagepng($out, $tmp, 6) && @rename($tmp, $cacheFile)) { imagedestroy($out); $send($cacheFile); }
@unlink($tmp);
header('Content-Type: image/png'); header('Cache-Control: public, max-age=3600');
imagepng($out); imagedestroy($out);
