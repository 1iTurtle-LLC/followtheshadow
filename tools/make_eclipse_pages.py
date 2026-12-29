#!/usr/bin/env python3
"""make_eclipse_pages.py: one static page per upcoming solar eclipse, for search engines.

    python3 tools/make_eclipse_pages.py http://127.0.0.1:8802/ [last_year]

Writes eclipses/<date>-<type>.html, eclipses/index.html and sitemap.xml. ASSISTANT
TOOL: the user has no Node or Python. Run it with a dev server up on the repo.

EVERY FIGURE COMES FROM THE RUNNING APP (computeEclipse, Cloud.sampleAt, tzlookup,
fmtDur...), driven through Playwright, so a page cannot disagree with the app it
links to. Re-run after a change to eclipse.js, the clouds or the formatters, and
once a year to drop past eclipses (they are removed from eclipses/ and the sitemap).
Needs: pip install playwright shapely, and Chrome.
"""
import datetime, glob, gzip, html, json, os, sys
from playwright.sync_api import sync_playwright
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://followtheshadow.com/'
URL  = sys.argv[1]
LAST = int(sys.argv[2]) if len(sys.argv) > 2 else 2050
IN_PATH, ELSEWHERE = 14, 12          # table lengths

# ── the figures, from the app ────────────────────────────────────────────────
JS = r"""
async (last) => {
  const now = new Date(), today = now.getUTCFullYear()*1e4 + (now.getUTCMonth()+1)*100 + now.getUTCDate();
  const cities = basemapData.cities.features.map(f => ({name: f.properties.name, pop: f.properties.pop || 0,
                   lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1]}));
  const zoneOffset = (zone, e) => {           // the app's own rule (tabs.js getAutoTzOffset)
    window._deviceTz = zone; return getAutoTzOffset(); };
  await Countries.load();
  const out = [];
  for (const e of eclipseIndex) {
    if (e.year*1e4 + e.month*100 + e.day < today || e.year > last) continue;
    selectedEntry = e;
    await Cloud.ensureSlices();
    const rec = (await loadChunk(e._chunk)).find(r => sameDate(r, e));
    const at = c => {
      const r = computeEclipse(rec, c.lat, c.lon, 0);
      if (!r.visible) return null;
      const zone = tzlookup(c.lat, c.lon), off = zoneOffset(zone, e), local = r.tMax + off;
      const cloud = Cloud.sampleAt(c.lon, c.lat);
      return {name: c.name, pop: c.pop, lat: c.lat, lon: c.lon, zone, tz: fmtTzOffset(off),
              time: fmtUT(local).slice(0, 5), day: Math.floor(local/24), ut: r.tMax, dur: r.durCentral || 0,
              durText: r.durCentral ? fmtDur(r.durCentral) : '', phase: r.durCentral ? typeName(typeCode(r.localPhase || r.type)) : '',
              osc: r.osc, oscText: fmtObsc(r.osc), alt: Math.round(r.sun.alt),
              clear: cloud == null ? null : Math.round((1 - cloud)*100)};
    };
    const all = cities.map(at).filter(Boolean);
    const cat = String(Math.round(e.cat_no)), countries = [];
    for (let i = 0; i < 400; i++) { const r = Countries.countryOsc(cat, i); if (r && r.central) countries.push(i); }
    const g = [e.ge[1], e.ge[2]], m = maxDurSecs(e), where = (m > 0 && e.gd) ? [e.gd[1], e.gd[2]] : g;
    out.push({cat: +cat, y: e.year, m: e.month, d: e.day, type: typeCode(e.eclipse_type), mag: e.magnitude,
              width: e.path_width || 0, saros: e.saros, geUT: fmtUT(geUT(e, rec.dt)).slice(0, 5), geDay: Math.floor(geUT(e, rec.dt)/24),
              ge: coordStr(g[0], g[1]), max: m > 0 ? fmtDur(m) : '', where: coordStr(where[0], where[1]),
              countries, all});
  }
  return out;
}
"""

def load(url):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'),
                              args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_context(service_workers='block').new_page()
        pg.goto(url)
        pg.wait_for_function("()=>eclipseIndex && eclipseIndex.length && basemapData && basemapData.cities", timeout=60000)
        data = pg.evaluate(JS, LAST)
        b.close()
        return data

