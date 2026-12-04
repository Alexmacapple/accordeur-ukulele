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

// Signal synthétique : partiels { multiple de la fréquence de base: amplitude }.
function tone(base, partials) {
  const b = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (const [h, a] of partials) v += a * Math.sin(2 * Math.PI * base * h * i / SR + h);
    b[i] = 0.1 * v;
  }
  return b;
}
const FULL = [[1, 0.6], [2, 1], [3, 0.5], [4, 0.3]];          // corde normale
const NO_FUND = [[2, 1], [3, 0.15], [4, 0.1]];                 // fondamentale perdue (micro de téléphone)
const NO_FUND_12 = [[3, 1], [2, 0.12], [4, 0.1]];              // douzième dominante

test("octave entendue au lieu de la corde : ramenée à la corde (micro qui perd les graves)", () => {
  const uke = T.PRESETS.find((p) => p.id === "uke-high-g").strings;
  // f = note entendue (2 × ou 3 × la corde), le signal garde les autres partiels de la corde
  const c = (heard, base, partials, s, lock) => T.correctOctave(heard, s, 440, lock ?? -1, tone(base, partials), SR);
  assert.ok(Math.abs(T.cents(c(523.25, 261.63, NO_FUND, uke), 261.63)) < 1, "do à l'octave");
  assert.ok(Math.abs(T.cents(c(659.26, 329.63, NO_FUND, uke), 329.63)) < 1, "mi à l'octave");
  assert.ok(Math.abs(T.cents(c(988.88, 329.63, NO_FUND_12, uke), 329.63)) < 1, "mi à la douzième");
  // corde fixée sur le do : l'octave est ramenée au do
  assert.ok(Math.abs(T.cents(c(523.25, 261.63, NO_FUND, uke, 1), 261.63)) < 1, "corde fixée");
  // diatonique ré la ré : la3 lu à l'octave revient au la3
  const dad = T.PRESETS.find((p) => p.id === "diato-dad").strings;
  assert.ok(Math.abs(T.cents(c(440, 220, NO_FUND, dad), 220)) < 1, "la3 diatonique");
  // vraie note jouée (spectre normal) : inchangée
  for (const f of [261.63, 329.63, 392, 440]) assert.equal(c(f, f, FULL, uke), f);
  // ukulélé à l'octave : un do5 joué reste un do5
  const oct = T.PRESETS.find((p) => p.id === "uke-octave").strings;
  assert.equal(c(523.25, 523.25, FULL, oct), 523.25);
  // chromatique : le témoin prouve que la note jouée est le do4, elle est ramenée ;
  // une vraie note do5 (spectre complet) reste un do5
  assert.ok(Math.abs(T.cents(c(523.25, 261.63, NO_FUND, []), 261.63)) < 1, "chromatique, fondamentale perdue");
  assert.equal(c(523.25, 523.25, FULL, []), 523.25);
  // sans signal fourni : aucune correction (prudence)
  assert.equal(T.correctOctave(523.25, uke, 440, -1), 523.25);
});

test("corde très désaccordée : jamais détournée vers une autre corde (cas ordinaire)", () => {
  // Retour ShipGuard logic-001 : ré3 de guitare +155 cents lu « Mi −45, tends » au lieu de « Ré +155, détends ».
  const gtr = T.PRESETS.find((p) => p.id === "guitar").strings;
  const f = 146.83 * Math.pow(2, 155 / 1200);
  const g = T.correctOctave(f, gtr, 440, -1, tone(f, FULL), SR);
  const tg = T.nearestTarget(g, gtr, 440);
  assert.equal(T.noteName(tg.midi).sci, "D3");
  assert.ok(tg.cents > 150, "trop haut, donc « détends »");
  // Balayage : toutes les cordes de tous les préréglages, désaccord de ±100 à ±300 cents
  const bad = [];
  for (const p of T.PRESETS) p.strings.forEach((m) => {
    for (let d = -300; d <= 300; d += 25) {
      if (Math.abs(d) < 100) continue;
      const fr = T.midiToFreq(m, 440) * Math.pow(2, d / 1200);
      if (T.correctOctave(fr, p.strings, 440, -1, tone(fr, FULL), SR) !== fr) bad.push(`${p.id} ${T.noteName(m).sci} ${d}`);
    }
  });
  assert.deepEqual(bad, []);
});

