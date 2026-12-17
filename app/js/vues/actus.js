// Onglet « Actus » : sorties en salles en France et articles (titre et lien vers le site d'origine).
import { donnees, local, preferences, sauverLocal } from "../etat.js";
import { REGLAGES_DEFAUT, dateFr, heureParis, ilYa, jourParis } from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied } from "../ui.js";

const MAX_SALLES = 8;
const MAX_ARTICLES = 10;
let articlesOuvert = false; // « Voir plus » des articles, pour cette visite seulement

const RUBRIQUES = [
  { cle: "tout", nom: "Tout" },
  { cle: "cinema", nom: "Cinéma" },
  { cle: "tv", nom: "TV" },
  { cle: "series", nom: "Séries" },
];

// Les sorties en salles suivent les mêmes exclusions que la recherche
// (genres TMDB en toutes lettres ici).
function exclu(f) {
  const r = { ...REGLAGES_DEFAUT, ...preferences().reglages };
  const g = new Set(f.genres || []);
  // Le genre Familial n'est plus exclu ; « Enfants » n'existe que pour les séries.
  return r.exclure_animation && g.has("Animation");
}

function ficheFilm(f) {
  const annee = new Date().getFullYear();
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;gap:14px">${image(f.affiche, `Affiche de ${f.titre}`, "affiche grande")}
      <div class="corps"><div class="meta" style="margin:0">Sortie en France le ${e(dateFr(f.date, annee))}</div>
      <div class="etiquettes">${(f.genres || []).map((g) => `<span class="etiquette">${e(g)}</span>`).join("")}</div></div></div>
    ${f.resume ? `<p class="resume">${e(f.resume)}</p>` : ""}
    <div class="actions"><a class="bouton" href="https://www.themoviedb.org/movie/${f.id}" target="_blank" rel="noopener">${icone("externe", 16)} Fiche TMDB</a></div>
  </div>`);
  feuille(f.titre, contenu);
}

export async function actus(page) {
  chargement(page);
  let d;
  try { d = await donnees("actus"); } catch (err) { erreurDonnees(page, "les actus", err); return; }
  const rubrique = local.rubrique || "tout";
  const maintenant = new Date();
  const annee = maintenant.getFullYear();
  d.en_salles = d.en_salles.filter((f) => !exclu(f));
  d.prochainement = d.prochainement.filter((f) => !exclu(f));

  page.innerHTML = `
    <div><h1>Actus</h1><p class="sous-titre">Cinéma et télévision</p></div>
    <section class="salles"><h2>En salles cette semaine</h2><p class="note" style="margin:-4px 0 8px">Les plus populaires sur TMDB en premier</p><div class="bande"></div></section>
    <section class="bientot"><h2>Prochainement en France</h2><p class="note" style="margin:-4px 0 8px">Les 5 plus attendus sur TMDB, par date</p><div class="liste"></div></section>
    <section><h2>Dernières actus</h2>
      <div class="pastilles" role="group" aria-label="Rubrique" style="margin-top:8px;margin-bottom:10px"></div>
      <div class="liste articles"></div></section>
    ${pied([`Actus mises à jour le ${dateFr(jourParis(new Date(d.genere_le)))} à ${heureParis(new Date(d.genere_le))}.`, ...d.attribution])}`;

  const bande = page.querySelector(".bande");
  if (!d.en_salles.length) page.querySelector(".salles").remove();
  let sallesOuvert = false;
  const dessinerSalles = () => {
    bande.innerHTML = "";
    for (const f of sallesOuvert ? d.en_salles : d.en_salles.slice(0, MAX_SALLES)) {
      const b = html(`<button class="vignette">${f.affiche ? `<img src="${e(f.affiche)}" alt="" loading="lazy">` : '<div class="sans-image"></div>'}
        <div class="titre">${e(f.titre)}</div><div class="meta">${e((f.genres || [])[0] || "")}</div></button>`);
      b.addEventListener("click", () => ficheFilm(f));
      bande.append(b);
    }
    if (d.en_salles.length > MAX_SALLES && !sallesOuvert) {
      const plus = html(`<button class="vignette plus"><div class="sans-image" style="display:flex;align-items:center;justify-content:center;font-weight:700">+${d.en_salles.length - MAX_SALLES}</div><div class="titre">Voir tous les films</div></button>`);
      plus.addEventListener("click", () => { sallesOuvert = true; dessinerSalles(); });
      bande.append(plus);
    }
  };
  dessinerSalles();

  const bientot = page.querySelector(".bientot .liste");
  if (!d.prochainement.length) page.querySelector(".bientot").remove();
  let ouvert = false;
  const dessinerBientot = () => {
    bientot.innerHTML = "";
    // Fermé : les 5 sorties les plus attendues (popularité TMDB), par date.
    const top = [...d.prochainement].sort((x, y) => (x.rang ?? 1e9) - (y.rang ?? 1e9)).slice(0, 5);
    const liste = ouvert ? d.prochainement : d.prochainement.filter((f) => top.includes(f));
    for (const f of liste) {
      const [j, m] = dateFr(f.date, annee).split(" ");
      const b = html(`<button class="carte"><div class="date-bloc">${e(j)}<small>${e(m)}</small></div>
        <div class="corps"><div class="titre">${e(f.titre)}</div><div class="meta">${e((f.genres || []).join(" · "))}${f.langue && f.langue !== "fr" ? ` · VO ${e(f.langue.toUpperCase())}` : ""}</div></div></button>`);
      b.addEventListener("click", () => ficheFilm(f));
      bientot.append(b);
    }
    if (d.prochainement.length > 5) {
      const plus = html(`<button class="bouton large">${ouvert ? "Réduire" : `Voir les ${d.prochainement.length} sorties`}</button>`);
      plus.addEventListener("click", () => { ouvert = !ouvert; dessinerBientot(); });
      bientot.append(plus);
    }
  };
  dessinerBientot();

  const pastilles = page.querySelector(".pastilles");
  for (const r of RUBRIQUES) {
    const b = html(`<button class="pastille" aria-pressed="${r.cle === rubrique}">${e(r.nom)}</button>`);
    b.addEventListener("click", () => { local.rubrique = r.cle; articlesOuvert = false; sauverLocal(); actus(page); });
    pastilles.append(b);
  }
  const zone = page.querySelector(".articles");
  const articles = d.articles.filter((a) => rubrique === "tout" || (a.rubriques || [a.rubrique]).includes(rubrique));
  if (!articles.length) zone.innerHTML = `<div class="vide">Aucun article dans cette rubrique.</div>`;
  const visibles = articlesOuvert ? articles : articles.slice(0, MAX_ARTICLES);
  for (const a of visibles) {
    if (!/^https:\/\//.test(a.lien || "")) continue;
    zone.append(html(`<a class="carte" href="${e(a.lien)}" target="_blank" rel="noopener" aria-label="${e(a.titre)}, lire sur ${e(a.source)}"><div class="corps">
      <div class="meta" style="margin:0 0 3px;color:var(--menthe)">${e(a.source)} · ${e(ilYa(a.date, maintenant))}</div>
      <div class="titre">${e(a.titre)}</div></div>${icone("externe", 18)}</a>`));
  }
  if (articles.length > MAX_ARTICLES) {
    const plus = html(`<button class="bouton large">${articlesOuvert ? "Réduire" : `Voir les ${articles.length} articles`}</button>`);
    plus.addEventListener("click", () => { articlesOuvert = !articlesOuvert; actus(page); });
    zone.append(plus);
  }
}
