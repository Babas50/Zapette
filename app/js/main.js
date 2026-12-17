// Point d'entrée : navigation par onglets (#/cesoir, #/guide, #/recherche…).
import { protegerStockage } from "./etat.js";
import { icone, fermerFeuille } from "./ui.js";
import { ceSoir, guide } from "./vues/tele.js";
import { filtres, recherche } from "./vues/recherche.js";
import { listes } from "./vues/listes.js";
import { actus } from "./vues/actus.js";
import { pastilleNouveautes } from "./vues/series.js";
import { apropos, gouts } from "./vues/gouts.js";

const ONGLETS = [
  { route: "cesoir", nom: "Ce soir", icone: "tv" },
  { route: "recherche", nom: "Recherche", icone: "loupe" },
  { route: "actus", nom: "Actus", icone: "journal" },
  { route: "listes", nom: "Mes listes", icone: "liste" },
  { route: "gouts", nom: "Réglages", icone: "reglages" },
];

const VUES = {
  cesoir: { vue: ceSoir, onglet: "cesoir" },
  guide: { vue: guide, onglet: "cesoir" },
  recherche: { vue: recherche, onglet: "recherche" },
  "recherche/filtres": { vue: filtres, onglet: "recherche" },
  actus: { vue: actus, onglet: "actus" },
  listes: { vue: listes, onglet: "listes" },
  // Anciennes adresses : l'onglet Séries est devenu Mes listes, les exclusions sont dans les filtres.
  series: { vue: listes, onglet: "listes" },
  gouts: { vue: gouts, onglet: "gouts" },
  "gouts/exclusions": { vue: filtres, onglet: "recherche" },
  "gouts/apropos": { vue: apropos, onglet: "gouts" },
};

const app = document.getElementById("app");
const nav = document.querySelector("nav.onglets");
nav.innerHTML = ONGLETS.map((o) => `<a href="#/${o.route}">${icone(o.icone, 24)}<span>${o.nom}</span></a>`).join("");

function routeActuelle() {
  const r = location.hash.replace(/^#\/?/, "");
  return VUES[r] ? r : "cesoir";
}

const positions = {};
let routePrecedente = null;

async function afficher() {
  fermerFeuille(true);
  const route = routeActuelle();
  if (routePrecedente) positions[routePrecedente] = scrollY;
  routePrecedente = route;
  const { vue, onglet } = VUES[route];
  for (const a of nav.querySelectorAll("a")) {
    if (a.getAttribute("href") === `#/${onglet}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  const page = document.createElement("main");
  page.className = "page";
  app.replaceChildren(page);
  await vue(page);
  scrollTo(0, positions[route] || 0);
}

addEventListener("hashchange", afficher);
afficher();
pastilleNouveautes();
// Évite que le navigateur efface le profil de lui-même quand l'espace manque.
protegerStockage();

if ("serviceWorker" in navigator) {
  // Une nouvelle version vient de prendre la main : on recharge pour ne pas garder
  // à l'écran l'ancien code déjà chargé.
  const avait = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (avait) location.reload(); });
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
    .then((r) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") r.update().catch(() => {}); }))
    .catch(() => {});
}
