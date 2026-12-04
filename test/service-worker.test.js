// Service worker (sw.js) chargé dans un faux navigateur : node --test test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

// Charge sw.js avec un stockage de caches partagé, comme sur une origine
// commune à plusieurs sites (alexmacapple.github.io/…).
function loadWorker(existing) {
  const store = new Map(existing.map((k) => [k, new Map()]));
  const listeners = {};
  const caches = {
    keys: async () => [...store.keys()],
    delete: async (k) => store.delete(k),
    open: async (k) => {
      if (!store.has(k)) store.set(k, new Map());
      const c = store.get(k);
      return { addAll: async (files) => files.forEach((f) => c.set(f, true)), put: async (r, v) => c.set(r, v) };
    },
    match: async () => undefined
  };
  const self = {
    location: { origin: "https://alexmacapple.github.io" },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} }
  };
  vm.runInNewContext(SOURCE, { self, caches, URL, fetch: async () => { throw new Error("hors ligne"); } });
  async function fire(type) {
    let wait = Promise.resolve();
    listeners[type]({ waitUntil: (p) => { wait = p; } });
    await wait;
  }
  return { store, fire };
}

test("mise à jour : les caches des autres sites du même domaine sont gardés (audit Fable)", async () => {
  const w = loadWorker(["autre-app-du-meme-domaine-v3", "accordele-v0"]);
  await w.fire("install");
  await w.fire("activate");
  const left = [...w.store.keys()].sort();
  assert.ok(left.includes("autre-app-du-meme-domaine-v3"), "cache d'un autre site conservé");
  assert.ok(!left.includes("accordele-v0"), "ancienne version de l'accordeur supprimée");
  assert.equal(left.filter((k) => k.startsWith("accordele-")).length, 1, "une seule version de l'accordeur");
});

test("hors ligne : chaque fichier gardé en copie locale existe dans le dépôt", () => {
  const list = SOURCE.match(/const FILES = \[([\s\S]*?)\];/);
  assert.ok(list, "liste FILES trouvée dans sw.js");
  const files = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((f) => f !== "./");
  assert.ok(files.length >= 5);
  for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} existe`);
});