# ── words ────────────────────────────────────────────────────────────────────
MON  = 'January February March April May June July August September October November December'.split()
KIND = {'T': 'Total', 'A': 'Annular', 'H': 'Hybrid', 'P': 'Partial'}
NOUN = {'T': 'totality', 'A': 'annularity', 'H': 'the central phase'}
E    = html.escape
THE  = {'United States of America': 'the United States', 'United Kingdom': 'the United Kingdom',
        'Dem. Rep. Congo': 'the Democratic Republic of the Congo', 'Congo': 'the Republic of the Congo',
        'Central African Rep.': 'the Central African Republic', 'Philippines': 'the Philippines', 'Netherlands': 'the Netherlands',
        'Eq. Guinea': 'Equatorial Guinea', 'S. Sudan': 'South Sudan', 'W. Sahara': 'Western Sahara',
        'Papua New Guinea': 'Papua New Guinea', 'Solomon Is.': 'the Solomon Islands', 'Marshall Is.': 'the Marshall Islands',
        'Fr. Polynesia': 'French Polynesia', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Maldives': 'the Maldives',
        'Dominican Rep.': 'the Dominican Republic', 'United Arab Emirates': 'the United Arab Emirates', 'Bahamas': 'the Bahamas',
        'Pitcairn Is.': 'the Pitcairn Islands', 'Cook Is.': 'the Cook Islands', 'Seychelles': 'the Seychelles',
        'Fr. S. Antarctic Lands': 'the French Southern Lands', 'Indian Ocean Ter.': 'the Australian Indian Ocean Territories',
        'Gambia': 'the Gambia', 'Cayman Is.': 'the Cayman Islands', 'Turks and Caicos Is.': 'the Turks and Caicos Islands',
        'Falkland Is.': 'the Falkland Islands', 'N. Mariana Is.': 'the Northern Mariana Islands',
        'S. Geo. and the Is.': 'South Georgia', 'Br. Indian Ocean Ter.': 'the British Indian Ocean Territory',
        'Heard I. and McDonald Is.': 'Heard Island', 'St. Helena': 'Saint Helena', 'St. Vin. and Gren.': 'Saint Vincent and the Grenadines', 'Wallis and Futuna Is.': 'Wallis and Futuna',
        'Faeroe Is.': 'the Faroe Islands', 'Isle of Man': 'the Isle of Man', 'Comoros': 'the Comoros', 'Czechia': 'Czechia',
        'Spratly Is.': 'the Spratly Islands', 'Siachen Glacier': 'the Siachen Glacier'}

def human(name): return THE.get(name, name)
def bare(name):
    n = human(name); n = n[4:] if n.startswith('the ') else n
    return n
def listing(a): return a[0] if len(a) == 1 else ', '.join(a[:-1]) + ' and ' + a[-1]
def date(e): return f"{e['d']} {MON[e['m']-1]} {e['y']}"
def slug(e): return f"{e['y']}-{e['m']:02d}-{e['d']:02d}-{KIND[e['type']].lower()}.html"
def title(e): return f"{KIND[e['type']]} solar eclipse, {date(e)}"
def day(n): return '' if n == 0 else (' <small>next day</small>' if n > 0 else ' <small>day before</small>')

