// Onglet « Recherche » : plateformes de streaming. Les filtres sont sur une page
// à part (#/recherche/filtres) ; l'écran de résultats n'en montre qu'un résumé.
// Les titres des quatre listes sont cachés, sauf ceux des listes cochées dans les filtres.
import { LISTES_ORDRE, NOMS_LISTES, basculerMasque, basculerSuivi, donnees, listeDe, local, masques, modifier, preferences, sauverLocal, suivie } from "../etat.js";
import {
  ACCES, ANNEES_MOINS, arriveeSur, bornesAnnees, cleItem, dateFr, DUREES, duree, filtrerCatalogue, GENRES, GENRES_DEFAUT, heureParis, jourParis, libelleAnnees, libelleEtat, lireAnnees, NOMS_GENRES, NOTES, noteFr,
  PAYS_COURTS, raisonExclusion, REGLAGES_DEFAUT, titresEnListe, TYPES,
} from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied, toast } from "../ui.js";
import { modifierClassement } from "./classement.js";

const PAR_PAGE = 30;
// Listes du filtre « Mes listes » : les quatre listes, puis les séries suivies.
const LISTES_FILTRE = [...LISTES_ORDRE, "suivies"];
// Listes montrées par défaut : déjà repérées, donc toujours candidates pour ce soir.
const LISTES_DEFAUT = ["a_voir", "a_revoir"];
const NOMS_FILTRE = { ...NOMS_LISTES, suivies: "Séries suivies" };

/** Listes de titres et séries suivies (clés tv:id), pour filtrer la Recherche. */
function masquesRecherche() {
  return { ...masques(), suivies: new Set(preferences().series_suivies.map((s) => `tv:${s.id}`)) };
}
let depuisRecherche = false; // la page Filtres a été ouverte depuis la Recherche (retour arrière possible)

function criteres(catalogue) {
  const c = local.recherche || {};
  const ids = catalogue.plateformes.map((p) => p.id);
  return {
    texte: c.texte || "",
    plateformes: new Set(ids.filter((p) => !(c.plateformes_off || []).includes(p))),
    tous: ids,
    genres: new Set(c.genres || GENRES_DEFAUT),
    // Ancien choix unique Tout / Films / Séries repris s'il existe.
    types: new Set(c.types || (c.type && c.type !== "tous" ? [c.type] : TYPES.map((t) => t.cle))),
    acces: new Set(c.acces || ["abo"]),
    nouveautes: [7, 30].includes(c.nouveautes) ? c.nouveautes : 0,
    tri: c.tri || "populaire",
    annees: lireAnnees(c.annees),
    // Choix enregistré avant que À voir et À revoir soient montrées par défaut : on les ajoute.
    listes: new Set([...(c.listes || []), ...(c.listes_v2 ? [] : LISTES_DEFAUT)].filter((l) => LISTES_FILTRE.includes(l))),
  };
}

function sauverCriteres(c) {
  local.recherche = {
    ...local.recherche, texte: c.texte, tri: c.tri, nouveautes: c.nouveautes, annees: c.annees, type: undefined, revoir: undefined, origines: undefined,
    plateformes_off: c.tous.filter((p) => !c.plateformes.has(p)),
    genres: [...c.genres], types: [...c.types], acces: [...c.acces], listes: [...c.listes], genres_v2: true, listes_v2: true,
  };
  sauverLocal();
}

const reglages = () => ({ ...REGLAGES_DEFAUT, ...preferences().reglages });
const memes = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/** Filtres qui s'écartent du réglage par défaut (pour le compteur du bouton Filtres). */
function filtresModifies(c) {
  const r = reglages();
  return [
    c.plateformes.size !== c.tous.length,
    !memes(c.acces, new Set(["abo"])),
    !memes(c.genres, new Set(GENRES_DEFAUT)),
    c.annees !== null,
    r.note_min !== REGLAGES_DEFAUT.note_min,
    r.duree_max !== REGLAGES_DEFAUT.duree_max,
    !memes(c.listes, new Set(LISTES_DEFAUT)),
  ].filter(Boolean).length;
}

