<?php
/*
 * sat-warm.php — keeps EUMETSAT's newest frames warm, from cron. CLI ONLY.
 *
 * WHY (measured 2026-11-10): EUMETSAT draws each picture on request and is slow
 * the first time anyone asks for a brand-new frame — the newest Meteosat colour
 * slot answered 502 after 16.7 s, the one before took 10.8 s, and the same
 * request minutes later 2.8 s, then 0.26 s from sat.php's cache. Whoever opened
 * Pic or Live first after a new frame paid that, and a 502 left a hole.
 *
 * WHAT IT DOES, every run: asks sat.php ?f=newest for each EUMETSAT layer the
 * app uses. That resolves and caches "which frame" for every visitor (Live and
 * Pic both ask it), and its small probe is itself the first request for the new
 * frame, so EUMETSAT has it loaded before a visitor asks.
 *
 * IT DOES NOT PRE-LOAD IMAGERY. A first version also fetched Pic's 31 Meteosat
 * colour tiles per frame: measured 6.4 MB per new frame, ~0.9 GB a day, ~28 GB a
 * month into the host whether anyone used the app or not. Dropped 2026-11-11.
 * Now: three ~4 KB probes per new frame, about 2 MB a day.
 *
 * AND, since 2026-11-16: it asks sat-clearsky.php to have the two Meteosat
 * clear-sky references built for the current hours (see the block at the end).
 *
 * It calls sat.php over HTTP, so every cached file is written by sat.php itself
 * in its own format — nothing here duplicates its cache logic.
 *
 * CRON (cPanel → Cron Jobs), every 4 minutes (the answer is cached for 4):
 *   0-59/4 * * * * /usr/local/bin/php /home/USER/public_html/php/sat-warm.php >/dev/null 2>&1
 * (the php path and home folder are your host's; cPanel shows both.)
 * Run it once by hand first:  php sat-warm.php -v   (prints what it did)
 *
 * Load on EUMETSAT: three small requests per new frame (one every 10 min).
 */

/* Refuse WEB requests, not "anything that isn't the CLI binary": on cPanel
   hosts a cron job's plain `php` can be the CGI build (php_sapi_name() is then
   'cgi-fcgi'), and the old CLI-only test made the scheduled job exit silently
   while a hand run in Terminal worked (found 2026-11-11). A web request always
   has REQUEST_METHOD; cron never does. */
if (isset($_SERVER['REQUEST_METHOD'])) { http_response_code(404); exit; }

$args    = isset($_SERVER['argv']) ? (array) $_SERVER['argv'] : array();
$VERBOSE = in_array('-v', $args, true);
$BASE    = getenv('SAT_WARM_BASE') ?: 'https://followtheshadow.com/php/sat.php';   /* override for testing */
/* A browser-like agent: the host's firewall answers 406 to bare agents
   (measured 2026-11-10: "Mozilla/5.0" alone was refused, a full one passed). */
$UA      = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 sat-warm';

/* Every EUMETSAT layer the app asks sat.php for (cloud-now.js, cloud-photo.js). */
/* 2026-12-15: Pic's Meteosat picture, and Live's two EUMETSAT cloud masks.
   (Live's old infrared layers and the clear-sky warming that followed here are
   gone with the old Live.) */
/* Map (the masks) retired 2026-12-16: only Pic's EUMETSAT picture is warmed. */
$NEWEST  = array('mtg_fd:rgb_geocolour');

function say($m) { global $VERBOSE; if ($VERBOSE) echo $m, "\n"; }   /* STDOUT is CLI-only */

function fetchAll($urls, $ua, $par = 4) {
  /* curl_multi, $par at a time: a handful of PHP processes on shared hosting,
     never a burst against either server. */
  $out = array(); $queue = $urls; $mh = curl_multi_init(); $live = array();
  $add = function () use (&$queue, &$live, $mh, $ua) {
    $u = array_shift($queue);
    $c = curl_init($u);
    curl_setopt_array($c, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 90,
                                CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_USERAGENT => $ua,
                                CURLOPT_HTTPHEADER => array('Referer: https://followtheshadow.com/'),
                                CURLOPT_HEADER => true));
    curl_multi_add_handle($mh, $c); $live[(int) $c] = array($c, $u, microtime(true));
  };
  for ($i = 0; $i < $par && $queue; $i++) $add();
  do {
    curl_multi_exec($mh, $running);
    curl_multi_select($mh, 1.0);
    while ($info = curl_multi_info_read($mh)) {
      $c = $info['handle']; list(, $u, $t0) = $live[(int) $c];
      $raw  = (string) curl_multi_getcontent($c);
      $hs   = curl_getinfo($c, CURLINFO_HEADER_SIZE);
      $hdr  = substr($raw, 0, $hs);
      $out[$u] = array('code' => (int) curl_getinfo($c, CURLINFO_HTTP_CODE),
                       'body' => substr($raw, $hs),
                       'hit'  => (stripos($hdr, 'X-Sat-Cache: hit') !== false),
                       'secs' => round(microtime(true) - $t0, 1));
      curl_multi_remove_handle($mh, $c); curl_close($c); unset($live[(int) $c]);
      if ($queue) $add();
    }
  } while ($running || $live);
  curl_multi_close($mh);
  return $out;
}

/* The refresh token (see sat.php ?f=newest): made once, kept beside sat.php,
   named .ht* so the web server never hands it out. It lets this job replace the
   cached answer instead of finding the last run's still fresh and doing nothing. */
$tokFile = __DIR__ . '/.htwarmtoken';
if (!is_file($tokFile)) { @file_put_contents($tokFile, bin2hex(random_bytes(16))); @chmod($tokFile, 0600); }
$tok = trim((string) @file_get_contents($tokFile));

/* newest frame of each layer */
$urls = array();
foreach ($NEWEST as $l) $urls[$l] = $BASE . '?s=eum&l=' . rawurlencode($l) . '&f=newest&refresh=' . rawurlencode($tok);
$res = fetchAll(array_values($urls), $UA, 3);
$iso = array();
foreach ($urls as $l => $u) {
  $r = $res[$u];
  $v = trim($r['body']);
  if ($r['code'] === 200 && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/', $v)) $iso[$l] = $v;
  say(sprintf('newest %-22s %s  %s  %.1fs', $l, $r['code'], $v, $r['secs']));
}
