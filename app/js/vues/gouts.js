// Onglet « Réglages » : exclusions (plateformes seulement), titres masqués,
// à propos. Tout reste sur ce téléphone : chacun a son profil.
import { appliquerSauvegarde, exporterProfil, LISTES, LISTES_A_REGARDER, modifier, NOMS_LISTES, preferences, protegerStockage, stockageProtege } from "../etat.js";
import { dateFr, GENRES_EXCLUS_POSSIBLES, heureParis, jourParis, lireSauvegarde, nomSauvegarde, NOMS_GENRES, REGLAGES_DEFAUT, resumeProfil } from "../logique.js";
import { e, feuille, fermerFeuille, html, icone, interrupteur, toast } from "../ui.js";

const r = () => ({ ...REGLAGES_DEFAUT, ...preferences().reglages });

function regler(cle, valeur) {
  modifier((p) => { p.reglages[cle] = valeur; });
}

export function gouts(page) {
  const reg = r();
  const m = preferences().masques;
  page.innerHTML = `
    <div><h1>Réglages</h1><p class="sous-titre">Votre profil, gardé sur ce téléphone</p></div>
    <h2>Plateformes : toujours masqué</h2>
    <div class="groupe">
      ${ligne("exclure_animation", "Animation et dessins animés", "", reg.exclure_animation)}
      ${ligne("exclure_jeunesse", "Contenus jeunesse et familiaux", "", reg.exclure_jeunesse)}
      ${ligne("exclure_ados", "Séries et films pour ados", "Repérés par les mots-clés TMDB : imparfait", reg.exclure_ados)}
      ${ligne("exclure_asiatiques", "Séries et films asiatiques", "D'après la langue d'origine", reg.exclure_asiatiques)}
      <div class="reglage"><a class="corps" href="#/gouts/exclusions"><span class="titre">Exclusions avancées</span><small>Genres, note, durée, vos listes (${LISTES.reduce((n, l) => n + m[l].length, 0)})</small></a>${icone("droite", 18)}</div>
    </div>
    <p class="note">Ces réglages ne concernent que la recherche sur les plateformes. Le guide TV n'a aucune exclusion.</p>

    <h2>Alertes séries</h2>
    <div class="groupe" style="padding:12px 14px">
      <p class="note" style="font-size:14px;color:var(--texte);margin:0">Quand une saison est annoncée, commence, ou qu'une série est annulée ou terminée, l'onglet Séries affiche une pastille et la série est marquée « Nouveau ». Les états sont mis à jour chaque nuit.</p>
      <p class="note" style="margin-top:8px">Pas de notification sur le téléphone : vous le voyez en ouvrant l'appli.</p>
    </div>

    <h2>Sauvegarde de vos choix</h2>
    <div class="groupe" style="padding:12px 14px;display:flex;flex-direction:column;gap:10px">
      <p class="note" style="font-size:14px;color:var(--texte);margin:0">Pas pour moi, Déjà vus, À voir, À revoir, séries suivies et réglages restent sur ce téléphone. Chacun a son profil sur son téléphone.</p>
      <p class="note protection">Protection contre l'effacement automatique : vérification…</p>
      <p class="note">Effacer les données du navigateur ou désinstaller l'appli efface quand même vos choix. Exportez de temps en temps : le menu Partager permet de ranger le fichier dans ikDrive (ou ailleurs).</p>
      <div class="actions">
        <button class="bouton plein" data-exporter>Exporter</button>
        <button class="bouton" data-telecharger>Télécharger</button>
        <label class="bouton" style="cursor:pointer">Importer<input type="file" data-importer class="sr"></label>
      </div>
      <p class="note">Exporter ouvre le menu Partager d'Android. Télécharger dépose le fichier dans vos Téléchargements, si le partage ne marche pas. Importer remplace les choix de ce téléphone, après confirmation.</p>
    </div>

    <h2>À propos</h2>
    <div class="groupe">
      <div class="reglage"><a class="corps" href="#/gouts/apropos"><span class="titre">Sources et mentions</span><small>TMDB, XML TV Fr, AlloCiné, Télérama, JustWatch</small></a>${icone("droite", 18)}</div>
    </div>`;
  for (const input of page.querySelectorAll(".interrupteur input")) {
    input.addEventListener("change", () => regler(input.id, input.checked));
  }
  sauvegarde(page);
}