/** Remet les filtres de la page Filtres à leur valeur par défaut. */
function reinitialiser(c) {
  c.tous.forEach((p) => c.plateformes.add(p));
  c.acces = new Set(["abo"]);
  c.genres = new Set(GENRES_DEFAUT);
  c.annees = null;
  c.listes = new Set(LISTES_DEFAUT);
  sauverCriteres(c);
  modifier((p) => { p.reglages.note_min = REGLAGES_DEFAUT.note_min; p.reglages.duree_max = REGLAGES_DEFAUT.duree_max; });
}

/** Étiquettes du résumé des filtres, sous les boutons. */
function resumeFiltres(c, catalogue) {
  const r = reglages();
  const nomCourt = (id) => nomPlateforme(catalogue, id).replace("Amazon Prime Video", "Prime").replace(" Plus", "+");
  const t = [];
  if (!c.plateformes.size) t.push("Aucune plateforme");
  else if (c.plateformes.size === c.tous.length) t.push("Toutes vos plateformes");
  else t.push([...c.plateformes].map(nomCourt).join(", "));
  if (c.acces.has("location")) t.push("Location");
  if (c.acces.has("achat")) t.push("Achat");
  if (!c.acces.has("abo")) t.push("Sans abonnement");
  if (c.annees) t.push(libelleAnnees(c.annees));
  if (r.note_min) t.push(`Note ${String(r.note_min).replace(".", ",")}+`);
  if (r.duree_max) t.push(`${duree(r.duree_max)} max`);
  if (!memes(c.genres, new Set(GENRES_DEFAUT))) t.push("Genres modifiés");
  else t.push("Sans animation");
  if (!c.listes.size) t.push("Sans vos listes");
  else if (!memes(c.listes, new Set(LISTES_DEFAUT))) t.push(`Avec ${LISTES_FILTRE.filter((l) => c.listes.has(l)).map((l) => NOMS_FILTRE[l]).join(", ")}`);
  return t;
}

function nomPlateforme(catalogue, id) {
  return [...catalogue.plateformes, ...(catalogue.boutiques || [])].find((p) => p.id === id)?.nom || "";
}

/**
 * Étiquettes de disponibilité : abonnement (menthe), puis location et achat si demandés.
 * Inutile de louer ce qui est inclus dans un abonnement coché : location et achat sont alors tus.
 */
function etiquettesAcces(item, catalogue, acces = new Set(["abo", "location", "achat"]), abonnements = null) {
  const abo = (item.plateformes || []).map((p) => `<span class="etiquette menthe">${e(nomPlateforme(catalogue, p))}</span>`);
  const inclus = abonnements && (item.plateformes || []).some((p) => abonnements.has(p));
  const boutiques = (mode, nom) => (!inclus && acces.has(mode) && (item[mode] || []).length
    ? [`<span class="etiquette">${nom} : ${e(item[mode].map((p) => nomPlateforme(catalogue, p)).join(", "))}</span>`] : []);
  return [...abo, ...boutiques("location", "Location"), ...boutiques("achat", "Achat")].join("");
}

/** « Arrivé sur Netflix le 12 déc. », pour les titres arrivés depuis moins de 30 jours. */
function ligneArrivee(item, catalogue) {
  const [p, date] = Object.entries(item.arrivees || {}).sort((a, b) => b[1].localeCompare(a[1]))[0] || [];
  return date ? `Arrivé sur ${nomPlateforme(catalogue, Number(p))} le ${dateFr(date, new Date().getFullYear())}` : "";
}

export function ligneInfos(item) {
  const genre = (item.genres || []).map((g) => NOMS_GENRES[g]).find(Boolean);
  const pays = (item.pays || []).slice(0, 2).map((p) => PAYS_COURTS[p] || p).join("/");
  return [item.type === "movie" ? "Film" : "Série", genre, pays, item.annee].filter(Boolean).join(" · ");
}

