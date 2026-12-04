// Cycle du micro (mic-session.js) avec un faux navigateur : node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMicSession } = require("../mic-session.js");

// Faux navigateur : chaque demande de micro répond après `delay` ms
// et crée une piste dont on peut vérifier l'état.
function fakeEnv(opts) {
  const o = opts || {};
  const tracks = [];
  const nodes = [];
  const frames = new Map();
  let frameId = 0;
  const ctx = {
    sampleRate: 48000,
    state: "suspended",
    resume() {
      if (o.resumeHang) return new Promise(() => {}); // session audio interrompue : aucune réponse
      if (o.resumeReject) return Promise.reject(new Error("reprise refusée"));
      this.state = "running";
      return Promise.resolve();
    },
    suspend() { this.state = "suspended"; return Promise.resolve(); },
    createAnalyser() {
      if (o.analyserThrows) throw new Error("analyseur indisponible");
      const n = { fftSize: 2048, connected: true, disconnect() { this.connected = false; }, getFloatTimeDomainData() {} };
      nodes.push(n);
      return n;
    },
    createMediaStreamSource() {
      const n = { connected: false, connect() { this.connected = true; }, disconnect() { this.connected = false; } };
      nodes.push(n);
      return n;
    }
  };
  const env = {
    tracks, nodes, frames, ctx,
    constraints: [],
    getUserMedia(c) {
      env.constraints.push(c);
      return new Promise((resolve, reject) => setTimeout(() => {
        if (o.deny) { const e = new Error("refus"); e.name = "NotAllowedError"; reject(e); return; }
        const t = { readyState: "live", stop() { this.readyState = "ended"; } };
        tracks.push(t);
        resolve({ getTracks: () => [t] });
      }, o.delay ?? 20));
    },
    createContext: () => ctx,
    requestFrame(cb) { frameId++; frames.set(frameId, cb); return frameId; },
    cancelFrame(id) { frames.delete(id); },
    live: () => tracks.filter((t) => t.readyState === "live").length
  };
  return env;
}

function session(env, extra) {
  return createMicSession(Object.assign({
    getUserMedia: env.getUserMedia, createContext: env.createContext,
    requestFrame: env.requestFrame, cancelFrame: env.cancelFrame, onFrame() {}
  }, extra));
}

test("démarrage normal puis arrêt : plus aucune piste, ni boucle, ni nœud connecté", async () => {
  const env = fakeEnv();
  const s = session(env);
  assert.equal((await s.start()).status, "started");
  assert.equal(s.state, "running");
  assert.equal(env.live(), 1);
  assert.equal(env.frames.size, 1, "boucle d'analyse lancée");
  s.stop();
  assert.equal(s.state, "idle");
  assert.equal(env.live(), 0);
  assert.equal(env.frames.size, 0, "boucle arrêtée");
  assert.ok(env.nodes.every((n) => !n.connected), "nœuds audio déconnectés");
});

test("double appui pendant la demande d'autorisation : un seul micro, tout coupé à l'arrêt", async () => {
  const env = fakeEnv({ delay: 50 });
  const s = session(env);
  const p1 = s.start();
  const r2 = await s.start();
  assert.equal(r2.status, "busy");
  assert.equal((await p1).status, "started");
  assert.equal(env.tracks.length, 1, "une seule demande de micro");
  s.stop();
  assert.equal(env.live(), 0);
});

test("arrêt pendant la demande : le micro accordé ensuite est refermé aussitôt", async () => {
  const env = fakeEnv({ delay: 50 });
  const s = session(env);
  const p = s.start();
  s.stop();
  assert.equal((await p).status, "cancelled");
  assert.equal(env.live(), 0);
  assert.equal(env.frames.size, 0);
  assert.equal(s.state, "idle");
});

test("échec après l'ouverture du micro : micro refermé, cause « failed » et non « denied »", async () => {
  const env = fakeEnv({ analyserThrows: true });
  const s = session(env);
  const r = await s.start();
  assert.equal(r.status, "error");
  assert.equal(r.kind, "failed");
  assert.equal(env.live(), 0);
  assert.equal(s.state, "idle");
});

test("refus d'autorisation : cause « denied », session prête à réessayer", async () => {
  const env = fakeEnv({ deny: true });
  const s = session(env);
  const r = await s.start();
  assert.equal(r.status, "error");
  assert.equal(r.kind, "denied");
  assert.equal(s.state, "idle");
});

test("redémarrage après arrêt : nouvelle piste active, l'ancienne reste arrêtée", async () => {
  const env = fakeEnv();
  const s = session(env);
  await s.start();
  s.stop();
  assert.equal((await s.start()).status, "started");
  assert.equal(env.tracks.length, 2);
  assert.equal(env.live(), 1);
  assert.equal(env.tracks[0].readyState, "ended");
  s.stop();
});

