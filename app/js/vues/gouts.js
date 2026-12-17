// Onglet « Réglages » : liens vers les filtres et les listes, alertes séries,
// sauvegarde, à propos. Tout reste sur ce téléphone : chacun a son profil.
import { appliquerSauvegarde, exporterProfil, LISTES, NOMS_LISTES, preferences, protegerStockage, stockageProtege } from "../etat.js";
import { dateFr, heureParis, jourParis, lireSauvegarde, nomSauvegarde, resumeProfil } from "../logique.js";
import { e, feuille, fermerFeuille, html, icone, toast } from "../ui.js";

export function gouts(page) {
  const m = preferences().masques;
  page.innerHTML = `
    <div><h1>Réglages</h1><p class="sous-titre">Votre profil, gardé sur ce téléphone</p></div>
    <h2>Recherche et listes</h2>
    <div class="groupe">
      <div class="reglage"><a class="corps" href="#/recherche/filtres"><span class="titre">Filtres de la Recherche</span><small>Plateformes, genres, note, durée, listes à montrer</small></a>${icone("droite", 18)}</div>
      <div class="reglage"><a class="corps" href="#/listes"><span class="titre">Mes listes</span><small>Séries suivies, À voir, À revoir, Déjà vus, Pas pour moi (${LISTES.reduce((n, l) => n + m[l].length, 0)} titres)</small></a>${icone("droite", 18)}</div>
    </div>
    <p class="note">Le guide TV n'a aucun filtre de genre : ces réglages ne concernent que la recherche sur les plateformes.</p>

    <h2>Alertes séries</h2>
    <div class="groupe" style="padding:12px 14px">
      <p class="note" style="font-size:14px;color:var(--texte);margin:0">Quand une saison est annoncée, commence, ou qu'une série est annulée ou terminée, l'onglet Mes listes affiche une pastille et la série est marquée « Nouveau ». Les états sont mis à jour chaque nuit.</p>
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

function retour(titre, sous) {
  return `<div><a href="#/gouts" class="note" style="text-decoration:none">‹ Réglages</a><h1 style="margin-top:6px">${e(titre)}</h1>${sous ? `<p class="sous-titre">${e(sous)}</p>` : ""}</div>`;
}

// ---------------------------------------------------------------- à propos

export function apropos(page) {
  page.innerHTML = `
    ${retour("Sources et mentions", "Usage strictement personnel")}
    <div class="groupe" style="padding:12px 14px;display:flex;flex-direction:column;gap:12px;font-size:14px">
      <div><b>TMDB</b> : résumés, affiches, fiches des films et séries, états des séries, sorties en salles. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. <a href="https://www.themoviedb.org" target="_blank" rel="noopener">themoviedb.org</a></div>
      <div><b>JustWatch</b> : disponibilité sur les plateformes en France (abonnement, location, achat), fournie via TMDB. TMDB exige de citer JustWatch comme source de ces données. <a href="https://www.justwatch.com/fr" target="_blank" rel="noopener">justwatch.com</a></div>
      <div><b>XML TV Fr</b> : programmes TNT (titres, horaires, catégories). <a href="https://xmltvfr.fr" target="_blank" rel="noopener">xmltvfr.fr</a>. Secours : iptv-org/epg.</div>
      <div><b>AlloCiné, Télérama</b> : titres et extraits publiés dans leurs flux RSS. Les articles se lisent sur leurs sites.</div>
      <div><b>Polices</b> : Bebas Neue et Inter, sous licence SIL Open Font License.</div>
      <div class="note">Code : dépôt GitHub Babas50/Zapette.</div>
    </div>`;
}
