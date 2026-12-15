// Données de l'appli et réglages partagés.
//
// Les données (programmes, catalogue, séries, actus) sont publiées dans le
// dépôt par GitHub Actions. Les réglages partagés vivent dans deux fichiers du
// dépôt : config/zapette.json (plateformes, séries suivies : relance le
// catalogue) et config/preferences.json (titres masqués, exclusions).
// Chaque téléphone en garde une copie locale. Si un jeton GitHub est saisi
// dans « Nos goûts », les modifications sont aussi enregistrées dans le dépôt,
// donc partagées entre vos deux téléphones.

export const DEPOT = "Babas50/Zapette";
export const BRANCHE = "main";

const SUR_PAGES = location.hostname.endsWith("github.io");
// Sur GitHub Pages, on lit les fichiers bruts du dépôt : ils sont à jour dès
// que l'Action a publié, sans attendre la reconstruction du site.
const BASE = SUR_PAGES ? `https://raw.githubusercontent.com/${DEPOT}/${BRANCHE}/` : new URL("./", location.href).href;

const CLE_LOCAL = "zapette.local";
const CLE_PARTAGE = "zapette.partage";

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

// --------------------------------------------------------------- état local

export const local = lire(CLE_LOCAL, {});
export function sauverLocal() { ecrire(CLE_LOCAL, local); }

// ----------------------------------------------------------- réglages partagés

const FICHIERS = { zapette: "config/zapette.json", preferences: "config/preferences.json" };
const partage = lire(CLE_PARTAGE, {});
const ecouteurs = new Set();

export function surChangement(fn) { ecouteurs.add(fn); }
function prevenir() { for (const f of ecouteurs) f(); }

/** Charge les réglages du dépôt et garde la version la plus récente. */
export async function chargerPartage() {
  await Promise.all(Object.entries(FICHIERS).map(async ([nom, chemin]) => {
    try {
      const r = await fetch(`${BASE}${chemin}`, { cache: "no-cache" });
      if (!r.ok) return;
      const distant = await r.json();
      const ici = partage[nom];
      if (!ici || (distant.maj || "") > (ici.maj || "")) partage[nom] = distant;
    } catch { /* hors ligne : copie locale */ }
  }));
  partage.zapette ??= { version: 1, plateformes: [], series_suivies: [] };
  partage.preferences ??= { version: 1, masques: { pas_pour_nous: [], deja_vus: [] }, reglages: {} };
  partage.preferences.masques ??= { pas_pour_nous: [], deja_vus: [] };
  partage.preferences.reglages ??= {};
  ecrire(CLE_PARTAGE, partage);
}

export const config = () => partage.zapette;
export const preferences = () => partage.preferences;

const minuteries = {};

/** Applique une modification, la garde localement et l'envoie au dépôt si possible. */
export function modifier(nom, fonction) {
  fonction(partage[nom]);
  partage[nom].maj = new Date().toISOString();
  ecrire(CLE_PARTAGE, partage);
  prevenir();
  if (local.jeton) {
    clearTimeout(minuteries[nom]);
    minuteries[nom] = setTimeout(() => envoyer(nom).catch((e) => signaler(`Synchronisation impossible : ${e.message}`)), 1500);
  }
}

let signaler = () => {};
export function surErreur(fn2) { signaler = fn2; }

function base64Utf8(texte) {
  const octets = new TextEncoder().encode(texte);
  let binaire = "";
  for (const o of octets) binaire += String.fromCharCode(o);
  return btoa(binaire);
}

async function api(chemin, options = {}) {
  const r = await fetch(`https://api.github.com/repos/${DEPOT}/${chemin}`, {
    ...options,
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${local.jeton}`, "X-GitHub-Api-Version": "2022-11-28", ...(options.headers || {}) },
  });
  if (r.status === 401) throw new Error("jeton GitHub refusé");
  if (r.status === 403 || r.status === 404) throw new Error("le jeton n'a pas accès au dépôt Zapette en écriture");
  return r;
}

/** Enregistre un fichier de réglages dans le dépôt (2 essais en cas de conflit). */
export async function envoyer(nom) {
  const chemin = FICHIERS[nom];
  for (let essai = 0; essai < 2; essai++) {
    const actuel = await api(`contents/${chemin}?ref=${BRANCHE}`);
    const sha = actuel.ok ? (await actuel.json()).sha : undefined;
    const r = await api(`contents/${chemin}`, {
      method: "PUT",
      body: JSON.stringify({
        message: `Zapette : ${nom === "zapette" ? "plateformes ou séries suivies" : "préférences"} modifiées depuis l'appli`,
        content: base64Utf8(JSON.stringify(partage[nom], null, 2) + "\n"),
        branch: BRANCHE,
        sha,
      }),
    });
    if (r.ok) return true;
    if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub HTTP ${r.status}`);
  }
  throw new Error("conflit d'écriture, réessayez");
}

/** Vérifie un jeton : lecture du dépôt et droit d'écriture. */
export async function verifierJeton(jeton) {
  const r = await fetch(`https://api.github.com/repos/${DEPOT}`, { headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${jeton}` } });
  if (!r.ok) return { ok: false, message: r.status === 401 ? "Jeton refusé par GitHub." : `GitHub répond ${r.status}.` };
  const depot = await r.json();
  if (!depot.permissions?.push) return { ok: false, message: "Ce jeton ne peut pas écrire dans le dépôt Zapette." };
  return { ok: true, message: "Jeton valide : vos réglages seront partagés." };
}

// ------------------------------------------------------------ raccourcis

export function masques() {
  const m = preferences().masques;
  return { pas_pour_nous: new Set(m.pas_pour_nous.map((x) => x.cle)), deja_vus: new Set(m.deja_vus.map((x) => x.cle)) };
}

export function basculerMasque(liste, item) {
  const cle = `${item.type}:${item.id}`;
  let ajoute = false;
  modifier("preferences", (p) => {
    const l = p.masques[liste];
    const i = l.findIndex((x) => x.cle === cle);
    if (i >= 0) l.splice(i, 1);
    else { l.unshift({ cle, titre: item.titre }); ajoute = true; }
    // Un titre ne peut pas être dans les deux listes.
    const autre = p.masques[liste === "deja_vus" ? "pas_pour_nous" : "deja_vus"];
    const j = autre.findIndex((x) => x.cle === cle);
    if (ajoute && j >= 0) autre.splice(j, 1);
  });
  return ajoute;
}

export function suivie(id) { return config().series_suivies.some((s) => s.id === id); }

export function basculerSuivi(id, nom) {
  let ajoute = false;
  modifier("zapette", (c) => {
    const i = c.series_suivies.findIndex((s) => s.id === id);
    if (i >= 0) c.series_suivies.splice(i, 1);
    else { c.series_suivies.push({ id, nom }); ajoute = true; }
  });
  return ajoute;
}
