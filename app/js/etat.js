// Données de l'appli et profil de l'utilisateur.
//
// Les données (programmes, catalogue, séries, actus) sont publiées dans le
// dépôt par GitHub Actions, sans aucune donnée personnelle. Le profil (séries
// suivies, titres masqués, exclusions, choix d'affichage) reste uniquement
// sur ce téléphone, dans le stockage local du navigateur : chacun a le sien,
// et rien n'est envoyé nulle part.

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
// Trois listes exclusives : « Pas pour moi » (clé historique pas_pour_nous),
// « Déjà vus », « À voir » et « À revoir » : toutes retirent le titre des résultats.
profil.masques ??= {};
profil.masques.pas_pour_nous ??= [];
profil.masques.deja_vus ??= [];
profil.masques.a_voir ??= [];
profil.masques.a_revoir ??= [];
profil.reglages ??= {};
// États des séries déjà vus par l'utilisateur, pour signaler les nouveautés.
profil.etats_vus ??= {};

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
/** Listes qu'on peut afficher dans la Recherche avec une pastille. */
export const LISTES_A_REGARDER = ["a_voir", "a_revoir"];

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

/** Remplace le profil par celui d'un fichier de sauvegarde. Lève une erreur si le fichier ne convient pas. */
export function importerProfil(texte) {
  let d;
  try { d = JSON.parse(texte); } catch { throw new Error("ce fichier n'est pas une sauvegarde Zapette"); }
  const p = d?.profil;
  if (d?.application !== "Zapette" || !p || !Array.isArray(p.series_suivies) || !p.masques) {
    throw new Error("ce fichier n'est pas une sauvegarde Zapette");
  }
  const propre = {
    series_suivies: p.series_suivies.filter((s) => Number.isInteger(s?.id)).map((s) => ({ id: s.id, nom: String(s.nom ?? "") })),
    masques: Object.fromEntries(LISTES.map((l) => [l,
      (Array.isArray(p.masques[l]) ? p.masques[l] : []).filter((x) => typeof x?.cle === "string").map((x) => ({ cle: x.cle, titre: String(x.titre ?? "") }))])),
    reglages: typeof p.reglages === "object" && p.reglages ? p.reglages : {},
    etats_vus: typeof p.etats_vus === "object" && p.etats_vus ? p.etats_vus : {},
  };
  modifier((actuel) => Object.assign(actuel, propre));
  if (d.affichage && typeof d.affichage === "object") { Object.assign(local, d.affichage); sauverLocal(); }
  return propre;
}
