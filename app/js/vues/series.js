// Séries suivies (pastille « Séries suivies » de l'onglet Mes listes) : séries suivies sur ce téléphone, états d'après TMDB
// (dates internationales). Les nouveautés depuis la dernière visite sont signalées.
import { NOMS_LISTES, basculerSuivi, donnees, listeDe, local, marquerVues, nouveautes, preferences, sauverLocal, suivie } from "../etat.js";
import { dateFr, filtreEtat, heureParis, idDepuisLien, jourParis, libelleEtat, NOMS_GENRES, normaliser, ORDRE_ETATS } from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied, toast } from "../ui.js";
import { modifierClassement } from "./classement.js";

const FILTRES = [
  { cle: "toutes", nom: "Toutes" },
  { cle: "en_cours", nom: "En cours" },
  { cle: "annoncee", nom: "Annoncées" },
  { cle: "attente", nom: "En attente" },
  { cle: "arretees", nom: "Arrêtées" },
];

/** Met à jour la pastille de l'onglet Séries (nombre de nouveautés). */
export async function pastilleNouveautes() {
  try {
    const n = nouveautes((await donnees("series")).series).length;
    const lien = document.querySelector('nav.onglets a[href="#/listes"]');
    lien?.querySelector(".compteur")?.remove();
    if (n) lien?.insertAdjacentHTML("beforeend", `<span class="compteur" aria-label="${n} nouveauté${n > 1 ? "s" : ""}">${n}</span>`);
  } catch { /* hors ligne : pas de pastille */ }
}

/** Séries suivies. options.sansTitre : affichées sous l'en-tête de Mes listes. */
export async function seriesVue(page, options = {}) {
  const redessiner = () => seriesVue(page, options);
  chargement(page);
  let donneesSeries, catalogue;
  try {
    [donneesSeries, catalogue] = await Promise.all([donnees("series"), donnees("catalogue").catch(() => ({ plateformes: [] }))]);
  } catch (err) { erreurDonnees(page, "l'état des séries", err); return; }
  const toutes = donneesSeries.series;
  const filtre = local.filtreSeries || "toutes";
  const maintenant = new Date();
  const nomsPlateformes = new Map(catalogue.plateformes.map((p) => [p.id, p.nom]));
  const parId = new Map(toutes.map((s) => [s.id, s]));
  const nouvelles = new Set(nouveautes(toutes).map((s) => s.id));
  // Les nouveautés sont signalées une fois, puis considérées comme vues.
  marquerVues(toutes);
  pastilleNouveautes();

  const liste = preferences().series_suivies
    .map((s) => parId.get(s.id) || { id: s.id, titre: s.nom, etat: null, absente: true })
    .sort((a, b) => (nouvelles.has(b.id) - nouvelles.has(a.id))
      || (ORDRE_ETATS[a.etat?.code] ?? 5) - (ORDRE_ETATS[b.etat?.code] ?? 5)
      || String(a.etat?.date || "9999").localeCompare(String(b.etat?.date || "9999"))
      || String(a.titre).localeCompare(String(b.titre), "fr"));

  page.innerHTML = `
    ${options.sansTitre ? "" : '<div><h1>Mes séries</h1><p class="sous-titre">Saisons annuelles · informations TMDB</p></div>'}
    ${nouvelles.size ? `<div class="encadre"><p class="note">Nouveau depuis votre dernière visite</p><p class="resume">${e([...nouvelles].map((id) => parId.get(id).titre).join(", "))}</p></div>` : ""}
    <div class="pastilles" role="group" aria-label="Filtre"></div>
    <div class="liste"></div>
    <button class="bouton plein large ajouter">${icone("plus", 18)} Suivre une série</button>
    <p class="note">Les dates sont celles du pays d'origine (TMDB), pas des dates françaises. Une annulation peut apparaître avec quelques jours de retard. Toucher une série ouvre sa fiche TMDB. Vos séries restent sur ce téléphone.</p>
    ${pied([`États mis à jour le ${dateFr(jourParis(new Date(donneesSeries.genere_le)))} à ${heureParis(new Date(donneesSeries.genere_le))}.`, ...(donneesSeries.attribution || [])])}`;

  const pastilles = page.querySelector(".pastilles");
  for (const f of FILTRES) {
    const nb = f.cle === "toutes" ? liste.length : liste.filter((s) => filtreEtat(s.etat?.code, f.cle)).length;
    const b = html(`<button class="pastille" aria-pressed="${f.cle === filtre}">${e(f.nom)} <span style="opacity:.7">${nb}</span></button>`);
    b.addEventListener("click", () => { local.filtreSeries = f.cle; sauverLocal(); redessiner(); });
    pastilles.append(b);
  }

  const zone = page.querySelector(".liste");
  const visibles = liste.filter((s) => filtreEtat(s.etat?.code, filtre));
  if (!visibles.length) zone.innerHTML = `<div class="vide">${liste.length ? "Aucune série dans cet état." : "Vous ne suivez encore aucune série. Touchez « Suivre une série »."}</div>`;
  for (const s of visibles) {
    const l = s.absente
      ? { classe: "pointilles", ligne: "Plus dans la base Zapette", detail: "État inconnu pour le moment" }
      : libelleEtat(s.etat, maintenant);
    const genre = (s.genres || []).map((g) => NOMS_GENRES[g]).find(Boolean);
    const plateforme = (s.plateformes || []).map((p) => nomsPlateformes.get(p)).find(Boolean);
    const item = { type: "tv", id: s.id, titre: s.titre, etat: s.etat };
    const classee = listeDe(item);
    const carte = html(`<div class="carte" style="align-items:flex-start${nouvelles.has(s.id) ? ";box-shadow:inset 0 0 0 1px var(--accent)" : ""}">
      <a href="https://www.themoviedb.org/tv/${s.id}" target="_blank" rel="noopener" style="flex:none" aria-hidden="true" tabindex="-1">${image(s.affiche, "")}</a>
      <div class="corps">
        <a href="https://www.themoviedb.org/tv/${s.id}" target="_blank" rel="noopener" style="display:block;text-decoration:none">
          <div class="titre">${e(s.titre)}${nouvelles.has(s.id) ? ' <span class="etiquette accent">Nouveau</span>' : ""}</div>
          <div class="meta">${e([genre, plateforme].filter(Boolean).join(" · ") || "Série")}</div>
          <div class="etiquettes"><span class="etiquette ${l.classe}">${e(l.ligne)}</span>${classee ? `<span class="etiquette">${e(NOMS_LISTES[classee])}</span>` : ""}</div>
          <div class="meta">${e([l.detail, "ouvrir la fiche TMDB"].filter(Boolean).join(" · "))}</div>
        </a>
        <div class="actions"><button class="bouton" data-modifier aria-label="Modifier ${e(s.titre)}">Modifier</button></div>
      </div>
    </div>`);
    // Après un changement, redessiner tout l'onglet : les compteurs des listes changent aussi.
    carte.querySelector("[data-modifier]").addEventListener("click", () => modifierClassement(item, options.apres || redessiner));
    zone.append(carte);
  }
  page.querySelector(".ajouter").addEventListener("click", () => ajouter(toutes, redessiner));
}

