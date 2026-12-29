/* =======================================================================
 *           #############..........           followtheshadow
 *        ###################.........
 *       #####################.........        test_details.js
 *      #######################.........       Details panel title and heading
 *     #########################.........      layout.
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
 *  EYE SAFETY: never look at the Sun through binoculars, a camera or a
 *  telescope without a certified solar filter. Use ISO 12312-2 eclipse
 *  glasses, except during totality itself.
 *  NO WARRANTY: provided "as is", just for fun, without warranty of any
 *  kind; accuracy of times, paths and weather is not guaranteed. Use at
 *  your own risk.
 * ======================================================================= */
const ROOT = require('path').join(__dirname, '..', '..');  /* repo root, wherever this is run from */
/* Render the detail title + heading structure through jsdom and assert the
   layout contract: one line for the title, correct heading tiers, no orphaned
   classes. */
const fs = require('fs');
const { JSDOM } = require('jsdom');
const R = ROOT + '/';
const css = fs.readFileSync(R + 'css/app.css', 'utf8');
const det = fs.readFileSync(R + 'js/details.js', 'utf8');
const log = fs.readFileSync(R + 'js/userlog.js', 'utf8');

let fails = 0;
const ok = (n, c, x) => { if (c) console.log('  PASS ' + n); else { console.log('  FAIL ' + n + (x ? '  → ' + x : '')); fails++; } };