// Boutons des listes : « Pas pour moi », « Déjà vu », « À voir », « À revoir ».
// Le bouton de la liste du titre est en couleur.
function boutonsListes(item, icones = true) {
  const l = listeDe(item);
  const b = (cle, nom, ic) => `<button class="bouton" data-a="${cle}" aria-pressed="${l === cle}"${l === cle ? ' style="border-color:var(--accent);color:var(--accent)"' : ""}>${icones ? `${icone(ic, 16)} ` : ""}${nom}</button>`;
  return b("pas_pour_nous", "Pas pour moi", "non") + b("deja_vus", "Déjà vu", "oeil") + b("a_voir", "À voir", "plus") + b("a_revoir", "À revoir", "plus");
}

// Bouton « À suivre » des cartes de séries non classées.
const BOUTON_SUIVRE = '<button class="bouton" data-a="suivre">À suivre</button>';

function messageListe(liste, ajoute, item) {
  if (!ajoute) return `« ${item.titre} » remis dans les résultats.`;
  return { pas_pour_nous: `« ${item.titre} » ne sera plus proposé.`, deja_vus: `« ${item.titre} » classé dans Déjà vus.`, a_voir: `« ${item.titre} » ajouté à la liste À voir.`, a_revoir: `« ${item.titre} » ajouté à la liste À revoir.` }[liste];
}

export function ficheTitre(item, catalogue, apres = () => {}) {
  const maintenant = new Date();
  const etat = item.type === "tv" && item.etat ? libelleEtat(item.etat, maintenant) : null;
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;gap:14px">
      ${image(item.affiche, `Affiche de ${item.titre}`, "affiche grande")}
      <div class="corps">
        <div class="meta" style="margin:0">${e(ligneInfos(item))}</div>
        ${item.titre_original && item.titre_original !== item.titre ? `<div class="meta">Titre original : ${e(item.titre_original)}</div>` : ""}
        <div class="meta">${item.note ? `Note TMDB ${e(item.note.toFixed(1))}/10` : ""}${item.duree ? ` · ${item.type === "movie" ? "" : "épisodes de "}${e(item.duree)} min` : ""}${item.nb_saisons ? ` · ${e(item.nb_saisons)} saison${item.nb_saisons > 1 ? "s" : ""}` : ""}</div>
        ${etat ? `<div class="etiquettes"><span class="etiquette ${etat.classe}">${e(etat.ligne)}</span></div>` : ""}
        ${ligneArrivee(item, catalogue) ? `<div class="meta">${e(ligneArrivee(item, catalogue))}</div>` : ""}
        <div class="etiquettes">${etiquettesAcces(item, catalogue)}</div>
      </div>
    </div>
    ${item.resume ? `<p class="resume">${e(item.resume)}</p>` : ""}
    <div class="actions">
      <a class="bouton" href="https://www.themoviedb.org/${item.type}/${item.id}" target="_blank" rel="noopener">${icone("externe", 16)} Fiche TMDB</a>
      ${item.type === "tv" ? `<button class="bouton" data-a="suivre">${icone("cloche", 16)} ${suivie(item.id) ? "Ne plus suivre" : "Suivre la série"}</button>` : ""}
    </div>
    <div class="actions">${boutonsListes(item)}</div>
    <p class="note">Disponibilité en France selon JustWatch, via TMDB. Elle peut être en retard de quelques jours. Les prix de location et d'achat ne sont pas connus : voir la boutique.</p>
  </div>`);
  contenu.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    if (b.dataset.a === "suivre") {
      const ajoute = basculerSuivi(item);
      b.innerHTML = `${icone("cloche", 16)} ${ajoute ? "Ne plus suivre" : "Suivre la série"}`;
      toast(ajoute ? `${item.titre} ajoutée à vos séries.` : `${item.titre} n'est plus suivie.`);
    } else {
      toast(messageListe(b.dataset.a, basculerMasque(b.dataset.a, item), item));
      b.closest(".actions").innerHTML = boutonsListes(item);
    }
    apres();
  });
  feuille(item.titre, contenu);
}

