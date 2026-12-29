#!/usr/bin/env python3
# =======================================================================
#           #############..........           followtheshadow
#        ###################.........
#       #####################.........        greatest_duration.py
#      #######################.........       Where and when each central
#     #########################.........      phase lasts longest.
#     #########################.........
#     #########################.........
#      #######################.........       Copyright (C) 2026
#       #####################.........        1iTurtle LLC
#        ###################.........         followtheshadow.com
#           #############..........
#
#  SPDX-License-Identifier: AGPL-3.0-or-later   (full text: LICENSE)
# =======================================================================
#  Source:   github.com/1iTurtle-LLC/followtheshadow
#  Contact:  app@followtheshadow.com
#  EYE SAFETY: never look at the Sun through binoculars, a camera or a
#  telescope without a certified solar filter. Use ISO 12312-2 eclipse
#  glasses, except during totality itself.
#  NO WARRANTY: provided "as is", just for fun, without warranty of any
#  kind; accuracy of times, paths and weather is not guaranteed. Use at
#  your own risk.
# =======================================================================
"""
greatest_duration.py — where and when is each eclipse's central phase LONGEST?
──────────────────────────────────────────────────────────────────────────────
The catalogue's `duration_secs` is the duration at GREATEST ECLIPSE (GE): the
instant the shadow axis passes nearest the Earth's centre. The longest central
phase — NASA's "Greatest Duration" (GD) — is usually within a fraction of a
second of it, but not always: annular paths can be longest at their sunrise or
sunset end, thousands of km from GE (2002-06-10: 22.8 s at GE, 72.6 s at GD).
Handoff: ON HOLD/GREATEST-DURATION.md.

METHOD (the handoff's §5). The duration surface is a long ridge along the
central line, so a 2-D hill climb can crawl, stall or wander. Instead:
  1. walk the central line IN TIME: at each instant t the central point is where
     the shadow axis pierces the ellipsoid — solved directly (centre_point), and
     checked: the shadow's offset from that point must be ~0;
  2. scan duration along it; refine every local maximum (golden section),
     including the two ends of the track, found by bisection;
  3. from every one of those maxima, climb in 2-D off the line (refine) and
     report the best: the TRUE longest point anywhere on Earth (user decision
     2026-10-20). NASA reports the best ON the central line; that is kept as
     line_secs / line_lat / line_lon, and --check compares it with NASA.
     offline_gain_s / offline_km: how much longer, and how far, the true point is.
The maths is noncentral_durations.py's, itself a checked port of js/eclipse.js.
Eclipses with no central line (the 94) are skipped: that script handles them.

RUN (from the repo root; stdlib only; resumable — re-run to continue):
    python3 "data build tools/greatest_duration.py" --check     # NASA reference cases
    python3 "data build tools/greatest_duration.py"             # all, -> gd_results.jsonl
    python3 "data build tools/greatest_duration.py" --limit 200 # a sample
Output: one JSON line per eclipse in "data build tools/gd_results.jsonl".
"""

import importlib.util, json, math, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location(
    "noncentral_durations", os.path.join(HERE, "noncentral_durations.py"))
NC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(NC)          # module has an if __name__ guard

DEG = math.pi / 180.0
E2  = 0.00669438                      # Earth's eccentricity², so √(1−e²) = 0.99664719
OUT = os.path.join(HERE, "gd_results.jsonl")
_poly = NC._poly


def _elements(rec, t):
    X = _poly((rec["x0"], rec["x1"], rec["x2"], rec["x3"]), t)
    Y = _poly((rec["y0"], rec["y1"], rec["y2"], rec["y3"]), t)
    d = _poly((rec["d0"], rec["d1"], rec["d2"], 0.0), t)
    M = _poly((rec["mu0"], rec["mu1"], rec["mu2"], 0.0), t)
    return X, Y, d, M


def axis_b2(rec, t):
    """> 0 while the shadow axis meets the Earth (ellipsoid) at time t."""
    X, Y, d, _ = _elements(rec, t)
    rho1 = math.sqrt(1.0 - E2 * math.cos(d * DEG) ** 2)
    y1 = Y / rho1
    return 1.0 - X * X - y1 * y1


