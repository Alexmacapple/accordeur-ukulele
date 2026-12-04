// Lissage des mesures : médiane glissante, bascule rapide quand on change de corde.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../tuner-core.js");

function feed(state, freqs) {
  let s = state || T.newSmoother();
  let last = null;
  for (const f of freqs) { last = T.smoothPitch(s, f); s = last.state; }
  return last;
}

test("médiane des dernières mesures sur une même corde", () => {
  const r = feed(null, [440, 441, 439, 442, 440.5]);
  assert.equal(r.freq, 440.5);
  assert.ok(r.state.history.length <= 5);
});

test("une mesure aberrante isolée est ignorée", () => {
  const r = feed(null, [440, 440, 440, 880, 440]);
  assert.equal(r.freq, 440);
  const pendant = feed(null, [440, 440, 440, 880]);
  assert.equal(pendant.freq, 440, "l'affichage ne saute pas sur la mesure isolée");
});

test("changement de corde : bascule dès la deuxième mesure de la nouvelle note", () => {
  const r = feed(null, [440, 440, 440, 440, 440, 261.6, 261.7]);
  assert.ok(Math.abs(r.freq - 261.65) < 0.1, `affiché ${r.freq}`);
  assert.ok(r.state.history.every((f) => f < 270), "plus aucune mesure de l'ancienne corde");
});

test("un désaccord de 20 cents sur la même corde n'est pas un changement", () => {
  const r = feed(null, [440, 440, 440, 445]);
  assert.equal(r.freq, 440);
  assert.equal(r.state.history.length, 4);
});
