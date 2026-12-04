// Tests de détection sur signaux synthétiques connus : node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../tuner-core.js");

const SR = 48000;
const N = 4096;

// Son de corde pincée approché : fondamentale + harmoniques décroissants + bruit léger.
function pluck(freq, opts) {
  const o = opts || {};
  const amps = o.amps || [1, 0.6, 0.4, 0.25, 0.15, 0.1];
  const noise = o.noise || 0.01;
  const buf = new Float32Array(N);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let i = 0; i < N; i++) {
    let s = 0;
    amps.forEach((a, h) => { s += a * Math.sin(2 * Math.PI * freq * (h + 1) * i / SR + h); });
    buf[i] = 0.3 * s + noise * rnd();
  }
  return buf;
}

test("chaque corde de chaque préréglage est reconnue à moins d'un cent", () => {
  for (const p of T.PRESETS) {
    p.strings.forEach((midi, idx) => {
      for (const detune of [-25, -7, 0, 7, 25]) {
        const f = T.midiToFreq(midi, 440) * Math.pow(2, detune / 1200);
        const r = T.detectPitch(pluck(f), SR);
        assert.ok(r, `${p.id} corde ${idx} ${detune} cents : rien détecté`);
        const err = T.cents(r.freq, f);
        assert.ok(Math.abs(err) < 1, `${p.id} corde ${idx} ${detune} : erreur ${err.toFixed(2)} cents`);
        const t = T.nearestTarget(r.freq, p.strings, 440);
        assert.equal(t.index, idx, `${p.id} : mauvaise corde visée`);
        assert.ok(Math.abs(t.cents - detune) < 1, `${p.id} : écart affiché ${t.cents.toFixed(2)} au lieu de ${detune}`);
      }
    });
  }
});

test("fondamentale plus faible que l'harmonique 2 : pas d'erreur d'octave", () => {
  const f = T.midiToFreq(50, 440); // ré grave du baryton
  const r = T.detectPitch(pluck(f, { amps: [0.3, 1, 0.5, 0.3] }), SR);
  assert.ok(r);
  assert.ok(Math.abs(T.cents(r.freq, f)) < 1, `détecté ${r.freq.toFixed(2)} Hz au lieu de ${f.toFixed(2)}`);
});

test("diapason modifié : la 442 Hz décale la cible", () => {
  const f = T.midiToFreq(69, 442);
  const r = T.detectPitch(pluck(f), SR);
  const t = T.nearestTarget(r.freq, [69], 442);
  assert.ok(Math.abs(t.cents) < 1);
  assert.ok(Math.abs(T.nearestTarget(r.freq, [69], 440).cents - 7.85) < 1);
});

test("silence et bruit blanc ne donnent aucune note", () => {
  assert.equal(T.detectPitch(new Float32Array(N), SR), null);
  const noise = new Float32Array(N);
  let seed = 7;
  for (let i = 0; i < N; i++) noise[i] = (((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1) * 0.3;
  assert.equal(T.detectPitch(noise, SR), null);
});

test("mode chromatique : note la plus proche et nom français", () => {
  const f = T.midiToFreq(61, 440) * Math.pow(2, 12 / 1200);
  const t = T.nearestTarget(T.detectPitch(pluck(f), SR).freq, [], 440);
  assert.equal(t.midi, 61);
  assert.equal(T.noteName(t.midi).fr, "Do♯");
  assert.equal(T.noteName(50).sci, "D3");
});

test("mi grave de guitare à fondamentale faible : pas d'erreur d'octave", () => {
  const f = T.midiToFreq(40, 440);
  for (const detune of [-25, 0, 25]) {
    const fd = f * Math.pow(2, detune / 1200);
    const r = T.detectPitch(pluck(fd, { amps: [0.25, 1, 0.8, 0.5, 0.3] }), SR);
    assert.ok(r, `rien détecté à ${detune} cents`);
    assert.ok(Math.abs(T.cents(r.freq, fd)) < 1, `détecté ${r.freq.toFixed(2)} Hz au lieu de ${fd.toFixed(2)}`);
  }
});

test("fréquence d'échantillonnage 44,1 kHz : chaque corde à moins d'un cent", () => {
  const sr = 44100;
  for (const p of T.PRESETS) {
    p.strings.forEach((midi) => {
      for (const detune of [-25, 0, 25]) {
        const f = T.midiToFreq(midi, 440) * Math.pow(2, detune / 1200);
        const buf = new Float32Array(N);
        for (let i = 0; i < N; i++) buf[i] = 0.3 * (Math.sin(2 * Math.PI * f * i / sr) + 0.5 * Math.sin(4 * Math.PI * f * i / sr + 1));
        const r = T.detectPitch(buf, sr);
        assert.ok(r, `${p.id} ${midi} ${detune} : rien détecté`);
        assert.ok(Math.abs(T.cents(r.freq, f)) < 1, `${p.id} ${midi} ${detune} : ${T.cents(r.freq, f).toFixed(2)} cents`);
      }
    });
  }
});

test("corde faible qui s'éteint : encore reconnue à 0,6 s (seuil de volume pas trop haut)", () => {
  const f = 261.63, sr = 48000, t0 = 0.6;
  const buf = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = t0 + i / sr;
    buf[i] = 0.04 * (0.35 * Math.exp(-2.1 * t) * Math.sin(2 * Math.PI * f * t) + Math.exp(-3 * t) * Math.sin(4 * Math.PI * f * t + 1) + 0.6 * Math.exp(-3.9 * t) * Math.sin(6 * Math.PI * f * t + 2));
  }
  const r = T.detectPitch(buf, sr);
  assert.ok(r, "corde encore audible, mais rien détecté");
  assert.ok(Math.abs(T.cents(r.freq, f)) < 2);
});

test("octave entendue au lieu de la corde : ramenée à la corde (micro qui perd les graves)", () => {
  const uke = T.PRESETS.find((p) => p.id === "uke-high-g").strings;
  const c = (f, s, lock) => T.correctOctave(f, s, 440, lock ?? -1);
  // do et mi lus une octave trop haut, et à la douzième
  assert.ok(Math.abs(T.cents(c(523.25, uke), 261.63)) < 1, "do à l'octave");
  assert.ok(Math.abs(T.cents(c(659.26, uke), 329.63)) < 1, "mi à l'octave");
  assert.ok(Math.abs(T.cents(c(988.88, uke), 329.63)) < 1, "mi à la douzième");
  assert.ok(Math.abs(T.cents(c(784.88, uke), 392.44)) < 1, "784 Hz ambigu : octave du sol retenue avant douzième du do");
  // notes réellement jouées : inchangées
  for (const f of [261.63, 329.63, 392, 440, 440 * Math.pow(2, -40 / 1200)]) assert.equal(c(f, uke), f);
  // ukulélé à l'octave : un do5 joué reste un do5
  const oct = T.PRESETS.find((p) => p.id === "uke-octave").strings;
  assert.equal(c(523.25, oct), 523.25);
  // chromatique : aucune correction
  assert.equal(c(523.25, []), 523.25);
  // corde fixée sur le do : l'octave est ramenée au do
  assert.ok(Math.abs(T.cents(c(523.25, uke, 1), 261.63)) < 1);
  // diatonique ré la ré : la3 lu à l'octave revient au la3
  const dad = T.PRESETS.find((p) => p.id === "diato-dad").strings;
  assert.ok(Math.abs(T.cents(c(440, dad), 220)) < 1);
});
