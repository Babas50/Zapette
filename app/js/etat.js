// Données de l'appli et profil de l'utilisateur.
//
// Les données (programmes, catalogue, séries, actus) sont publiées dans le
// dépôt par GitHub Actions, sans aucune donnée personnelle. Le profil (séries
// suivies, titres masqués, exclusions, choix d'affichage) reste uniquement
// sur ce téléphone, dans le stockage local du navigateur : chacun a le sien,
// et rien n'est envoyé nulle part.

import { GENRES_DEFAUT, migrerGenres } from "./logique.js";

export const DEPOT = "Babas50/Zapette";
export const BRANCHE = "main";

const SUR_PAGES = location.hostname.endsWith("github.io");
// Sur GitHub Pages, on lit les fichiers bruts du dépôt : ils sont à jour dès
// que l'Action a publié, sans attendre la reconstruction du site.
const BASE = SUR_PAGES ? `https://raw.githubusercontent.com/${DEPOT}/${BRANCHE}/` : new URL("./", location.href).href;

const CLE_LOCAL = "zapette.local";
const CLE_PROFIL = "zapette.profil";

function lire(cle, defaut) {
  try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; }
}
function ecrire(cle, valeur) { localStorage.setItem(cle, JSON.stringify(valeur)); }

// ------------------------------------------------------------- données publiées

const promesses = new Map();