CSS = """
@font-face{font-family:'Cormorant Garamond';font-weight:300;src:url('../fonts/CormorantGaramond-Light.woff2') format('woff2')}
@font-face{font-family:'JetBrains Mono';font-weight:400;src:url('../fonts/JetBrainsMono-Regular.woff2') format('woff2')}
@font-face{font-family:'JetBrains Mono';font-weight:700;src:url('../fonts/JetBrainsMono-Bold.woff2') format('woff2')}
*{box-sizing:border-box}
body{margin:0;background:#0a0c0f;color:#dde3ec;font:400 .92rem/1.7 'JetBrains Mono',Consolas,monospace;-webkit-text-size-adjust:100%}
header,main,footer{max-width:800px;margin:0 auto;padding:0 1.25rem}
header{padding-top:1.4rem}
header a{font-family:'Cormorant Garamond',Georgia,serif;font-weight:300;font-size:1.5rem;letter-spacing:.1em;text-transform:uppercase;color:#e8c98e;text-decoration:none}
h1{font-size:1.5rem;line-height:1.35;margin:1.6rem 0 .8rem;text-wrap:balance}
h2{font-size:1rem;color:#c8a96e;margin:2.6rem 0 .4rem}
a{color:#e8c98e;text-underline-offset:3px}
img{display:block;width:100%;height:auto;border:1px solid #253040;border-radius:4px;margin:1.4rem 0}
.go{display:inline-block;padding:.65rem 1.1rem;border:1px solid #c8a96e;border-radius:4px;text-decoration:none;font-weight:700}
.go:hover{background:#c8a96e;color:#0a0c0f}
.wide{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:.85rem;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.5rem .9rem .5rem 0;border-bottom:1px solid #253040;vertical-align:top;white-space:nowrap}
th{color:#7e8fa0;font-weight:400}
td small,.note{color:#7e8fa0}
.facts td:first-child{color:#7e8fa0}
.facts{max-width:34rem}
.facts td{white-space:normal}
.note{font-size:.8rem}
footer{margin-top:3rem;padding-bottom:3rem;font-size:.8rem;color:#7e8fa0}
footer nav{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-bottom:1.4rem;font-size:.85rem}
"""
SAFETY = ('Never look at the Sun with the naked eye, or through binoculars, a camera, or a telescope, without a '
          'certified solar filter. Use ISO 12312-2 eclipse glasses, except during totality itself.')

