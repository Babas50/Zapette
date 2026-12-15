// Onglet « Nos goûts » : exclusions (plateformes seulement), titres masqués,
// alertes séries (ntfy), synchronisation entre téléphones, à propos.
import { config, envoyer, local, modifier, preferences, sauverLocal, verifierJeton } from "../etat.js";
import { GENRES_EXCLUS_POSSIBLES, NOMS_GENRES, REGLAGES_DEFAUT } from "../logique.js";
import { e, feuille, html, icone, interrupteur, toast } from "../ui.js";

const r = () => ({ ...REGLAGES_DEFAUT, ...preferences().reglages });

function regler(cle, valeur) {
  modifier("preferences", (p) => { p.reglages[cle] = valeur; });
}

export function gouts(page) {
  const reg = r();
  const m = preferences().masques;
  page.innerHTML = `
    <div><h1>Nos goûts</h1><p class="sous-titre">Réglages communs à vous deux</p></div>
    <h2>Plateformes : toujours masqué</h2>
    <div class="groupe">
      ${ligne("exclure_animation", "Animation et dessins animés", "", reg.exclure_animation)}
      ${ligne("exclure_jeunesse", "Contenus jeunesse et familiaux", "", reg.exclure_jeunesse)}
      ${ligne("exclure_ados", "Séries et films pour ados", "Repérés par les mots-clés TMDB : imparfait", reg.exclure_ados)}
      ${ligne("exclure_asiatiques", "Séries et films asiatiques", "D'après la langue d'origine", reg.exclure_asiatiques)}
      <div class="reglage"><a class="corps" href="#/gouts/exclusions"><span class="titre">Exclusions avancées</span><small>Genres, note, durée, titres masqués (${m.pas_pour_nous.length + m.deja_vus.length})</small></a>${icone("droite", 18)}</div>
    </div>
    <p class="note">Ces réglages ne concernent que la recherche sur les plateformes. Le guide TV n'a aucune exclusion.</p>

    <h2>Alertes séries</h2>
    <div class="groupe">
      <div class="reglage"><a class="corps" href="#/gouts/alertes"><span class="titre">Notifications sur le téléphone</span><small>Saison annoncée, série annulée ou terminée</small></a>${icone("droite", 18)}</div>
    </div>

    <h2>Partage entre vos téléphones</h2>
    <div class="groupe">
      <div class="reglage"><a class="corps" href="#/gouts/synchro"><span class="titre">Synchronisation</span><small>${local.jeton ? "Active : séries suivies et réglages partagés" : "Inactive : réglages gardés sur ce téléphone"}</small></a>${icone("droite", 18)}</div>
    </div>

    <h2>À propos</h2>
    <div class="groupe">
      <div class="reglage"><a class="corps" href="#/gouts/apropos"><span class="titre">Sources et mentions</span><small>TMDB, XML TV Fr, AlloCiné, Télérama, JustWatch</small></a>${icone("droite", 18)}</div>
    </div>`;
  for (const input of page.querySelectorAll(".interrupteur input")) {
    input.addEventListener("change", () => regler(input.id, input.checked));
  }
}

function ligne(id, titre, detail, coche) {
  return `<div class="reglage"><div class="corps"><span class="titre">${e(titre)}</span>${detail ? `<small>${e(detail)}</small>` : ""}</div>${interrupteur(id, coche, titre)}</div>`;
}

function retour(titre, sous) {
  return `<div><a href="#/gouts" class="note" style="text-decoration:none">‹ Nos goûts</a><h1 style="margin-top:6px">${e(titre)}</h1>${sous ? `<p class="sous-titre">${e(sous)}</p>` : ""}</div>`;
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
    <h2>Titres masqués</h2>
    <div class="groupe">
      <div class="reglage"><button class="corps" data-liste="pas_pour_nous" style="all:unset;flex:1;cursor:pointer"><span class="titre">Pas pour nous</span><small style="display:block;color:var(--doux);font-size:12px">${m.pas_pour_nous.length} titre${m.pas_pour_nous.length > 1 ? "s" : ""} : jamais proposés</small></button>${icone("droite", 18)}</div>
      <div class="reglage"><button class="corps" data-liste="deja_vus" style="all:unset;flex:1;cursor:pointer"><span class="titre">Déjà vus, à revoir</span><small style="display:block;color:var(--doux);font-size:12px">${m.deja_vus.length} titre${m.deja_vus.length > 1 ? "s" : ""} : masqués, retrouvables avec le filtre Revoir</small></button>${icone("droite", 18)}</div>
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
  const titres = { pas_pour_nous: "Pas pour nous", deja_vus: "Déjà vus" };
  const contenu = html(`<div class="liste"></div>`);
  const dessiner = () => {
    const l = preferences().masques[nom];
    contenu.innerHTML = l.length ? "" : `<div class="vide">Aucun titre.</div>`;
    for (const x of l) {
      const [type, id] = x.cle.split(":");
      const ligneEl = html(`<div class="carte"><a class="corps" href="https://www.themoviedb.org/${type}/${id}" target="_blank" rel="noopener" style="text-decoration:none"><div class="titre">${e(x.titre)}</div><div class="meta">${type === "movie" ? "Film" : "Série"}</div></a><button class="bouton">Remettre</button></div>`);
      ligneEl.querySelector("button").addEventListener("click", () => {
        modifier("preferences", (p) => { p.masques[nom] = p.masques[nom].filter((y) => y.cle !== x.cle); });
        toast(`« ${x.titre} » remis dans les résultats.`);
        dessiner();
        apres();
      });
      contenu.append(ligneEl);
    }
  };
  dessiner();
  feuille(titres[nom], contenu);
}