export async function recherche(page) {
  chargement(page);
  let catalogue;
  try { catalogue = await donnees("catalogue"); } catch (err) { erreurDonnees(page, "le catalogue des plateformes", err); return; }
  const c = criteres(catalogue);
  let limite = PAR_PAGE;
  const n = filtresModifies(c);
  const typeActif = c.types.size === 2 ? "tous" : [...c.types][0] || "tous";

  page.innerHTML = `
    <div><h1>Recherche</h1><p class="sous-titre">Plateformes de streaming</p></div>
    <label class="champ">${icone("loupe")}<span class="sr">Rechercher un titre</span>
      <input type="search" placeholder="Un titre de film ou de série" value="${e(c.texte)}" enterkeyhint="search"></label>
    <div class="bascule" role="group" aria-label="Films et séries">
      ${[["tous", "Tout"], ["movie", "Films"], ["tv", "Séries"]].map(([v, nom]) => `<button data-type="${v}" aria-pressed="${typeActif === v}">${nom}</button>`).join("")}
    </div>
    <div class="pastilles" role="group" aria-label="Filtres et tri">
      <a class="pastille bouton-filtres${n ? " actif" : ""}" href="#/recherche/filtres">${icone("filtre", 16)} Filtres${n ? ` <span class="compte">${n}</span>` : ""}</a>
      <select data-nouveautes aria-label="Nouveautés" class="choix-pastille"><option value="0">Toutes dates</option><option value="7">Nouveautés 7 j</option><option value="30">Nouveautés 30 j</option></select>
      <select data-tri aria-label="Trier par" class="choix-pastille"><option value="populaire">Populaires</option><option value="note">Mieux notés</option><option value="recent">Plus récents</option></select>
    </div>
    <div class="resume-filtres">${resumeFiltres(c, catalogue).map((t) => `<span class="etiquette">${e(t)}</span>`).join("")}${n ? '<button class="lien" data-reinitialiser>Réinitialiser</button>' : ""}</div>
    <p class="note rappel"></p>
    <div class="resultats liste"></div>
    ${pied([`Catalogue mis à jour le ${dateFr(jourParis(new Date(catalogue.genere_le)))} à ${heureParis(new Date(catalogue.genere_le))}.`, ...catalogue.attribution])}`;

  const resultats = page.querySelector(".resultats");
  page.querySelector("[data-tri]").value = c.tri;
  page.querySelector("[data-nouveautes]").value = String(c.nouveautes);
  page.querySelector(".bouton-filtres").addEventListener("click", () => { depuisRecherche = true; });
  page.querySelector("[data-reinitialiser]")?.addEventListener("click", () => { reinitialiser(c); recherche(page); });

  function dessinerResultats() {
    const r = preferences().reglages;
    const liste = filtrerCatalogue(catalogue.items, c, r, masquesRecherche());
    // Titres cherchés mais rangés dans une liste cachée : on dit où ils sont.
    const enListe = c.texte ? titresEnListe(catalogue.items, c.texte, masquesRecherche()).filter((x) => !c.listes.has(x.liste)) : [];
    const ligneListes = enListe.length
      ? ` Dans vos listes : ${enListe.slice(0, 3).map((x) => `« ${e(x.item.titre)} » (${e(NOMS_FILTRE[x.liste])})`).join(", ")}${enListe.length > 3 ? ` et ${enListe.length - 3} autre${enListe.length > 4 ? "s" : ""}` : ""} : voir l'onglet Mes listes.`
      : "";
    const montrees = LISTES_FILTRE.filter((l) => c.listes.has(l)).map((l) => NOMS_FILTRE[l]);
    page.querySelector(".rappel").innerHTML = `${montrees.length ? `Inclus dans les résultats : ${e(montrees.join(", "))}.` : "Les titres de vos listes et vos séries suivies sont cachés."} ${liste.length} résultat${liste.length > 1 ? "s" : ""}.${ligneListes}${c.texte ? " La recherche par titre ignore les genres, sauf ceux marqués ⊘." : ""}`;

    resultats.innerHTML = "";
    if (!liste.length) {
      const brut = c.texte ? catalogue.items.find((i) => (i.titre || "").toLowerCase().includes(c.texte.toLowerCase()) && !enListe.some((x) => x.item === i)) : null;
      const raison = brut ? raisonExclusion(brut, r, c.genres, bornesAnnees(c.annees)) : null;
      resultats.innerHTML = `<div class="vide">Aucun résultat.${raison ? ` « ${e(brut.titre)} » est écarté par vos filtres (${e(raison)}).` : ""}${c.texte ? " Le catalogue ne contient que les titres de vos plateformes et des boutiques de location ou d'achat (filtre Accès)." : ""}${c.nouveautes && !c.texte ? " Le filtre Nouveautés est actif." : ""}</div>`;
      return;
    }
    for (const item of liste.slice(0, limite)) resultats.append(carte(item));
    if (liste.length > limite) {
      const plus = html(`<button class="bouton large">Afficher plus (${liste.length - limite} restants)</button>`);
      plus.addEventListener("click", () => { limite += PAR_PAGE; dessinerResultats(); });
      resultats.append(plus);
    }
  }

  function carte(item) {
    const etat = item.type === "tv" && item.etat ? libelleEtat(item.etat, new Date()) : null;
    const l = listeDe(item);
    // Titre déjà classé : le nom de sa liste et un seul bouton, au lieu de tous les boutons.
    const classe = l || (item.type === "tv" && suivie(item.id) ? "suivies" : null);
    const el = html(`<div class="carte" style="align-items:flex-start">
      <button class="sans-style" style="all:unset;cursor:pointer;flex:none" aria-label="Fiche de ${e(item.titre)}">${image(item.affiche, "")}</button>
      <div class="corps">
        <button style="all:unset;cursor:pointer;display:block"><div class="titre">${e(item.titre)}</div>
        <div class="meta">${e(ligneInfos(item))}${item.note ? ` · ${e(item.note.toFixed(1))}` : ""}</div>
        ${etat ? `<div class="meta">${item.nb_saisons ? `${e(item.nb_saisons)} saison${item.nb_saisons > 1 ? "s" : ""} · ` : ""}${e(etat.ligne)}</div>` : ""}
        ${c.nouveautes && arriveeSur(item, c.plateformes) ? `<div class="meta">${e(ligneArrivee(item, catalogue))}</div>` : ""}</button>
        <div class="etiquettes">${classe ? `<span class="etiquette accent">${e(NOMS_FILTRE[classe])}</span>` : ""}${etiquettesAcces(item, catalogue, c.acces, c.plateformes)}</div>
        ${classe ? '<div class="actions"><button class="bouton" data-modifier>Modifier</button></div>'
    : `<div class="actions compactes${item.type === "tv" ? " trois" : ""}">${boutonsListes(item, false)}${item.type === "tv" ? BOUTON_SUIVRE : ""}</div>`}
      </div>
    </div>`);
    el.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-modifier]")) { modifierClassement(item, dessinerResultats); return; }
      const b = ev.target.closest("[data-a]");
      if (b?.dataset.a === "suivre") {
        // Comme un bouton de liste : la série suivie quitte les résultats (sauf si
        // « Séries suivies » est coché dans les filtres).
        const ajoute = basculerSuivi(item);
        toast(ajoute ? `${item.titre} ajoutée à vos séries (onglet Mes listes).` : `${item.titre} n'est plus suivie.`);
        if (ajoute && !c.listes.has("suivies") && !listeDe(item)) el.remove();
        else el.replaceWith(carte(item));
        return;
      }
      if (b) {
        const ajoute = basculerMasque(b.dataset.a, item);
        toast(messageListe(b.dataset.a, ajoute, item));
        // La carte quitte les résultats si le titre entre dans une liste cachée.
        const maintenant = listeDe(item) || (item.type === "tv" && suivie(item.id) ? "suivies" : null);
        if (maintenant && !c.listes.has(maintenant)) el.remove();
        else el.replaceWith(carte(item));
        return;
      }
      if (ev.target.closest("button")) ficheTitre(item, catalogue, dessinerResultats);
    });
    return el;
  }

  for (const b of page.querySelectorAll("[data-type]")) {
    b.addEventListener("click", () => {
      c.types = new Set(b.dataset.type === "tous" ? TYPES.map((t) => t.cle) : [b.dataset.type]);
      sauverCriteres(c);
      for (const x of page.querySelectorAll("[data-type]")) x.setAttribute("aria-pressed", String(x === b));
      limite = PAR_PAGE;
      dessinerResultats();
    });
  }
  page.querySelector("[data-tri]").addEventListener("change", (ev) => { c.tri = ev.target.value; sauverCriteres(c); dessinerResultats(); });
  page.querySelector("[data-nouveautes]").addEventListener("change", (ev) => { c.nouveautes = Number(ev.target.value); sauverCriteres(c); limite = PAR_PAGE; dessinerResultats(); });
  let minuterie;
  page.querySelector("input[type=search]").addEventListener("input", (ev) => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { c.texte = ev.target.value; sauverCriteres(c); limite = PAR_PAGE; dessinerResultats(); }, 200);
  });

  dessinerResultats();
}

