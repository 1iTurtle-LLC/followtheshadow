<?php
/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        index.php
 *      #######################.........       Link previews that name the
 *     #########################.........      eclipse being shared.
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
/* ── Per-eclipse link previews ───────────────────────────────────────────
   Apache serves this before index.html for the front page. It sends index.html
   UNCHANGED except, when the address carries ?e=N, the preview tags name that
   eclipse ("Total solar eclipse · April 8, 2024"). Link robots run no JavaScript
   and never see the #… part, which is why the app also writes ?e=N (url.js
   pushState, share.js). The app itself never reads ?e=.
   index.html stays the file we edit; deleting this file reverts the site.
   Any failure (no ?e, unknown eclipse, tags edited away) → the generic card. */

$html = file_get_contents(__DIR__ . '/index.html');
header('Content-Type: text/html; charset=utf-8');
$e = isset($_GET['e']) ? $_GET['e'] : '';
if ($html === false || !preg_match('/^\d{1,5}$/', $e)) { echo $html; exit; }

/* Find the one flat {…} record with this cat_no, without decoding all 4.5 MB
   (a full json_decode costs ~200 ms and ~30 MB per request). */
$idx = @file_get_contents(__DIR__ . '/data/index.json');
$rec = null;
if ($idx !== false && preg_match('/"cat_no":' . $e . '(?:\.0+)?[,}]/', $idx, $m, PREG_OFFSET_CAPTURE)) {
  $at = $m[0][1];
  $a = strrpos(substr($idx, 0, $at), '{');
  $b = strpos($idx, '}', $at);
  if ($a !== false && $b !== false) $rec = json_decode(substr($idx, $a, $b - $a + 1), true);
}
if (!is_array($rec)) { echo $html; exit; }

$types  = array('T' => 'Total', 'A' => 'Annular', 'H' => 'Hybrid', 'P' => 'Partial');
$t      = substr(isset($rec['eclipse_type']) ? $rec['eclipse_type'] : 'P', 0, 1);
$months = array('', 'January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December');
$y      = (int)$rec['year'];
$date   = $months[(int)$rec['month']] . ' ' . (int)$rec['day'] . ', ' . ($y <= 0 ? (1 - $y) . ' BCE' : $y);
$title  = (isset($types[$t]) ? $types[$t] : 'Partial') . ' solar eclipse · ' . $date;

$desc = 'Plan where to stand: local times, cloud history and terrain shadows.';
if (!empty($rec['central_duration']) && $t !== 'P') {
  $dur = preg_replace('/^0(\d)m/', '$1m', $rec['central_duration']);
  $desc = 'Up to ' . str_replace('m', 'm ', $dur) . ' of ' . ($t === 'A' ? 'annularity' : 'totality') . '. ' . $desc;
}

$h = function ($s) { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); };
$old = 'Plan where to stand for a solar eclipse: every solar eclipse from 2000 BCE to 3000 CE on a 3D globe, with local times, cloud history and terrain shadows.';
$html = str_replace('<meta property="og:title" content="followtheshadow">',
                    '<meta property="og:title" content="' . $h($title) . '">', $html);
$html = str_replace('<meta property="og:description" content="' . $old . '">',
                    '<meta property="og:description" content="' . $h($desc) . '">', $html);
$html = str_replace('<meta property="og:url" content="https://followtheshadow.com/">',
                    '<meta property="og:url" content="https://followtheshadow.com/?e=' . $e . '">', $html);
/* The eclipse's own picture (2026-11-08): php/thumb.php draws it from
   data/thumbs/<cat_no>.json. Only when that outline exists — otherwise the
   generic logo card stays, rather than a link that redirects to it. */
if (is_file(__DIR__ . '/data/thumbs/' . $e . '.json')) {
  $html = str_replace('<meta property="og:image" content="https://followtheshadow.com/icons/og-image.png">',
                      '<meta property="og:image" content="https://followtheshadow.com/php/thumb.php?e=' . $e . '">', $html);
  $html = str_replace('<meta property="og:image:alt" content="The followtheshadow logo: a solar corona around the dark Moon.">',
                      '<meta property="og:image:alt" content="' . $h('Map of the ' . lcfirst($title)) . '">', $html);
}
echo $html;
