// Service worker de Zapette : l'appli s'ouvre hors ligne avec les dernières données reçues.
const VERSION = "zapette-v18";
const COQUILLE = [
  "./", "index.html", "manifest.webmanifest", "app/style.css",
  "app/fonts/bebas-neue-latin.woff2", "app/fonts/inter-latin.woff2",
  "app/js/main.js", "app/js/etat.js", "app/js/logique.js", "app/js/ui.js",
  "app/js/vues/tele.js", "app/js/vues/recherche.js", "app/js/vues/actus.js", "app/js/vues/series.js", "app/js/vues/listes.js", "app/js/vues/gouts.js", "app/js/vues/classement.js",
  "icons/icone-192.png", "icons/icone-512.png",
];
const DONNEES = `${VERSION}-donnees`;
const IMAGES = `${VERSION}-images`;
const MAX_IMAGES = 400;

self.addEventListener("install", (ev) => {
  // cache: "no-cache" : jamais la copie du cache HTTP du navigateur (GitHub Pages
  // la garde 10 minutes), sinon une nouvelle version peut mêler anciens et nouveaux fichiers.
  ev.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(COQUILLE.map((u) => new Request(u, { cache: "no-cache" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function reseauDabord(requete, cache) {
  const c = await caches.open(cache);
  try {
    // Revalide auprès du serveur (réponse 304 légère si rien n'a changé).
    const reponse = await fetch(requete, { cache: "no-cache" });
    if (reponse.ok) c.put(requete, reponse.clone());
    return reponse;
  } catch (err) {
    const copie = await c.match(requete, { ignoreSearch: true });
    if (copie) return copie;
    throw err;
  }
}

async function cacheDabord(requete) {
  const c = await caches.open(IMAGES);
  const copie = await c.match(requete);
  if (copie) return copie;
  const reponse = await fetch(requete);
  if (reponse.ok || reponse.type === "opaque") {
    await c.put(requete, reponse.clone());
    const cles = await c.keys();
    if (cles.length > MAX_IMAGES) await Promise.all(cles.slice(0, cles.length - MAX_IMAGES).map((k) => c.delete(k)));
  }
  return reponse;
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname === "image.tmdb.org") { ev.respondWith(cacheDabord(req)); return; }
  if (url.pathname.includes("/data/") || url.pathname.includes("/config/")) { ev.respondWith(reseauDabord(req, DONNEES)); return; }
  if (url.origin === location.origin) ev.respondWith(reseauDabord(req, VERSION));
});
