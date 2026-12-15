// Point d'entrée : navigation par onglets (#/cesoir, #/guide, #/recherche…).
import { chargerPartage, surErreur } from "./etat.js";
import { icone, toast, fermerFeuille } from "./ui.js";
import { ceSoir, guide } from "./vues/tele.js";
import { recherche } from "./vues/recherche.js";
import { actus } from "./vues/actus.js";
import { seriesVue } from "./vues/series.js";
import { alertes, apropos, exclusions, gouts, synchro } from "./vues/gouts.js";

const ONGLETS = [
  { route: "cesoir", nom: "Ce soir", icone: "tv" },
  { route: "recherche", nom: "Recherche", icone: "loupe" },
  { route: "actus", nom: "Actus", icone: "journal" },
  { route: "series", nom: "Séries", icone: "cloche" },
  { route: "gouts", nom: "Nos goûts", icone: "reglages" },
];

const VUES = {
  cesoir: { vue: ceSoir, onglet: "cesoir" },
  guide: { vue: guide, onglet: "cesoir" },
  recherche: { vue: recherche, onglet: "recherche" },
  actus: { vue: actus, onglet: "actus" },
  series: { vue: seriesVue, onglet: "series" },
  gouts: { vue: gouts, onglet: "gouts" },
  "gouts/exclusions": { vue: exclusions, onglet: "gouts" },
  "gouts/alertes": { vue: alertes, onglet: "gouts" },
  "gouts/synchro": { vue: synchro, onglet: "gouts" },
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
surErreur((message) => toast(message));

await chargerPartage();
afficher();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