def centre_point(rec, t):
    """(lat, lon_east) where the shadow axis pierces the ellipsoid at time t,
    or None if it misses. Standard Besselian inversion (Explanatory Supplement)."""
    X, Y, d, M = _elements(rec, t)
    dr = d * DEG
    rho1 = math.sqrt(1.0 - E2 * math.cos(dr) ** 2)
    y1 = Y / rho1
    b2 = 1.0 - X * X - y1 * y1
    if b2 < 0:
        return None
    z1 = math.sqrt(b2)
    sd1 = math.sin(dr) / rho1
    cd1 = math.sqrt(1.0 - E2) * math.cos(dr) / rho1
    sphi1 = y1 * cd1 + z1 * sd1
    H = math.atan2(X, z1 * cd1 - y1 * sd1) / DEG
    phi1 = math.asin(max(-1.0, min(1.0, sphi1)))
    lat = math.atan(math.tan(phi1) / math.sqrt(1.0 - E2)) / DEG
    lon_west = M - H - 0.00417807 * rec["dt"]
    return lat, ((-lon_west + 540.0) % 360.0) - 180.0


def axis_miss(rec, t, lat, lon):
    """Shadow-axis distance from the point at time t, in Earth radii (want ~0)."""
    lw = -(((lon + 540.0) % 360.0) - 180.0)
    o = NC.fundamental_args(rec, t, lat, lw, 0.0, rec["dt"])
    return math.hypot(o["u"], o["v"])


def dur_at(rec, t):
    p = centre_point(rec, t)
    return (NC.totality_seconds(rec, p[0], p[1]), p) if p else (0.0, None)


def _edge(rec, a, b):
    """Bisect axis_b2 between a (inside, >0) and b (outside) to ~0.004 s."""
    for _ in range(60):
        m = 0.5 * (a + b)
        if axis_b2(rec, m) > 0: a = m
        else: b = m
        if abs(b - a) < 1e-9: break
    return a


def _golden(rec, a, b):
    g = (math.sqrt(5) - 1) / 2
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = dur_at(rec, c)[0], dur_at(rec, d)[0]
    while abs(b - a) > 1e-7:                     # hours: ~0.4 ms
        if fc >= fd: b, d, fd = d, c, fc; c = b - g * (b - a); fc = dur_at(rec, c)[0]
        else:        a, c, fc = c, d, fd; d = a + g * (b - a); fd = dur_at(rec, d)[0]
    t = 0.5 * (a + b)
    return t, dur_at(rec, t)


def greatest_duration(rec, step=0.004):          # 0.004 h = 14.4 s along the track
    ts = []
    t = rec["tmin"] - 0.5
    while t <= rec["tmax"] + 0.5:
        ts.append(t); t += step
    inside = [axis_b2(rec, t) > 0 for t in ts]
    if not any(inside):
        return None
    # Track ends: the first/last instants the axis meets the Earth. The longest
    # annularity is often right there, with the sun on the horizon.
    i0 = inside.index(True); i1 = len(inside) - 1 - inside[::-1].index(True)
    t_start = _edge(rec, ts[i0], ts[i0 - 1]) if i0 > 0 else ts[i0]
    t_end   = _edge(rec, ts[i1], ts[i1 + 1]) if i1 < len(ts) - 1 else ts[i1]
    grid = [t_start] + [x for x in ts if t_start < x < t_end] + [t_end]
    vals = [dur_at(rec, x)[0] for x in grid]

    cands = []
    for i, v in enumerate(vals):
        lo = vals[i - 1] if i > 0 else -1.0
        hi = vals[i + 1] if i < len(vals) - 1 else -1.0
        if v > 0 and v >= lo and v >= hi:
            cands.append(_golden(rec, grid[max(0, i - 1)], grid[min(len(grid) - 1, i + 1)]))
    if not cands:
        return None
    t_best, (d_line, p) = max(cands, key=lambda c: c[1][0])

    # The TRUE longest point (user decision 2026-10-20): off the line the duration
    # can be longer — median +0.004 s, 99% <= 0.21 s, worst +3.7 s at 196 km
    # (177-12-08). Climb from EVERY line maximum, not just the best: a lower one
    # could gain more. NASA's on-line point is kept as line_* for --check.
    d2 = None
    for _t, (_d, _p) in cands:
        r2 = NC.refine(rec, _p[0], _p[1], 0.01)
        if d2 is None or r2[0] > d2:
            d2, lat2, lon2 = r2
    off_km = 111.2 * math.hypot(lat2 - p[0], (lon2 - p[1]) * math.cos(p[0] * DEG))
    lat, lon = lat2, lon2
    lw = -(((lon + 540.0) % 360.0) - 180.0)
    t_max = NC.find_maximum(rec, lat, lw, 0.0, rec["dt"])
    o = NC.fundamental_args(rec, t_max, lat, lw, 0.0, rec["dt"])
    return {
        "secs": round(d2, 2), "lat": round(lat, 4), "lon": round(lon, 4),
        "line_secs": round(d_line, 2), "line_lat": round(p[0], 4), "line_lon": round(p[1], 4),
        "ut_hours": round((rec["t0"] + t_max - rec["dt"] / 3600.0) % 24, 5),
        "sun_alt": round(NC.sun_alt(o, lat), 2),
        "phase": "total" if o["L2p"] < 0 else "annular",
        "offline_gain_s": round(d2 - d_line, 3), "offline_km": round(off_km, 2),
        "axis_check": axis_miss(rec, t_best, p[0], p[1]),
        "n_maxima": len(cands),
    }


