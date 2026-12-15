// Onglet « Séries » : séries suivies, d'après TMDB (dates internationales).
import { basculerSuivi, config, donnees, local, sauverLocal, suivie } from "../etat.js";
import { dateFr, filtreEtat, heureParis, idDepuisLien, jourParis, libelleEtat, NOMS_GENRES, normaliser, ORDRE_ETATS } from "../logique.js";
import { chargement, e, feuille, html, icone, image, pied, toast } from "../ui.js";

const FILTRES = [
  { cle: "toutes", nom: "Toutes" },
  { cle: "en_cours", nom: "En cours" },
  { cle: "annoncee", nom: "Annoncées" },
  { cle: "attente", nom: "En attente" },
  { cle: "arretees", nom: "Arrêtées" },
];

async function sources() {
  const [series, catalogue] = await Promise.allSettled([donnees("series"), donnees("catalogue")]);
  return {
    series: series.status === "fulfilled" ? series.value : { series: [], attribution: [] },
    catalogue: catalogue.status === "fulfilled" ? catalogue.value : { items: [], plateformes: [] },
  };
}

/** Fusionne les séries suivies (réglage) avec les données publiées. */
function suivies(series, catalogue) {
  const parId = new Map(series.series.map((s) => [s.id, s]));
  const duCatalogue = new Map(catalogue.items.filter((i) => i.type === "tv").map((i) => [i.id, i]));
  return config().series_suivies.map((s) => parId.get(s.id) || duCatalogue.get(s.id) || { id: s.id, type: "tv", titre: s.nom, etat: null });
}

export async function seriesVue(page) {
  chargement(page);
  const { series, catalogue } = await sources();
  const filtre = local.filtreSeries || "toutes";
  const maintenant = new Date();
  const nomsPlateformes = new Map(catalogue.plateformes.map((p) => [p.id, p.nom]));

  const liste = suivies(series, catalogue)
    .sort((a, b) => (ORDRE_ETATS[a.etat?.code] ?? 5) - (ORDRE_ETATS[b.etat?.code] ?? 5)
      || String(a.etat?.date || "9999").localeCompare(String(b.etat?.date || "9999"))
      || String(a.titre).localeCompare(String(b.titre), "fr"));

  page.innerHTML = `
    <div><h1>Mes séries</h1><p class="sous-titre">Saisons annuelles · informations TMDB</p></div>
    <div class="pastilles" role="group" aria-label="Filtre"></div>
    <div class="liste"></div>
    <button class="bouton plein large ajouter">${icone("plus", 18)} Suivre une série</button>
    <p class="note">Les dates sont celles du pays d'origine (TMDB), pas des dates françaises. Une annulation peut apparaître avec quelques jours de retard. Toucher une série ouvre sa fiche TMDB.</p>
    ${pied([series.genere_le ? `États mis à jour le ${dateFr(jourParis(new Date(series.genere_le)))} à ${heureParis(new Date(series.genere_le))}.` : "", ...(series.attribution || [])])}`;

  const pastilles = page.querySelector(".pastilles");
  for (const f of FILTRES) {
    const nb = f.cle === "toutes" ? liste.length : liste.filter((s) => filtreEtat(s.etat?.code, f.cle)).length;
    const b = html(`<button class="pastille" aria-pressed="${f.cle === filtre}">${e(f.nom)} <span style="opacity:.7">${nb}</span></button>`);
    b.addEventListener("click", () => { local.filtreSeries = f.cle; sauverLocal(); seriesVue(page); });
    pastilles.append(b);
  }

  const zone = page.querySelector(".liste");
  const visibles = liste.filter((s) => filtreEtat(s.etat?.code, filtre));
  if (!visibles.length) zone.innerHTML = `<div class="vide">${liste.length ? "Aucune série dans cet état." : "Vous ne suivez encore aucune série."}</div>`;
  for (const s of visibles) {
    const l = libelleEtat(s.etat, maintenant);
    const genre = (s.genres || []).map((g) => NOMS_GENRES[g]).find(Boolean);
    const plateforme = (s.plateformes || []).map((p) => nomsPlateformes.get(p)).find(Boolean);
    const carte = html(`<div class="carte" style="align-items:flex-start">
      <a href="https://www.themoviedb.org/tv/${s.id}" target="_blank" rel="noopener" style="display:contents">
        ${image(s.affiche, "")}
        <div class="corps">
          <div class="titre">${e(s.titre)}</div>
          <div class="meta">${e([genre, plateforme].filter(Boolean).join(" · ") || "Série")}</div>
          <div class="etiquettes"><span class="etiquette ${l.classe}">${e(l.ligne)}</span></div>
          <div class="meta">${e([l.detail, "ouvrir la fiche TMDB"].filter(Boolean).join(" · "))}</div>
        </div>
      </a>
      <button class="fermer" aria-label="Ne plus suivre ${e(s.titre)}" title="Ne plus suivre">${icone("croix", 16)}</button>
    </div>`);
    carte.querySelector(".fermer").addEventListener("click", () => {
      if (!confirm(`Ne plus suivre « ${s.titre} » ?`)) return;
      basculerSuivi(s.id, s.titre);
      toast(`${s.titre} n'est plus suivie.`);
      seriesVue(page);
    });
    zone.append(carte);
  }
  page.querySelector(".ajouter").addEventListener("click", () => ajouter(catalogue, () => seriesVue(page)));
}