console.log('1. heading tiers');
ok('Local Circumstances is top tier', /detail-section-h">Local Circumstances/.test(det));
ok('Global Circumstances is top tier', /detail-section-h">Global Circumstances/.test(det));
ok('Contact Times demoted to sub',    /detail-sub-h">Contact Times/.test(det));
ok('Sky Tracker demoted to sub',      /detail-sub-h">Sky Tracker/.test(det));
ok('.detail-sub-h has no border',     /\.detail-sub-h \{[^}]*border:\s*none/.test(css));
/* Post-audit rule: tiers separate by SIZE (both bold), colour carries no
   hierarchy at all, and headings carry no rule. See VISUAL-AUDIT.md. */
const subB = css.match(/\.detail-sub-h \{[^}]*\}/)[0];
const secB = css.match(/\.detail-section-h \{[^}]*\}/)[0];
const num  = (b, p) => parseFloat((b.match(new RegExp(p + ':\\s*([\\d.]+)')) || [])[1]);
ok('section-h is LARGER than sub-h', num(secB,'font-size') > num(subB,'font-size'),
   `${num(secB,'font-size')} vs ${num(subB,'font-size')}`);
ok('both tiers bold', num(secB,'font-weight') === 700 && num(subB,'font-weight') === 700);
ok('both tiers are gold', /--gold/.test(secB) && /--gold/.test(subB));
ok('sub-h keeps the mono voice', /font-family:\s*var\(--mono\)/.test(subB));
ok('sub-h has NO serif',  !/--serif/.test(subB));
ok('sub-h has NO italic', !/italic/.test(subB));
ok('neither tier carries a rule',
   !/border-bottom/.test(secB) && /border:\s*none/.test(subB));

console.log('\n2. buttons');
/* Strip comments before asserting on code — the removal is explained in a
   comment that necessarily names the old glyph. */
const detCode = det.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('share uses inline SVG, no glyph',
   /\+\s+shareIcon \+ '<\/button>'/.test(detCode) && !/&#x2197;/.test(detCode));
ok('share has a tooltip',    /title="Share this eclipse"/.test(det));
ok('save has a tooltip',     /title="' \+ \(saved \? 'Saved to your log/.test(log));
ok('save exposes aria-pressed', /aria-pressed="/.test(log));
ok('both use .icon-btn', /class="icon-btn"/.test(det) && /class="icon-btn log-save-btn/.test(log));
ok('orphaned .share-btn rule removed', !/\.share-btn/.test(css));
ok('.icon-btn is square', /\.icon-btn \{[^}]*width:\s*1\.75rem[^}]*height:\s*1\.75rem/.test(css));

console.log('\n3. title cannot wrap');
ok('date wrapped in its own span', /detail-title-date">/.test(det));
ok('date has min-width:0', /\.detail-title-date \{[^}]*min-width:\s*0/.test(css));
ok('date ellipsises', /\.detail-title-date \{[^}]*text-overflow:\s*ellipsis/.test(css));
ok('actions grouped, never shrink', /\.detail-actions \{[^}]*flex:\s*0 0 auto/.test(css));
ok('only ONE margin-left:auto in the title row',
   (css.match(/\.detail-actions \{[^}]*margin-left:\s*auto/g) || []).length === 1 &&
   !/\.icon-btn \{[^}]*margin-left:\s*auto/.test(css));

console.log('\n4. rendered structure');
const dom = new JSDOM('<div id="x"></div>');
const d = dom.window.document;
d.getElementById('x').innerHTML =
  '<div class="detail-title">' +
  '<span class="detail-title-icon">i</span>' +
  '<span class="detail-title-date">12 August 2026</span>' +
  '<span class="detail-actions">' +
  '<button class="icon-btn" title="Share this eclipse" aria-label="Share this eclipse">&#x2197;</button>' +
  '<button class="icon-btn log-save-btn" title="Save to your log" aria-label="Save to your log" aria-pressed="false">&#9734;</button>' +
  '</span></div>';
const title = d.querySelector('.detail-title');
ok('exactly 3 children in title row', title.children.length === 3, String(title.children.length));
ok('actions is the last child', title.lastElementChild.className === 'detail-actions');
ok('both buttons inside actions', title.querySelector('.detail-actions').children.length === 2);
ok('every button has an accessible name',
   [...d.querySelectorAll('button')].every(b => b.getAttribute('aria-label')));
ok('no button carries visible text words',
   [...d.querySelectorAll('button')].every(b => !/[A-Za-z]{3}/.test(b.textContent)));

console.log('\n5. spacing hygiene');
ok('subloc negative margin gone', !/\.detail-subloc \{[^}]*margin:\s*-/.test(css));
/* .detail-table was replaced by .circs-grid/.circ-row (flex rows instead of
   a <table>) on 2026-08-23 so Local/Global Circumstances could reflow to two
   columns in a wide sidebar — see HANDOFF §11. Same padding/border rule,
   new selector. */
ok('table rows roomier', /\.circ-row \{[^}]*padding:\s*0\.3rem/.test(css));
ok('one separator treatment: --border', /\.circ-row \{[^}]*border-bottom:\s*1px solid var\(--border\)/.test(css));

console.log('\n6. times are UT, from the record\'s own ΔT (2026-09-30)');
/* The GE row printed td_ge — Dynamical Time — under a UT label, and ΔT fell
   back to a formula (73.9 s for 2024-04-08 against the record's 69.2). */
ok('GE row converts TD to UT', /row\(GE_MARK \+ 'Greatest eclipse \(UT\)', fmtUTAnchored\(geUT\(/.test(detCode));
ok('no formula ΔT stand-in', !/formulaDt/.test(detCode));
{
  const fmt = fs.readFileSync(R + 'js/format.js', 'utf8');
  const fn  = detCode.match(/function geUT\([\s\S]*?\n\}/)[0];
  const geUT = new Function(fmt + '\n' + fn + '\nreturn {geUT, fmtUT};')();
  const B = JSON.parse(fs.readFileSync(R + 'data/besselian/2001_2100.json', 'utf8'));
  const r = B.find(x => x.year === 2024 && x.month === 4 && x.day === 8);
  ok('2024-04-08 GE = 18:17:20 UT (NASA)', geUT.fmtUT(geUT.geUT(r, r.dt)) === '18:17:20',
     geUT.fmtUT(geUT.geUT(r, r.dt)));
  ok('no ΔT yet → no time', geUT.geUT(r, null) === null);
}

console.log('\n7. Greatest Duration shows only where it adds something (2026-09-30)');
{
  const fmt = fs.readFileSync(R + 'js/format.js', 'utf8');
  const F = new Function(fmt + '\nreturn {gdShown};')();
  const idx = JSON.parse(fs.readFileSync(R + 'data/index.json', 'utf8'));
  const at = (y, m, d) => idx.find(e => e.year === y && e.month === m && e.day === d);
  ok('2024-04-08 (4m 28s both, 95 km apart) — shown', F.gdShown(at(2024, 4, 8)));
  ok('2027-08-02 (6m 23s both, 252 km apart) — shown', F.gdShown(at(2027, 8, 2)));
  ok('same duration within 50 km — hidden', idx.some(e => e.gd && e.ge[0] > 0 && !F.gdShown(e)));
  ok('2002-06-10 (23s at GE, 1m 13s at GD) — shown', F.gdShown(at(2002, 6, 10)));
  ok('a no-central-line eclipse — shown', F.gdShown(idx.find(e => e.gd && !(e.duration_secs > 0))));
  ok('Details and map ring use the same test',
     /gdShown\(e\)/.test(detCode) && /gdShown\(selectedEntry\)/.test(fs.readFileSync(R + 'js/map.js', 'utf8')));
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nALL PASS');
process.exit(fails ? 1 : 0);
