#!/usr/bin/env python3
# =======================================================================
#           #############..........           followtheshadow
#        ###################.........
#       #####################.........        apply_gd.py
#      #######################.........       Writes greatest duration into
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
apply_gd.py — write Greatest Duration into data/index.json as one field, `gd`.
──────────────────────────────────────────────────────────────────────────────
    gd = [seconds, lat, lon (east +), UT hours, sun altitude °]

Sources:
  * central eclipses (7,604): gd_results.jsonl, from greatest_duration.py;
  * the 94 with no central line: their old max_duration_secs/_lat/_lon fields,
    which this script converts and removes (one convention, not two).
Shape and timing come from noncentral_durations.gd_field, the only writer of it.
duration_secs (Espenak's duration at greatest eclipse) is never touched.

RUN (repo root; stdlib only; idempotent):
    python3 "data build tools/apply_gd.py"
"""

import importlib.util, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location(
    "noncentral_durations", os.path.join(HERE, "noncentral_durations.py"))
NC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(NC)

INDEX = os.path.join(NC.DATA, "index.json")
OLD = ("max_duration_secs", "max_duration_lat", "max_duration_lon")


def main():
    with open(INDEX) as f:
        index = json.load(f)
    gd = {}
    with open(os.path.join(HERE, "gd_results.jsonl")) as f:
        for line in f:
            r = json.loads(line)
            if "secs" in r:
                gd[r["cat_no"]] = r

    n_central = n_nc = 0
    for e in index:
        r = gd.get(int(e["cat_no"]))
        if r:
            e["gd"] = NC.gd_field(NC.besselian_for(e), r["secs"], r["lat"], r["lon"])
            n_central += 1
        elif e.get("max_duration_secs") is not None:
            e["gd"] = NC.gd_field(NC.besselian_for(e), e["max_duration_secs"],
                                  e["max_duration_lat"], e["max_duration_lon"])
            n_nc += 1
        for k in OLD:
            e.pop(k, None)

    with open(INDEX, "w") as f:
        json.dump(index, f, separators=(",", ":"))
    total = sum(1 for e in index if "gd" in e)
    print(f"gd: {n_central} central from gd_results.jsonl, {n_nc} converted from "
          f"max_duration_*; {total} of {len(index)} records carry it")


if __name__ == "__main__":
    main()
