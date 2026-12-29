#!/usr/bin/env python3
# =======================================================================
#           #############..........           followtheshadow
#        ###################.........
#       #####################.........        apply_ge.py
#      #######################.........       Writes greatest eclipse into
#     #########################.........      the eclipse index.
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
apply_ge.py — write greatest eclipse into data/index.json as one field, `ge`.
──────────────────────────────────────────────────────────────────────────────
    ge = [seconds, lat, lon (east +)]

From ge_results.jsonl (ge_results.js: js/pathgen.js compute_ge + js/eclipse.js),
on every record. The app reads GE's place and duration from `ge` ONLY;
Espenak's lat_dd_ge / lng_dd_ge / duration_secs / central_duration are his
figures at HIS ΔT and are never touched — the build tools compare against them.

RUN (repo root; stdlib only; idempotent):
    python3 "data build tools/apply_ge.py"
"""

import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(HERE, "..", "data", "index.json")


def main():
    with open(INDEX) as f:
        index = json.load(f)
    ge = {}
    with open(os.path.join(HERE, "ge_results.jsonl")) as f:
        for line in f:
            r = json.loads(line)
            ge[r["cat_no"]] = [r["secs"], r["lat"], r["lon"]]
    for e in index:
        e["ge"] = ge[int(round(e["cat_no"]))]      # KeyError = stale results: rerun ge_results.js
    with open(INDEX, "w") as f:
        json.dump(index, f, separators=(",", ":"))
    print(f"ge: written on {len(index)} of {len(index)} records")


if __name__ == "__main__":
    main()
