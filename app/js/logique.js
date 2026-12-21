// Fonctions pures de Zapette (sans DOM), testées par tests/logique.test.mjs.

export const FUSEAU = "Europe/Paris";

// ------------------------------------------------------------------ texte

export function normaliser(texte) {
  return (texte || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function echapper(texte) {
  return String(texte ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ------------------------------------------------------------ dates (Paris)

const fmtJour = new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit" });
const fmtHeure = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit" });
const fmtParties = new Intl.DateTimeFormat("en-GB", { timeZone: FUSEAU, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

/** 'AAAA-MM-JJ' du jour à Paris. */
export function jourParis(date) { return fmtJour.format(date); }

/** 'HH:MM' à Paris. */
export function heureParis(date) { return fmtHeure.format(date); }

/** Décalage de Paris par rapport à UTC, en minutes, à cet instant. */
export function decalageParis(date) {
  const p = Object.fromEntries(fmtParties.formatToParts(date).map((x) => [x.type, x.value]));
  const commeUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return Math.round((commeUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

/** Instant correspondant à 'AAAA-MM-JJ' à HH:MM, heure de Paris. */
export function instantParis(jour, heures = 0, minutes = 0) {
  const [a, m, j] = jour.split("-").map(Number);
  const naif = Date.UTC(a, m - 1, j, heures, minutes);
  const essai = new Date(naif - decalageParis(new Date(naif)) * 60000);
  return new Date(naif - decalageParis(essai) * 60000);
}

export function ajouterJours(jour, n) {
  const [a, m, j] = jour.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n, 12));
  return d.toISOString().slice(0, 10);
}

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const JOURS_LONGS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function partiesJour(jour) {
  const [a, m, j] = jour.split("-").map(Number);
  return { a, m, j, js: new Date(Date.UTC(a, m - 1, j, 12)).getUTCDay() };
}

/** 'Mardi 15 décembre' */
export function jourLong(jour) {
  const { m, j, js } = partiesJour(jour);
  return `${JOURS_LONGS[js]} ${j} ${MOIS_LONGS[m - 1]}`;
}

/** 'mer. 16 déc.' */
export function jourCourt(jour) {
  const { m, j, js } = partiesJour(jour);
  return `${JOURS[js]} ${j} ${MOIS[m - 1]}`;
}

/** '21 juin 2027' ou '21 juin' si l'année est celle de référence. */
export function dateFr(iso, anneeRef) {
  if (!iso) return "";
  const { a, m, j } = partiesJour(iso.slice(0, 10));
  return a === anneeRef ? `${j} ${MOIS[m - 1]}` : `${j} ${MOIS[m - 1]} ${a}`;
}

/** Libellé relatif d'un jour : Aujourd'hui, Demain, ou 'jeu. 17 déc.' */
export function libelleJour(jour, aujourdhui) {
  if (jour === aujourdhui) return "Aujourd'hui";
  if (jour === ajouterJours(aujourdhui, 1)) return "Demain";
  return jourCourt(jour);
}

export function ilYa(iso, maintenant) {
  if (!iso) return "";
  const minutes = Math.round((maintenant - new Date(iso)) / 60000);
  if (minutes < 60) return `il y a ${Math.max(1, minutes)} min`;
  const heures = Math.round(minutes / 60);
  if (heures < 24) return `il y a ${heures} h`;
  const jours = Math.round(heures / 24);
  return jours === 1 ? "hier" : `il y a ${jours} jours`;
}

export function duree(minutes) {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

export function moisDepuis(iso, maintenant) {
  if (!iso) return null;
  return Math.floor((maintenant - new Date(iso)) / (30.44 * 86400000));
}

// --------------------------------------------------------------- programmes TNT

/** Prépare les programmes : dates converties, index par chaîne. */
export function indexerProgrammes(donnees) {
  const parChaine = new Map();
  for (const c of donnees.chaines) parChaine.set(c.id, []);
  for (const p of donnees.programmes) {
    p.d = new Date(p.debut);
    p.f = new Date(p.fin);
    if (!parChaine.has(p.chaine)) parChaine.set(p.chaine, []);
    parChaine.get(p.chaine).push(p);
  }
  for (const liste of parChaine.values()) liste.sort((x, y) => x.d - y.d);
  const jours = [...new Set(donnees.programmes.map((p) => jourParis(p.d)))].sort();
  return { chaines: [...donnees.chaines].sort((a, b) => a.ordre - b.ordre), parChaine, jours };
}

/** Le programme de début de soirée de chaque chaîne (début entre 20:50 et 21:45, 40 min ou plus). */
export function soiree(index, jour) {
  const debut = instantParis(jour, 20, 50), fin = instantParis(jour, 21, 45);
  const resultat = [];
  for (const c of index.chaines) {
    const p = (index.parChaine.get(c.id) || []).find((x) => x.d >= debut && x.d <= fin && x.duree >= 40);
    if (p) resultat.push({ chaine: c, programme: p });
  }
  return resultat;
}

/** Ce qui passe maintenant sur chaque chaîne, avec le programme suivant. */
export function enCours(index, maintenant) {
  const resultat = [];
  for (const c of index.chaines) {
    const liste = index.parChaine.get(c.id) || [];
    const i = liste.findIndex((x) => x.d <= maintenant && x.f > maintenant);
    if (i >= 0) resultat.push({ chaine: c, programme: liste[i], suivant: liste[i + 1] });
  }
  return resultat;
}

/** Programmes d'une chaîne qui chevauchent la journée TV (de 6 h à 6 h le lendemain). */
export function journee(index, chaineId, jour) {
  const debut = instantParis(jour, 6), fin = instantParis(ajouterJours(jour, 1), 6);
  return (index.parChaine.get(chaineId) || []).filter((p) => p.f > debut && p.d < fin);
}

/** Famille d'une catégorie du guide, pour le filtre de la recherche TNT. */
export function familleCategorie(categorie) {
  const c = normaliser(categorie);
  if (!c) return "Autre";
  if (c.includes("anim") || c.includes("dessin") || c.includes("enfant") || c.includes("jeunesse")) return "Jeunesse";
  if (c.includes("telefilm")) return "Téléfilm";
  if (c.includes("film") || c.includes("cinema")) return "Film";
  if (c.includes("serie") || c.includes("feuilleton") || c.includes("saga")) return "Série";
  if (c.includes("sport") || c.includes("foot") || c.includes("rugby") || c.includes("tennis") || c.includes("cyclisme")) return "Sport";
  if (c.includes("info") || c.includes("journal") || c.includes("meteo") || c.includes("politique")) return "Information";
  if (c.includes("documentaire")) return "Documentaire";
  if (c.includes("magazine") || c.includes("reportage")) return "Magazine";
  if (c.includes("jeu") || c.includes("divertissement") || c.includes("variete") || c.includes("humour") || c.includes("realite") || c.includes("talk")) return "Divertissement";
  if (["fantastique", "policier", "thriller", "drame", "comedie", "aventure", "action", "science fiction", "western", "horreur", "guerre", "historique"].some((g) => c.includes(g))) return "Film";
  return "Autre";
}

export const FAMILLES_TNT = ["Film", "Série", "Téléfilm", "Documentaire", "Magazine", "Divertissement", "Information", "Sport", "Jeunesse", "Autre"];

// Replay : déduit de la chaîne, sans garantie que le programme y soit.
export const REPLAY = {
  "TF1+": { lien: "https://www.tf1.fr/", chaines: ["TF1.fr", "TMC.fr", "NT1.fr", "TF1SeriesFilms.fr", "LCI.fr"] },
  "M6+": { lien: "https://www.m6.fr/", chaines: ["M6.fr", "W9.fr", "6ter.fr", "Gulli.fr", "ParisPremiere.fr"] },
  "France.tv": { lien: "https://www.france.tv/", chaines: ["France2.fr", "France3.fr", "France4.fr", "France5.fr", "FranceInfo.fr"] },
  "Arte.tv": { lien: "https://www.arte.tv/fr/", chaines: ["Arte.fr"] },
};

export function replayDe(chaineId) {
  for (const [nom, r] of Object.entries(REPLAY)) if (r.chaines.includes(chaineId)) return { nom, lien: r.lien };
  return null;
}

/** Texte cherchable d'un programme (calculé une fois). */
export function texteProgramme(p) {
  p._texte ??= normaliser([
    p.titre, p.sous_titre, p.categorie, ...(p.realisateurs || []), ...(p.acteurs || []), p.tmdb?.resume,
  ].filter(Boolean).join(" "));
  return p._texte;
}

/** Noms du générique qui contiennent un des mots cherchés. */
export function personnesTrouvees(p, texte) {
  const mots = normaliser(texte).split(" ").filter(Boolean);
  if (!mots.length) return [];
  return [...(p.realisateurs || []), ...(p.acteurs || [])].filter((n) => mots.some((m) => normaliser(n).includes(m)));
}

/**
 * Recherche dans le guide TNT (aucune exclusion).
 * Tous les mots doivent être présents, dans n'importe quel ordre, dans le titre,
 * le sous-titre, la catégorie, le générique ou le résumé TMDB.
 * Les programmes déjà diffusés depuis `depuis` sont gardés, marqués `passe`,
 * et placés après ceux à venir (du plus récent au plus ancien).
 */
export function rechercherTnt(index, { texte = "", chaine = "", jour = "", famille = "", replay = false }, maintenant, depuis = null) {
  const mots = normaliser(texte).split(" ").filter(Boolean);
  const aVenir = [], passes = [];
  for (const c of index.chaines) {
    if (chaine && c.id !== chaine) continue;
    if (replay && !replayDe(c.id)) continue;
    for (const p of index.parChaine.get(c.id) || []) {
      if (depuis && p.f <= depuis) continue;
      if (jour && jourParis(p.d) !== jour) continue;
      if (famille && familleCategorie(p.categorie) !== famille) continue;
      if (mots.length) {
        const t = texteProgramme(p);
        if (!mots.every((m) => t.includes(m))) continue;
      }
      const passe = p.f <= maintenant;
      (passe ? passes : aVenir).push({ chaine: c, programme: p, passe });
    }
  }
  aVenir.sort((a, b) => a.programme.d - b.programme.d);
  passes.sort((a, b) => b.programme.d - a.programme.d);
  return [...aVenir, ...passes];
}

// ------------------------------------------------------------ catalogue plateformes

// Genres proposés dans la recherche, avec les identifiants TMDB films et séries.
// Genres de la Recherche, une seule liste. Un titre apparaît s'il a au moins un genre
// coché. Les genres « bloquants » font exception : décochés, ils cachent le titre
// même s'il a aussi un genre coché (un film d'animation de science-fiction).
// Séries : TMDB regroupe Action et aventure (10759), SF et fantastique (10765).
export const GENRES = [
  { cle: "action", nom: "Action", ids: [28, 10759], defaut: true },
  { cle: "aventure", nom: "Aventure", ids: [12, 10759], defaut: true },
  { cle: "sf", nom: "Science-fiction", ids: [878, 10765], defaut: true },
  { cle: "fantastique", nom: "Fantastique", ids: [14, 10765], defaut: true },
  { cle: "policier", nom: "Policier", ids: [80], defaut: true },
  { cle: "drame", nom: "Drame", ids: [18], defaut: true },
  { cle: "comedie", nom: "Comédie", ids: [35], defaut: true },
  { cle: "thriller", nom: "Thriller et mystère", ids: [53, 9648], defaut: false },
  { cle: "guerre", nom: "Guerre", ids: [10752, 10768], defaut: false },
  { cle: "histoire", nom: "Historique", ids: [36], defaut: false },
  { cle: "western", nom: "Western", ids: [37], defaut: false },
  { cle: "horreur", nom: "Horreur", ids: [27], defaut: false },
  { cle: "romance", nom: "Romance", ids: [10749], defaut: false },
  { cle: "documentaire", nom: "Documentaire", ids: [99], defaut: false },
  { cle: "familial", nom: "Familial", ids: [10751], defaut: false },
  { cle: "feuilleton", nom: "Feuilleton", ids: [10766], defaut: false },
  { cle: "musique", nom: "Musique", ids: [10402], defaut: false },
  { cle: "telefilm", nom: "Téléfilm", ids: [10770], defaut: false },
  { cle: "animation", nom: "Animation", ids: [16], defaut: false, bloquant: true },
  { cle: "enfants", nom: "Séries pour enfants", ids: [10762], defaut: false, bloquant: true },
  { cle: "telerealite", nom: "Téléréalité", ids: [10764], defaut: false, bloquant: true },
  { cle: "talkshow", nom: "Talk-show et info", ids: [10767, 10763], defaut: false, bloquant: true },
];
export const GENRES_DEFAUT = GENRES.filter((g) => g.defaut).map((g) => g.cle);

// Noms des genres TMDB (films et séries), pour l'affichage et les exclusions.
export const NOMS_GENRES = {
  28: "Action", 12: "Aventure", 16: "Animation", 35: "Comédie", 80: "Policier", 99: "Documentaire", 18: "Drame",
  10751: "Familial", 14: "Fantastique", 36: "Histoire", 27: "Horreur", 10402: "Musique", 9648: "Mystère",
  10749: "Romance", 878: "Science-fiction", 10770: "Téléfilm", 53: "Thriller", 10752: "Guerre", 37: "Western",
  10759: "Action et aventure", 10762: "Enfants", 10763: "Information", 10764: "Téléréalité",
  10765: "SF et fantastique", 10766: "Feuilleton", 10767: "Talk-show", 10768: "Guerre et politique",
};


// Filtres propres aux plateformes de streaming.
export const TYPES = [{ cle: "movie", nom: "Films" }, { cle: "tv", nom: "Séries" }];
export const ACCES = [
  { cle: "abo", nom: "Inclus dans l'abonnement" },
  { cle: "location", nom: "Location" },
  { cle: "achat", nom: "Achat" },
];
export const NOUVEAUTES = [{ v: 0, nom: "Tout le catalogue" }, { v: 7, nom: "Arrivés depuis 7 jours" }, { v: 30, nom: "Arrivés depuis 30 jours" }];
export const NOTES = [0, 5, 5.5, 6, 6.5, 7, 7.5, 8];
export const noteFr = (n) => (n ? `${String(n).replace(".", ",")} et plus` : "Pas de minimum");

export const PAYS_COURTS = { FR: "France", US: "US", GB: "UK", BE: "Belgique", DE: "Allemagne", ES: "Espagne", IT: "Italie", CA: "Canada", DK: "Danemark", SE: "Suède", NO: "Norvège" };

export const REGLAGES_DEFAUT = {
  note_min: 6.5,
  duree_max: 0,
};
export const DUREES = [{ v: 0, nom: "Pas de maximum" }, { v: 105, nom: "1 h 45" }, { v: 120, nom: "2 h" }, { v: 150, nom: "2 h 30" }, { v: 180, nom: "3 h" }];

// Filtre « Année de sortie » : null (sans limite), { moins: n } (sorti depuis moins
// de n ans, suit l'année en cours) ou { de, a } (période fixe, bornes comprises).
export const ANNEES_MOINS = [1, 2, 5, 10, 20];

/** Relit un filtre d'années enregistré ; toute valeur inattendue donne null. */
export function lireAnnees(v) {
  if (ANNEES_MOINS.includes(v?.moins)) return { moins: v.moins };
  if (Number.isInteger(v?.de) && Number.isInteger(v?.a) && v.de >= 1880 && v.a <= 2200 && v.de <= v.a) return { de: v.de, a: v.a };
  return null;
}

/** Première et dernière année acceptées, ou null. TMDB : première saison pour une série. */
export function bornesAnnees(annees, maintenant = new Date()) {
  if (!annees) return null;
  if (annees.moins) return { de: Number(jourParis(maintenant).slice(0, 4)) - annees.moins, a: Infinity };
  return annees;
}

/** « Moins de 5 ans », « 1990 à 2005 », « 1994 », ou "" sans limite. */
export function libelleAnnees(annees) {
  if (!annees) return "";
  if (annees.moins) return `Moins de ${annees.moins} an${annees.moins > 1 ? "s" : ""}`;
  return annees.de === annees.a ? String(annees.de) : `${annees.de} à ${annees.a}`;
}

// Anciens réglages (avant la fusion des genres dans la Recherche) : encore lus
// dans les sauvegardes pour être convertis par migrerGenres.
const ANCIENS_REGLAGES = { exclure_animation: true, exclure_jeunesse: true, genres_exclus: [10764, 10767, 10766] };

/**
 * Convertit les anciens réglages (interrupteurs animation et jeunesse, genres exclus)
 * en genres cochés de la Recherche. anciensGenres : clés cochées avant, ou rien.
 */
export function migrerGenres(anciensGenres, reglages = {}) {
  const r = { ...ANCIENS_REGLAGES, ...reglages };
  const exclus = new Set(Array.isArray(r.genres_exclus) ? r.genres_exclus : []);
  const connus = new Set(GENRES.map((g) => g.cle));
  const coches = new Set((Array.isArray(anciensGenres) ? anciensGenres : GENRES_DEFAUT).filter((k) => connus.has(k)));
  // Un genre exclu à la main n'est plus coché.
  for (const g of GENRES) if (!g.bloquant && g.ids.some((id) => exclus.has(id)) && g.ids.every((id) => exclus.has(id) || [10759, 10765, 10768].includes(id))) coches.delete(g.cle);
  if (r.exclure_animation === false && !exclus.has(16)) coches.add("animation");
  if (r.exclure_jeunesse === false && !exclus.has(10762)) coches.add("enfants");
  if (!exclus.has(10764)) coches.add("telerealite");
  if (!exclus.has(10767) && !exclus.has(10763)) coches.add("talkshow");
  return GENRES.map((g) => g.cle).filter((k) => coches.has(k));
}

export function cleItem(item) { return `${item.type}:${item.id}`; }

/** Genre bloquant décoché que porte le titre (son objet GENRES), ou null. */
export function genreBloque(item, genresCoches) {
  const g = new Set(item.genres || []);
  return GENRES.find((x) => x.bloquant && !genresCoches.has(x.cle) && x.ids.some((id) => g.has(id))) || null;
}

/**
 * Raison pour laquelle un titre est écarté (genre bloquant décoché, note, durée, année), ou null.
 * genresCoches : Set des clés de genres cochées (défaut : genres par défaut).
 * bornes : années acceptées (bornesAnnees), ou null.
 */
export function raisonExclusion(item, reglages, genresCoches = new Set(GENRES_DEFAUT), bornes = null) {
  const r = { ...REGLAGES_DEFAUT, ...reglages };
  const bloque = genreBloque(item, genresCoches);
  if (bloque) return bloque.nom.toLowerCase();
  if (r.note_min && (item.note || 0) < r.note_min) return "note";
  if (r.duree_max && item.type === "movie" && item.duree && item.duree > r.duree_max) return "durée";
  if (bornes && !(item.annee >= bornes.de && item.annee <= bornes.a)) return "année de sortie";
  return null;
}

/** Date d'arrivée la plus récente du titre sur une des plateformes cochées, ou null. */
export function arriveeSur(item, plateformes) {
  const dates = Object.entries(item.arrivees || {}).filter(([p]) => plateformes.has(Number(p))).map(([, d]) => d);
  return dates.length ? dates.sort().at(-1) : null;
}

/** Le titre est-il accessible avec les modes cochés (abonnement sur une plateforme cochée, location, achat) ? */
export function accessible(item, criteres) {
  const acces = criteres.acces || new Set(["abo"]);
  return (acces.has("abo") && (item.plateformes || []).some((p) => criteres.plateformes.has(p)))
    || (acces.has("location") && (item.location || []).length > 0)
    || (acces.has("achat") && (item.achat || []).length > 0);
}

// « suivies » : séries suivies (clés tv:id), traitées comme une cinquième liste
// dans la Recherche. Une des quatre listes l'emporte si la série y est aussi.
const LISTES_TITRES = ["a_voir", "a_revoir", "deja_vus", "pas_pour_nous", "suivies"];

/** Liste (parmi les quatre, ou « suivies ») qui contient le titre, ou null. */
export function listeDuTitre(cle, masques) {
  return LISTES_TITRES.find((l) => masques[l]?.has(cle)) || null;
}

/** Titres du catalogue dont le nom contient le texte et qui sont rangés dans une liste. */
export function titresEnListe(items, texte, masques) {
  const cible = normaliser(texte);
  if (!cible) return [];
  return items
    .filter((i) => normaliser(`${i.titre} ${i.titre_original || ""}`).includes(cible))
    .map((item) => ({ item, liste: listeDuTitre(cleItem(item), masques) }))
    .filter((x) => x.liste);
}

/**
 * Filtre et trie le catalogue.
 * criteres : { texte, plateformes:Set, genres:Set de clés, types:Set de "movie"/"tv",
 *   acces:Set de "abo"/"location"/"achat", nouveautes:0|7|30 (jours), tri, listes:Set,
 *   annees:null|{moins}|{de, a} }
 * maintenant : pour les nouveautés et les années.
 * masques : { pas_pour_nous, deja_vus, a_voir, a_revoir : Set de clés }
 * listes : listes dont les titres sont montrés aussi (« Montrer aussi dans les résultats ») ;
 * les titres des autres listes sont cachés. Ils passent alors les mêmes filtres que les autres.
 */
export function filtrerCatalogue(items, criteres, reglages, masques, maintenant = new Date()) {
  const cible = normaliser(criteres.texte);
  const types = criteres.types || new Set(["movie", "tv"]);
  const depuis = criteres.nouveautes ? jourParis(new Date(maintenant.getTime() - criteres.nouveautes * 86400000)) : null;
  const bornes = bornesAnnees(criteres.annees, maintenant);
  const idsGenres = new Set(GENRES.filter((g) => criteres.genres.has(g.cle)).flatMap((g) => g.ids));
  const resultat = [];
  for (const item of items) {
    const cle = cleItem(item);
    const liste = listeDuTitre(cle, masques);
    if (liste && !criteres.listes?.has(liste)) continue;
    if (!types.has(item.type)) continue;
    if (depuis) {
      // Nouveautés : arrivées sur une plateforme d'abonnement cochée.
      const arrivee = arriveeSur(item, criteres.plateformes);
      if (!arrivee || arrivee < depuis) continue;
    } else if (!accessible(item, criteres)) continue;
    if (cible) {
      if (!normaliser(`${item.titre} ${item.titre_original || ""}`).includes(cible)) continue;
    } else if (!(item.genres || []).some((x) => idsGenres.has(x))) continue;
    // Genres bloquants décochés, note, durée et année : même pour une recherche par titre.
    if (raisonExclusion(item, reglages, criteres.genres, bornes)) continue;
    resultat.push(item);
  }
  const tris = {
    populaire: (a, b) => (b.votes || 0) - (a.votes || 0),
    note: (a, b) => (b.note || 0) - (a.note || 0) || (b.votes || 0) - (a.votes || 0),
    recent: (a, b) => (b.annee || 0) - (a.annee || 0) || (b.votes || 0) - (a.votes || 0),
  };
  const tri = tris[criteres.tri] || tris.populaire;
  // Nouveautés : les arrivées les plus récentes d'abord.
  if (depuis) resultat.sort((a, b) => (arriveeSur(b, criteres.plateformes) || "").localeCompare(arriveeSur(a, criteres.plateformes) || "") || tri(a, b));
  else resultat.sort(tri);
  return resultat;
}

// ------------------------------------------------------------------- séries

export const ORDRE_ETATS = { en_cours: 0, annoncee: 1, attente: 2, annulee: 3, terminee: 4 };

/** Libellés d'une série suivie : { badge, classe, ligne, detail }. */
export function libelleEtat(etat, maintenant) {
  const annee = Number(jourParis(maintenant).slice(0, 4));
  switch (etat?.code) {
    case "en_cours": {
      const finale = etat.nb_episodes && etat.episode === etat.nb_episodes;
      return {
        badge: "En cours", classe: "accent", ligne: `Saison ${etat.saison} en cours`,
        detail: etat.date ? `${finale ? "Dernier épisode (finale)" : `Épisode ${etat.episode}`} le ${dateFr(etat.date, annee)}` : "",
      };
    }
    case "annoncee":
      return {
        badge: "Annoncée", classe: "menthe",
        ligne: etat.date ? `Saison ${etat.saison} annoncée · ${dateFr(etat.date, annee)}` : `Saison ${etat.saison} annoncée`,
        detail: etat.date ? "Date internationale" : "Date encore inconnue",
      };
    case "annulee":
      return { badge: "Annulée", classe: "pointilles", ligne: "Série annulée", detail: etat.depuis ? `Dernier épisode le ${dateFr(etat.depuis, annee)}` : "" };
    case "terminee":
      return { badge: "Terminée", classe: "", ligne: "Série terminée", detail: "Aucune saison prévue" };
    case "attente": {
      const mois = moisDepuis(etat.depuis, maintenant);
      return {
        badge: "En attente", classe: "", ligne: "En attente d'informations",
        detail: mois === null ? "Aucune date connue" : mois < 1 ? "Dernier épisode il y a moins d'un mois" : `Aucune annonce depuis ${mois} mois`,
      };
    }
    default:
      return { badge: "À venir", classe: "", ligne: "Informations au prochain passage", detail: "Mise à jour dans quelques minutes" };
  }
}

export function filtreEtat(code, filtre) {
  if (filtre === "toutes") return true;
  if (filtre === "arretees") return code === "annulee" || code === "terminee";
  return code === filtre;
}

/** Identifiant TMDB d'une série depuis un lien ou un nombre. */
export function idDepuisLien(texte) {
  const t = (texte || "").trim();
  const m = t.match(/themoviedb\.org\/tv\/(\d+)/) || t.match(/^(\d{1,8})$/);
  return m ? Number(m[1]) : null;
}

// ------------------------------------------------------ sauvegarde du profil

const LISTES_SAUVEGARDE = ["pas_pour_nous", "deja_vus", "a_voir", "a_revoir"];
const objet = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
const CLE_TITRE = /^(movie|tv):\d+$/;

/** Nom du fichier de sauvegarde. Le partage Android n'accepte pas .json : on partage en .txt. */
export function nomSauvegarde(date, extension = "json") {
  return `zapette-profil-${jourParis(date)}.${extension}`;
}

/**
 * Lit et valide un fichier de sauvegarde, sans rien modifier.
 * Renvoie { profil, affichage, exporte_le } nettoyés, ou lève une erreur au message lisible.
 */
export function lireSauvegarde(texte) {
  const pasZapette = () => new Error("ce fichier n'est pas une sauvegarde Zapette");
  if (typeof texte !== "string" || texte.length > 5_000_000) throw pasZapette();
  let d;
  try { d = JSON.parse(texte.replace(/^﻿/, "")); } catch { throw pasZapette(); }
  const p = d?.profil;
  if (!objet(d) || d.application !== "Zapette" || !objet(p) || !Array.isArray(p.series_suivies) || !objet(p.masques)) throw pasZapette();
  if (!Number.isInteger(d.version) || d.version < 1) throw pasZapette();
  if (d.version > 1) throw new Error("sauvegarde faite par une version plus récente de Zapette : mettez l'appli à jour");

  const vus = new Set();
  const masques = {};
  for (const l of LISTES_SAUVEGARDE) {
    const brut = p.masques[l] ?? [];
    if (!Array.isArray(brut)) throw new Error(`liste « ${l} » illisible`);
    // Un titre n'est que dans une liste : la première rencontrée l'emporte.
    masques[l] = brut.filter((x) => typeof x?.cle === "string" && CLE_TITRE.test(x.cle) && !vus.has(x.cle) && vus.add(x.cle))
      .map((x) => ({ cle: x.cle, titre: String(x.titre ?? "").slice(0, 300) }));
  }
  const ids = new Set();
  const series_suivies = p.series_suivies
    .filter((s) => Number.isInteger(s?.id) && s.id > 0 && !ids.has(s.id) && ids.add(s.id))
    .map((s) => ({ id: s.id, nom: String(s.nom ?? "").slice(0, 300) }));
  const etats_vus = objet(p.etats_vus)
    ? Object.fromEntries(Object.entries(p.etats_vus).filter(([k, v]) => ids.has(Number(k)) && typeof v === "string"))
    : {};
  const reglages = {};
  if (objet(p.reglages)) {
    for (const [k, v] of Object.entries(p.reglages)) {
      const modeles = { ...ANCIENS_REGLAGES, ...REGLAGES_DEFAUT };
      if (!(k in modeles)) continue;
      const attendu = modeles[k];
      if (Array.isArray(attendu) ? Array.isArray(v) && v.every(Number.isInteger) : typeof v === typeof attendu) reglages[k] = v;
    }
  }
  // Choix d'affichage (onglets, filtres) : sans risque, repris tels quels.
  const affichage = objet(d.affichage) ? d.affichage : {};
  const date = typeof d.exporte_le === "string" && !Number.isNaN(Date.parse(d.exporte_le)) ? d.exporte_le : null;
  return { profil: { series_suivies, masques, reglages, etats_vus }, affichage, exporte_le: date };
}

/** Comptes affichés avant d'écraser : séries suivies et titres de chaque liste. */
export function resumeProfil(profil) {
  return {
    series: profil.series_suivies?.length || 0,
    ...Object.fromEntries(LISTES_SAUVEGARDE.map((l) => [l, profil.masques?.[l]?.length || 0])),
  };
}