test("micro qui ne rend presque que l'octave : corde retrouvée (audit Fable)", () => {
  const uke = T.PRESETS.find((p) => p.id === "uke-high-g").strings;
  const gtr = T.PRESETS.find((p) => p.id === "guitar").strings;
  const read = (base, partials, s, lock) => { const b = tone(base, partials); const r = T.detectPitch(b, SR); return T.selectTarget(T.correctOctave(r.freq, s, 440, lock, b, SR), s, 440, lock); };
  // troisième harmonique à 3 % seulement
  let tg = read(261.63, [[2, 1], [3, 0.03]], uke, -1);
  assert.equal(T.noteName(tg.midi).sci, "C4"); assert.ok(Math.abs(tg.cents) < 2);
  // reste de fondamentale à 10 %, sans troisième harmonique
  tg = read(329.63, [[1, 0.1], [2, 1], [4, 0.1]], uke, -1);
  assert.equal(T.noteName(tg.midi).sci, "E4"); assert.ok(Math.abs(tg.cents) < 2);
  // corde fixée, octave seule : la lecture revient à la corde visée, écart conservé
  const f = 82.41 * Math.pow(2, -60 / 1200);
  tg = read(f, [[2, 1]], gtr, 0);
  assert.equal(T.noteName(tg.midi).sci, "E2"); assert.ok(Math.abs(tg.cents + 60) < 3, `écart ${tg.cents}`);
  // mode automatique, octave seule : indiscernable d'une vraie note, lecture inchangée
  const pure = tone(261.63, [[2, 1]]), rp = T.detectPitch(pure, SR);
  assert.equal(T.correctOctave(rp.freq, uke, 440, -1, pure, SR), rp.freq);
});

test("corde voisine qui résonne : pas de changement de corde", () => {
  // la guitare : la2 joué, le mi2 ouvert résonne (son partiel 2 tombe à 1,5 × la2)
  const gtr = T.PRESETS.find((p) => p.id === "guitar").strings;
  const b = tone(110, [[1, 0.6], [2, 1], [3, 0.5]]);
  for (let i = 0; i < b.length; i++) b[i] += 0.01 * Math.sin(2 * Math.PI * 164.81 * i / SR);
  const r = T.detectPitch(b, SR);
  const tg = T.nearestTarget(T.correctOctave(r.freq, gtr, 440, -1, b, SR), gtr, 440);
  assert.equal(T.noteName(tg.midi).sci, "A2");
});

test("corde juste dont la fondamentale manque, déjà bien lue : pas descendue d'une octave", () => {
  // Le détecteur retrouve 440 Hz alors que le signal n'a rien à 440 Hz : le témoin se
  // compare au partiel le plus fort, pas à cette fondamentale muette.
  const uke = T.PRESETS.find((p) => p.id === "uke-high-g").strings;
  const b = tone(440, [[2, 1], [3, 0.3], [4, 0.2], [5, 0.1]]);
  const r = T.detectPitch(b, SR);
  const tg = T.nearestTarget(T.correctOctave(r.freq, uke, 440, -1, b, SR), uke, 440);
  assert.equal(T.noteName(tg.midi).sci, "A4");
});

test("corde juste pendant qu'une autre résonne : témoin renforcé exigé", () => {
  // ré3 de guitare juste, le la2 ouvert vibre par sympathie (ses partiels 1 et 2)
  const gtr = T.PRESETS.find((p) => p.id === "guitar").strings;
  const b = tone(146.83, [[1, 1], [2, 0.6], [3, 0.4]]);
  for (let i = 0; i < b.length; i++) b[i] += 0.01 * (Math.sin(2 * Math.PI * 110 * i / SR + 0.7) + Math.sin(2 * Math.PI * 220 * i / SR + 0.7));
  const r = T.detectPitch(b, SR);
  const tg = T.nearestTarget(T.correctOctave(r.freq, gtr, 440, -1, b, SR), gtr, 440);
  assert.equal(T.noteName(tg.midi).sci, "D3");
});

test("verdict : trop bas → tends, trop haut → détends, ±5 cents → juste (audit Fable)", () => {
  assert.deepEqual(T.tuningVerdict(-20), { ok: false, text: "Trop bas : tends la corde" });
  assert.deepEqual(T.tuningVerdict(20), { ok: false, text: "Trop haut : détends la corde" });
  assert.deepEqual(T.tuningVerdict(5), { ok: true, text: "Juste" });
  assert.deepEqual(T.tuningVerdict(-5), { ok: true, text: "Juste" });
  assert.equal(T.tuningVerdict(5.1).ok, false);
});
