import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import ts from 'typescript';

// 거리센서 page optics only: DN40 illuminance / colour temperature,
// saturation limit and signal quality over measured TCS34725 counts.
// The deleted VLOP helpers (reflectance, vegetation indices,
// classification, filters, auto-exposure, eclipse, OOK, Pearson,
// HSV/CIEDE2000, exposure rescaling, white-confirmation override)
// and the colour command API are gone, so nothing here tests them.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mira-optical-'));
{
  const code = ts.transpileModule(fs.readFileSync('src/optical/optics.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  fs.writeFileSync(path.join(temp, 'optics.mjs'), code);
}
const O = await import('file://' + path.join(temp, 'optics.mjs'));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

// Only the simplified surface remains exported.
assert.deepEqual(Object.keys(O).sort(),
  ['chromaticity', 'dn40', 'isValidCounts', 'saturationLimit', 'signalQuality']);

// Count validity: finite 0..65535 on every channel, nothing invented.
assert.equal(O.isValidCounts({ red: 0, green: 0, blue: 0, clear: 0 }), true);
assert.equal(O.isValidCounts({ red: 65535, green: 0, blue: 0, clear: 1 }), true);
assert.equal(O.isValidCounts(null), false);
assert.equal(O.isValidCounts(undefined), false);
assert.equal(O.isValidCounts({ red: -1, green: 0, blue: 0, clear: 1 }), false);
assert.equal(O.isValidCounts({ red: 65536, green: 0, blue: 0, clear: 1 }), false);
assert.equal(O.isValidCounts({ red: NaN, green: 0, blue: 0, clear: 1 }), false);

// Saturation limit (datasheet: 1024 counts per 2.4 ms cycle, cap 65535)
assert.equal(O.saturationLimit(2.4), 1024);
assert.equal(O.saturationLimit(24), 10240);
assert.equal(O.saturationLimit(154), 65535);
assert.equal(O.saturationLimit(614.4), 65535);
assert.equal(O.saturationLimit(null), null);
assert.equal(O.saturationLimit(0), null);
assert.equal(O.saturationLimit(-5), null);
assert.equal(O.saturationLimit(NaN), null);

// Signal quality: full-scale %, saturated channels (>=98 % of limit),
// near saturation (>=85 %), low signal, firmware saturation flag.
{
  const q = O.signalQuality({ red: 500, green: 600, blue: 400, clear: 1000 }, 24);
  assert.equal(q.limit, 10240);
  near(q.fullScalePct, 1000 / 10240 * 100, 1e-12);
  assert.equal(q.saturated, false);
  assert.equal(q.nearSaturation, false);
  assert.equal(q.lowSignal, false);
  assert.deepEqual(q.saturatedChannels, []);
}
{
  const nearSat = O.signalQuality({ red: 9000, green: 100, blue: 100, clear: 9000 }, 24);
  assert.equal(nearSat.nearSaturation, true);
  assert.equal(nearSat.saturated, false);
  const sat = O.signalQuality({ red: 10240, green: 100, blue: 100, clear: 10030 }, 24);
  assert.equal(sat.saturated, true);
  assert.equal(sat.nearSaturation, false);
  assert.deepEqual(sat.saturatedChannels, ['R']); // clear 10030 < 98 % of 10240
  near(sat.fullScalePct, 100, 1e-12);
  // Firmware-reported saturation counts even below the digital limit.
  assert.equal(O.signalQuality({ red: 500, green: 600, blue: 400, clear: 1000 }, 24, true).saturated, true);
}
{
  // Low signal: clear < 0.5 % of full scale, or < 10 counts outright.
  assert.equal(O.signalQuality({ red: 10, green: 10, blue: 10, clear: 40 }, 24).lowSignal, true);
  assert.equal(O.signalQuality({ red: 1, green: 1, blue: 1, clear: 5 }, null).lowSignal, true);
  // No integration time: no limit, no percentage, no saturation guess.
  const q = O.signalQuality({ red: 500, green: 600, blue: 400, clear: 1000 }, null);
  assert.equal(q.limit, null);
  assert.equal(q.fullScalePct, null);
  assert.equal(q.saturated, false);
  assert.equal(q.nearSaturation, false);
  assert.equal(q.lowSignal, false);
  assert.deepEqual(q.saturatedChannels, []);
}

// DN40 worked example: R500 G600 B400 C1000, gain 4x, 24 ms
// IR=(1500-1000)/2=250, R'=250 G'=350 B'=150, CPL=24*4/60=1.6
// lux=(0.136*250+350-0.444*150)/1.6=198.375, CCT=3810*0.6+1391=3677
{
  const r = O.dn40({ red: 500, green: 600, blue: 400, clear: 1000 }, { gain: 4, integrationMs: 24 });
  near(r.lux, 198.375, 1e-9);
  near(r.cctK, 3677, 1e-9);
  assert.equal(r.cctReason, 'ok');
}
// Coloured source (red LED): colour temperature is N/A, lux still computed
{
  const r = O.dn40({ red: 900, green: 100, blue: 80, clear: 1000 }, { gain: 4, integrationMs: 24 });
  assert.equal(r.cctK, null);
  assert.equal(r.cctReason, 'not-white');
  near(r.lux, 99.5, 1e-9);
}
// Saturated / low / missing exposure / invalid never fabricate lux or CCT
{
  const satCh = O.dn40({ red: 10240, green: 9000, blue: 9000, clear: 10240 }, { gain: 4, integrationMs: 24 });
  assert.equal(satCh.lux, null);
  assert.equal(satCh.cctK, null);
  assert.equal(satCh.cctReason, 'saturated');
  const satFw = O.dn40({ red: 500, green: 600, blue: 400, clear: 1000 },
    { gain: 4, integrationMs: 24 }, { saturated: true });
  assert.equal(satFw.lux, null);
  assert.equal(satFw.cctReason, 'saturated');
  const low = O.dn40({ red: 1, green: 1, blue: 1, clear: 2 }, { gain: 4, integrationMs: 24 });
  assert.equal(low.lux, null);
  assert.equal(low.cctReason, 'low-signal');
  const noExposure = O.dn40({ red: 500, green: 600, blue: 400, clear: 1000 },
    { gain: null, integrationMs: null });
  assert.equal(noExposure.lux, null);
  assert.equal(noExposure.cctReason, 'no-exposure');
  assert.equal(O.dn40({ red: 0, green: 0, blue: 0, clear: 0 }, { gain: 4, integrationMs: 24 }).cctReason, 'invalid');
  assert.equal(O.dn40({ red: -1, green: 600, blue: 400, clear: 1000 }, { gain: 4, integrationMs: 24 }).lux, null);
  // Negative DN40 lux is a model breakdown, reported as N/A, not 0 lux.
  const blue = O.dn40({ red: 100, green: 100, blue: 1000, clear: 1000 }, { gain: 4, integrationMs: 24 });
  assert.equal(blue.lux, null);
  assert.equal(blue.cctReason, 'not-white');
}

// Chromaticity (colour swatch ratios only; no HSV/colour-space helpers)
{
  const ch = O.chromaticity({ red: 250, green: 500, blue: 250, clear: 1000 });
  near(ch.r, 0.25, 1e-12);
  near(ch.g, 0.5, 1e-12);
  near(ch.b, 0.25, 1e-12);
  near(ch.r + ch.g + ch.b, 1, 1e-12);
  assert.equal(O.chromaticity({ red: 0, green: 0, blue: 0, clear: 0 }), null);
}

console.log('PASS: 거리센서 optics (DN40 illuminance/colour-temperature gating, saturation limit, signal quality, count validity, chromaticity)');
