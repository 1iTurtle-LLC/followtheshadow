#!/usr/bin/env python3
# =======================================================================
#           #############..........           followtheshadow
#        ###################.........
#       #####################.........        apply_banners.py
#      #######################.........       Stamps this licence banner onto
#     #########################.........      the source files.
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
"""Stamp the followtheshadow licence banner onto the project's own source files.

Usage (from the repo root):
    python3 tools/apply_banners.py --source github.com/OWNER/REPO            # dry run
    python3 tools/apply_banners.py --source github.com/OWNER/REPO --write    # apply
    ... --replace   rebuild banners that are already there (e.g. new purpose text)

Spec and history: HANDOFF change log, 2026-10-01c. The file list and purposes are the
PURPOSES table below; a file not listed is never touched.
"""
import argparse, os, re, sys

MARK = 'SPDX-License-Identifier: AGPL-3.0-or-later'
WIDTH = 78                      # hard limit, every line
RULE = '=' * 71

SUN = [                         # the user's partial eclipse: moon (#) over sun (.)
    "         #############..........",
    "      ###################.........",
    "     #####################.........",
    "    #######################.........",
    "   #########################.........",
    "   #########################.........",
    "   #########################.........",
    "    #######################.........",
    "     #####################.........",
    "      ###################.........",
    "         #############..........",
]

BOTTOM = [                      # the sandwich between the two lower rules
    "Source:   {source}",
    "Contact:  app@followtheshadow.com",
    "EYE SAFETY: Never look at the Sun with the naked eye, or through",
    "binoculars, a camera, or a telescope, without a certified solar",
    "filter. Use ISO 12312-2 eclipse glasses, except during totality",
    "itself.",
    'NO WARRANTY: provided "as is", just for fun, without warranty of any',
    "kind; accuracy of times, paths and weather is not guaranteed. Use at",
    "your own risk.",
]

