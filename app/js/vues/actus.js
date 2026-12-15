// Onglet « Actus » : sorties en salles en France et articles (titre, extrait du flux, lien).
import { donnees, local, sauverLocal } from "../etat.js";
import { dateFr, heureParis, ilYa, jourParis } from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied } from "../ui.js";

const RUBRIQUES = [
  { cle: "tout", nom: "Tout" },
  { cle: "cinema", nom: "Cinéma" },
  { cle: "tv", nom: "TV" },
  { cle: "series", nom: "Séries" },
];
const NOM_RUBRIQUE = { cinema: "Cinéma", tv: "TV", series: "Séries" };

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

function ficheArticle(a) {
  const maintenant = new Date();
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <div class="meta" style="margin:0">${e(a.source)} · ${e(ilYa(a.date, maintenant))} · ${e(NOM_RUBRIQUE[a.rubrique] || "")}</div>
    <div class="encadre"><p class="note">Extrait du flux</p><p class="resume">${e(a.extrait || "Le site ne publie pas d'extrait pour cet article.")}</p></div>
    <a class="bouton plein large" href="${e(a.lien)}" target="_blank" rel="noopener">${icone("externe", 16)} Lire l'article sur ${e(a.source)}</a>
  </div>`);
  feuille(a.titre, contenu);
}

export async function actus(page) {
  chargement(page);
  let d;
  try { d = await donnees("actus"); } catch (err) { erreurDonnees(page, "les actus", err); return; }
  const rubrique = local.rubrique || "tout";
  const maintenant = new Date();
  const annee = maintenant.getFullYear();

  page.innerHTML = `
    <div><h1>Actus</h1><p class="sous-titre">Cinéma et télévision</p></div>
    <section class="salles"><h2>En salles en France cette semaine</h2><div class="bande"></div></section>
    <section class="bientot"><h2>Prochainement en France</h2><div class="liste"></div></section>
    <section><h2>Dernières actus</h2>
      <div class="pastilles" role="group" aria-label="Rubrique" style="margin-top:8px;margin-bottom:10px"></div>
      <div class="liste articles"></div></section>
    ${pied([`Actus mises à jour le ${dateFr(jourParis(new Date(d.genere_le)))} à ${heureParis(new Date(d.genere_le))}.`, ...d.attribution])}`;

  const bande = page.querySelector(".bande");
  if (!d.en_salles.length) page.querySelector(".salles").remove();
  for (const f of d.en_salles) {
    const b = html(`<button class="vignette">${f.affiche ? `<img src="${e(f.affiche)}" alt="" loading="lazy">` : '<div class="sans-image"></div>'}
      <div class="titre">${e(f.titre)}</div><div class="meta">${e((f.genres || [])[0] || "")}</div></button>`);
    b.addEventListener("click", () => ficheFilm(f));
    bande.append(b);
  }

  const bientot = page.querySelector(".bientot .liste");
  if (!d.prochainement.length) page.querySelector(".bientot").remove();
  let ouvert = false;
  const dessinerBientot = () => {
    bientot.innerHTML = "";
    const liste = ouvert ? d.prochainement : d.prochainement.slice(0, 5);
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
    b.addEventListener("click", () => { local.rubrique = r.cle; sauverLocal(); actus(page); });
    pastilles.append(b);
  }
  const zone = page.querySelector(".articles");
  const articles = d.articles.filter((a) => rubrique === "tout" || (a.rubriques || [a.rubrique]).includes(rubrique));
  if (!articles.length) zone.innerHTML = `<div class="vide">Aucun article dans cette rubrique.</div>`;
  for (const a of articles) {
    const b = html(`<button class="carte"><div class="corps">
      <div class="meta" style="margin:0 0 3px;color:var(--menthe)">${e(a.source)} · ${e(ilYa(a.date, maintenant))}</div>
      <div class="titre">${e(a.titre)}</div></div>${icone("droite", 18)}</button>`);
    b.addEventListener("click", () => ficheArticle(a));
    zone.append(b);
  }
}
