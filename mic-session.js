// Cycle de vie du micro : démarrer, analyser à chaque image, arrêter.
// Sans DOM : les fonctions du navigateur sont injectées, ce qui permet de
// tester le cycle sous Node avec un faux micro.
(function (root) {
  "use strict";

  // deps : getUserMedia(constraints) → Promise<stream>, createContext() → AudioContext,
  // requestFrame(cb) → id, cancelFrame(id), onFrame(analyser, ctx) appelé à chaque image,
  // resumeTimeoutMs : attente maximale de la reprise du son (4 s par défaut).
  function createMicSession(deps) {
    let state = "idle"; // idle | starting | running
    let generation = 0; // change à chaque arrêt : invalide un démarrage en cours
    let ctx = null, stream = null, source = null, analyser = null, frame = 0;

    function release() {
      if (frame) deps.cancelFrame(frame);
      frame = 0;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      try { if (source) source.disconnect(); } catch (e) { /* déjà déconnecté */ }
      try { if (analyser) analyser.disconnect(); } catch (e) { /* déjà déconnecté */ }
      source = null;
      analyser = null;
      if (ctx && ctx.state === "running" && ctx.suspend) ctx.suspend().catch(() => {});
    }

    function tick() {
      frame = deps.requestFrame(tick);
      deps.onFrame(analyser, ctx);
    }

    async function start() {
      if (state !== "idle") return { status: "busy" };
      state = "starting";
      const mine = ++generation;
      let s = null;
      try {
        // iPhone : la demande de micro et la reprise du son partent toutes deux
        // dans le geste de l'utilisateur, avant tout await.
        ctx = ctx || deps.createContext();
        const resumed = Promise.resolve(ctx.resume()).catch(() => {});
        const asked = deps.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        s = await asked;
        if (mine !== generation) { // arrêté pendant la demande
          s.getTracks().forEach((t) => t.stop());
          return { status: "cancelled" };
        }
        stream = s; // un arrêt pendant l'attente du son referme aussitôt le micro
        // Session audio interrompue (appel, autre app) : la reprise peut ne
        // jamais répondre, ou laisser le son coupé. On n'attend pas sans fin.
        let timer = 0;
        await Promise.race([resumed, new Promise((r) => { timer = setTimeout(r, deps.resumeTimeoutMs ?? 4000); })]);
        clearTimeout(timer);
        if (mine !== generation) return { status: "cancelled" };
        if (ctx.state !== "running") {
          const e = new Error("le son ne démarre pas");
          e.name = "AudioNotRunning";
          throw e;
        }
        analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        state = "running";
        tick();
        return { status: "started" };
      } catch (e) {
        if (s && !stream) s.getTracks().forEach((t) => t.stop());
        // Démarrage annulé par un arrêt : ses ressources sont déjà libérées, et
        // celles d'une session lancée depuis ne lui appartiennent pas.
        if (mine !== generation) return { status: "cancelled" };
        release();
        state = "idle";
        const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
        return { status: "error", kind: denied ? "denied" : "failed", name: (e && e.name) || "Error", error: e };
      }
    }

    function stop() {
      generation++;
      release();
      state = "idle";
    }

    return {
      start: start,
      stop: stop,
      get state() { return state; },
      get track() { return stream ? stream.getTracks()[0] || null : null; },
      get context() { return ctx; },
      setContext(c) { if (!ctx) ctx = c; }
    };
  }

  // Où tourne la page, pour expliquer un refus du micro : chaque cas a ses réglages.
  // ua : navigator.userAgent ; standalone : app installée ; touchPoints : navigator.maxTouchPoints.
  function describeContext(ua, standalone, touchPoints) {
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
    if (!ios) return { kind: "other", help: "Autorise le micro pour ce site dans les réglages du navigateur (souvent l'icône à gauche de l'adresse), puis recharge la page." };
    const app = (ua.match(/CriOS|FxiOS|EdgiOS|OPiOS/) || [])[0];
    const names = { CriOS: "Chrome", FxiOS: "Firefox", EdgiOS: "Edge", OPiOS: "Opera" };
    if (standalone) return { kind: "ios-app", help: "App installée : ouvre Réglages, Apps, Safari, Micro et choisis Demander ou Autoriser. Ferme ensuite complètement l'app (balaye vers le haut) et rouvre-la." };
    if (app) {
      const n = names[app];
      return { kind: "ios-" + n.toLowerCase(), help: `Dans ${n} sur iPhone : ouvre Réglages, Apps, ${n} et active Micro. Dans ${n}, touche l'icône à gauche de l'adresse et autorise le micro si l'option apparaît. Ferme ensuite complètement ${n} (balaye vers le haut), rouvre la page et appuie sur Démarrer.` };
    }
    if (!/Safari\//.test(ua) || /GSA\/|FBAN|FBAV|Instagram|Line\/|WhatsApp/.test(ua)) {
      return { kind: "ios-inapp", help: "Cette page est ouverte dans une autre app (Messages, Mail, WhatsApp, Google…), qui bloque le micro. Ouvre-la dans Safari ou Chrome : menu ⋯ ou icône boussole, « Ouvrir dans Safari »." };
    }
    return { kind: "ios-safari", help: "Dans Safari : touche « aA » à gauche de l'adresse, Réglages du site web, Micro : Autoriser, puis recharge la page. Vérifie aussi Réglages, Apps, Safari, Micro : Demander ou Autoriser." };
  }

  const api = { createMicSession, describeContext };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MicSession = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