# ── NASA reference cases (Espenak's path tables, "Greatest Duration") ──────
# NASA uses its own ΔT, so positions can differ by a few km and seconds by a
# few tenths; a real error shows up as tens of km or whole seconds.
REF = [  # (y, m, d, secs, lat, lon_east, "hh:mm:ss UT")
    (2024, 4, 8,  268.2,  25 + 56/60, -(103 + 31/60), "18:19:33"),
    (2044, 8, 23, 123.8,  64 + 34/60, -(120 + 22/60), "01:15:08"),
    (2002, 6, 10,  72.6,   1 + 20/60,   120 + 41/60,  "21:54:30"),   # sunrise end
    (2021, 6, 10, 231.2,  80 + 49/60,  -(66 + 47/60), "10:41:58"),
    (2023, 4, 20,  76.1, -(9 + 43/60),  125 + 40/60,  "04:16:16"),   # hybrid
    (2050, 5, 20,  21.4, -(40 + 15/60), -(124 + 33/60), "20:39:15"), # hybrid
    (2049, 11, 25, 41.8,  21 +  2/60,    37 + 51/60,  "03:49:13"),   # hybrid, ANNULAR end
    (2003, 5, 31, 216.8,  66 + 26/60,  -(24 +  1/60), "04:07:54"),   # 4,600 km-wide path
]


def _hms(h):
    s = round(h * 3600); return "%02d:%02d:%02d" % (s // 3600 % 24, s // 60 % 60, s % 60)


def check(index):
    print("NASA Greatest Duration vs this script")
    by_date = {(e["year"], e["month"], e["day"]): e for e in index}
    worst_km = worst_s = 0.0
    for y, m, d, secs, lat, lon, ut in REF:
        e = by_date[(y, m, d)]; rec = NC.besselian_for(e)
        r = greatest_duration(rec)
        km = 111.2 * math.hypot(r["line_lat"] - lat, (r["line_lon"] - lon) * math.cos(lat * DEG))
        worst_km, worst_s = max(worst_km, km), max(worst_s, abs(r["line_secs"] - secs))
        print(f"  {y}-{m:02d}-{d:02d} {e['eclipse_type']:<3} NASA {secs:6.1f}s {ut}   ours {r['line_secs']:6.1f}s "
              f"{_hms(r['ut_hours'])}  off {km:6.1f} km  sun {r['sun_alt']:5.1f}°  "
              f"(ΔT ours {rec['dt']:.1f}s)  axis {r['axis_check']:.1e}  off-line +{r['offline_gain_s']}s")
    print(f"  worst: {worst_s:.2f} s, {worst_km:.1f} km")
    return worst_s, worst_km


def main():
    with open(os.path.join(NC.DATA, "index.json")) as f:
        index = json.load(f)
    if "--check" in sys.argv:
        check(index); return
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None
    done = set()
    if os.path.exists(OUT):
        with open(OUT) as f:
            for line in f:
                try: done.add(json.loads(line)["cat_no"])
                except (ValueError, KeyError): pass      # a line cut off by a stop
    todo = [e for e in index if NC.is_central_type(e) and not NC.is_noncentral(e)
            and int(e["cat_no"]) not in done]
    if limit: todo = todo[:limit]
    print(f"{len(done)} already done; {len(todo)} to go -> {OUT}")
    t0 = time.time()
    with open(OUT, "a") as out:
        for n, e in enumerate(todo, 1):
            rec = NC.besselian_for(e)
            r = greatest_duration(rec) if rec else None
            row = {"cat_no": int(e["cat_no"]), "date": f"{e['year']}-{e['month']:02d}-{e['day']:02d}",
                   "type": e["eclipse_type"], "ge_secs": e.get("duration_secs")}
            row.update(r or {"error": "no central line found"})
            out.write(json.dumps(row) + "\n"); out.flush()
            if n % 100 == 0 or n == len(todo):
                el = time.time() - t0
                print(f"  {n}/{len(todo)}  {el/60:.1f} min, ~{el/n*(len(todo)-n)/60:.0f} min left", flush=True)


if __name__ == "__main__":
    main()