function ajouter(catalogue, apres) {
  const series = catalogue.items.filter((i) => i.type === "tv");
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:10px">
    <label class="champ">${icone("loupe")}<span class="sr">Nom de la série</span><input type="search" placeholder="Nom de la série" enterkeyhint="search"></label>
    <div class="liste"></div>
    <p class="note">La recherche porte sur les séries de vos plateformes. Pour une autre série, cherchez-la sur themoviedb.org, puis collez ici le lien de sa fiche (ou son numéro).</p>
  </div>`);
  const zone = contenu.querySelector(".liste");
  const champ = contenu.querySelector("input");

  const suivre = (id, titre) => {
    if (suivie(id)) { toast(`${titre} est déjà suivie.`); return; }
    basculerSuivi(id, titre);
    toast(local.jeton ? `${titre} ajoutée. État calculé d'ici quelques minutes.` : `${titre} ajoutée sur ce téléphone.`);
    apres();
  };

  const dessiner = () => {
    zone.innerHTML = "";
    const texte = champ.value.trim();
    const id = idDepuisLien(texte);
    if (id) {
      const connue = series.find((s) => s.id === id);
      const b = html(`<button class="carte"><div class="corps"><div class="titre">${e(connue?.titre || `Série TMDB n° ${id}`)}</div><div class="meta">${connue ? e(connue.annee || "") : "Le nom s'affichera après la prochaine mise à jour."}</div></div>${icone("plus", 18)}</button>`);
      b.addEventListener("click", () => suivre(id, connue?.titre || `Série ${id}`));
      zone.append(b);
      return;
    }
    if (texte.length < 2) return;
    const cible = normaliser(texte);
    const trouves = series.filter((s) => normaliser(`${s.titre} ${s.titre_original || ""}`).includes(cible)).slice(0, 25);
    if (!trouves.length) zone.innerHTML = `<div class="vide">Pas trouvée dans le catalogue de vos plateformes.</div>`;
    for (const s of trouves) {
      // Année et affiche pour distinguer les homonymes (The Rookie, Avatar…).
      const b = html(`<button class="carte">${image(s.affiche, "")}<div class="corps"><div class="titre">${e(s.titre)}</div>
        <div class="meta">${e([s.annee, s.titre_original !== s.titre ? s.titre_original : ""].filter(Boolean).join(" · "))}</div></div>${suivie(s.id) ? '<span class="meta">suivie</span>' : icone("plus", 18)}</button>`);
      b.addEventListener("click", () => { suivre(s.id, s.titre); dessiner(); });
      zone.append(b);
    }
  };
  champ.addEventListener("input", dessiner);
  feuille("Suivre une série", contenu);
}
