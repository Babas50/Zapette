// Onglet « Ce soir » et Guide TV (grille, une chaîne, recherche TNT).
// Aucune exclusion ne s'applique à la TNT.
import { donnees, local, sauverLocal } from "../etat.js";
import {
  ajouterJours, duree, enCours, FAMILLES_TNT, heureParis, indexerProgrammes, jourLong, jourParis, journee,
  libelleJour, instantParis, personnesTrouvees, rechercherTnt, replayDe, soiree, dateFr,
} from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied } from "../ui.js";

let index = null;
let meta = null;
// Filtres de la recherche TNT : gardés pendant la session seulement, pour
// qu'un filtre oublié ne limite pas les recherches suivantes.
let filtresTnt = { chaine: "", jour: "", famille: "", replay: false };

async function charger() {
  if (!index) {
    const d = await donnees("programmes-tnt");
    meta = { genere_le: d.genere_le, attribution: d.attribution };
    index = indexerProgrammes(d);
  }
  return index;
}

function piedTnt() {
  const quand = meta?.genere_le ? new Date(meta.genere_le) : null;
  return pied([
    quand ? `Programmes mis à jour le ${dateFr(jourParis(quand))} à ${heureParis(quand)}.` : "",
    ...(meta?.attribution || []),
  ]);
}

function sousTitre(p) {
  const morceaux = [p.categorie, p.episode, duree(p.duree)];
  return morceaux.filter(Boolean).join(" · ");
}

// ------------------------------------------------------------------ fiche

