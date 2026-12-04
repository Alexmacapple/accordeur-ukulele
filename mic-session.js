// Cycle de vie du micro : démarrer, analyser à chaque image, arrêter.
// Sans DOM : les fonctions du navigateur sont injectées, ce qui permet de
// tester le cycle sous Node avec un faux micro.
(function (root) {
  "use strict";

  // deps : getUserMedia(constraints) → Promise<stream>, createContext() → AudioContext,
  // requestFrame(cb) → id, cancelFrame(id), onFrame(analyser, ctx) appelé à chaque image.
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
        await resumed;
        if (mine !== generation) { // arrêté pendant la demande
          s.getTracks().forEach((t) => t.stop());
          return { status: "cancelled" };
        }
        stream = s;
        analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        state = "running";
        tick();
        return { status: "started" };
      } catch (e) {
        if (s && !stream) s.getTracks().forEach((t) => t.stop());
        release();
        if (mine === generation) state = "idle";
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
      get context() { return ctx; },
      setContext(c) { if (!ctx) ctx = c; }
    };
  }

  const api = { createMicSession };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MicSession = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