// ------------------------------------------------------------------ alertes

export function alertes(page) {
  local.sujetNtfy ||= `zapette-${crypto.getRandomValues(new Uint32Array(2)).join("").slice(0, 14)}`;
  sauverLocal();
  page.innerHTML = `
    ${retour("Alertes séries", "Notifications via l'appli gratuite ntfy")}
    <p class="note" style="font-size:14px;color:var(--texte)">Chaque nuit, et quelques minutes après l'ajout d'une série, la tâche automatique compare l'état de vos séries avec la veille. Elle envoie une notification quand une saison est annoncée (ou sa date change), quand une saison commence, ou quand une série est annulée ou terminée.</p>
    <div class="groupe" style="padding:12px 14px;display:flex;flex-direction:column;gap:10px">
      <div class="titre">1. Le nom de votre canal</div>
      <input type="text" class="saisie" value="${e(local.sujetNtfy)}" aria-label="Nom du canal ntfy">
      <p class="note">Ce nom sert de mot de passe : quiconque le connaît peut lire vos alertes. Gardez-le long et peu devinable.</p>
      <div class="titre">2. Sur chaque téléphone</div>
      <p class="note">Installez « ntfy » depuis le Play Store, touchez +, puis saisissez ce nom de canal (serveur ntfy.sh).</p>
      <div class="titre">3. Dans GitHub (une seule fois)</div>
      <p class="note">Dépôt Zapette, Settings, Secrets and variables, Actions, New repository secret. Nom : NTFY_TOPIC. Valeur : le nom du canal.</p>
      <div class="actions">
        <button class="bouton" data-copier>Copier le nom</button>
        <button class="bouton plein" data-tester>Envoyer un test</button>
      </div>
    </div>`;
  const champ = page.querySelector("input");
  champ.addEventListener("change", () => { local.sujetNtfy = champ.value.trim(); sauverLocal(); });
  page.querySelector("[data-copier]").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(champ.value.trim()); toast("Nom copié."); } catch { champ.select(); toast("Sélectionnez et copiez le nom."); }
  });
  page.querySelector("[data-tester]").addEventListener("click", async () => {
    try {
      const rep = await fetch("https://ntfy.sh/", {
        method: "POST",
        body: JSON.stringify({ topic: champ.value.trim(), title: "Zapette", message: "Test : les alertes séries arriveront ici.", tags: ["tv"] }),
      });
      toast(rep.ok ? "Test envoyé. Vérifiez la notification." : `ntfy répond ${rep.status}.`);
    } catch { toast("Envoi impossible : vérifiez la connexion."); }
  });
}

// ---------------------------------------------------------- synchronisation

export function synchro(page) {
  page.innerHTML = `
    ${retour("Synchronisation", "Séries suivies et réglages communs")}
    <p class="note" style="font-size:14px;color:var(--texte)">Sans synchronisation, chaque téléphone garde ses propres réglages, et une série ajoutée ici n'est ni calculée par la tâche automatique, ni signalée par les alertes. Avec un jeton GitHub, l'appli enregistre vos choix dans le dépôt Zapette : ils sont partagés entre vos deux téléphones, et l'état d'une nouvelle série est calculé en quelques minutes.</p>
    <div class="groupe" style="padding:12px 14px;display:flex;flex-direction:column;gap:10px">
      <div class="titre">Créer le jeton (une fois, sur ordinateur)</div>
      <p class="note">github.com, Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token. Repository access : Only select repositories, Zapette. Permissions : Contents, Read and write. Rien d'autre. Choisissez une expiration (1 an par exemple).</p>
      <label class="titre" for="jeton">Coller le jeton</label>
      <input id="jeton" type="password" class="saisie" autocomplete="off" placeholder="github_pat_…" value="${e(local.jeton || "")}">
      <div class="actions">
        <button class="bouton plein" data-enregistrer>Enregistrer</button>
        ${local.jeton ? '<button class="bouton" data-envoyer>Envoyer mes réglages</button><button class="bouton" data-oublier>Oublier le jeton</button>' : ""}
      </div>
      <p class="note statut"></p>
    </div>
    <p class="note">Le jeton reste sur ce téléphone et ne donne accès qu'au dépôt Zapette. Attention : ce dépôt est public, donc vos séries suivies et vos titres masqués y sont lisibles par tous.</p>
    <p class="note">${config().series_suivies.length} séries suivies, ${preferences().masques.pas_pour_nous.length + preferences().masques.deja_vus.length} titres masqués sur ce téléphone.</p>`;
  const statut = page.querySelector(".statut");
  page.querySelector("[data-enregistrer]").addEventListener("click", async () => {
    const jeton = page.querySelector("#jeton").value.trim();
    if (!jeton) { statut.textContent = "Collez d'abord un jeton."; return; }
    statut.textContent = "Vérification…";
    const v = await verifierJeton(jeton).catch(() => ({ ok: false, message: "GitHub injoignable." }));
    statut.textContent = v.message;
    if (v.ok) { local.jeton = jeton; sauverLocal(); synchro(page); toast("Synchronisation activée."); }
  });
  page.querySelector("[data-envoyer]")?.addEventListener("click", async () => {
    statut.textContent = "Envoi…";
    try { await envoyer("zapette"); await envoyer("preferences"); statut.textContent = "Réglages enregistrés dans le dépôt."; }
    catch (err) { statut.textContent = `Échec : ${err.message}.`; }
  });
  page.querySelector("[data-oublier]")?.addEventListener("click", () => { delete local.jeton; sauverLocal(); synchro(page); });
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
