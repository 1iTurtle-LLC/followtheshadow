# What each file in "data build tools" does

Written 2026-08-31. Nothing here runs in the app — these build the data files
in `data/` that the app then reads.

---

## Eclipse paths

**The app no longer uses generated path files.** Paths are computed on the device
by `js/pathgen.js` (in a Web Worker, `js/pathgen-worker.js`; loaded and cached by
`js/paths.js`). To change a path, edit `js/pathgen.js` and bump its
`PATHGEN_VERSION`.

**gen_eclipse_paths.py** — the Python original of the path engine, now the
reference only: `js/pathgen.js` is its port (verified on all 11,898 eclipses).
Still imported by the country-index tools for its geometry helpers. It writes
`data/paths/paths_*.json.gz`, which the app no longer reads.

**ge_results.js** + **apply_ge.py** — greatest eclipse as the app computes it
(`js/pathgen.js` point, `js/eclipse.js` duration), written into `data/index.json`
as `ge = [secs, lat, lon]`. The app shows this, not Espenak's ΔT-dependent
figures. Rerun both after changing compute_ge, durations or ΔT.
`ge_results.jsonl` is the intermediate output.

**greatest_duration.py** + **apply_gd.py** — Greatest Duration: where and when
the central phase lasts longest, anywhere on Earth (searched off the central
line from every on-line maximum), for every central eclipse. NASA's on-line
point is kept as `line_*`. Writes `gd_results.jsonl` (~11 min, resumable; `--check`
compares with NASA path tables); `apply_gd.py` writes it into `data/index.json`
as `gd = [secs, lat, lon, UT hours, sun alt]`. Idempotent.

**noncentral_durations.py** — fills a gap in Espenak's catalog. When the
shadow axis misses the Earth entirely there is no central line, so the
duration field is 0 even though totality does happen somewhere on the limb.
This works out the real answer for the 94 eclipses affected. Its `gd_field()`
is the only writer of the `gd` shape.

---

## Catalog and time

**espenak_5000.csv** — Espenak's five-millennium catalog. The raw input.

**split_eclipse_data.py** — splits that CSV into per-century JSON chunks plus
an index, so the app can load a century at a time.

**delta_t.py** — a library, not run directly. All the ΔT (TT − UT) maths for
−1999 to +3000. The only file to touch if the ΔT formula ever changes.

**verify_dt.py** — run before anything ΔT-related. Spot-checks `delta_t.py`
against known reference values. Needs no data files or network.

**update_dt.py** — patches ΔT values into the century chunks, taking the best
available source for each date: USNO observed, USNO predicted, then the
Espenak–Meeus polynomial.

**deltat.data.txt / deltat.preds.txt** — the USNO observed and predicted
tables that `update_dt.py` reads.

---

## Countries

**name_countries.js** — the country outlines shipped with empty properties;
the names were lost when the file went through the antimeridian package. This
puts them back. Everything country-related depends on having been run.

**split_remote_units.js** — separates overseas territories from their parent
country. Natural Earth's "France" includes French Guiana, so `total france`
was matching an eclipse over South America.

**central_countries.py** — decides, per eclipse, which countries the umbra
actually crossed. Maximizes eclipse magnitude over each country's area; the
country is central if the peak reaches 1.0. Writes `data/central_countries.json.gz`.

**crosscheck_central.js** — checks one eclipse's central countries against
an independent method: `js/eclipse.js` on every border vertex and an interior
grid. A MISSED is a real finding; an EXTRA on a sliver is expected. Needs Node.

**apply_central.py** — writes just the central flags into an existing
`country_index.json.gz`, leaving the obscuration numbers alone. Superseded by
`build_country_index.py` but harmless.

**obscuration_countries.py** — the fast obscuration builder. Starts from a
3° grid, then climbs uphill and walks the coastline to find the true peak. Writes per-century parts, then
merges. Roughly 13 hours on one core; use `--jobs`.

**obscuration_exact.py** — the peak obscuration in a country computed exactly
rather than searched for: the closest point of the country to the shadow axis,
checked on every boundary segment.

**apply_exact_corrections.py** — applies an exact run's corrections to
`country_index.json.gz`, raises only: a measured value can only be too low.
`--dry-run` first.

**build_country_index.py** — assembles the final `country_index.json.gz` from
the obscuration table and the central table. Run with `--dry-run` first. In that
file, value = obscuration in 5% steps (4..20, where 20 is 100%), and a negative
value means the central path crossed that country.

---

## Cloud overlay

**gen_cloud_climatology.py** — downloads ERA5 cloud cover as a 1991–2020
climatology for one month and collapses it into 8 local-solar-time slices.

**encode_cloud.py** — turns those into the WebP tiles the app loads.

---

## Reference material

Espenak's *Fifty Year Canon of Solar Eclipses* (NASA RP-1178) is on
[NASA's eclipse site](https://eclipse.gsfc.nasa.gov/).

**how to run century-splitter.txt** — notes on the ΔT and splitting workflow.

**how to run local site.txt** — `python3 -m http.server 8000` from the repo
root, then localhost:8000.

---

## Normal order of things

Catalog and time first, then paths, then countries:

1. `verify_dt.py` → `update_dt.py`
2. `split_eclipse_data.py`
3. Paths: edit `js/pathgen.js`, bump `PATHGEN_VERSION`
4. `ge_results.js` → `apply_ge.py`; `greatest_duration.py` → `apply_gd.py`
5. `name_countries.js`, `split_remote_units.js`
6. `central_countries.py` and `obscuration_countries.py`
7. `build_country_index.py`

Cloud is independent of all of it.
