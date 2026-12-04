// Tests de lecture d'un accordage saisi à la main : node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../tuner-core.js");

test("notation anglaise avec octave", () => {
  assert.deepEqual(T.parseTuning("D3 A3 D4").strings, [50, 57, 62]);
  assert.deepEqual(T.parseTuning("g4 c4 e4 a4").strings, [67, 60, 64, 69]);
});

test("notation française, accents facultatifs, séparateurs variés", () => {
  assert.deepEqual(T.parseTuning("Ré3 La3 Ré4").strings, [50, 57, 62]);
  assert.deepEqual(T.parseTuning("re3, sol3; si3  mi4").strings, [50, 55, 59, 64]);
  assert.deepEqual(T.parseTuning("Do4 Fa4").strings, [60, 65]);
});

test("altérations dièse et bémol", () => {
  assert.deepEqual(T.parseTuning("F#3 C♯4 Bb3 E♭4").strings, [54, 61, 58, 63]);
  assert.deepEqual(T.parseTuning("Sib3 Fa#4").strings, [58, 66]);
});

test("erreurs explicites", () => {
  assert.match(T.parseTuning("").error, /au moins une note/);
  assert.match(T.parseTuning("D A D").error, /octave/);
  assert.match(T.parseTuning("D3 H3").error, /H3/);
  assert.match(T.parseTuning("C1").error, /hors plage/);
  assert.match(T.parseTuning("C8").error, /hors plage/);
  assert.match(T.parseTuning(Array(13).fill("A4").join(" ")).error, /12 cordes/);
  assert.equal(T.parseTuning("D3 A3").error, undefined);
});

test("préréglage hawaïen en ré, réentrant : A4 D4 F#4 B4, soit le standard capo 2", () => {
  const p = T.PRESETS.find((x) => x.id === "uke-d-hawaii");
  assert.ok(p, "préréglage absent");
  assert.deepEqual(p.strings, T.parseTuning("A4 D4 F#4 B4").strings);
  const standard = T.PRESETS.find((x) => x.id === "uke-high-g").strings;
  assert.deepEqual(p.strings, standard.map((m) => m + 2));
});

test("préréglage guitare standard : E2 A2 D3 G3 B3 E4", () => {
  const p = T.PRESETS.find((x) => x.id === "guitar");
  assert.ok(p, "préréglage absent");
  assert.deepEqual(p.strings, T.parseTuning("E2 A2 D3 G3 B3 E4").strings);
});

test("préréglage basse 4 cordes : E1 A1 D2 G2, saisie personnalisée jusqu'à E1", () => {
  const p = T.PRESETS.find((x) => x.id === "bass");
  assert.ok(p, "préréglage absent");
  assert.deepEqual(p.strings, T.parseTuning("E1 A1 D2 G2").strings);
  assert.equal(T.parseTuning("E1").error, undefined);
  assert.match(T.parseTuning("D1").error, /hors plage/);
});

test("préréglage ukulélé à l'octave réentrant : G5 C5 E5 A5, le standard une octave plus haut", () => {
  const p = T.PRESETS.find((x) => x.id === "uke-octave");
  assert.ok(p, "préréglage absent");
  assert.deepEqual(p.strings, T.parseTuning("G5 C5 E5 A5").strings);
  const standard = T.PRESETS.find((x) => x.id === "uke-high-g").strings;
  assert.deepEqual(p.strings, standard.map((m) => m + 12));
});

test("préréglage hawaïen en ré grave : A3 D4 F#4 B4, soit le low G capo 2", () => {
  const p = T.PRESETS.find((x) => x.id === "uke-d-low-a");
  assert.ok(p, "préréglage absent");
  assert.deepEqual(p.strings, T.parseTuning("A3 D4 F#4 B4").strings);
  const lowG = T.PRESETS.find((x) => x.id === "uke-low-g").strings;
  assert.deepEqual(p.strings, lowG.map((m) => m + 2));
});
