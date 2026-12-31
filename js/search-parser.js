/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        search-parser.js
 *      #######################.........       Reads search text into dates,
 *     #########################.........      places and types.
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
/**
 * search-parser.js  —  followtheshadow
 * ──────────────────────────────────────────────────────────────────────────
 * Unified search parser and filter for the eclipse catalogue.
 *
 * SUPPORTED SYNTAX (any combination, any order):
 *
 *   Today:        today         from today's date forward
 *                 today+        same as today
 *
 *   Years:        2026          single year
 *                 2026-2030     year range
 *                 after 2050    open-ended range
 *                 before 1000   open-ended range
 *                 2026 2030     two bare years → treated as range
 *
 *   Months:       apr / april   substring match — any token containing
 *                               a month name or abbreviation
 *
 *   Days:         28            day number (only meaningful with a month)
 *
 *   Saros:        saros 126     requires the word "saros"
 *                 s155          or "s" immediately followed by digits, no space
 *
 *   Types:        total annular hybrid partial   one or more, AND logic
 *
 *   Obscuration:  >50  50+  <50  50-   with or without %
 *
 *   Duration:     >2m  >90s  <3m30s  2m+   central duration only
 *
 *   Coordinates:  (44.858, 0.082)            decimal
 *                 (51°30'26"N, 0°07'40"W)    DMS
 *                 (51 30 26 N, 0 07 40 W)    DMS spaces
 *                 (51d30m26sN, 0d07m40sW)    DMS abbreviated
 *                 (51°30.44'N, 0°7.67'W)     degrees + decimal minutes
 *
 *   Freetext:     anything remaining after token extraction
 *
 * CONFLICT RULES:
 *   - Two years            → treated as year range (min–max)
 *   - Two months           → both included (AND)
 *   - Two types            → both included (AND)
 *   - Two saros numbers    → last wins
 *   - Two coordinate pairs → last wins
 *   - Two obscuration ranges → last wins
 *
 * PUBLIC API:
 *   parseSearch(str)              → filter object
 *   applyFilter(entries, filter)  → filtered array
 *   filterToString(filter)        → canonical search string
 *
 * ──────────────────────────────────────────────────────────────────────────
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var api = factory();
    root.parseSearch    = api.parseSearch;
    root.applyFilter    = api.applyFilter;
    root.filterToString = api.filterToString;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── Month tables ────────────────────────────────────────────────────── */

  var MONTH_NAMES = [
    'january','february','march','april','may','june',
    'july','august','september','october','november','december'
  ];
  var MONTH_ABBR = MONTH_NAMES.map(function (m) { return m.slice(0, 3); });
  var MONTH_DISP = ['','Jan','Feb','Mar','Apr','May','Jun',
                    'Jul','Aug','Sep','Oct','Nov','Dec'];

  /**
   * Substring month match: if token contains a month abbreviation, return
   * that month number (1-12), else null.
   * e.g. 'april' → 4,  'apr' → 4,  'april2026' → 4,  'foo' → null
   */
  function monthNumSubstr(token) {
    var t = token.toLowerCase();
    for (var i = 0; i < MONTH_ABBR.length; i++) {
      if (t.indexOf(MONTH_ABBR[i]) >= 0) return i + 1;
    }
    return null;
  }

  /** Single-letter eclipse type code → full name */
  var TYPE_MAP = { T:'total', A:'annular', H:'hybrid', P:'partial' };


  /* ── DMS coordinate parser ───────────────────────────────────────────── */

  function parseSingleCoord(s) {
    s = s.trim();

    // Decimal with optional ° and hemisphere: -0.1278 or 0.1278W or 49.48°N or 104.01°E
    var dec = s.match(/^([+-]?\d+\.?\d*)\s*°?\s*([NSEW]?)$/i);
    if (dec) {
      var v = parseFloat(dec[1]);
      var h = dec[2].toUpperCase();
      if (h === 'S' || h === 'W') v = -Math.abs(v);
      return isNaN(v) ? null : v;
    }

    // Flexible DMS: deg° min' sec" [NSEW] — spaces optional, sec may be decimal, quote optional
    // Matches: 51°30'26"N  51° 30' 26.00" N  51d30m26sN  023° 08' 09.00" W
    var dms = s.match(/^(\d+)[°d]\s*(\d+)\s*['`\u2019\u02bc\u2032m]?\s*(\d+\.?\d*)\s*[""""\u201d\u2033s]?\s*([NSEW])$/i);
    if (dms) {
      var val = parseFloat(dms[1]) + parseFloat(dms[2])/60 + parseFloat(dms[3])/3600;
      if (/[SW]/i.test(dms[4])) val = -val;
      return val;
    }

    // Degrees + decimal minutes: 51°30.44'N (with optional spaces)
    var ddm = s.match(/^(\d+)[°d]\s*(\d+\.?\d*)\s*['`\u2019\u02bc]\s*([NSEW])$/i);
    if (ddm) {
      var val = parseFloat(ddm[1]) + parseFloat(ddm[2]) / 60;
      if (/[SW]/i.test(ddm[3])) val = -val;
      return val;
    }

    // DMS abbreviated: 51d30m26sN
    var dms2 = s.match(/^(\d+)d(\d+)m(\d+\.?\d*)s([NSEW])$/i);
    if (dms2) {
      var val = parseFloat(dms2[1]) + parseFloat(dms2[2])/60 + parseFloat(dms2[3])/3600;
      if (/[SW]/i.test(dms2[4])) val = -val;
      return val;
    }

    // DMS spaces: 51 30 26 N
    var dms3 = s.match(/^(\d+)\s+(\d+)\s+(\d+\.?\d*)\s+([NSEW])$/i);
    if (dms3) {
      var val = parseFloat(dms3[1]) + parseFloat(dms3[2])/60 + parseFloat(dms3[3])/3600;
      if (/[SW]/i.test(dms3[4])) val = -val;
      return val;
    }

    return null;
  }

  function parseCoordPair(inner) {
    // Strategy 1: comma-separated (standard)
    var commaIdx = inner.indexOf(',');
    if (commaIdx > 0) {
      var first  = inner.slice(0, commaIdx).trim();
      var second = inner.slice(commaIdx + 1).trim();
      var a = parseSingleCoord(first);
      var b = parseSingleCoord(second);
      if (a !== null && b !== null) {
        // If both have hemisphere letters, use them to assign lat/lon
        var ha = first.match(/[NSEW]/i);
        var hb = second.match(/[NSEW]/i);
        if (ha && hb) {
          var lat, lon;
          if (/[NS]/i.test(ha[0])) { lat=a; lon=b; } else { lat=b; lon=a; }
          if (lat>=-90 && lat<=90 && lon>=-180 && lon<=180) return {lat:lat, lon:lon};
        }
        // No hemisphere letters — assume lat, lon order
        if (a>=-90 && a<=90 && b>=-180 && b<=180) return {lat:a, lon:b};
      }
    }

    // Strategy 2: space-separated pair where each coord ends with a hemisphere letter
    // e.g. "023° 08' 09.00" W 65° 35' 14.61" N"
    // No lookbehind here: Safari before 16.4 (iOS 14/15) cannot parse it, and the whole
    // file then fails to load. Mark each split point with \u0000, then split on it.
    var parts = inner.replace(/([NSEW])\s+(?=\d)/gi, '$1\u0000').split('\u0000');
    if (parts.length === 2) {
      var a = parseSingleCoord(parts[0].trim());
      var b = parseSingleCoord(parts[1].trim());
      if (a !== null && b !== null) {
        var ha = parts[0].match(/[NSEW]/i);
        var hb = parts[1].match(/[NSEW]/i);
        if (ha && hb) {
          var lat, lon;
          if (/[NS]/i.test(ha[0])) { lat=a; lon=b; } else { lat=b; lon=a; }
          if (lat>=-90 && lat<=90 && lon>=-180 && lon<=180) return {lat:lat, lon:lon};
        }
      }
    }

    return null;
  }


  /* ── Main parser ─────────────────────────────────────────────────────── */

  /* Country or city, when a name is both (see step 11). */
  var CITY_STATES = ['singapore', 'monaco', 'hong kong', 'san marino'];
  function _countryWins(phrase, k) {
    return k.name === phrase && CITY_STATES.indexOf(phrase) < 0;
  }
  function _startsWithCountry(words, i) {
    for (var n = Math.min(5, words.length - i); n >= 1; n--)
      if (lookupCountry(words.slice(i, i + n).join(' '))) return true;
    return false;
  }

  /* Not countries in the data, so no search of their own, but people write them
     after a city: "edinburgh scotland" (user, 2026-12-30). */
  var UK_NATIONS = /^(?:scotland|england|wales|northern ireland)$/i;

  /* "in spain", "the usa": a small word to skip. Asked only once it has been tried
     with the words after it ("the hague"). "in" is also India's code, and stays so
     when nothing follows it, unless the search said "eclipse" ("eclipse in 2026"). */
  function _smallWord(words, i, saidEclipse) {
    var w = words[i].toLowerCase(), next = words[i + 1];
    return w === 'the' || (w === 'in' && (next ? next !== 'country' : saidEclipse));
  }

  function parseSearch(str) {
    var now = new Date();
    var filter = {
      text:      '',
      today:     false,  // true when today+ used
      years:     null,
      months:    null,
      days:      null,
      saros:     null,
      types:     null,
      coords:    null,
      city:      null,
      obscRange: null
    };

    if (!str || !str.trim()) return filter;

    /* The Instructions print ranges with an en dash ("2026–2030", "1994–",
       "95–"), and a copied example must work as typed with a hyphen. */
    var s = String(str).replace(/[\u2013\u2014\u2212]/g, '-');

    /* 1. Coordinates — extract (…) blocks first */
    s = s.replace(/\(([^)]+)\)/g, function (match, inner) {
      var c = parseCoordPair(inner);
      if (c) { filter.coords = c; return ' '; }
      return match;
    });

    /* 1a. "2026-08-12" is a date. It used to read as the years 8 to 2026.
       Not after a minus: "-1610-12-25" is left as it was. */
    s = s.replace(/(^|[^\d.-])(\d{4})-(\d{1,2})-(\d{1,2})(?![\d.-])/g, function (m, pre, y, mo, d) {
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return m;
      return pre + y + ' ' + ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'][mo - 1] + ' ' + (+d);
    });

    /* "next eclipse" = today onward, soonest first */
    s = s.replace(/\bnext\b/gi, 'today+');

    /* 1b. A minus year is a BCE year: "-2000" = 2000 BCE (user, 2026-09-30).
       Rewritten here as "2000bce" so every rule below takes it through the one
       era path. Before this, each rule saw the minus differently: "-2000" read
       as the bare year 2000 (CE or BCE) with a stray "-", "-1500" as 1501 BCE
       (astronomical), "-500-2000" as 500–2000 CE, "-1994-" as up to 1994 CE —
       and a map tap wrote them back wrong. The minus counts only at the start
       of a token or after a range dash ("-1000--500"); a decimal ("-33.6") is
       never a year. Coordinates are already out (step 1). */
    s = s.replace(/(^|[\s,-])-(\d{1,4})(?![\d.])/g, function (_, pre, n) {
      return pre + n + 'bce';
    });

    /* 2. Duration — must precede altitude (both use 'm') and obscuration (both use '<>')
       Tokens: >2m  >2m30s  >90s  2m+  2m30s+  95s-  <3m30s               */
    s = s.replace(/[<>]\d+m(?:\d+s?)?|\d+m(?:\d+s?)?[+\-]|[<>]\d+s\b|\d+s\b[+\-]/gi, function(tok) {
      /* Parse operator and value */
      var op   = tok[0];
      var hasFront = (op === '<' || op === '>');
      var hasBack  = !hasFront;
      if (hasBack) op = tok[tok.length-1];
      var body = hasFront ? tok.slice(1) : tok.slice(0, -1);
      /* Parse minutes + seconds from body */
      var mm = body.match(/^(\d+)m(?:(\d+)s?)?$/) || body.match(/^(\d+)s$/);
      if (!mm) return tok;
      var secs;
      if (body.match(/s$/i) && !body.match(/m/i)) {
        secs = parseInt(mm[1], 10);
      } else {
        secs = parseInt(mm[1], 10) * 60 + (mm[2] ? parseInt(mm[2], 10) : 0);
      }
      var isMin = (op === '>') || (op === '+');
      filter.durRange = isMin ? {min:secs, max:99999} : {min:0, max:secs};
      return ' ';
    });

    /* 3. Saros */
    s = s.replace(/\bsaros\s+(\d+)\b/gi, function (_, n) {
      filter.saros = parseInt(n, 10); return ' ';
    });
    s = s.replace(/\bs(\d+)\b/gi, function (_, n) {
      filter.saros = parseInt(n, 10); return ' ';
    });

    /* A year, with or without an era, for the range rules below. */
    var YR = '(-?\\d{1,4})(?:\\s*(bce?|bc|ce|ad))?';
    var ey = function (n, era) {
      var y = parseInt(n, 10);
      return era && /^b/i.test(era) ? -(y - 1) : y;
    };

    /* "1994-now" / "1994-today" / "44bc-now" — from a year up to the present.
       BEFORE the today rule: that rule used to take the "now" first, so the
       manual's own example "1994-now" meant "today onward" (2026-09-25). */
    /* "today" and "now" are the same word, and in a range they are TODAY'S DATE,
       not this year (2026-09-29; "1994-now" used to take in all of this year,
       eclipses still to come included):
         1994-now   from 1994 up to today      today-2050   from today to 2050
         now-       up to today (like "1994-")  now / now+   today onward (below)
       The bare word keeps meaning "onward": read as a single date it would
       almost never match anything. untilMonth/Day and todayMonth/Day are the
       date cut-offs on the max and min year (applyFilter). */
    var cutTo   = function (o) { o.untilMonth = now.getMonth() + 1; o.untilDay = now.getDate(); return o; };
    var cutFrom = function (o) { o.todayMonth = now.getMonth() + 1; o.todayDay = now.getDate(); return o; };
    s = s.replace(new RegExp('\\b' + YR + '\\s*-\\s*(?:now|today)\\b', 'gi'), function (_, y, era) {
      filter.years = cutTo({ min: ey(y, era), max: now.getFullYear() });
      return ' ';
    });
    s = s.replace(new RegExp('\\b(?:now|today)\\s*-\\s*' + YR + '\\b', 'gi'), function (_, y, era) {
      filter.years = cutFrom({ min: now.getFullYear(), max: ey(y, era) });
      return ' ';
    });
    s = s.replace(/\b(?:now|today)-(?!\s*-?\d)/gi, function () {
      filter.years = cutTo({ min: -1999, max: now.getFullYear() });
      return ' ';
    });

    /* 4. Today / now (+ optional trailing +) — "now" is a synonym. */
    s = s.replace(/\b(?:today|now)\+?/gi, function () {
      filter.today = true;
      filter.years = {
        min: now.getFullYear(),
        max: 3000,
        todayMonth: now.getMonth() + 1,
        todayDay:   now.getDate()
      };
      return ' ';
    });

    /* 5. Year ranges — BEFORE obscuration */
    if (!filter.today) {
      /* Each of these takes a year WITH OR WITHOUT an era — "before 500",
         "before 500 bce", "after 44bc", "500bce+", "10bce-" — as the manual
         lists them. They used to take plain numbers only, so "before 500 bce"
         read as before 500 CE with "bce" left over as a word that matched
         nothing (2026-09-25). BCE is astronomical: 500 BCE = -499. */
      s = s.replace(new RegExp('\\bafter\\s+' + YR + '\\b', 'gi'), function (_, y, era) {
        filter.years = { min: ey(y, era), max: 3000 }; return ' ';
      });
      s = s.replace(new RegExp('\\bbefore\\s+' + YR + '\\b', 'gi'), function (_, y, era) {
        filter.years = { min: -1999, max: ey(y, era) }; return ' ';
      });
      /* "1994+" — that year onward. "1994-" — up to that year. */
      /* A plain 0-100 with + or - is an OBSCURATION ("50+", "95-" in the
         Instructions), not a year: it is left for step 6. Years that small
         take an era ("50ce+") or a word ("after 50"). Until 2026-09-25 "50+"
         meant "the year 50 onward". */
      var smallNoEra = function (y, era) { return !era && y.charAt(0) !== '-' && parseInt(y, 10) <= 100; };
      s = s.replace(new RegExp('\\b' + YR + '\\+', 'gi'), function (m, y, era) {
        if (smallNoEra(y, era)) return m;
        filter.years = { min: ey(y, era), max: 3000 }; return ' ';
      });
      s = s.replace(new RegExp('\\b' + YR + '-(?![\\d\\s]*\\d)', 'gi'), function (m, y, era) {
        if (smallNoEra(y, era)) return m;
        filter.years = { min: -1999, max: ey(y, era) }; return ' ';
      });
      s = s.replace(/\b(\d{1,4})-(\d{1,4})\b/g, function (full, a, b) {
        var ya = parseInt(a, 10), yb = parseInt(b, 10);
        if (ya > 31 || yb > 31) {
          filter.years = { min: Math.min(ya, yb), max: Math.max(ya, yb) };
          return ' ';
        }
        return full;
      });
    }

    /* 6. Obscuration */
    s = s.replace(/([<>])(\d+\.?\d*)%?/g, function (_, op, n) {
      var v = parseFloat(n);
      filter.obscRange = op === '>' ? { min: v, max: 100 } : { min: 0, max: v };
      return ' ';
    });
    s = s.replace(/(\d+\.?\d*)%?\s*([+-])/g, function (_, n, op) {
      var v = parseFloat(n);
      filter.obscRange = op === '+' ? { min: v, max: 100 } : { min: 0, max: v };
      return ' ';
    });

    /* 8. Eclipse types — full word or unambiguous prefix (min 2 chars) */
    ['total','annular','hybrid','partial'].forEach(function (t) {
      var re = new RegExp('\\b' + t + '\\b', 'gi');
      if (re.test(s)) {
        filter.types = filter.types || [];
        if (filter.types.indexOf(t) < 0) filter.types.push(t);
        s = s.replace(re, ' ');
        return;
      }
      /* Prefix match: "to" → total, "an" → annular, "hy" → hybrid, "pa" → partial */
      var pre = new RegExp('\\b' + t.slice(0,2) + '[a-z]*\\b', 'gi');
      s = s.replace(pre, function (m) {
        if (t.indexOf(m.toLowerCase()) === 0 && m.length >= 2) {
          filter.types = filter.types || [];
          if (filter.types.indexOf(t) < 0) filter.types.push(t);
          return ' ';
        }
        return m;
      });
    });

    /* 8. Month names — substring match per whitespace-delimited token */
    s = s.replace(/\S+/g, function (token) {
      var n = monthNumSubstr(token);
      if (n !== null) {
        filter.months = filter.months || [];
        if (filter.months.indexOf(n) < 0) filter.months.push(n);
        return ' ';
      }
      return token;
    });

    /* 9. Bare numbers — years and days */
    var yearBuf = [];
    var eraGiven = false;   /* "1 ce" / "10 bc": the era is stated, so no CE/BCE pairing */

    /* BCE/BC → negative astronomical year (10BC → -9); AD/CE → positive.
       Must be before bare-number parsing so "10BC" doesn't partially match. */
    s = s.replace(/\b(\d{1,4})\s*(?:bce?|bc)\b/gi, function (_, n) {
      yearBuf.push(-(parseInt(n, 10) - 1)); eraGiven = true; return ' ';
    });
    s = s.replace(/\b(\d{1,4})\s*(?:ad|ce)\b/gi, function (_, n) {
      yearBuf.push(parseInt(n, 10)); eraGiven = true; return ' ';
    });

    /* Negative years: -1500, -500 etc — must be handled before bare positive numbers */
    s = s.replace(/(^|[\s,])(-\d{1,4})\b/g, function (match, pre, n) {
      var v = parseInt(n, 10);
      if (v >= -1999 && v < 0) { yearBuf.push(v); return pre + ' '; }
      return match;
    });

    /* Negative year ranges: -500-2000 or -1000--500 */
    s = s.replace(/(-\d{1,4})-(-?\d{1,4})\b/g, function (match, a, b) {
      var ya = parseInt(a, 10), yb = parseInt(b, 10);
      if (!filter.years) {
        filter.years = { min: Math.min(ya,yb), max: Math.max(ya,yb) };
        return ' ';
      }
      return match;
    });

    s = s.replace(/\b(\d+)\b/g, function (full, n) {
      var v = parseInt(n, 10);
      if (n.length === 4 || (v > 31 && v <= 3000)) {
        yearBuf.push(v);
        return ' ';
      }
      if (v >= 1 && v <= 31) {
        filter.days = filter.days || [];
        if (filter.days.indexOf(v) < 0) filter.days.push(v);
        return ' ';
      }
      return full;
    });

    if (!filter.today) {
      if (yearBuf.length === 1 && !filter.years) {
        var y = yearBuf[0];
        /* A bare positive year matches both CE and BCE equivalents.
           974 CE = astronomical year 974; 974 BCE = astronomical year -973.
           Store both as explicit year values rather than a range. */
        /* ...but NOT when the era was typed: "1 ce" means year 1 only (it
           also matched 1 BCE — year 0 — until 2026-09-24). */
        filter.years = (y > 0 && !eraGiven)
          ? { min: -(y - 1), max: y, exactPair: true }
          : { min: y, max: y };
      } else if (yearBuf.length >= 2 && !filter.years) {
        filter.years = {
          min: Math.min.apply(null, yearBuf),
          max: Math.max.apply(null, yearBuf)
        };
      }
    }

    if (!filter.months) filter.days = null;

    /* A range written with eras — "1bce-1ce", "500 bc – 100 ad" — leaves its
       joining dash behind once both years are consumed, and that stray "-"
       became free text that matched nothing (2026-09-24). ("to" is not a range
       word here: it is already the prefix for "total".) */
    if (eraGiven && yearBuf.length >= 2) {
      s = s.replace(/(^|\s)(?:-|\u2013|\u2014)(?=\s|$)/g, ' ');
    }

    /* 10. Remaining → freetext */
    /* Commas only separate ("montcaret, france", "aug 12, 2026"): dropped from
       the text, but kept in rawWords, since one city has them in its own name
       ("Mianzhu, Deyang, Sichuan"). Coordinates in brackets are already out. */
    var rawWords = s.replace(/\s*,\s*/g, ', ').trim().split(/\s+/)
                    .filter(function (w) { return w && w !== ','; });
    /* Every search here is for solar eclipses, so the words add nothing. */
    var nWords = rawWords.length;
    rawWords = rawWords.filter(function (w) { return !/^(?:solar|eclipses?),?$/i.test(w); });
    var saidEclipse = rawWords.length < nWords;
    filter.text = rawWords.join(' ').replace(/,/g, '');

    /* 11. City lookup — if no explicit coords, walk the freetext tokens
       and try resolving them as a city name. Tries longest combinations
       first (up to 3 words) so "new york" beats "york". Explicit coords
       always win.

       COUNTRIES are tried at the same time, in the same longest-first pass,
       and a COUNTRY WINS A TIE (user, 2026-12-28; the city did until then):
       "armenia" and "panama" mean the countries. The city is "armenia
       colombia" or "panama city". Two cases still go to the city:
         - CITY_STATES: one place under both names, and a point gives exact
           local times; "singapore country" forces the country (step 11b).
         - a short code, not the country's name: "van" is the city in Turkey
           (also an abbreviation of Vanuatu), "bo" the city in Sierra Leone. */
    if (!filter.coords && filter.text
        && (typeof lookupCity === 'function' || typeof lookupCountry === 'function')) {
      var words = filter.text.split(/\s+/);
      var kept  = [];
      var i = 0;
      while (i < words.length) {
        var hit = null;
        if (!filter.city && !filter.country) {
          /* Try 3-word, then 2-word, then 1-word match at this position.
             At each WIDTH, city is tried before country — so a 2-word country
             still beats a 1-word city, and "united states" is not shredded by
             a city called "united". */
          /* Up to 5 words: country names run that long ("united states of
             america", "heard i. and mcdonald is."). At 3, "united states of
             america" matched as "united states" and left "of america" as free
             text, which matches nothing — zero results (user, 2026-10-01). */
          for (var n = Math.min(5, words.length - i); n >= 1 && !hit; n--) {
            if (n === 1 && _smallWord(words, i, saidEclipse)) break;
            var phrase = words.slice(i, i + n).join(' ');
            var c = (typeof lookupCity === 'function')
                  ? lookupCity(rawWords.slice(i, i + n).join(' ')) || lookupCity(phrase) : null;
            var k = (typeof lookupCountry === 'function') ? lookupCountry(phrase) : null;
            if (c && k && _countryWins(phrase, k)) {
              if (words[i + n] === 'city' || _startsWithCountry(words, i + n)) k = null;
              else c = null;
            }
            if (c) {
              filter.city   = c.name;
              filter.coords = { lat: c.lat, lon: c.lon };
              hit = c; i += n;
              if (words[i] === 'city') { filter.cityQualifier = 'city'; i++; }
              break;
            }
            if (k) {
              filter.country     = k.name;
              filter.countryIdx  = k.idx;
              hit = k; i += n; break;
            }
          }
          if (!hit && _smallWord(words, i, saidEclipse)) { i++; continue; }
          /* SECOND PASS — start-of-name matches, only once every exact name and
             every country has been tried at every width. The dataset holds full
             official names, so `new york` matches nothing exactly; without this
             the walk fell through to `york`, in England.
             It must be a separate pass, not folded into the loop above, for two
             reasons that pull in opposite directions:
               - `mexico` would prefix-match "Mexico City", but the COUNTRY is
                 what people mean, so every country must be tried first.
               - `new` would prefix-match "New Delhi", so the wider phrase
                 `new york` must be tried first — hence longest-first again. */
          for (var np = Math.min(3, words.length - i); np >= 1 && !hit; np--) {
            var pp = (typeof lookupCityPrefix === 'function')
                   ? lookupCityPrefix(words.slice(i, i + np).join(' ')) : null;
            if (pp) {
              filter.city   = pp.name;
              filter.coords = { lat: pp.lat, lon: pp.lon };
              hit = pp; i += np; break;
            }
          }
        }
        if (!hit) {
          /* "paris france" — the country is a QUALIFIER on the city, the way
             anyone writes a place. Consume and discard it: the city already
             fixes the point, so the country adds nothing to filter by.
             Without this the word fell through to freetext, where it was
             matched as a substring against the date, year and saros, and
             `paris france total` returned ZERO results. Reported 2026-08-25.
             Only applies AFTER a city is set. A country reached first still
             becomes the search (`france total` is a country search), and a
             second CITY is still left alone rather than silently dropped. */
          if (filter.city && !filter.country && typeof lookupCountry === 'function') {
            var qn = 0;
            for (var qw = Math.min(5, words.length - i); qw >= 1 && !qn; qw--)
              if (lookupCountry(words.slice(i, i + qw).join(' '))
                  || UK_NATIONS.test(words.slice(i, i + qw).join(' '))) qn = qw;
            if (qn) {
              filter.cityQualifier = words.slice(i, i + qn).join(' ');
              i += qn;
              continue;
            }
          }
          kept.push(words[i]); i++;
        }
      }
      filter.text = kept.join(' ');

      /* 11b. The tie-break escape hatch. "mexico country" forces the country
         reading; the word is consumed either way so it never reaches
         freetext. Without this there is NO way to search a country whose name
         a city shares, and several of the most obvious ones collide. */
      if (/(^|\s)country(\s|$)/.test(filter.text) && filter.city
          && typeof lookupCountry === 'function') {
        var forced = lookupCountry(filter.city);
        if (forced) {
          filter.country    = forced.name;
          filter.countryIdx = forced.idx;
          filter.city       = null;
          filter.coords     = null;
        }
      }
      filter.text = filter.text.replace(/(^|\s)country(\s|$)/g, ' ')
                               .replace(/\s+/g, ' ').trim();
    }

    return filter;
  }


  /* ── Filter application ──────────────────────────────────────────────── */

  function applyFilter(entries, filter) {
    var now = new Date();
    return entries.filter(function (e) {

      /* Year / today */
      if (filter.years) {
        if (filter.years.exactPair) {
          /* Single bare positive year typed — match CE year and BCE equivalent only */
          if (e.year !== filter.years.max && e.year !== filter.years.min) return false;
        } else {
          if (e.year < filter.years.min || e.year > filter.years.max) return false;
        }
        /* Starting today (today+, today-2050): no earlier dates in the first year. */
        if (filter.years.todayMonth && e.year === filter.years.min) {
          if (e.month < filter.years.todayMonth) return false;
          if (e.month === filter.years.todayMonth &&
              e.day   <  filter.years.todayDay) return false;
        }
        /* Ending today (1994-now, now-): no later dates in the last year. */
        if (filter.years.untilMonth && e.year === filter.years.max) {
          if (e.month > filter.years.untilMonth) return false;
          if (e.month === filter.years.untilMonth &&
              e.day   >  filter.years.untilDay) return false;
        }
      }

      /* Month */
      if (filter.months && filter.months.length) {
        if (filter.months.indexOf(e.month) < 0) return false;
      }

      /* Day */
      if (filter.days && filter.days.length && filter.months && filter.months.length) {
        if (filter.days.indexOf(e.day) < 0) return false;
      }

      /* Saros */
      if (filter.saros !== null) {
        if (e.saros !== filter.saros) return false;
      }

      /* Country — the same rules as a scanned location, but read from the
         precomputed index instead of calculated per eclipse (see js/search-countries.js
         for why a live scan was not viable: 354x a city scan for Russia).

         ABSENT MEANS UNDER 20%, NOT INVISIBLE. The generator drops entries
         below a 20% floor to keep the file at ~650 KB instead of ~1359 KB. A
         country that saw a 12% nibble is not in the table and will not match,
         which is the intended trade and not a bug to "fix" by removing this. */
      var cRow = null;
      if (filter.countryIdx != null) {
        if (typeof Countries === 'undefined' || !Countries.ready()) return false;
        cRow = Countries.countryOsc(e.cat_no, filter.countryIdx);
        if (!cRow) return false;
      }

      /* Type — eclipse_type can be a single letter (T/A/H/P) or a subtype
         like Tm, As, H3, Pb. Classify by the first character.

         ONE RULE: a type word means what the SELECTED PLACE saw.

         A COUNTRY is the exception, and only because a country is an area, not
         a point, so "what it saw" is ambiguous. Without a range, its own type —
         total only if the central path actually crossed it. With a range, the
         GLOBAL type, so "chile total >50" reads "a total eclipse, of which
         Chile got at least 50%". That central-path bit comes from exact
         path-vs-border geometry, NOT the sampled grid: a totality corridor
         under 150 km wide falls straight through 3 deg sample spacing
         (1999-08-11 clipped Cornwall and sampling missed it).

         ⚠ The obscuration switch used to apply to POINTS too, which made
         "partial >70" mean "globally partial, and over 70% here" — so 2017 was
         excluded from St. Louis, where it was a 100% partial and the single
         most interesting answer. A point is not ambiguous. Local always. */
      if (filter.types && filter.types.length) {
        var raws = [];
        if (cRow) {
          raws = [filter.obscRange ? (e.eclipse_type || '')
                                   : (cRow.central ? (e.eclipse_type || '') : 'P')];
        } else if (filter.obscRange) {
          /* WITH A RANGE the type may be EITHER the eclipse's own or the local
             one, because the two readings are both wanted and both sensible:
             "1950-1960 total >50% oslo" means a TOTAL eclipse of which Oslo saw
             over half (Oslo has never had totality), while "partial >70" from
             St. Louis means what ST. LOUIS SAW — 2017 was a 100% partial there
             and is the single most interesting answer. Asking for one reading
             only loses the other. Without a range, "total oslo" keeps its
             narrow meaning: totality AT Oslo. */
          raws = [(e.local_type || e.eclipse_type) || '', (e.eclipse_type || '')];
        } else {
          raws = [(e.local_type || e.eclipse_type) || ''];
        }
        var fulls = raws.map(function (r) { return TYPE_MAP[r.charAt(0).toUpperCase()] || r.toLowerCase(); });
        var full = fulls[0];
        /* A HYBRID SATISFIES BOTH `total` AND `annular`. Decided 2026-09-13.
           Hybrid literally means total along part of the path and annular along
           the rest, so a chaser who searches "total" and is shown nothing has
           been given a wrong answer, not a precise one — and matching one but
           not the other would be indefensible. It is still LABELLED hybrid
           everywhere; this only widens what it matches.
           Only reached when the type is the GLOBAL one. With a location set,
           `e.local_type` already decides it at the point, and eclipse.js
           promotes a hybrid there deliberately so the badge stays right. */
        var ok = fulls.some(function (f) {
          return filter.types.indexOf(f) >= 0
              || (f === 'hybrid' && (filter.types.indexOf('total') >= 0
                                  || filter.types.indexOf('annular') >= 0));
        });
        if (!ok) return false;
      }

      /* Duration (central duration only — partials have dur=0 or null) */
      if (filter.durRange) {
        /* The longest anyone can see (maxDurSecs, format.js): ">1m" must find
           2002-06-10 — 23 s at greatest eclipse, 1m 13s at greatest duration.
           (local_dur, preferred here before, was set nowhere.) */
        var dur = maxDurSecs(e);
        if (!dur || dur <= 0) {
          if (filter.durRange.min > 0) return false;
        } else {
          if (dur < filter.durRange.min || dur > filter.durRange.max) return false;
        }
      }

      /* Obscuration */
      if (filter.obscRange) {
        var osc = null;
        if (cRow) {
          /* The country's best-placed spot, in 5% steps. Coarser than a point
             scan on purpose: 1% resolution cost ~500 KB more for a precision
             nobody searches at. */
          osc = cRow.osc;
        } else if (e.local_osc != null) {
          /* Scanned rows carry the real thing: computeEclipse's lens area for the
             Moon and Sun as the two DIFFERENT-sized circles they are. */
          osc = e.local_osc;
        } else {
          /* Catalogue-only rows (no location scanned) have magnitude alone, and
             obscuration cannot be recovered from magnitude without the radius
             ratio. Assume equal discs — exact lens area for k = 1, which is
             within a couple of points across the range that matters.

             The previous approximation treated the Moon's limb as a STRAIGHT
             edge, i.e. a circular segment of the Sun, and ran badly low
             everywhere: magnitude 0.9657 (2015-03-20 from 57.910N 5.165W, truly
             96.6% obscured) came out as 76.6%, so ">90" and ">80" both missed an
             eclipse that ">70" found. */
          var mag = e.local_mag != null ? e.local_mag
                  : e.magnitude   != null ? e.magnitude : null;
          if (mag === null) return false;
          if (mag >= 1) osc = 100;
          else if (mag <= 0) osc = 0;
          else {
            var sep = 2 - 2 * mag;                        /* centres apart, radii = 1 */
            osc = (2 * Math.acos(sep / 2)
                   - (sep / 2) * Math.sqrt(4 - sep * sep)) / Math.PI * 100;
          }
        }
        if (osc < filter.obscRange.min || osc > filter.obscRange.max) return false;
      }

      /* Freetext */
      if (filter.text) {
        var term    = filter.text.toLowerCase();
        var dateStr = (MONTH_DISP[e.month] + ' ' + e.day + ' ' + e.year).toLowerCase();
        if (dateStr.indexOf(term) < 0 &&
            String(e.year).indexOf(term) < 0 &&
            String(e.saros).indexOf(term) < 0) return false;
      }

      return true;
    });
  }


  /* ── Filter → canonical string ───────────────────────────────────────── */

  /* Astronomical year -> the form a user types: 0 -> "1bce", -761 -> "762bce", 5 -> "5ce". */
  function eraTok(y) { return y <= 0 ? (1 - y) + 'bce' : y + 'ce'; }

  function filterToString(filter) {
    var parts = [];

    var yTok = function (y) { return y <= 0 ? eraTok(y) : String(y); };
    if (filter.today) {
      parts.push('today+');
    } else if (filter.years && filter.years.untilMonth) {
      /* ends today: written with the word, so it moves with the date */
      parts.push(filter.years.min === -1999 ? 'today-' : yTok(filter.years.min) + '-today');
    } else if (filter.years && filter.years.todayMonth) {
      parts.push('today-' + yTok(filter.years.max));
    } else if (filter.years) {
      if (filter.years.exactPair) {
        parts.push(String(filter.years.max));  /* emit the bare positive year */
      } else if (filter.years.min === filter.years.max) {
        /* An exact year is written WITH its era, as it would be typed:
           "-1" read back as "minus one" and a bare "5" would re-pair with 5 BCE. */
        parts.push(eraTok(filter.years.min));
      } else if (filter.years.min === -1999) {
        parts.push('before ' + (filter.years.max <= 0 ? eraTok(filter.years.max) : filter.years.max));
      } else if (filter.years.max === 3000) {
        parts.push('after ' + (filter.years.min <= 0 ? eraTok(filter.years.min) : filter.years.min));
      } else {
        /* A range touching BCE is written with eras ("2bce-1ce"). Written as
           astronomical numbers it came out "-1-1", which reads back as nothing
           (2026-09-24: pick an eclipse from "2bce 1ce", tap the map, and the
           rewritten search lost the year). CE-only ranges stay "1900-1905". */
        parts.push(filter.years.min <= 0 || filter.years.max <= 0
          ? eraTok(filter.years.min) + '-' + eraTok(filter.years.max)
          : filter.years.min + '-' + filter.years.max);
      }
    }

    if (filter.months && filter.months.length) {
      filter.months.forEach(function (m) { parts.push(MONTH_DISP[m].toLowerCase()); });
    }
    if (filter.days && filter.days.length) {
      filter.days.forEach(function (d) { parts.push(String(d)); });
    }
    if (filter.saros !== null) {
      parts.push('saros ' + filter.saros);
    }
    if (filter.types && filter.types.length) {
      filter.types.forEach(function (t) { parts.push(t); });
    }
    if (filter.durRange) {
      var fmtDurToken = function(secs) {
        var m = Math.floor(secs/60), s = secs % 60;
        return m > 0 ? m + 'm' + (s ? s + 's' : '') : s + 's';
      };
      if (filter.durRange.max === 99999) parts.push('>' + fmtDurToken(filter.durRange.min));
      else                               parts.push('<' + fmtDurToken(filter.durRange.max));
    }

    if (filter.obscRange) {
      if (filter.obscRange.max === 100) {
        parts.push('>' + filter.obscRange.min + '%');
      } else {
        parts.push('<' + filter.obscRange.max + '%');
      }
    }
    if (filter.city) {
      parts.push(filter.city.toLowerCase());
      /* Re-emit "paris FRANCE". It filters nothing, but it is the user's own
         wording, and a pill click rebuilds this string — silently deleting a
         word they typed is its own small betrayal. */
      if (filter.cityQualifier) parts.push(filter.cityQualifier);
    } else if (filter.country) {
      /* Without this the country was silently DROPPED whenever the string was
         rebuilt from the filter — which is what every pill does. Clicking
         "annular" on "france total" rewrote the box as bare "annular" and
         quietly widened the search to the whole world.
         `country` is emitted where `city` would be because they are the same
         slot: the parser accepts only one location. */
      parts.push(filter.country);
      /* Re-parsing must land back on the country, not on a city that shares
         the name. Without the marker, "singapore" round-trips to the CITY and
         the pill silently changes what you were searching. */
      if (typeof lookupCity === 'function' && lookupCity(filter.country)
          && !_countryWins(filter.country, { name: filter.country }))
        parts.push('country');
    } else if (filter.coords) {
      parts.push('(' + filter.coords.lat.toFixed(5) + ', ' + filter.coords.lon.toFixed(5) + ')');
    }
    if (filter.text) parts.push(filter.text);

    return parts.join(' ');
  }


  /* ── Exports ─────────────────────────────────────────────────────────── */

  return {
    parseSearch:    parseSearch,
    applyFilter:    applyFilter,
    filterToString: filterToString
  };

}));