function ajouter(toutes, apres) {
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:10px">
    <label class="champ">${icone("loupe")}<span class="sr">Nom de la série</span><input type="search" placeholder="Nom de la série" enterkeyhint="search"></label>
    <div class="liste"></div>
    <p class="note">La recherche porte sur ${toutes.length} séries : celles de vos plateformes, plus les séries populaires, très suivies ou en cours de diffusion. Vous pouvez aussi coller le lien d'une fiche themoviedb.org.</p>
  </div>`);
  const zone = contenu.querySelector(".liste");
  const champ = contenu.querySelector("input");

  const suivre = (s) => {
    if (suivie(s.id)) { toast(`${s.titre} est déjà suivie.`); return; }
    basculerSuivi(s);
    toast(`${s.titre} ajoutée à vos séries.`);
    apres();
  };

  const carte = (s) => {
    // Année et affiche pour distinguer les homonymes.
    const b = html(`<button class="carte">${image(s.affiche, "")}<div class="corps"><div class="titre">${e(s.titre)}</div>
      <div class="meta">${e([s.annee, s.titre_original && s.titre_original !== s.titre ? s.titre_original : ""].filter(Boolean).join(" · "))}</div></div>${suivie(s.id) ? '<span class="meta">suivie</span>' : icone("plus", 18)}</button>`);
    b.addEventListener("click", () => { suivre(s); dessiner(); });
    return b;
  };

  const dessiner = () => {
    zone.innerHTML = "";
    const texte = champ.value.trim();
    const id = idDepuisLien(texte);
    if (id) {
      const connue = toutes.find((s) => s.id === id);
      zone.append(connue ? carte(connue) : html(`<div class="vide">Cette série n'est pas dans la base Zapette : son état n'est pas calculé. Elle y entrera si elle devient populaire ou arrive sur une de vos plateformes.</div>`));
      return;
    }
    if (texte.length < 2) return;
    const cible = normaliser(texte);
    const trouves = toutes.filter((s) => normaliser(`${s.titre} ${s.titre_original || ""}`).includes(cible)).slice(0, 25);
    if (!trouves.length) zone.innerHTML = `<div class="vide">Pas trouvée. Essayez le titre original, ou collez le lien de sa fiche TMDB.</div>`;
    for (const s of trouves) zone.append(carte(s));
  };
  champ.addEventListener("input", dessiner);
  feuille("Suivre une série", contenu);
}