// ------------------------------------------------------------- page Filtres

export async function filtres(page) {
  chargement(page);
  let catalogue;
  try { catalogue = await donnees("catalogue"); } catch (err) { erreurDonnees(page, "le catalogue des plateformes", err); return; }
  const c = criteres(catalogue);
  const r = reglages();
  const boutiques = (catalogue.boutiques || []).map((b) => b.nom).join(", ");
  const puce = (attr, v, nom, actif, classe = "") => `<button class="puce${classe}" ${attr}="${e(v)}" aria-pressed="${actif}">${e(nom)}</button>`;
  const intitule = (t) => `<div class="intitule">${t}</div>`;
  const ordinaires = GENRES.filter((g) => !g.bloquant);
  const bloquants = GENRES.filter((g) => g.bloquant);

  page.innerHTML = `
    <div class="entete-filtres"><h1>Filtres</h1><button class="fermer" data-fermer aria-label="Fermer les filtres">${icone("croix", 24)}</button></div>
    <h2>1. Où regarder</h2>
    <div class="groupe groupe-filtres">
      ${intitule("Mes plateformes")}
      <div class="puces">${catalogue.plateformes.map((p) => puce("data-plateforme", p.id, p.nom, c.plateformes.has(p.id))).join("")}</div>
      <p class="note">Cochez vos abonnements. Pour ajouter un service absent, il faut l'ajouter dans config/zapette.json du dépôt.</p>
      ${intitule("Accès")}
      <div class="cases" style="padding:0">${ACCES.map((a) => `<label class="case"><input type="checkbox" data-acces="${a.cle}" ${c.acces.has(a.cle) ? "checked" : ""}> ${e(a.nom)}</label>`).join("")}</div>
      <p class="note">Location et achat : ${e(boutiques || "aucune boutique")}, sans les prix.</p>
    </div>
    <h2>2. Genres</h2>
    <div class="groupe groupe-filtres">
      <div class="puces">${ordinaires.map((g) => puce("data-genre", g.cle, g.nom, c.genres.has(g.cle))).join("")}</div>
      <div class="puces">${bloquants.map((g) => puce("data-genre", g.cle, `⊘ ${g.nom}`, c.genres.has(g.cle), " bloquant")).join("")}</div>
      <p class="note">Un titre apparaît s'il a au moins un genre coché. Les genres marqués ⊘ font exception : décochés, ils cachent le titre même s'il a aussi un genre coché.</p>
      <p class="note">Séries : TMDB lie Action et Aventure, et SF et Fantastique. Pour cacher ces séries, décochez les deux.</p>
      <div class="actions"><button class="bouton" data-genres="defaut">Genres par défaut</button><button class="bouton" data-genres="tous">Tout cocher</button></div>
    </div>
    <h2>3. Année de sortie</h2>
    <div class="groupe groupe-filtres" data-annees></div>
    <h2>4. Qualité</h2>
    <div class="groupe">
      <div class="reglage"><div class="corps"><span class="titre">Note TMDB minimum</span><small>Note des spectateurs, sur 10</small></div>
        <select data-note>${NOTES.map((v) => `<option value="${v}">${e(noteFr(v))}</option>`).join("")}</select></div>
      <div class="reglage"><div class="corps"><span class="titre">Durée max des films</span></div>
        <select data-duree>${DUREES.map((d) => `<option value="${d.v}">${e(d.nom)}</option>`).join("")}</select></div>
    </div>
    <h2>5. Mes listes</h2>
    <div class="groupe groupe-filtres">
      ${intitule("Montrer aussi dans les résultats")}
      <div class="cases" style="padding:0">${LISTES_FILTRE.map((l) => `<label class="case"><input type="checkbox" data-liste="${l}" ${c.listes.has(l) ? "checked" : ""}> ${e(NOMS_FILTRE[l])} <span class="doux">${l === "suivies" ? preferences().series_suivies.length : preferences().masques[l].length}</span></label>`).join("")}</div>
      <p class="note">Par défaut, « À voir » et « À revoir » sont montrées ; le reste est caché. Un titre déjà classé porte le nom de sa liste et un bouton « Modifier ». Tout se consulte dans l'onglet Mes listes.</p>
    </div>
    <div class="barre-bas"><button class="bouton" data-reinitialiser>Réinitialiser</button><button class="bouton plein" data-voir></button></div>`;

  page.querySelector("[data-note]").value = String(r.note_min);
  page.querySelector("[data-duree]").value = String(r.duree_max || 0);
  const voir = page.querySelector("[data-voir]");
  const compter = () => {
    const n = filtrerCatalogue(catalogue.items, { ...c, texte: "" }, preferences().reglages, masquesRecherche()).length;
    voir.textContent = `Voir ${n} résultat${n > 1 ? "s" : ""}`;
  };
  const basculer = (ensemble, v, b) => {
    ensemble.has(v) ? ensemble.delete(v) : ensemble.add(v);
    b.setAttribute("aria-pressed", String(ensemble.has(v)));
    sauverCriteres(c);
    compter();
  };
  for (const b of page.querySelectorAll("[data-plateforme]")) b.addEventListener("click", () => basculer(c.plateformes, Number(b.dataset.plateforme), b));
  for (const b of page.querySelectorAll("[data-genre]")) b.addEventListener("click", () => basculer(c.genres, b.dataset.genre, b));
  for (const i of page.querySelectorAll("[data-acces]")) i.addEventListener("change", () => { i.checked ? c.acces.add(i.dataset.acces) : c.acces.delete(i.dataset.acces); sauverCriteres(c); compter(); });
  for (const i of page.querySelectorAll("[data-liste]")) i.addEventListener("change", () => { i.checked ? c.listes.add(i.dataset.liste) : c.listes.delete(i.dataset.liste); sauverCriteres(c); compter(); });
  for (const b of page.querySelectorAll("[data-genres]")) {
    b.addEventListener("click", () => {
      c.genres = new Set(b.dataset.genres === "tous" ? GENRES.map((g) => g.cle) : GENRES_DEFAUT);
      sauverCriteres(c);
      for (const x of page.querySelectorAll("[data-genre]")) x.setAttribute("aria-pressed", String(c.genres.has(x.dataset.genre)));
      compter();
    });
  }
  // Année de sortie : le groupe est redessiné à chaque choix (les listes De et À
  // n'apparaissent que pour une période précise).
  const zoneAnnees = page.querySelector("[data-annees]");
  const anneeEnCours = Number(jourParis(new Date()).slice(0, 4));
  const premiereAnnee = catalogue.items.reduce((min, i) => (i.annee && i.annee < min ? i.annee : min), anneeEnCours);
  function dessinerAnnees() {
    const periode = c.annees?.de ? c.annees : null;
    const annees = [];
    for (let x = Math.max(anneeEnCours, periode?.a || 0); x >= Math.min(premiereAnnee, periode?.de || premiereAnnee); x--) annees.push(x);
    const choix = (borne, nom) => `<label>${nom}<select data-borne="${borne}">${annees.map((x) => `<option${x === periode[borne] ? " selected" : ""}>${x}</option>`).join("")}</select></label>`;
    zoneAnnees.innerHTML = `
      ${intitule("Sorti depuis moins de")}
      <div class="puces">${puce("data-moins", 0, "Sans limite", !c.annees)}${ANNEES_MOINS.map((x) => puce("data-moins", x, `${x} an${x > 1 ? "s" : ""}`, c.annees?.moins === x)).join("")}</div>
      ${intitule("Ou une période précise")}
      <div class="puces">${puce("data-periode", 1, "De… à…", !!periode)}</div>
      ${periode ? `<div class="ligne-filtres">${choix("de", "De")}${choix("a", "À")}</div>` : ""}
      <p class="note">${c.annees?.moins ? `Titres sortis depuis ${bornesAnnees(c.annees).de}. ` : ""}Séries : année de la première saison.</p>`;
  }
  const choisirAnnees = (annees, cible) => {
    c.annees = annees;
    sauverCriteres(c);
    dessinerAnnees();
    zoneAnnees.querySelector(cible)?.focus({ preventScroll: true });
    compter();
  };
  zoneAnnees.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.moins) choisirAnnees(lireAnnees({ moins: Number(b.dataset.moins) }), `[data-moins="${b.dataset.moins}"]`);
    // La période part du choix précédent, sinon de tout le catalogue.
    else if (!c.annees?.de) choisirAnnees({ de: bornesAnnees(c.annees)?.de ?? premiereAnnee, a: anneeEnCours }, "[data-periode]");
  });
  zoneAnnees.addEventListener("change", (ev) => {
    const borne = ev.target.dataset.borne, v = Number(ev.target.value);
    // Bornes inversées : l'autre borne suit celle qu'on vient de choisir.
    choisirAnnees(borne === "de" ? { de: v, a: Math.max(v, c.annees.a) } : { de: Math.min(v, c.annees.de), a: v }, `[data-borne="${borne}"]`);
  });
  dessinerAnnees();
  page.querySelector("[data-note]").addEventListener("change", (ev) => { modifier((p) => { p.reglages.note_min = Number(ev.target.value); }); compter(); });
  page.querySelector("[data-duree]").addEventListener("change", (ev) => { modifier((p) => { p.reglages.duree_max = Number(ev.target.value); }); compter(); });
  page.querySelector("[data-reinitialiser]").addEventListener("click", () => { reinitialiser(c); filtres(page); });
  const fermer = () => {
    // Retour à la Recherche sans empiler une page de plus dans l'historique.
    if (depuisRecherche) { depuisRecherche = false; history.back(); } else location.replace("#/recherche");
  };
  page.querySelector("[data-fermer]").addEventListener("click", fermer);
  voir.addEventListener("click", fermer);
  compter();
}

export { cleItem };