export function ficheProgramme(p, chaine) {
  const t = p.tmdb;
  const replay = replayDe(chaine.id);
  const jour = jourParis(p.d);
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;gap:14px">
      ${t?.affiche ? image(t.affiche, `Affiche de ${p.titre}`, "affiche grande") : ""}
      <div class="corps">
        <div class="meta" style="margin:0">${e(chaine.nom)} · ${e(jourLong(jour))}</div>
        <div class="titre" style="margin-top:4px">${e(heureParis(p.d))} à ${e(heureParis(p.f))} · ${e(duree(p.duree))}</div>
        <div class="etiquettes">
          ${p.categorie ? `<span class="etiquette">${e(p.categorie)}</span>` : ""}
          ${p.episode ? `<span class="etiquette">${e(p.episode)}</span>` : ""}
          ${p.annee ? `<span class="etiquette">${e(p.annee)}</span>` : ""}
          ${p.csa && p.csa !== "Tout public" ? `<span class="etiquette pointilles">${e(p.csa)}</span>` : ""}
        </div>
        ${p.sous_titre ? `<div class="meta">${e(p.sous_titre)}</div>` : ""}
        ${p.realisateurs?.length ? `<div class="meta">De ${e(p.realisateurs.join(", "))}</div>` : ""}
        ${p.acteurs?.length ? `<div class="meta">Avec ${e(p.acteurs.join(", "))}</div>` : ""}
      </div>
    </div>
    ${t?.resume ? `<p class="resume">${e(t.resume)}</p><p class="note">Résumé TMDB : il peut correspondre à un autre titre homonyme.</p>` : `<p class="note">Pas de résumé disponible pour ce programme.</p>`}
    <div class="actions">
      ${t ? `<a class="bouton" href="https://www.themoviedb.org/${t.type}/${t.id}" target="_blank" rel="noopener">${icone("externe", 16)} Fiche TMDB</a>` : ""}
      ${replay ? `<a class="bouton" href="${replay.lien}" target="_blank" rel="noopener">${icone("externe", 16)} Replay possible sur ${e(replay.nom)}</a>` : ""}
    </div>
    ${replay ? `<p class="note">Le replay n'est pas garanti : le lien ouvre le service de la chaîne.</p>` : ""}
  </div>`);
  feuille(p.titre, contenu);
}

function ligneProgramme({ chaine, programme: p, suivant }, maintenant, { jour = false } = {}) {
  const enCoursMaintenant = p.d <= maintenant && p.f > maintenant;
  const avancement = enCoursMaintenant ? Math.round(((maintenant - p.d) / (p.f - p.d)) * 100) : 0;
  const b = html(`<button class="carte">
    <div class="heure">${e(heureParis(p.d))}${jour ? `<small>${e(libelleJour(jourParis(p.d), jourParis(maintenant)))}</small>` : ""}</div>
    <div class="corps">
      <div class="titre">${e(p.titre)}</div>
      <div class="meta">${e(sousTitre(p))}</div>
      ${enCoursMaintenant ? `<div class="progression" aria-label="${avancement} % écoulés"><span style="width:${avancement}%"></span></div>` : ""}
      ${suivant ? `<div class="meta">Puis ${e(heureParis(suivant.d))} · ${e(suivant.titre)}</div>` : ""}
    </div>
    <span class="badge-chaine">${e(chaine.nom)}</span>
  </button>`);
  b.addEventListener("click", () => ficheProgramme(p, chaine));
  return b;
}

// --------------------------------------------------------------- Ce soir

export async function ceSoir(page) {
  chargement(page);
  try { await charger(); } catch (err) { erreurDonnees(page, "les programmes TNT", err); return; }
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  const mode = local.ceSoir || "soiree";

  page.innerHTML = `
    <div class="marque">ZAPETTE</div>
    <div><h1>Ce soir</h1><p class="sous-titre">${e(jourLong(aujourdhui))} · TNT France</p></div>
    <div class="pastilles" role="group" aria-label="Moment">
      <button class="pastille" data-mode="soiree">Soirée</button>
      <button class="pastille" data-mode="maintenant">Maintenant</button>
      <button class="pastille" data-mode="demain">Demain</button>
      <a class="pastille" href="#/guide">Guide ${icone("droite", 14)}</a>
    </div>
    <div class="liste"></div>
    ${piedTnt()}`;

  for (const b of page.querySelectorAll("[data-mode]")) {
    b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    b.addEventListener("click", () => { local.ceSoir = b.dataset.mode; sauverLocal(); ceSoir(page); });
  }
  const liste = page.querySelector(".liste");
  const lignes = mode === "maintenant" ? enCours(index, maintenant)
    : soiree(index, mode === "demain" ? ajouterJours(aujourdhui, 1) : aujourdhui);
  if (!lignes.length) liste.innerHTML = `<div class="vide">Aucun programme trouvé pour ce moment.</div>`;
  for (const l of lignes) liste.append(ligneProgramme(l, maintenant));
}

// ------------------------------------------------------------------ Guide

const MIN_PX = 2.2; // pixels par minute dans la grille

export async function guide(page) {
  chargement(page);
  try { await charger(); } catch (err) { erreurDonnees(page, "les programmes TNT", err); return; }
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  const jours = index.jours.filter((j) => j >= ajouterJours(aujourdhui, -1));
  if (!jours.includes(local.guideJour)) local.guideJour = aujourdhui;
  local.guideMode ||= "grille";
  local.guideChaines ||= index.chaines.slice(0, 3).map((c) => c.id);
  local.chaine ||= index.chaines[0].id;

  page.innerHTML = `
    <div><h1>Guide TV</h1><p class="sous-titre">${e(jourLong(local.guideJour))} · TNT</p></div>
    <div class="bascule" role="group" aria-label="Affichage">
      <button data-vue="grille">Grille</button>
      <button data-vue="chaine">Une chaîne</button>
      <button data-vue="recherche">Rechercher</button>
    </div>
    <div class="pastilles jours" role="group" aria-label="Jour"></div>
    <div class="zone" style="display:flex;flex-direction:column;gap:12px"></div>
    ${piedTnt()}`;

  for (const b of page.querySelectorAll("[data-vue]")) {
    b.setAttribute("aria-pressed", String(b.dataset.vue === local.guideMode));
    b.addEventListener("click", () => { local.guideMode = b.dataset.vue; sauverLocal(); guide(page); });
  }
  const zoneJours = page.querySelector(".jours");
  if (local.guideMode === "recherche") zoneJours.remove();
  else {
    for (const j of jours) {
      const b = html(`<button class="pastille" aria-pressed="${j === local.guideJour}">${e(libelleJour(j, aujourdhui))}</button>`);
      b.addEventListener("click", () => { local.guideJour = j; sauverLocal(); guide(page); });
      zoneJours.append(b);
    }
    requestAnimationFrame(() => zoneJours.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }));
  }
  const zone = page.querySelector(".zone");
  if (local.guideMode === "grille") grille(zone, maintenant);
  else if (local.guideMode === "chaine") uneChaine(zone, maintenant);
  else rechercheTnt(zone, maintenant, jours);
}

function choixChaines(zone, maintenant) {
  const contenu = html(`<div class="cases" style="padding:0"></div>`);
  for (const c of index.chaines) {
    const l = html(`<label class="case"><input type="checkbox" value="${e(c.id)}" ${local.guideChaines.includes(c.id) ? "checked" : ""}> ${e(c.nom)}</label>`);
    contenu.append(l);
  }
  contenu.addEventListener("change", () => {
    local.guideChaines = [...contenu.querySelectorAll("input:checked")].map((i) => i.value);
    sauverLocal();
    grille(zone, maintenant);
  });
  feuille("Chaînes affichées", contenu);
}

function grille(zone, maintenant) {
  const jour = local.guideJour;
  const chaines = index.chaines.filter((c) => local.guideChaines.includes(c.id));
  const debut = instantParis(jour, 6);
  const minutes = 24 * 60;
  const hauteur = minutes * MIN_PX;
  const largeurColonne = 128;

  zone.innerHTML = "";
  const choix = html(`<div class="filtres"><div class="filtre"><button><span class="nom">Chaînes</span><span class="resume">${e(chaines.map((c) => c.nom).join(", ") || "aucune")}</span>${icone("droite", 18)}</button></div></div>`);
  choix.querySelector("button").addEventListener("click", () => choixChaines(zone, maintenant));
  zone.append(choix);
  if (!chaines.length) { zone.append(html(`<div class="vide">Choisissez au moins une chaîne.</div>`)); return; }

  const boite = html(`<div class="grille-boite"><div class="grille" style="grid-template-columns:52px repeat(${chaines.length}, ${largeurColonne}px)"></div></div>`);
  const g = boite.firstElementChild;
  g.append(html(`<div class="coin"></div>`));
  for (const c of chaines) g.append(html(`<div class="entete">${e(c.nom)}</div>`));
  const heures = html(`<div class="heures" style="height:${hauteur}px"></div>`);
  for (let h = 0; h <= 24; h++) {
    const lib = String((6 + h) % 24).padStart(2, "0") + ":00";
    heures.append(html(`<div style="top:${h * 60 * MIN_PX}px">${h === 0 ? "" : lib}</div>`));
  }
  g.append(heures);
  for (const c of chaines) {
    const col = html(`<div class="colonne" style="height:${hauteur}px"></div>`);
    for (const p of journee(index, c.id, jour)) {
      const haut = Math.max(0, (p.d - debut) / 60000) * MIN_PX;
      const bas = Math.min(minutes, (p.f - debut) / 60000) * MIN_PX;
      const h = Math.max(18, bas - haut - 2);
      const encours = p.d <= maintenant && p.f > maintenant;
      const b = html(`<button class="bloc${encours ? " encours" : ""}${h < 34 ? " court" : ""}" style="top:${haut + 1}px;height:${h}px">
        <b>${e(p.titre)}</b>${h > 44 ? `<span>${e(heureParis(p.d))} · ${e(p.categorie || "")}</span>` : ""}</button>`);
      b.setAttribute("aria-label", `${c.nom}, ${heureParis(p.d)}, ${p.titre}`);
      b.addEventListener("click", () => ficheProgramme(p, c));
      col.append(b);
    }
    if (maintenant > debut && (maintenant - debut) / 60000 < minutes) {
      col.append(html(`<div class="maintenant" style="top:${((maintenant - debut) / 60000) * MIN_PX}px"></div>`));
    }
    g.append(col);
  }
  zone.append(boite);
  // Se placer sur l'heure actuelle, ou sur 20 h 30 un autre jour.
  const cible = jour === jourParis(maintenant) ? Math.max(0, (maintenant - debut) / 60000 - 30) : (14 * 60 + 30);
  requestAnimationFrame(() => { boite.scrollTop = cible * MIN_PX; });
}

function uneChaine(zone, maintenant) {
  const chaines = index.chaines;
  const c = chaines.find((x) => x.id === local.chaine) || chaines[0];
  zone.innerHTML = "";
  const choix = html(`<div class="pastilles" role="group" aria-label="Chaîne"></div>`);
  for (const x of chaines) {
    const b = html(`<button class="pastille" aria-pressed="${x.id === c.id}">${e(x.nom)}</button>`);
    b.addEventListener("click", () => { local.chaine = x.id; sauverLocal(); uneChaine(zone, maintenant); });
    choix.append(b);
  }
  zone.append(choix);
  requestAnimationFrame(() => choix.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }));
  zone.append(html(`<p class="note">Glissez vers la gauche ou la droite pour changer de chaîne.</p>`));

  const liste = html(`<div class="liste"></div>`);
  const programmes = journee(index, c.id, local.guideJour);
  if (!programmes.length) liste.innerHTML = `<div class="vide">Pas de programme connu ce jour-là.</div>`;
  let courant = null;
  for (const p of programmes) {
    const ligne = ligneProgramme({ chaine: c, programme: p }, maintenant);
    if (p.d <= maintenant && p.f > maintenant) {
      courant = ligne;
      ligne.querySelector(".badge-chaine").textContent = "En cours";
      ligne.querySelector(".badge-chaine").classList.add("etiquette", "accent");
    } else ligne.querySelector(".badge-chaine").remove();
    liste.append(ligne);
  }
  zone.append(liste);
  if (courant) requestAnimationFrame(() => courant.scrollIntoView({ block: "center" }));

  // Glisser pour passer à la chaîne voisine.
  let x0 = null, y0 = null;
  liste.addEventListener("touchstart", (ev) => { x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; }, { passive: true });
  liste.addEventListener("touchend", (ev) => {
    if (x0 === null) return;
    const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const i = chaines.indexOf(c) + (dx < 0 ? 1 : -1);
    if (i < 0 || i >= chaines.length) return;
    local.chaine = chaines[i].id; sauverLocal(); uneChaine(zone, maintenant);
  });
}

function rechercheTnt(zone, maintenant, jours) {
  const f = { texte: local.tnt?.texte || "", ...filtresTnt };
  const aujourdhui = jourParis(maintenant);
  const depuis = instantParis(jours[0] || aujourdhui, 0);
  zone.innerHTML = `
    <label class="champ">${icone("loupe")}<span class="sr">Titre, acteur ou émission</span>
      <input type="search" placeholder="Titre, acteur ou émission" value="${e(f.texte)}" enterkeyhint="search"></label>
    <div class="ligne-filtres">
      <label>Chaîne<select data-f="chaine"><option value="">Toutes</option>${index.chaines.map((c) => `<option value="${e(c.id)}">${e(c.nom)}</option>`).join("")}</select></label>
      <label>Jour<select data-f="jour"><option value="">Tous</option>${jours.map((j) => `<option value="${j}">${e(libelleJour(j, aujourdhui))}</option>`).join("")}</select></label>
      <label>Genre<select data-f="famille"><option value="">Tous</option>${FAMILLES_TNT.map((x) => `<option>${e(x)}</option>`).join("")}</select></label>
      <label class="case" style="flex-direction:row;align-self:end"><input type="checkbox" data-f="replay" ${f.replay ? "checked" : ""}> Avec replay seulement</label>
    </div>
    <div class="filtres-actifs" hidden><span></span><button class="bouton" type="button">Tout effacer</button></div>
    <p class="note">Le replay est déduit de la chaîne (TF1+, M6+, France.tv, Arte.tv), sans garantie.</p>
    <div class="liste"></div>`;
  for (const s of zone.querySelectorAll("select")) {
    s.value = f[s.dataset.f];
    if (s.selectedIndex < 0) s.value = "";
  }
  const liste = zone.querySelector(".liste");
  const actifs = zone.querySelector(".filtres-actifs");
  const champ = zone.querySelector("input[type=search]");

  const lancer = () => {
    f.texte = champ.value;
    for (const s of zone.querySelectorAll("select")) f[s.dataset.f] = s.value;
    f.replay = zone.querySelector("[data-f=replay]").checked;
    filtresTnt = { chaine: f.chaine, jour: f.jour, famille: f.famille, replay: f.replay };
    local.tnt = { texte: f.texte }; sauverLocal();

    const noms = [
      f.chaine && index.chaines.find((c) => c.id === f.chaine)?.nom,
      f.jour && libelleJour(f.jour, aujourdhui),
      f.famille,
      f.replay && "Avec replay",
    ].filter(Boolean);
    actifs.hidden = !noms.length && !f.texte.trim();
    actifs.querySelector("span").textContent = noms.length ? `Filtres actifs : ${noms.join(" · ")}` : "Aucun filtre actif";

    liste.innerHTML = "";
    if (!f.texte.trim() && !f.chaine && !f.jour && !f.famille && !f.replay) {
      liste.innerHTML = `<div class="vide">Tapez un titre, un nom ou choisissez un filtre.</div>`;
      return;
    }
    const resultats = rechercherTnt(index, f, maintenant, depuis);
    if (!resultats.length) {
      liste.innerHTML = `<div class="vide">Aucun programme trouvé${noms.length ? " avec ces filtres" : ""}.</div>`;
      return;
    }
    let titrePasse = false;
    for (const r of resultats.slice(0, 150)) {
      if (r.passe && !titrePasse) {
        titrePasse = true;
        liste.append(html(`<p class="note intertitre">Déjà diffusé</p>`));
      }
      const ligne = ligneProgramme(r, maintenant, { jour: true });
      const corps = ligne.querySelector(".corps");
      const personnes = personnesTrouvees(r.programme, f.texte);
      if (personnes.length) corps.append(html(`<div class="meta">Avec ${e(personnes.join(", "))}</div>`));
      const rep = replayDe(r.chaine.id);
      if (r.passe) {
        ligne.classList.add("passe");
        corps.append(html(`<div class="meta" style="color:${rep ? "var(--menthe)" : "var(--doux)"}">Déjà diffusé${rep ? ` · replay possible sur ${e(rep.nom)}` : ""}</div>`));
      } else {
        corps.append(html(`<div class="meta" style="color:${rep ? "var(--menthe)" : "var(--doux)"}">${rep ? `Replay possible sur ${e(rep.nom)}` : "Pas de replay indiqué"}</div>`));
      }
      liste.append(ligne);
    }
    if (resultats.length > 150) liste.append(html(`<p class="note">${resultats.length - 150} autres résultats : précisez la recherche.</p>`));
  };
  let minuterie;
  champ.addEventListener("input", () => { clearTimeout(minuterie); minuterie = setTimeout(lancer, 250); });
  zone.addEventListener("change", lancer);
  actifs.querySelector("button").addEventListener("click", () => {
    champ.value = "";
    for (const s of zone.querySelectorAll("select")) s.value = "";
    zone.querySelector("[data-f=replay]").checked = false;
    lancer();
    champ.focus();
  });
  lancer();
}