PURPOSES = {
    # ── App ──
    'index.html': "The app: page structure, panels, and the single BUILD stamp.",
    'followtheshadow-manual.html': "The user manual.",
    'css/app.css': "All of the app's styling.",
    'sw.js': "Service worker: offline shell and the field cache.",
    'php/sat.php': "Same-origin proxy for satellite imagery.",
    'php/report.php': "Online check, and emails the owner when map tiles fail.",
    'js/init.js': "Start-up: loads the catalogue and opens the map.",
    'js/state.js': "Shared app state and data loading, with caches.",
    'js/tabs.js': "Switching between the app's tabs.",
    'js/url.js': "Wires up buttons and inputs to what they do.",
    'js/format.js': "Formatting of dates, times, angles and numbers.",
    'js/map.js': "The globe: basemaps, markers, the sun arrow, going offline.",
    'js/eclipse.js': "Local circumstances from Besselian elements.",
    'js/local.js': "Computes the eclipse as seen from the chosen spot.",
    'js/details.js': "The Details panel: contact times and eclipse facts.",
    'js/pathgen.js': "Computes an eclipse's full path from its elements.",
    'js/pathgen-worker.js': "Runs the path computation off the main thread.",
    'js/paths.js': "Paths on demand, cached on the device.",
    'js/search-parser.js': "Reads search text into dates, places and types.",
    'js/search-ui.js': "The search box: typing, pills, coordinates.",
    'js/search-list.js': "The list of matching eclipses.",
    'js/historic.js': "Historic eclipses: the link icon and map badge.",
    'js/search-cities.js': "Finds cities named in a search.",
    'js/search-countries.js': "Finds countries named in a search.",
    'js/cloud-average.js': "Historical cloud cover (1991-2020 average).",
    'js/cloud-photo.js': "Live cloud: cloud thickness in daylight (Map) and satellite pictures (Pic).",
    'js/cloud-ui.js': "The cloud overlay's caption strip and mode switch.",
    'js/favorability.js': "One score for how good each spot is.",
    'js/favorability-ui.js': "The favorability button and its caption strip.",
    'js/shadow-layer.js': "Terrain shadows: where hills block the sun.",
    'js/shadow-ui.js': "Wires terrain shadows into the map.",
    'js/starmap.js': "Planets and bright stars for the sky diagram.",
    'js/starmap-ui.js': "The sky diagram: the sun's path during the eclipse.",
    'js/starfield.js': "The starfield behind the globe.",
    'js/userlog.js': "The Log: eclipses you saved or have seen.",
    'js/share.js': "Sharing an eclipse as a link or text.",
    'js/kmz.js': "Exports an eclipse as a KMZ for Google Earth.",
    'js/tshirt.js': "The poster: many eclipse paths on one flat map.",
    # ── Test suite and tools ──
    'tools/apply_banners.py': "Stamps this licence banner onto the source files.",
    'tools/set_build.js': "Bumps BUILD everywhere it appears, in one command.",
    'tools/checks/run.js': "Runs every test suite.",
    'tools/checks/test_country.js': "Country search against documented eclipse history.",
    'tools/checks/test_details.js': "Details panel title and heading layout.",
    'tools/checks/test_eclipse.js': "Invariants of the local-circumstances maths.",
    'tools/checks/test_favorability.js': "The favorability score, without a map.",
    'tools/checks/test_horizon_clip.js': "Horizon clipping changed nothing it shouldn't.",
    'tools/checks/test_hygiene.js': "Structural tidiness of the stylesheet.",
    'tools/checks/test_imagery.js': "Satellite-photo wiring, against a fake map.",
    'tools/checks/test_paths.js': "Paths computed on the device, and their caches.",
    'tools/checks/test_picker.js': "The basemap picker's click logic.",
    'tools/checks/test_satellite.js': "Live-cloud decoding, without a map or network.",
    'tools/checks/test_search_types.js': "What eclipse-type words mean in a search.",
    'tools/checks/test_starmap.js': "Planet and star positions for the sky diagram.",
    'tools/checks/test_sw.js': "The service worker's caching rules.",
    'tools/checks/test_tshirt.js': "Poster projections, bands and SVG output.",
    'tools/checks/test_userlog.js': "The Log, against the real page.",
    'tools/checks/test_years.js': "BCE/CE year numbering.",
    'tools/checks/rig-server.js': "Test rig: real browser, real modules, live proxy.",
    'tools/checks/rig.html': "Test rig page.",
    'tools/checks/rig-now.html': "Test rig page for live cloud.",
    'tools/checks/rig-shot.js': "Screenshots a rig page.",
    'tools/checks/fullpreview.js': "Renders a live-cloud composite to an image.",
    'tools/checks/tilepreview.js': "Renders satellite-photo tiles to an image.",
    'tools/checks/irdecode.js': "Checks how real infrared tiles decode.",
    'tools/checks/calib.py': "Shared helpers for the cloud test harness.",
    'tools/checks/calibrate_cloud.py': "Fits live cloud's infrared-to-cloud constants.",
    'tools/checks/mkframes.py': "Builds satellite test frames for the harness.",
    'tools/checks/bgtest.py': "Tests whether rounding timestamps changes cloud.",
    'tools/checks/verify_gibs.html': "Probe: NASA GIBS layer names and times.",
    'tools/checks/verify_gibs_clm.html': "Probe: NASA GIBS cloud masks.",
    'tools/checks/verify_eumetsat.html': "Probe: EUMETSAT layers for Meteosat.",
    'tools/checks/verify_eum_freshness.html': "Probe: how fresh EUMETSAT layers are.",
    'tools/checks/verify_clm.html': "Probe: EUMETSAT cloud-mask layers.",
    'tools/checks/verify_goes_composite.html': "Probe: GOES-East cloud composite.",
    'tools/checks/verify_boundary_composite.html': "Probe: the GOES-East / EUMETSAT boundary.",
    'tools/checks/verify_cloud_composite.html': "Probe: the multi-satellite cloud composite.",
    'tools/checks/verify_cloud_image_source.html': "Probe: live cloud as an image source.",
    # ── Data build tools ──
    'data build tools/split_eclipse_data.py': "Splits Espenak's catalogue into century chunks.",
    'data build tools/delta_t.py': "Computes delta-T for every eclipse, -1999 to +3000.",
    'data build tools/update_dt.py': "Writes improved delta-T values into the chunks.",
    'data build tools/verify_dt.py': "Spot-checks the delta-T formulas.",
    'data build tools/gen_eclipse_paths.py': "Reference path generator (pathgen.js is its port).",
    'data build tools/noncentral_durations.py': "Durations for eclipses off the central line.",
    'data build tools/gen_cloud_climatology.py': "Downloads ERA5 cloud cover for one month.",
    'data build tools/encode_cloud.py': "Turns a month of cloud data into the app's images.",
    'data build tools/build_country_index.py': "Assembles the country index the app reads.",
    'data build tools/central_countries.py': "Which countries the central shadow crosses.",
    'data build tools/apply_central.py': "Writes central-path flags into the country index.",
    'data build tools/crosscheck_central.js': "Checks central countries by an independent method.",
    'data build tools/obscuration_countries.py': "Peak sun coverage in every country.",
    'data build tools/obscuration_exact.py': "Peak coverage in a country, computed exactly.",
    'data build tools/apply_exact_corrections.py': "Applies only the raises from an exact run.",
    'data build tools/name_countries.js': "Attaches country names to the country outlines.",
    'data build tools/split_remote_units.js': "Separates overseas territories from their countries.",
    'data build tools/greatest_duration.py': "Where and when each central phase lasts longest.",
    'data build tools/apply_gd.py': "Writes greatest duration into the eclipse index.",
    'index.php': "Link previews that name the eclipse being shared.",
    # ── Shadow-layer study files (user, 2026-10-01: banner them) ──
}