test("iPhone : la demande de micro part dès l'appui, sans attendre la reprise du contexte audio", async () => {
  const env = fakeEnv();
  let calls = 0;
  const gum = env.getUserMedia;
  env.ctx.resume = () => new Promise((r) => setTimeout(() => { env.ctx.state = "running"; r(); }, 30));
  const s = createMicSession({
    getUserMedia: (c) => { calls++; return gum(c); }, createContext: env.createContext,
    requestFrame: env.requestFrame, cancelFrame: env.cancelFrame, onFrame() {}
  });
  const p = s.start();
  assert.equal(calls, 1, "getUserMedia doit être appelé dans le même geste, avant tout await");
  assert.equal((await p).status, "started");
  assert.equal(env.ctx.state, "running", "le contexte audio est bien repris");
  s.stop();
});

test("erreur : le nom technique de l'erreur est renvoyé pour le message", async () => {
  const env = fakeEnv({ deny: true });
  const r = await session(env).start();
  assert.equal(r.name, "NotAllowedError");
});

test("contexte iPhone reconnu pour guider le refus du micro", () => {
  const { describeContext } = require("../mic-session.js");
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
  const chrome = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1";
  const webview = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  const gmail = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/380.0 Mobile/15E148 Safari/604.1";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
  assert.equal(describeContext(safari, false, 0).kind, "ios-safari");
  assert.equal(describeContext(safari, true, 5).kind, "ios-app");
  assert.equal(describeContext(chrome, false, 5).kind, "ios-chrome");
  assert.equal(describeContext(webview, false, 5).kind, "ios-inapp");
  assert.equal(describeContext(gmail, false, 5).kind, "ios-inapp");
  assert.equal(describeContext(mac, false, 0).kind, "other");
  assert.equal(describeContext(mac, false, 5).kind, "ios-safari", "iPad en mode bureau");
  for (const ua of [safari, chrome, webview]) assert.ok(describeContext(ua, false, 5).help.length > 40);
});

test("diagnostic : la piste micro active est exposée, et plus après l'arrêt", async () => {
  const env = fakeEnv();
  const s = session(env);
  await s.start();
  assert.equal(s.track, env.tracks[0]);
  s.stop();
  assert.equal(s.track, null);
});

test("refus tardif d'un démarrage annulé : la session suivante continue (ShipGuard r1-z01-001)", async () => {
  const env = fakeEnv();
  const pend = [];
  const s = createMicSession({
    getUserMedia: () => new Promise((res, rej) => pend.push({ res, rej })), createContext: env.createContext,
    requestFrame: env.requestFrame, cancelFrame: env.cancelFrame, onFrame() {}
  });
  const pA = s.start();
  s.stop();
  const pB = s.start();
  const tB = { readyState: "live", stop() { this.readyState = "ended"; } };
  pend[1].res({ getTracks: () => [tB] });
  assert.equal((await pB).status, "started");
  pend[0].rej(Object.assign(new Error("refus"), { name: "NotAllowedError" }));
  assert.equal((await pA).status, "cancelled", "l'échec d'un démarrage annulé n'est pas une erreur à afficher");
  assert.equal(s.state, "running");
  assert.equal(tB.readyState, "live", "la piste de la session en cours reste ouverte");
  assert.equal(env.frames.size, 1, "la boucle d'analyse continue");
  s.stop();
  assert.equal(tB.readyState, "ended");
});

test("micro brut : ni annulation d'écho, ni réduction de bruit, ni gain automatique (audit Fable)", async () => {
  const env = fakeEnv();
  const s = session(env);
  await s.start();
  const a = env.constraints[0].audio;
  assert.equal(a.echoCancellation, false);
  assert.equal(a.noiseSuppression, false);
  assert.equal(a.autoGainControl, false);
  s.stop();
});

test("le son ne démarre jamais : erreur après le délai, micro refermé, prêt à réessayer (audit Fable)", async () => {
  const env = fakeEnv({ resumeHang: true });
  const s = session(env, { resumeTimeoutMs: 60 });
  const r = await s.start();
  assert.equal(r.status, "error");
  assert.equal(r.kind, "failed");
  assert.equal(s.state, "idle");
  assert.equal(env.live(), 0, "micro refermé");
  assert.equal(env.frames.size, 0);
});

test("le son ne démarre jamais et on arrête : le micro se referme tout de suite (audit Fable)", async () => {
  const env = fakeEnv({ resumeHang: true });
  const s = session(env, { resumeTimeoutMs: 5000 });
  const p = s.start();
  await new Promise((r) => setTimeout(r, 40)); // micro accordé, son toujours en attente
  assert.equal(env.live(), 1);
  s.stop();
  assert.equal(env.live(), 0, "voyant du micro éteint dès l'arrêt");
  assert.equal(s.state, "idle");
  s.stop(); // rien ne reste en attente qui rouvrirait quoi que ce soit
  const t0 = Date.now();
  assert.equal((await Promise.race([p, new Promise((r) => setTimeout(() => r({ status: "en attente" }), 100))])).status !== "started", true);
  assert.ok(Date.now() - t0 < 5000);
});

test("reprise du son refusée : pas d'écoute muette, erreur affichée (audit Fable)", async () => {
  const env = fakeEnv({ resumeReject: true });
  const s = session(env);
  const r = await s.start();
  assert.equal(r.status, "error");
  assert.equal(r.kind, "failed");
  assert.equal(env.live(), 0);
  assert.equal(s.state, "idle");
});