/** Charge data/<nom>.json (réseau d'abord, cache du service worker sinon). */
export function donnees(nom) {
  if (!promesses.has(nom)) {
    const p = fetch(`${BASE}data/${nom}.json`, { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .catch((e) => { promesses.delete(nom); throw e; });
    promesses.set(nom, p);
  }
  return promesses.get(nom);
}

// ---------------------------------------------------- choix d'affichage

export const local = lire(CLE_LOCAL, {});
export function sauverLocal() { ecrire(CLE_LOCAL, local); }

// ----------------------------------------------------------------- profil

const profil = lire(CLE_PROFIL, {});
profil.series_suivies ??= [];
// Quatre listes exclusives (un titre dans une seule) : « Pas pour moi » (clé
// historique pas_pour_nous), « Déjà vus », « À voir » et « À revoir ». Toutes
// retirent le titre des résultats de la Recherche, sauf si le filtre « Mes listes »
// demande de les montrer. Elles se consultent dans l'onglet Mes listes.
profil.masques ??= {};
profil.masques.pas_pour_nous ??= [];
profil.masques.deja_vus ??= [];
profil.masques.a_voir ??= [];
profil.masques.a_revoir ??= [];
profil.reglages ??= {};
// Exclusions retirées (ados, asiatiques) : on oublie les anciens réglages.
delete profil.reglages.exclure_ados;
delete profil.reglages.exclure_asiatiques;
// États des séries déjà vus par l'utilisateur, pour signaler les nouveautés.
profil.etats_vus ??= {};
migrer();

/**
 * Anciens réglages (interrupteurs animation et jeunesse, genres exclus des Réglages)
 * convertis une fois en genres cochés de la Recherche. Rejoué après un import.
 */
function migrer() {
  if (local.recherche?.genres_v2) return;
  local.recherche = { ...(local.recherche || {}), genres: migrerGenres(local.recherche?.genres, profil.reglages), genres_v2: true };
  delete local.recherche.origines;
  delete local.recherche.revoir;
  delete profil.reglages.exclure_animation;
  delete profil.reglages.exclure_jeunesse;
  delete profil.reglages.genres_exclus;
  ecrire(CLE_PROFIL, profil);
  sauverLocal();
}

/** Genres cochés dans les filtres de la Recherche (Set de clés). */
export function genresRecherche() {
  return new Set(local.recherche?.genres || GENRES_DEFAUT);
}

export const preferences = () => profil;

/** Applique une modification au profil et l'enregistre sur ce téléphone. */
export function modifier(fonction) {
  fonction(profil);
  ecrire(CLE_PROFIL, profil);
}

// ------------------------------------------------------------ raccourcis

export function masques() {
  return {
    pas_pour_nous: new Set(profil.masques.pas_pour_nous.map((x) => x.cle)),
    deja_vus: new Set(profil.masques.deja_vus.map((x) => x.cle)),
    a_voir: new Set(profil.masques.a_voir.map((x) => x.cle)),
    a_revoir: new Set(profil.masques.a_revoir.map((x) => x.cle)),
  };
}

export const LISTES = ["pas_pour_nous", "deja_vus", "a_voir", "a_revoir"];
export const NOMS_LISTES = { pas_pour_nous: "Pas pour moi", deja_vus: "Déjà vus", a_voir: "À voir", a_revoir: "À revoir" };
/** Ordre d'affichage des listes (pastilles de Mes listes, filtres de la Recherche). */
export const LISTES_ORDRE = ["a_voir", "a_revoir", "deja_vus", "pas_pour_nous"];

/** Liste où se trouve le titre, ou null. */
export function listeDe(item) {
  const cle = `${item.type}:${item.id}`;
  return LISTES.find((l) => profil.masques[l].some((x) => x.cle === cle)) || null;
}

export function basculerMasque(liste, item) {
  const cle = `${item.type}:${item.id}`;
  let ajoute = false;
  modifier((p) => {
    const l = p.masques[liste];
    const i = l.findIndex((x) => x.cle === cle);
    if (i >= 0) l.splice(i, 1);
    else { l.unshift({ cle, titre: item.titre }); ajoute = true; }
    // Un titre n'est que dans une liste à la fois.
    if (ajoute) for (const autre of LISTES) if (autre !== liste) p.masques[autre] = p.masques[autre].filter((x) => x.cle !== cle);
  });
  return ajoute;
}

export function suivie(id) { return profil.series_suivies.some((s) => s.id === id); }

export function basculerSuivi(serie) {
  let ajoute = false;
  modifier((p) => {
    const i = p.series_suivies.findIndex((s) => s.id === serie.id);
    if (i >= 0) { p.series_suivies.splice(i, 1); delete p.etats_vus[serie.id]; }
    else {
      p.series_suivies.push({ id: serie.id, nom: serie.titre });
      // L'état au moment du suivi est considéré comme vu.
      if (serie.etat) p.etats_vus[serie.id] = signature(serie.etat);
      ajoute = true;
    }
  });
  return ajoute;
}

// ------------------------------------------------------- nouveautés séries

/** Ce qui compte pour une alerte : l'état, la saison et la date annoncée. */
export function signature(etat) {
  if (!etat) return "";
  return [etat.code, etat.code === "attente" ? "" : etat.saison ?? "", etat.code === "annoncee" ? etat.date ?? "" : ""].join("|");
}

/** Séries suivies dont l'état a changé depuis la dernière consultation. */
export function nouveautes(series) {
  const parId = new Map(series.map((s) => [s.id, s]));
  return profil.series_suivies
    .map((s) => parId.get(s.id))
    .filter((s) => s?.etat && s.id in profil.etats_vus && profil.etats_vus[s.id] !== signature(s.etat));
}

/** Marque comme vus les états actuels des séries suivies. */
export function marquerVues(series) {
  const parId = new Map(series.map((s) => [s.id, s]));
  modifier((p) => {
    for (const s of p.series_suivies) {
      const d = parId.get(s.id);
      if (d?.etat) p.etats_vus[s.id] = signature(d.etat);
    }
  });
}

// --------------------------------------------------- sauvegarde du profil

/** Demande au navigateur de ne pas effacer le stockage de lui-même. */
export async function protegerStockage() {
  try {
    if (!navigator.storage?.persist) return null;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch { return null; }
}

export async function stockageProtege() {
  try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { return null; }
}

/** Contenu du fichier de sauvegarde (profil et choix d'affichage). */
export function exporterProfil() {
  return JSON.stringify({ application: "Zapette", version: 1, exporte_le: new Date().toISOString(), profil, affichage: local }, null, 2);
}

/** Remplace le profil et les choix d'affichage par ceux d'une sauvegarde déjà validée (lireSauvegarde). */
export function appliquerSauvegarde({ profil: nouveau, affichage }) {
  modifier((actuel) => {
    for (const k of Object.keys(actuel)) delete actuel[k];
    Object.assign(actuel, structuredClone(nouveau));
  });
  for (const k of Object.keys(local)) delete local[k];
  Object.assign(local, structuredClone(affichage));
  sauverLocal();
  migrer();
}
