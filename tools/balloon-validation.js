#!/usr/bin/env node
// Ballongjakt: how often the game would pop the wrong balloon (balloon-validate.js), from the game's log of launch monitor shots and,
// when there is one, the launch monitor's own export of the same shots (matched by shot-reference.js: the same launch values and shot number).
//
//   node tools/balloon-validation.js ballongjakt-matning.csv [lm-export.csv] [--unit yd|m] [--side right_positive|left_positive] [--json]
//
//   ballongjakt-matning.csv   the game's log (the result card's "Mätdata" button)
//   lm-export.csv             the launch monitor app's CSV of the same session: its carry and side for each shot. Without it only the carry
//                             the bridge sent live is compared (a length, no balloon)
//   --unit                    for distance columns whose unit the export does not say (it is never guessed)
//   --side                    for a side written as a plain number: which way is positive in the export
'use strict';
const fs = require('fs');
const path = require('path');
const BV = require(path.join(__dirname, '..', 'balloon-validate.js'));
const SR = require(path.join(__dirname, '..', 'shot-reference.js'));

const CAT_SV = { agree_pop: 'samma ballong poppar', agree_miss: 'båda missar', wrong_balloon: 'olika ballonger poppar', false_pop: 'spelet poppar, LM missar',
                 missed_pop: 'LM poppar, spelet missar' };
const LEVEL_SV = { near: 'Nära', middle: 'Mellan', far: 'Långt' };

function arg(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; }
function files() {
  const out = [];
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--unit' || a === '--side') { i++; continue; }
    if (a.startsWith('--')) continue;
    out.push(a);
  }
  return out;
}

// run(logText, exportText, opts) -> { refused, matched, unmatched, results, summary }: also used by the tests
function run(logText, exportText, opts) {
  opts = opts || {};
  const log = BV.parseLog(logText);
  if (log.refused) return { refused: 'log: ' + log.refused };
  const refs = log.rows.map(function (r) { return typeof r.lm_carry_m === 'number' ? { carry_m: r.lm_carry_m, side_m: null, source: 'live' } : null; });
  let matched = 0, unmatched = [];
  if (exportText) {
    const imp = SR.parseImport(exportText, { name: 'export', distanceUnit: opts.unit, sideSign: opts.side });
    if (imp.refused) return { refused: 'export: ' + imp.refused, units: imp.units };
    const m = SR.match(imp.rows, log.rows.map(BV.asShot));
    m.matched.forEach(function (x) {
      const i = Number(x.cid.slice(3)), row = x.row;
      const toM = function (d) { return d && typeof d.value === 'number' ? (d.unit === 'yd' ? d.value / SR.YD : d.value) : null; };
      refs[i] = { carry_m: toM(row.carry), side_m: toM(row.side), source: 'export' };
    });
    matched = m.matched.length; unmatched = m.unmatched;
  }
  const results = log.rows.map(function (r, i) { return refs[i] ? BV.compare(r, refs[i]) : null; });
  return { refused: null, shots: log.rows.length, matched: matched, unmatched: unmatched, results: results, summary: BV.summary(results) };
}

function pct(x) { return x === null || x === undefined ? '–' : Math.round(x * 100) + ' %'; }
function m(x) { return x === null || x === undefined ? '–' : (x > 0 ? '+' : '') + x.toFixed(1) + ' m'; }
function groupText(g) {
  const lines = ['  slag med carry och sidled: ' + g.n + (g.lengthOnly ? '  (bara längd: ' + g.lengthOnly + ')' : '')];
  if (g.n) {
    lines.push('  fel ballong-beslut: ' + g.wrong + ' av ' + g.n + ' (' + pct(g.wrongRate) + ')');
    BV.CATS.forEach(function (c) { if (g.counts[c]) lines.push('    ' + CAT_SV[c] + ': ' + g.counts[c]); });
    lines.push('  spelet minus LM: längs siktlinjen median ' + m(g.dDown.median) + ' (medel |fel| ' + m(g.dDown.meanAbs).replace('+', '') + '), sidled median ' + m(g.dSide.median) +
               ' (medel |fel| ' + m(g.dSide.meanAbs).replace('+', '') + ')');
  }
  if (g.dCarry.n) lines.push('  carry, spelet minus LM: median ' + m(g.dCarry.median) + ' över ' + g.dCarry.n + ' slag');
  return lines.join('\n');
}
function report(r) {
  const s = r.summary, out = [];
  out.push('Ballongjakt: spelets bollflykt mot launch monitorns egen landning');
  out.push('Loggade LM-slag: ' + r.shots + (r.matched ? ', matchade mot exporten: ' + r.matched : '') + (r.unmatched.length ? ', inte matchade: ' + r.unmatched.length : ''));
  out.push('Obs: LM:ns carry är dess egen modell av flygningen, ingen uppmätt landning. Det som mäts är hur ofta de två modellerna är oense om en ballong.');
  out.push('\nAlla slag\n' + groupText(s.all));
  Object.keys(s.byLevel).forEach(function (l) { out.push('\n' + (LEVEL_SV[l] || l) + '\n' + groupText(s.byLevel[l])); });
  s.byBand.forEach(function (b) { out.push('\nLM-carry ' + b.band + '\n' + groupText(b)); });
  if (s.low.n || s.low.lengthOnly) out.push('\nLåga slag (utgångsvinkel under ' + BV.LOW_LAUNCH + '°)\n' + groupText(s.low));
  if (s.logMismatch) out.push('\n⚠ ' + s.logMismatch + ' slag där loggens besked inte är vad träffregeln ger i dag (regeln eller arenan har ändrats sedan).');
  return out.join('\n');
}

if (require.main === module) {
  const f = files();
  if (!f.length) { console.error('Användning: node tools/balloon-validation.js ballongjakt-matning.csv [lm-export.csv] [--unit yd|m] [--side right_positive|left_positive] [--json]'); process.exit(2); }
  const r = run(fs.readFileSync(f[0], 'utf8'), f[1] ? fs.readFileSync(f[1], 'utf8') : null, { unit: arg('--unit'), side: arg('--side') });
  if (r.refused) { console.error('Kan inte läsa filen: ' + r.refused + (r.units ? ' ' + JSON.stringify(r.units) : '')); process.exit(1); }
  console.log(process.argv.includes('--json') ? JSON.stringify(r, null, 1) : report(r));
}
module.exports = { run: run, report: report };
