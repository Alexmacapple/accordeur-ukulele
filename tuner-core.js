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
    { id: "uke-d-hawaii", label: "Ukulélé hawaïen en ré, réentrant (= standard capo 2)", strings: [69, 62, 66, 71] },
    { id: "uke-d-low-a", label: "Ukulélé hawaïen en ré grave (= low G capo 2)", strings: [57, 62, 66, 71] },
    { id: "uke-octave", label: "Ukulélé à l'octave, réentrant (sol aigu)", strings: [79, 72, 76, 81] },
    { id: "uke-low-g", label: "Ukulélé low G (sol grave)", strings: [55, 60, 64, 69] },
    { id: "baritone", label: "Ukulélé baryton", strings: [50, 55, 59, 64] },
    { id: "guitar", label: "Guitare standard", strings: [40, 45, 50, 55, 59, 64] },
    { id: "guitalele", label: "Guitalélé (= guitare capo 5)", strings: [45, 50, 55, 60, 64, 69] },
    { id: "bass", label: "Basse 4 cordes standard", strings: [28, 33, 38, 43] },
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
    const minFreq = o.minFreq ?? 38; // sous le mi grave de la basse (41,2 Hz)
    const maxFreq = o.maxFreq ?? 1400;
    const rmsGate = o.rmsGate ?? 0.005; // assez bas pour suivre une corde qui s'éteint
    const minClarity = o.minClarity ?? 0.8;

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

  // Corde visée : la corde fixée par la personne si elle est valide, sinon la plus proche.
  function selectTarget(freq, strings, a4, lockedIndex) {
    if (lockedIndex >= 0 && lockedIndex < strings.length) {
      const midi = strings[lockedIndex];
      return { index: lockedIndex, midi: midi, cents: cents(freq, midiToFreq(midi, a4)) };
    }
    return nearestTarget(freq, strings, a4);
  }

  // Amplitude d'une fréquence dans le signal (Goertzel, fenêtre de Hann).
  function amplitudeAt(buf, sampleRate, f) {
    const n = buf.length, w = 2 * Math.PI * f / sampleRate, c = 2 * Math.cos(w);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = buf[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))) + c * s1 - s2;
      s2 = s1; s1 = s0;
    }
    return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / n;
  }

  // Petit micro qui perd les graves (téléphone) : la fondamentale disparaît et l'on
  // entend l'octave (k = 2) ou la douzième (k = 3) de la corde.
  // Corde fixée : la corde visée est connue, on garde l'octave de lecture la plus
  // proche d'elle (une corde ne se désaccorde pas d'une octave).
  // Mode automatique : on ne ramène la note à f/k que si le signal contient un autre
  // partiel de cette note plus grave (f/2 ou 1,5 f pour l'octave ; f/3, 2f/3 ou 4f/3
  // pour la douzième), absent d'une vraie note. Sans ce témoin, une octave seule est
  // indiscernable d'une vraie note plus aiguë : la lecture reste telle quelle.
  const PARTIAL_RATIO = 0.02;   // témoin suffisant
  const STRONG_RATIO = 0.25;    // témoin exigé quand la note lue est déjà une corde
  const WITNESSES = [[2, [0.5, 1.5]], [3, [1 / 3, 2 / 3, 4 / 3]]];
  function correctOctave(freq, strings, a4, lockedIndex, buf, sampleRate) {
    if (lockedIndex >= 0 && lockedIndex < strings.length) {
      const target = midiToFreq(strings[lockedIndex], a4);
      let best = freq;
      for (const k of [2, 3]) if (Math.abs(cents(freq / k, target)) < Math.abs(cents(best, target))) best = freq / k;
      return Math.abs(cents(freq, target)) > 600 ? best : freq;
    }
    if (!buf || !sampleRate) return freq;
    // Référence : le plus fort des partiels 1 à 3 de la note lue (la fondamentale lue
    // peut être muette quand le détecteur a déjà retrouvé la bonne corde).
    const heard = Math.max(...[1, 2, 3].map((h) => h * freq < sampleRate / 2 ? amplitudeAt(buf, sampleRate, h * freq) : 0));
    if (!(heard > 0)) return freq;
    // Témoin à plus de 4,5 raies du partiel entendu et de son double : sinon la fuite de la fenêtre le simule.
    const minSep = 4.5 * sampleRate / buf.length;
    const near = (f) => strings.length ? Math.min(...strings.map((m) => Math.abs(cents(f, midiToFreq(m, a4))))) : Infinity;
    const ratio = near(freq) <= 50 ? STRONG_RATIO : PARTIAL_RATIO;
    for (const [k, ws] of WITNESSES) {
      if (freq / k < 38) continue;
      for (const w of ws) {
        if (Math.abs(w - 1) * freq < minSep || Math.abs(w - 2) * freq < minSep) continue;
        if (amplitudeAt(buf, sampleRate, freq * w) >= ratio * heard) return freq / k;
      }
    }
    return freq;
  }

  // Ce que l'on dit au musicien : juste à ±5 cents, sinon dans quel sens tourner.
  function tuningVerdict(c) {
    if (Math.abs(c) <= 5) return { ok: true, text: "Juste" };
    return { ok: false, text: c < 0 ? "Trop bas : tends la corde" : "Trop haut : détends la corde" };
  }

  // Écart arrondi, sans « -0 » : « 0 cent », « +8 cents », « −12 cents ».
  function formatCents(c) {
    const r = Math.round(c);
    if (r === 0) return "0 cent";
    const n = Math.abs(r);
    return `${r > 0 ? "+" : "−"}${n} cent${n > 1 ? "s" : ""}`;
  }

  // Lissage : médiane des 5 dernières mesures. Une mesure à plus d'un demi-ton
  // est mise en attente ; confirmée par la suivante, elle remplace l'historique
  // (on a changé de corde), sinon elle est ignorée (mesure aberrante).
  function newSmoother() {
    return { history: [], pending: null };
  }

  function median(values) {
    const s = [...values].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  function smoothPitch(state, freq) {
    let history = state.history;
    let pending = null;
    if (!history.length || Math.abs(cents(freq, median(history))) <= 100) {
      history = [...history, freq].slice(-5);
    } else if (state.pending !== null && Math.abs(cents(freq, state.pending)) <= 100) {
      history = [state.pending, freq];
    } else {
      pending = freq;
    }
    return { freq: median(history), state: { history: history, pending: pending } };
  }

  // Lecture d'un accordage saisi : « D3 A3 D4 », « Ré3 La3 Ré4 », « F#3 Sib3 »…
  // Renvoie { strings: [midi…] } ou { error: "message" }.
  const PC = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11, c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const MIDI_MIN = 28; // E1, 41 Hz
  const MIDI_MAX = 88; // E6, 1319 Hz

  function parseTuning(text) {
    const plain = String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const tokens = plain.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) return { error: "Saisis au moins une note, par exemple D3 A3 D4." };
    const strings = [];
    for (const tok of tokens) {
      const m = /^(do|re|mi|fa|sol|la|si|[a-g])(#|♯|b|♭)?(\d)?$/.exec(tok);
      if (!m) return { error: `Note non reconnue : ${tok.toUpperCase()}. Exemples : D3, F#4, Sol3, Sib3.` };
      if (m[3] === undefined) return { error: `Ajoute l'octave à ${tok.toUpperCase()}, par exemple ${tok.toUpperCase()}3 ou ${tok.toUpperCase()}4.` };
      const acc = m[2] === "#" || m[2] === "♯" ? 1 : m[2] ? -1 : 0;
      const midi = (Number(m[3]) + 1) * 12 + PC[m[1]] + acc;
      if (midi < MIDI_MIN || midi > MIDI_MAX) return { error: `${tok.toUpperCase()} est hors plage : de E1 à E6.` };
      strings.push(midi);
    }
    return { strings: strings };
  }

  const api = { PRESETS, midiToFreq, freqToMidiFloat, noteName, cents, detectPitch, nearestTarget, selectTarget, correctOctave, tuningVerdict, formatCents, parseTuning, newSmoother, smoothPitch };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TunerCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
