// Onglet « Mes listes » : séries suivies et les quatre listes de titres
// (À voir, À revoir, Déjà vus, Pas pour moi), séparées de la Recherche.
import { LISTES_ORDRE, NOMS_LISTES, basculerMasque, donnees, local, preferences, sauverLocal } from "../etat.js";
import { NOMS_GENRES } from "../logique.js";
import { chargement, e, feuille, fermerFeuille, html, image, toast } from "../ui.js";
import { ficheTitre } from "./recherche.js";
import { seriesVue } from "./series.js";

const ONGLETS = ["series", ...LISTES_ORDRE];
const NOMS = { series: "Séries suivies", ...NOMS_LISTES };
// Action principale de chaque liste, en plus de « Déplacer… » et « Retirer ».
const ACTION = { a_voir: "deja_vus", a_revoir: "deja_vus", deja_vus: "a_revoir", pas_pour_nous: null };
const LIBELLE_ACTION = { deja_vus: "Déjà vu", a_revoir: "À revoir" };

export async function listes(page) {
  const actif = ONGLETS.includes(local.mesListes) ? local.mesListes : "series";
  const m = preferences().masques;
  page.innerHTML = `
    <div><h1>Mes listes</h1><p class="sous-titre">Gardées sur ce téléphone</p></div>
    <div class="pastilles" role="group" aria-label="Listes">
      ${ONGLETS.map((o) => `<button class="pastille" data-onglet="${o}" aria-pressed="${o === actif}">${e(NOMS[o])} <span style="opacity:.7">${o === "series" ? preferences().series_suivies.length : m[o].length}</span></button>`).join("")}
    </div>
    <div class="contenu-liste"></div>`;
  for (const b of page.querySelectorAll("[data-onglet]")) {
    b.addEventListener("click", () => { local.mesListes = b.dataset.onglet; sauverLocal(); listes(page); });
  }
  requestAnimationFrame(() => page.querySelector('[data-onglet][aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }));
  const zone = page.querySelector(".contenu-liste");
  if (actif === "series") await seriesVue(zone, { sansTitre: true, apres: () => listes(page) });
  else await listeTitres(zone, actif, () => listes(page));
}

async function listeTitres(zone, nom, redessiner) {
  chargement(zone);
  // Affiches et infos : catalogue des plateformes, puis base des séries. Un titre
  // sorti des deux garde seulement son nom.
  const [catalogue, series] = await Promise.all([
    donnees("catalogue").catch(() => ({ items: [], plateformes: [] })),
    donnees("series").catch(() => ({ series: [] })),
  ]);
  const parCle = new Map(catalogue.items.map((i) => [`${i.type}:${i.id}`, i]));
  for (const s of series.series) if (!parCle.has(`tv:${s.id}`)) parCle.set(`tv:${s.id}`, { ...s, type: "tv", horsCatalogue: true });
  const nomsPlateformes = new Map(catalogue.plateformes.map((p) => [p.id, p.nom]));
  const tri = local.mesListesTri || "recent";
  const type = local.mesListesType || "tous";

  zone.innerHTML = `
    <div style="display:flex;gap:8px">
      <select data-tri aria-label="Trier" style="flex:1"><option value="recent">Ajoutés récemment</option><option value="titre">Titre (A à Z)</option></select>
      <select data-type aria-label="Type" style="flex:1"><option value="tous">Films et séries</option><option value="movie">Films</option><option value="tv">Séries</option></select>
    </div>
    <div class="liste" style="margin-top:14px"></div>
    <p class="note" style="margin-top:14px">Un titre n'est que dans une liste à la fois. La Recherche montre « À voir » et « À revoir », et cache « Déjà vus » et « Pas pour moi ». Ses filtres (« Mes listes ») permettent de changer ce choix.</p>`;
  zone.querySelector("[data-tri]").value = tri;
  zone.querySelector("[data-type]").value = type;
  zone.querySelector("[data-tri]").addEventListener("change", (ev) => { local.mesListesTri = ev.target.value; sauverLocal(); redessiner(); });
  zone.querySelector("[data-type]").addEventListener("change", (ev) => { local.mesListesType = ev.target.value; sauverLocal(); redessiner(); });

  let titres = preferences().masques[nom].map((x) => {
    const [t, id] = x.cle.split(":");
    return { cle: x.cle, type: t, id: Number(id), titre: x.titre, donnees: parCle.get(x.cle) };
  });
  if (type !== "tous") titres = titres.filter((x) => x.type === type);
  if (tri === "titre") titres.sort((a, b) => String(a.titre).localeCompare(String(b.titre), "fr"));

  const liste = zone.querySelector(".liste");
  if (!titres.length) {
    liste.innerHTML = `<div class="vide">Aucun titre dans ${e(NOMS[nom])}${type !== "tous" ? " pour ce type" : ""}. Ajoutez-en depuis la Recherche avec les boutons sous chaque titre.</div>`;
    return;
  }
  for (const x of titres) liste.append(carte(x, nom, nomsPlateformes, catalogue, redessiner));
}

function carte(x, nom, nomsPlateformes, catalogue, redessiner) {
  const d = x.donnees;
  const genre = (d?.genres || []).map((g) => NOMS_GENRES[g]).find(Boolean);
  const infos = [x.type === "movie" ? "Film" : "Série", genre, d?.annee, d?.note ? d.note.toFixed(1).replace(".", ",") : ""].filter(Boolean).join(" · ");
  const plateformes = (d?.plateformes || []).map((p) => nomsPlateformes.get(p)).filter(Boolean);
  const etiquettes = !d ? '<span class="etiquette pointilles">Plus au catalogue Zapette</span>'
    : plateformes.length ? plateformes.map((p) => `<span class="etiquette menthe">${e(p)}</span>`).join("")
      : '<span class="etiquette pointilles">Hors de vos plateformes</span>';
  const action = ACTION[nom];
  const el = html(`<div class="carte" style="align-items:flex-start">
    <button style="all:unset;cursor:pointer;flex:none" aria-label="Fiche de ${e(x.titre)}">${image(d?.affiche, "")}</button>
    <div class="corps">
      <button style="all:unset;cursor:pointer;display:block"><div class="titre">${e(x.titre)}</div><div class="meta">${e(infos)}</div></button>
      <div class="etiquettes">${etiquettes}</div>
      <div class="actions">
        ${action ? `<button class="bouton" data-vers="${action}">${LIBELLE_ACTION[action]}</button>` : ""}
        <button class="bouton" data-deplacer>Déplacer…</button>
        <button class="bouton" data-retirer>Retirer</button>
      </div>
    </div>
  </div>`);
  const item = { type: x.type, id: x.id, titre: x.titre };
  const deplacer = (vers) => {
    basculerMasque(vers, item);
    toast(`« ${x.titre} » déplacé dans ${NOMS_LISTES[vers]}.`);
    redessiner();
  };
  el.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-vers]")) { deplacer(ev.target.closest("[data-vers]").dataset.vers); return; }
    if (ev.target.closest("[data-retirer]")) {
      basculerMasque(nom, item);
      toast(`« ${x.titre} » retiré de ${NOMS_LISTES[nom]}.`);
      redessiner();
      return;
    }
    if (ev.target.closest("[data-deplacer]")) {
      const contenu = html(`<div class="liste">${LISTES_ORDRE.filter((l) => l !== nom).map((l) => `<button class="carte" data-l="${l}"><span class="corps titre">${e(NOMS_LISTES[l])}</span></button>`).join("")}</div>`);
      contenu.addEventListener("click", (ev2) => {
        const b = ev2.target.closest("[data-l]");
        if (!b) return;
        fermerFeuille();
        deplacer(b.dataset.l);
      });
      feuille(`Déplacer « ${x.titre} »`, contenu);
      return;
    }
    if (ev.target.closest("button")) {
      if (d && !d.horsCatalogue) ficheTitre(d, catalogue, redessiner);
      else window.open(`https://www.themoviedb.org/${x.type}/${x.id}`, "_blank", "noopener");
    }
  });
  return el;
}