def page(path, ttl, desc, body, foot, image, alt):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(ttl)}</title>
<meta name="description" content="{E(desc)}">
<link rel="canonical" href="{SITE}{path}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="followtheshadow">
<meta property="og:title" content="{E(ttl)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:url" content="{SITE}{path}">
<meta property="og:image" content="{SITE}{image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{E(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0a0c0f">
<link rel="icon" href="../icons/favicon.ico" sizes="16x16 32x32 48x48">
<style>{CSS}</style>
</head>
<body>
<header><a href="../">followtheshadow</a></header>
<main>
{body}
</main>
<footer>
{foot}
<p><strong>Eye safety:</strong> {SAFETY}</p>
<p>Provided "as is", without warranty. Check other sources before planning a trip.<br>
Eclipse elements: Espenak &amp; Meeus, Five Millennium Canon of Solar Eclipses. Clouds: contains modified Copernicus Climate Change Service information 2026 (ERA5).
Maps: Natural Earth. &copy; 2026 1iTurtle LLC.</p>
</footer>
</body>
</html>
"""

def app(e, c=None):
    return f"../?e={e['cat']}" + (f"#q=({c['lat']:.4f}%2C{c['lon']:.4f})" if c else '')

def eclipse_page(e, prev, nxt):
    k, ttl, central = e['type'], title(e), e['type'] != 'P'
    noun = NOUN.get(k)
    wk = datetime.date(e['y'], e['m'], e['d']).strftime('%A')
    p = [f'<h1>{ttl}</h1>']

    if central:
        lead = f"On {wk} {date(e)}, "
        lead += {'T': "the Moon covers the Sun completely", 'A': "the Moon leaves a ring of Sun showing around its edge",
                 'H': "the eclipse is total along part of its path and annular along the rest"}[k]
        lead += (f". The path of {'totality' if k == 'T' else 'annularity' if k == 'A' else 'the shadow'} touches "
                 + listing([E(human(c)) for c in e['cnames']]) + '.') if e['cnames'] else ', on a path that meets no country.'
        lead += f" At its longest, {noun} lasts {e['max']}, near {e['where']}."
    else:
        lead = (f"On {wk} {date(e)}, the Moon covers part of the Sun. No place sees a total or annular eclipse. "
                f"At greatest eclipse, near {e['ge']}, the Moon reaches {e['mag']*100:.0f}% of the way across the Sun's disc.")
    p.append(f'<p>{lead}</p>')
    p.append(f'<p><a class="go" href="{app(e)}">Open this eclipse on the map</a></p>')
    alt = f"Map of the {KIND[k].lower()} solar eclipse of {date(e)}"
    p.append(f'<a href="{app(e)}"><img src="../php/thumb.php?e={e["cat"]}" width="1200" height="630" alt="{alt}"></a>')

    facts = [('Greatest eclipse', f"{e['geUT']} UT{day(e['geDay'])}, {e['ge']}")]
    if central:
        facts.append((f"Longest {noun.replace('the ', '')}", f"{e['max']}, {e['where']}"))
        if e['width']: facts.append(('Path width', f"{e['width']:.0f} km"))
    facts += [('Magnitude', f"{e['mag']:.4f}"), ('Saros', e['saros'])]
    p.append('<table class="facts">' + ''.join(f'<tr><td>{a}</td><td>{b}</td></tr>' for a, b in facts) + '</table>')

    path = sorted([c for c in e['all'] if c['dur'] > 0], key=lambda c: -c['pop'])
    shown = sorted(path[:IN_PATH], key=lambda c: c['ut'])
    hybrid = k == 'H'
    if shown:
        head = {'T': 'Totality', 'A': 'Annularity', 'H': 'Duration'}[k]
        p.append(f"<h2>Cities in the path</h2>")
        p.append('<div class="wide"><table><tr><th>City</th>' + ('<th>Sees</th>' if hybrid else '')
                 + f'<th>{head}</th><th>Clear sky</th><th>Maximum, local time</th><th>Sun</th></tr>')
        for c in shown:
            p.append(f'<tr><td><a href="{app(e, c)}">{E(c["name"])}</a><br><small>{E(bare(c["country"]))}</small></td>'
                     + (f'<td>{c["phase"]}</td>' if hybrid else '')
                     + f'<td>{c["durText"]}</td><td>{"" if c["clear"] is None else str(c["clear"]) + "%"}</td>'
                     + f'<td>{c["time"]} <small>{c["tz"]}</small>{day(c["day"])}</td><td>{c["alt"]}&deg;</td></tr>')
        p.append('</table></div>')
        more = f" The {IN_PATH} largest of the {len(path)} cities in the path that the app lists, in the order the shadow reaches them." if len(path) > IN_PATH else ''
        p.append(f'<p class="note">Durations are for the city center at sea level.{more}</p>')
        best = max((c for c in shown if c['clear'] is not None), key=lambda c: c['clear'], default=None)
        if best and len(shown) > 1:
            p.append(f'<p>Of these, {E(best["name"])} has historically had the clearest sky at eclipse hour: {best["clear"]}%.</p>')
    elif central:
        p.append(f'<p>None of the cities the app lists lies in the path.</p>')

    # The largest cities that see it as a partial, at most two to a time zone, so
    # that one country does not fill the table.
    rest, per = [], {}
    for c in sorted((c for c in e['all'] if not c['dur'] and c['osc'] >= 5), key=lambda c: -c['pop']):
        if per.get(c['zone'], 0) >= 2: continue
        per[c['zone']] = per.get(c['zone'], 0) + 1
        rest.append(c)
        if len(rest) == ELSEWHERE: break
    if rest:
        rest.sort(key=lambda c: -c['osc'])
        p.append(f"<h2>{'Partial eclipse elsewhere' if central else 'Cities that see it'}</h2>")
        p.append('<div class="wide"><table><tr><th>City</th><th>Sun covered</th><th>Clear sky</th><th>Maximum, local time</th><th>Sun</th></tr>')
        for c in rest:
            p.append(f'<tr><td><a href="{app(e, c)}">{E(c["name"])}</a><br><small>{E(bare(c["country"]))}</small></td><td>{c["oscText"]}</td>'
                     f'<td>{"" if c["clear"] is None else str(c["clear"]) + "%"}</td>'
                     f'<td>{c["time"]} <small>{c["tz"]}</small>{day(c["day"])}</td><td>{c["alt"]}&deg;</td></tr>')
        p.append('</table></div>')
    if shown or rest:
        p.append('<p class="note">Sun is its height above the horizon at maximum. Clear sky is the 1991&ndash;2020 average for that place, '
                 'hour and time of year. It is not a forecast. Local times assume today&rsquo;s time-zone rules.</p>')
    p.append(f'<p>For any other place, <a href="{app(e)}">open the map</a> and tap it: contact times, the Sun&rsquo;s position, terrain shadows and cloud history.</p>')

    foot = '<nav>' + (f'<a href="{slug(prev)}">&larr; {date(prev)}</a>' if prev else '<span></span>') \
         + '<a href="index.html">All upcoming eclipses</a>' + (f'<a href="{slug(nxt)}">{date(nxt)} &rarr;</a>' if nxt else '<span></span>') + '</nav>'
    names = [bare(c) for c in e['cnames']]
    desc = (f"{'Up to ' + e['max'].replace(chr(8201), ' ') + ' of ' + noun.replace('the ', '') + '. ' if central else ''}"
            + (f"Path over {listing(names[:4]) if len(names) <= 4 else ', '.join(names[:4]) + ' and more'}. " if names else '')
            + "Map, local times city by city, and historical cloud odds.")
    return page('eclipses/' + slug(e), f"{ttl}: {'path, ' if central else ''}times and cloud odds", desc, '\n'.join(p), foot,
                f"php/thumb.php?e={e['cat']}", alt)

def index_page(es):
    p = [f'<h1>Upcoming solar eclipses, {es[0]["y"]} to {es[-1]["y"]}</h1>',
         '<p>Each page has the path, local times city by city, and historical cloud odds. '
         'For every solar eclipse from 2000 BCE to 3000 CE, <a href="../">open the map</a>.</p>',
         '<div class="wide"><table><tr><th>Date</th><th>Type</th><th>Longest</th><th>Path</th></tr>']
    for e in es:
        n = [bare(c) for c in e['cnames']]
        p.append(f'<tr><td><a href="{slug(e)}">{date(e)}</a></td><td>{KIND[e["type"]]}</td><td>{e["max"]}</td>'
                 f'<td style="white-space:normal">{E(", ".join(n))}</td></tr>')
    p.append('</table></div>')
    return page('eclipses/index.html', f'Upcoming solar eclipses, {es[0]["y"]} to {es[-1]["y"]}: paths, times and cloud odds',
                f'Every solar eclipse from {es[0]["y"]} to {es[-1]["y"]}, with its path, local times and historical cloud odds.',
                '\n'.join(p), '', 'icons/og-image.png', 'The followtheshadow logo: a solar corona around the dark Moon.')

# ── build ────────────────────────────────────────────────────────────────────
es = load(URL)
feats = json.load(gzip.open(ROOT + '/data/basemap/countries.geojson.gz'))['features']
names = [f['properties'].get('display') or f['properties']['names'][0] for f in feats]
order = json.load(gzip.open(ROOT + '/data/country_index.json.gz'))['names']
assert order == [f['properties']['names'][0] for f in feats], 'country index and outlines are out of step'
geoms = [shape(f['geometry']).buffer(0) for f in feats]
tree, known = STRtree(geoms), {}
def country(c):
    k = (c['lat'], c['lon'])
    if k not in known: known[k] = names[tree.nearest(Point(c['lon'], c['lat']))]
    return known[k]
for e in es:
    e['cnames'] = sorted((names[i] for i in e['countries']), key=bare)
    for c in e['all']: c['country'] = country(c)

out = ROOT + '/eclipses'
os.makedirs(out, exist_ok=True)
for f in glob.glob(out + '/*.html'): os.remove(f)
for i, e in enumerate(es):
    open(f'{out}/{slug(e)}', 'w', encoding='utf8').write(eclipse_page(e, es[i-1] if i else None, es[i+1] if i + 1 < len(es) else None))
open(out + '/index.html', 'w', encoding='utf8').write(index_page(es))
urls = ['', 'followtheshadow-manual.html', 'eclipses/index.html'] + ['eclipses/' + slug(e) for e in es]
open(ROOT + '/sitemap.xml', 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + ''.join(f'  <url><loc>{SITE}{u}</loc></url>\n' for u in urls) + '</urlset>\n')
for e in es:                                   # a city in the path must be in a listed country
    odd = {c['country'] for c in e['all'] if c['dur']} - set(e['cnames'])
    if odd: print('CHECK', slug(e), odd, [(c['name'], c['durText']) for c in e['all'] if c['dur'] and c['country'] in odd][:4])
print(len(es), 'eclipses;', sorted({c for e in es for c in e['cnames'] if '.' in c and c not in THE}))
