// Cœur de l'accordeur : détection de hauteur (méthode McLeod, NSDF),
// conversions note/fréquence et préréglages d'instruments.
// Fichier sans DOM : chargé par la page et par les tests Node.
(function (root) {
  "use strict";

  const NAMES_FR = ["Do", "Do♯", "Ré", "Ré♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"];
  const NAMES_EN = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

  // Notes en MIDI, de la corde la plus grave (ou la 4e) à la 1re, dans l'ordre de jeu.
  const PRESETS = [
    { id: "uke-high-g", label: "Ukulélé standard (sol aigu)", strings: [67, 60, 64, 69] },
    { id: "uke-low-g", label: "Ukulélé low G (sol grave)", strings: [55, 60, 64, 69] },
    { id: "baritone", label: "Ukulélé baryton", strings: [50, 55, 59, 64] },
    { id: "mandolin", label: "Mandoline / violon (quintes)", strings: [55, 62, 69, 76] },
    { id: "diato-dad", label: "Diatonique 3 cordes, ré la ré", strings: [50, 57, 62] },
    { id: "diato-ada", label: "Diatonique 3 cordes, la ré la", strings: [57, 62, 69] },
    { id: "chromatic", label: "Chromatique (toutes notes)", strings: [] }
  ];

  function midiToFreq(midi, a4) {
    return a4 * Math.pow(2, (midi - 69) / 12);
  }

  function freqToMidiFloat(freq, a4) {
    return 69 + 12 * Math.log2(freq / a4);
  }

  function noteName(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    return { fr: NAMES_FR[pc], en: NAMES_EN[pc], octave: octave, sci: NAMES_EN[pc] + octave };
  }

  function cents(freq, refFreq) {
    return 1200 * Math.log2(freq / refFreq);
  }

  // Détection de la fréquence fondamentale.
  // buf : Float32Array d'échantillons ; sr : fréquence d'échantillonnage.
  // Renvoie { freq, clarity } ou null (silence ou signal non périodique).
  function detectPitch(buf, sr, opts) {
    const o = opts || {};
    const minFreq = o.minFreq || 60;
    const maxFreq = o.maxFreq || 1400;
    const rmsGate = o.rmsGate === undefined ? 0.01 : o.rmsGate;
    const minClarity = o.minClarity || 0.8;

    const n = buf.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
    if (Math.sqrt(sum / n) < rmsGate) return null;

    const minLag = Math.max(2, Math.floor(sr / maxFreq));
    const maxLag = Math.min(Math.floor(sr / minFreq), Math.floor(n / 2));
    const w = n - maxLag; // fenêtre constante pour chaque décalage
    const nsdf = new Float32Array(maxLag + 2);

    for (let tau = 0; tau <= maxLag + 1; tau++) {
      let acf = 0;
      let m = 0;
      for (let i = 0; i < w; i++) {
        const a = buf[i];
        const b = buf[i + tau];
        acf += a * b;
        m += a * a + b * b;
      }
      nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
    }

    // Maxima clés : un maximum par zone positive, après le premier passage négatif.
    const peaks = [];
    let tau = 1;
    while (tau < maxLag && nsdf[tau] > 0) tau++;
    while (tau < maxLag) {
      while (tau < maxLag && nsdf[tau] <= 0) tau++;
      let best = -1;
      let bestTau = -1;
      while (tau < maxLag && nsdf[tau] > 0) {
        if (nsdf[tau] > best) { best = nsdf[tau]; bestTau = tau; }
        tau++;
      }
      if (bestTau >= minLag) peaks.push(bestTau);
    }
    if (!peaks.length) return null;

    let highest = 0;
    for (const p of peaks) if (nsdf[p] > highest) highest = nsdf[p];
    if (highest < minClarity) return null;

    // Premier maximum assez haut : évite l'erreur d'octave vers le grave.
    const threshold = 0.9 * highest;
    let chosen = peaks[0];
    for (const p of peaks) { if (nsdf[p] >= threshold) { chosen = p; break; } }

    // Interpolation parabolique autour du maximum retenu.
    const y0 = nsdf[chosen - 1], y1 = nsdf[chosen], y2 = nsdf[chosen + 1];
    const den = y0 - 2 * y1 + y2;
    const shift = den !== 0 ? (0.5 * (y0 - y2)) / den : 0;
    const period = chosen + shift;
    const freq = sr / period;
    if (freq < minFreq || freq > maxFreq) return null;
    return { freq: freq, clarity: y1 };
  }

  // Corde visée : la plus proche en cents, ou la note chromatique la plus proche.
  function nearestTarget(freq, strings, a4) {
    if (!strings.length) {
      const midi = Math.round(freqToMidiFloat(freq, a4));
      return { index: -1, midi: midi, cents: cents(freq, midiToFreq(midi, a4)) };
    }
    let best = null;
    strings.forEach(function (midi, index) {
      const c = cents(freq, midiToFreq(midi, a4));
      if (!best || Math.abs(c) < Math.abs(best.cents)) best = { index: index, midi: midi, cents: c };
    });
    return best;
  }

  const api = { PRESETS, midiToFreq, freqToMidiFloat, noteName, cents, detectPitch, nearestTarget };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TunerCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