async function sauvegarde(page) {
  const info = page.querySelector(".protection");
  const etat = (await stockageProtege()) || (await protegerStockage());
  info.textContent = etat === null
    ? "Protection contre l'effacement automatique : non disponible sur ce navigateur."
    : etat ? "Protection contre l'effacement automatique : active."
      : "Protection contre l'effacement automatique : refusée par le navigateur pour l'instant. Installer l'appli sur l'écran d'accueil aide à l'obtenir.";

  page.querySelector("[data-exporter]").addEventListener("click", partager);
  page.querySelector("[data-telecharger]").addEventListener("click", () => telecharger());
  page.querySelector("[data-importer]").addEventListener("change", async (ev) => {
    const fichier = ev.target.files?.[0];
    ev.target.value = "";
    if (!fichier) return;
    let sauvegarde;
    try {
      if (fichier.size > 5_000_000) throw new Error("fichier trop gros pour être une sauvegarde Zapette");
      sauvegarde = lireSauvegarde(await fichier.text());
    } catch (err) {
      toast(`Import impossible : ${err.message}.`);
      return;
    }
    confirmerImport(sauvegarde, () => {
      appliquerSauvegarde(sauvegarde);
      const n = resumeProfil(sauvegarde.profil);
      const titres = LISTES.reduce((t, l) => t + n[l], 0);
      toast(`Choix importés : ${n.series} série${n.series > 1 ? "s" : ""} suivie${n.series > 1 ? "s" : ""}, ${titres} titre${titres > 1 ? "s" : ""} dans vos listes.`);
      gouts(page);
    });
  });
}

/** Menu Partager d'Android avec le fichier ; téléchargement si le partage de fichier n'existe pas. */
async function partager() {
  // Chrome sur Android refuse de partager un .json : le fichier part en .txt, son contenu reste du JSON.
  const fichier = new File([exporterProfil()], nomSauvegarde(new Date(), "txt"), { type: "text/plain" });
  if (!navigator.canShare?.({ files: [fichier] })) {
    telecharger("Partage de fichier non disponible ici : fichier déposé dans vos Téléchargements.");
    return;
  }
  try {
    await navigator.share({ files: [fichier], title: "Sauvegarde Zapette" });
  } catch (err) {
    if (err.name === "AbortError") return; // partage annulé par l'utilisateur
    telecharger("Partage impossible : fichier déposé dans vos Téléchargements.");
  }
}