def wrap(text, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        if len(w) > width: return None
        cur2 = (cur + ' ' + w) if cur else w
        if len(cur2) <= width: cur = cur2
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

def body(path, purpose, source):
    name = os.path.basename(path)
    aw = max(len(s) for s in SUN)
    for gap in (6, 5, 4, 3, 2):                # widen the text column only if needed
        tw = WIDTH - (4 + aw + gap)
        p = wrap(purpose, tw)
        if p is not None and len(p) <= 3 and len(name) <= tw: break
    else:
        sys.exit(f'{path}: purpose or name does not fit in 3 lines; shorten it.')
    right = ['followtheshadow', '', name] + p + [''] * (3 - len(p)) + \
            ['', 'Copyright (C) 2026', '1iTurtle LLC', 'followtheshadow.com', '']
    rows = [(SUN[i].ljust(aw) + ' ' * gap + right[i]).rstrip() for i in range(len(SUN))]
    rows += ['', MARK + '   (full text: LICENSE)']
    return rows, [b.format(source=source) for b in BOTTOM]

def render(style, rows, bottom):
    if style == 'hash':
        top, pre, mid, end = '# ' + RULE, '#  ', '# ' + RULE, '# ' + RULE
    else:
        top = ('<!-- ' if style == 'html' else '/* ') + RULE
        pre, mid = ' *  ', ' * ' + RULE
        end = ' * ' + RULE + (' -->' if style == 'html' else ' */')
    out = [top] + [(pre + r).rstrip() for r in rows] + [mid] + \
          [(pre + b).rstrip() for b in bottom] + [end]
    for l in out:
        if len(l) > WIDTH: sys.exit(f'line too long ({len(l)}): {l}')
    inner = '\n'.join(out[1:-1])
    if '--' in inner: sys.exit('double hyphen inside the banner (breaks HTML/XML comments)')
    return '\n'.join(out) + '\n'

def style_of(path):
    ext = path.rsplit('.', 1)[-1].lower()
    return {'py': 'hash', 'html': 'html'}.get(ext, 'block')   # js, css, php → block

def insert(text, banner, style):
    """After a shebang, a Python coding line, <?php, or <!DOCTYPE …>; else at the top."""
    lines = text.split('\n'); i = 0
    if lines and lines[0].startswith('#!'): i = 1
    if style == 'hash' and len(lines) > i and re.search(r'coding[:=]', lines[i]): i += 1
    if i == 0 and lines and lines[0].strip() == '<?php': i = 1
    if i == 0 and style == 'html':
        m = re.match(r'\s*<!doctype html>', text, re.I)
        if m:
            return text[:m.end()] + '\n' + banner + text[m.end():].lstrip('\n') \
                   if text[m.end():].startswith('\n') else text[:m.end()] + '\n' + banner + text[m.end():]
    head = '\n'.join(lines[:i]); rest = '\n'.join(lines[i:])
    return (head + '\n' if i else '') + banner + rest

BANNER_LINE = re.compile(r'^(?: \*|#)  ' + re.escape(MARK) + r'   \(full text: LICENSE\)$', re.M)

def has_banner(text):
    return bool(BANNER_LINE.search('\n'.join(text.split('\n')[:40])))

def strip_banner(text):
    """Remove an existing banner (for --replace)."""
    pat = re.compile(r'(<!-- |/\* |# )={71}\n(?:.*\n)*?.*' + re.escape(MARK) + r'.*\n(?:.*\n)*?.*={71}(?: \*/| -->)?\n')
    return pat.sub('', text, count=1)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--source', required=True, help='public repo, e.g. github.com/OWNER/REPO')
    ap.add_argument('--write', action='store_true'); ap.add_argument('--replace', action='store_true')
    a = ap.parse_args()
    if '<' in a.source or 'OWNER' in a.source: sys.exit('--source must be the real repo URL')
    done = skipped = 0
    for path, purpose in PURPOSES.items():
        if not os.path.exists(path): sys.exit(f'missing: {path}')
        text = open(path, encoding='utf-8').read()
        if has_banner(text):
            if not a.replace: skipped += 1; continue
            text = strip_banner(text)
        style = style_of(path)
        rows, bottom = body(path, purpose, a.source)
        new = insert(text, render(style, rows, bottom), style)
        if a.write: open(path, 'w', encoding='utf-8').write(new)
        done += 1
    print(f"{'stamped' if a.write else 'would stamp'} {done} file(s); {skipped} already had a banner")

if __name__ == '__main__':
    main()