function telecharger(message = "Fichier déposé dans vos Téléchargements.") {
  const blob = new Blob([exporterProfil()], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nomSauvegarde(new Date());
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(message);
}

function confirmerImport(sauvegarde, valider) {
  const avant = resumeProfil(preferences());
  const apres = resumeProfil(sauvegarde.profil);
  const quand = sauvegarde.exporte_le ? new Date(sauvegarde.exporte_le) : null;
  const ligneComparee = (nom, a, b) => `<tr><td>${e(nom)}</td><td>${a}</td><td><b>${b}</b></td></tr>`;
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <p class="resume">${quand ? `Sauvegarde du ${e(dateFr(jourParis(quand)))} à ${e(heureParis(quand))}.` : "Sauvegarde sans date."} Elle va <b>remplacer</b> les choix de ce téléphone, sans fusion.</p>
    <table class="comparaison">
      <thead><tr><th></th><th>Ce téléphone</th><th>Fichier</th></tr></thead>
      <tbody>
        ${ligneComparee("Séries suivies", avant.series, apres.series)}
        ${LISTES.map((l) => ligneComparee(NOMS_LISTES[l], avant[l], apres[l])).join("")}
      </tbody>
    </table>
    <div class="actions"><button class="bouton plein" data-oui>Remplacer</button><button class="bouton" data-non>Annuler</button></div>
  </div>`);
  contenu.querySelector("[data-oui]").addEventListener("click", () => { fermerFeuille(); valider(); });
  contenu.querySelector("[data-non]").addEventListener("click", () => fermerFeuille());
  feuille("Importer ces choix ?", contenu);
}

function ligne(id, titre, detail, coche) {
  return `<div class="reglage"><div class="corps"><span class="titre">${e(titre)}</span>${detail ? `<small>${e(detail)}</small>` : ""}</div>${interrupteur(id, coche, titre)}</div>`;
}

function retour(titre, sous) {
  return `<div><a href="#/gouts" class="note" style="text-decoration:none">‹ Réglages</a><h1 style="margin-top:6px">${e(titre)}</h1>${sous ? `<p class="sous-titre">${e(sous)}</p>` : ""}</div>`;
}

// --------------------------------------------------------------- exclusions

export function exclusions(page) {
  const reg = r();
  const m = preferences().masques;
  page.innerHTML = `
    ${retour("Exclusions avancées", "Recherche plateformes uniquement")}
    <h2>Genres exclus</h2>
    <div class="etiquettes genres"></div>
    <h2>Note TMDB minimum</h2>
    <select data-r="note_min"><option value="0">Pas de minimum</option><option value="5">5 / 10</option><option value="6">6 / 10</option><option value="6.5">6,5 / 10</option><option value="7">7 / 10</option></select>
    <h2>Durée maximum des films</h2>
    <select data-r="duree_max"><option value="0">Pas de maximum</option><option value="105">1 h 45</option><option value="120">2 h</option><option value="150">2 h 30</option><option value="180">3 h</option></select>
    <h2>Vos listes</h2>
    <div class="groupe">
      ${[["pas_pour_nous", "jamais proposés"], ["deja_vus", "masqués des résultats"], ["a_voir", "masqués, pastille « À voir » dans Recherche"], ["a_revoir", "masqués, pastille « À revoir » dans Recherche"]].map(([l, aide]) =>
        `<div class="reglage"><button class="corps" data-liste="${l}" style="all:unset;flex:1;cursor:pointer"><span class="titre">${NOMS_LISTES[l]}</span><small style="display:block;color:var(--doux);font-size:12px">${m[l].length} titre${m[l].length > 1 ? "s" : ""} : ${aide}</small></button>${icone("droite", 18)}</div>`).join("")}
    </div>
    <p class="note">Le catalogue ne contient que des titres en abonnement : la location et l'achat sont toujours écartés.</p>`;

  const zone = page.querySelector(".genres");
  const dessinerGenres = () => {
    const exclus = r().genres_exclus || [];
    zone.innerHTML = "";
    for (const g of exclus) {
      const b = html(`<button class="pastille" aria-pressed="true">${e(NOMS_GENRES[g] || g)} ${icone("croix", 14)}</button>`);
      b.setAttribute("aria-label", `Retirer ${NOMS_GENRES[g]}`);
      b.addEventListener("click", () => { regler("genres_exclus", exclus.filter((x) => x !== g)); dessinerGenres(); });
      zone.append(b);
    }
    const ajout = html(`<button class="pastille">${icone("plus", 14)} Ajouter</button>`);
    ajout.addEventListener("click", () => {
      const options = Object.entries(NOMS_GENRES).map(([id, nom]) => [Number(id), nom]).filter(([id]) => !exclus.includes(id))
        .sort((a, b) => (GENRES_EXCLUS_POSSIBLES.includes(b[0]) - GENRES_EXCLUS_POSSIBLES.includes(a[0])) || a[1].localeCompare(b[1], "fr"));
      const contenu = html(`<div class="cases" style="padding:0"></div>`);
      for (const [id, nom] of options) {
        const b = html(`<button class="carte"><span class="corps">${e(nom)}</span>${icone("plus", 18)}</button>`);
        b.addEventListener("click", () => { regler("genres_exclus", [...(r().genres_exclus || []), id]); history.back(); dessinerGenres(); });
        contenu.append(b);
      }
      feuille("Exclure un genre", contenu);
    });
    zone.append(ajout);
  };
  dessinerGenres();

  for (const s of page.querySelectorAll("select[data-r]")) {
    s.value = String(reg[s.dataset.r] || 0);
    s.addEventListener("change", () => regler(s.dataset.r, Number(s.value)));
  }
  for (const b of page.querySelectorAll("[data-liste]")) b.addEventListener("click", () => listeMasques(b.dataset.liste, () => exclusions(page)));
}

function listeMasques(nom, apres) {
  const contenu = html(`<div class="liste"></div>`);
  const dessiner = () => {
    const l = preferences().masques[nom];
    contenu.innerHTML = l.length ? "" : `<div class="vide">Aucun titre.</div>`;
    for (const x of l) {
      const [type, id] = x.cle.split(":");
      const ligneEl = html(`<div class="carte"><a class="corps" href="https://www.themoviedb.org/${type}/${id}" target="_blank" rel="noopener" style="text-decoration:none"><div class="titre">${e(x.titre)}</div><div class="meta">${type === "movie" ? "Film" : "Série"}</div></a><button class="bouton">${LISTES_A_REGARDER.includes(nom) ? "Retirer" : "Remettre"}</button></div>`);
      ligneEl.querySelector("button").addEventListener("click", () => {
        modifier((p) => { p.masques[nom] = p.masques[nom].filter((y) => y.cle !== x.cle); });
        toast(`« ${x.titre} » remis dans les résultats.`);
        dessiner();
        apres();
      });
      contenu.append(ligneEl);
    }
  };
  dessiner();
  feuille(NOMS_LISTES[nom], contenu);
}

// ---------------------------------------------------------------- à propos

export function apropos(page) {
  page.innerHTML = `
    ${retour("Sources et mentions", "Usage strictement personnel")}
    <div class="groupe" style="padding:12px 14px;display:flex;flex-direction:column;gap:12px;font-size:14px">
      <div><b>TMDB</b> : résumés, affiches, fiches des films et séries, états des séries, sorties en salles. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. <a href="https://www.themoviedb.org" target="_blank" rel="noopener">themoviedb.org</a></div>
      <div><b>JustWatch</b> : disponibilité sur les plateformes en France, fournie via TMDB.</div>
      <div><b>XML TV Fr</b> : programmes TNT (titres, horaires, catégories). <a href="https://xmltvfr.fr" target="_blank" rel="noopener">xmltvfr.fr</a>. Secours : iptv-org/epg.</div>
      <div><b>AlloCiné, Télérama</b> : titres et extraits publiés dans leurs flux RSS. Les articles se lisent sur leurs sites.</div>
      <div><b>Polices</b> : Bebas Neue et Inter, sous licence SIL Open Font License.</div>
      <div class="note">Code : dépôt GitHub Babas50/Zapette.</div>
    </div>`;
}
