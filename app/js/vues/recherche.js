// Onglet « Recherche » : plateformes de streaming, avec les exclusions et les quatre listes.
import { LISTES_PASTILLES, NOMS_LISTES, basculerMasque, basculerSuivi, donnees, listeDe, local, masques, modifier, preferences, sauverLocal, suivie } from "../etat.js";
import {
  ACCES, arriveeSur, cleItem, dateFr, filtrerCatalogue, GENRES, heureParis, jourParis, libelleEtat, NOMS_GENRES, NOTES, noteFr, NOUVEAUTES,
  ORIGINES, PAYS_COURTS, raisonExclusion, REGLAGES_DEFAUT, titresEnListe, TYPES,
} from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied, toast } from "../ui.js";

const PAR_PAGE = 30;

function criteres(catalogue) {
  const c = local.recherche || {};
  const ids = catalogue.plateformes.map((p) => p.id);
  return {
    texte: c.texte || "",
    plateformes: new Set(ids.filter((p) => !(c.plateformes_off || []).includes(p))),
    tous: ids,
    genres: new Set(c.genres || GENRES.filter((g) => g.defaut).map((g) => g.cle)),
    origines: new Set(c.origines || ORIGINES.map((o) => o.cle)),
    // Ancien choix unique Tout / Films / Séries repris s'il existe.
    types: new Set(c.types || (c.type && c.type !== "tous" ? [c.type] : TYPES.map((t) => t.cle))),
    acces: new Set(c.acces || ["abo"]),
    nouveautes: [7, 30].includes(c.nouveautes) ? c.nouveautes : 0,
    tri: c.tri || "populaire",
    revoir: c.revoir === true ? "a_revoir" : LISTES_PASTILLES.includes(c.revoir) ? c.revoir : false,
  };
}

function sauverCriteres(c) {
  local.recherche = {
    ...c, plateformes: undefined, tous: undefined, type: undefined, plateformes_off: c.tous.filter((p) => !c.plateformes.has(p)),
    genres: [...c.genres], origines: [...c.origines], types: [...c.types], acces: [...c.acces],
  };
  sauverLocal();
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
function boutonsListes(item, icones = true) {
  const l = listeDe(item);
  const b = (cle, nom, ic) => `<button class="bouton" data-a="${cle}" aria-pressed="${l === cle}"${l === cle ? ' style="border-color:var(--accent);color:var(--accent)"' : ""}>${icones ? `${icone(ic, 16)} ` : ""}${nom}</button>`;
  return b("pas_pour_nous", "Pas pour moi", "non") + b("deja_vus", "Déjà vu", "oeil") + b("a_voir", "À voir", "plus") + b("a_revoir", "À revoir", "plus");
}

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
  let ouvert = null;
  let limite = PAR_PAGE;

  page.innerHTML = `
    <div><h1>Recherche</h1><p class="sous-titre">Plateformes de streaming</p></div>
    <label class="champ">${icone("loupe")}<span class="sr">Rechercher un titre</span>
      <input type="search" placeholder="Un titre de film ou de série" value="${e(c.texte)}" enterkeyhint="search"></label>
    <div class="filtres"></div>
    <div class="pastilles" role="group" aria-label="Listes et tri">
      ${LISTES_PASTILLES.map((l) => `<button class="pastille" data-revoir="${l}">${NOMS_LISTES[l]}</button>`).join("")}
      <select data-tri aria-label="Trier par" style="min-height:38px;border-radius:999px"><option value="populaire">Populaires</option><option value="note">Mieux notés</option><option value="recent">Plus récents</option></select>
    </div>
    <p class="note rappel"></p>
    <div class="resultats liste"></div>
    ${pied([`Catalogue mis à jour le ${dateFr(jourParis(new Date(catalogue.genere_le)))} à ${heureParis(new Date(catalogue.genere_le))}.`, ...catalogue.attribution])}`;

  const filtres = page.querySelector(".filtres");
  const resultats = page.querySelector(".resultats");
  page.querySelector("[data-tri]").value = c.tri;

  // Animation et jeunesse : gardés dans le profil (mêmes clés qu'avant), réglés ici.
  const reglagesMasquer = () => ({ ...REGLAGES_DEFAUT, ...preferences().reglages });
  const masquer = new Set([reglagesMasquer().exclure_animation && "animation", reglagesMasquer().exclure_jeunesse && "jeunesse"].filter(Boolean));
  const sauverMasquer = () => modifier((p) => { p.reglages.exclure_animation = masquer.has("animation"); p.reglages.exclure_jeunesse = masquer.has("jeunesse"); });

  const noteMin = () => ({ ...REGLAGES_DEFAUT, ...preferences().reglages }).note_min;
  const boutiques = (catalogue.boutiques || []).map((b) => b.nom).join(", ");
  const depuis = catalogue.nouveautes_depuis ? dateFr(catalogue.nouveautes_depuis) : null;

  // Filtres à cases (ensemble) ou à choix unique (lire, ecrire).
  const definitions = [
    {
      cle: "plateformes", nom: "Mes plateformes",
      options: catalogue.plateformes.map((p) => ({ v: p.id, nom: p.nom })),
      ensemble: c.plateformes,
      note: "Cochez vos abonnements : les titres des autres plateformes sont masqués. Pour ajouter un service absent de la liste, il faut l'ajouter dans le fichier config/zapette.json du dépôt.",
    },
    { cle: "types", nom: "Films et séries", options: TYPES.map((t) => ({ v: t.cle, nom: t.nom })), ensemble: c.types, tous: "Films et séries" },
    {
      cle: "acces", nom: "Accès", options: ACCES.map((a) => ({ v: a.cle, nom: a.nom })), ensemble: c.acces, tous: "Tous",
      note: `Location et achat : ${boutiques || "aucune boutique"}, sans les prix. Les plateformes cochées ne s'appliquent qu'à l'abonnement.`,
    },
    {
      cle: "nouveautes", nom: "Nouveautés", options: NOUVEAUTES,
      lire: () => c.nouveautes, ecrire: (v) => { c.nouveautes = v; sauverCriteres(c); },
      note: `Titres arrivés sur vos plateformes d'abonnement. TMDB ne donne pas la date d'arrivée : Zapette la relève chaque nuit${depuis ? ` depuis le ${depuis}` : ""}. Un titre ancien qui devient populaire peut être compté comme arrivé.`,
    },
    {
      cle: "note", nom: "Note TMDB", options: NOTES.map((n) => ({ v: n, nom: noteFr(n) })),
      lire: noteMin, ecrire: (v) => modifier((p) => { p.reglages.note_min = v; }),
      note: "Note minimum des spectateurs TMDB, sur 10.",
    },
    { cle: "genres", nom: "Genres", options: GENRES.map((g) => ({ v: g.cle, nom: g.nom })), ensemble: c.genres },
    {
      cle: "masquer", nom: "Animation et jeunesse",
      options: [{ v: "animation", nom: "Masquer l'animation et les dessins animés" }, { v: "jeunesse", nom: "Masquer les séries pour enfants" }],
      ensemble: masquer, sauver: sauverMasquer, tous: "Masquées", aucun: "Affichées", resume: () => (masquer.has("animation") ? "Animation masquée" : "Jeunesse masquée"),
      note: "Cochées par défaut. Les films familiaux ne sont plus masqués. Le réglage Animation vaut aussi pour les sorties en salles de l'onglet Actus.",
    },
    { cle: "origines", nom: "Origine", options: ORIGINES.map((o) => ({ v: o.cle, nom: o.nom })), ensemble: c.origines },
  ];

  function resume(d) {
    if (d.lire) return d.options.find((o) => o.v === d.lire())?.nom || "";
    if (d.ensemble.size === d.options.length) return d.tous || "Toutes";
    if (!d.ensemble.size) return d.aucun || "Aucune";
    if (d.resume) return d.resume();
    return d.options.filter((o) => d.ensemble.has(o.v)).map((o) => o.nom).join(", ");
  }

  function choixUnique(d, bloc) {
    const zone = html(`<div class="cases" role="radiogroup" aria-label="${e(d.nom)}"></div>`);
    for (const o of d.options) {
      const l = html(`<label class="case"><input type="radio" name="f-${d.cle}" ${d.lire() === o.v ? "checked" : ""}> ${e(o.nom)}</label>`);
      l.querySelector("input").addEventListener("change", () => {
        d.ecrire(o.v);
        bloc.querySelector(".resume").textContent = resume(d);
        limite = PAR_PAGE;
        dessinerResultats();
      });
      zone.append(l);
    }
    if (d.note) zone.append(html(`<p class="note" style="margin-top:8px">${e(d.note)}</p>`));
    return zone;
  }

  const sauver = (d) => (d.sauver ? d.sauver() : sauverCriteres(c));

  function dessinerFiltres() {
    filtres.innerHTML = "";
    for (const d of definitions) {
      const bloc = html(`<div class="filtre" data-ouvert="${ouvert === d.cle}">
        <button aria-expanded="${ouvert === d.cle}"><span class="nom">${e(d.nom)}</span><span class="resume">${e(resume(d))}</span>${icone("chevron", 18)}</button>
      </div>`);
      bloc.firstElementChild.addEventListener("click", () => { ouvert = ouvert === d.cle ? null : d.cle; dessinerFiltres(); dessinerResultats(); });
      if (ouvert === d.cle && d.lire) bloc.append(choixUnique(d, bloc));
      else if (ouvert === d.cle) {
        const cases = html(`<div class="cases"></div>`);
        for (const o of d.options) {
          const l = html(`<label class="case"><input type="checkbox" ${d.ensemble.has(o.v) ? "checked" : ""}> ${e(o.nom)}</label>`);
          l.querySelector("input").addEventListener("change", (ev) => {
            ev.target.checked ? d.ensemble.add(o.v) : d.ensemble.delete(o.v);
            sauver(d);
            bloc.querySelector(".resume").textContent = resume(d);
            limite = PAR_PAGE;
            dessinerResultats();
          });
          cases.append(l);
        }
        const tout = html(`<div class="actions"><button class="bouton">Tout cocher</button><button class="bouton">Tout décocher</button></div>`);
        tout.children[0].addEventListener("click", () => { d.options.forEach((o) => d.ensemble.add(o.v)); sauver(d); dessinerFiltres(); dessinerResultats(); });
        tout.children[1].addEventListener("click", () => { d.ensemble.clear(); sauver(d); dessinerFiltres(); dessinerResultats(); });
        cases.append(tout);
        if (d.note) cases.append(html(`<p class="note" style="margin-top:8px">${e(d.note)}</p>`));
        bloc.append(cases);
      }
      filtres.append(bloc);
    }
  }

  function dessinerResultats() {
    for (const b of page.querySelectorAll("[data-revoir]")) b.setAttribute("aria-pressed", String(b.dataset.revoir === c.revoir));
    const r = preferences().reglages;
    // Titres cherchés mais rangés dans une liste : on dit où ils sont.
    const enListe = c.texte && !c.revoir ? titresEnListe(catalogue.items, c.texte, masques()) : [];
    const ligneListes = enListe.length
      ? ` Dans vos listes : ${enListe.slice(0, 3).map((x) => `« ${e(x.item.titre)} » (${e(NOMS_LISTES[x.liste])})`).join(", ")}${enListe.length > 3 ? ` et ${enListe.length - 3} autre${enListe.length > 4 ? "s" : ""}` : ""}. Touchez la pastille de la liste pour le voir.`
      : "";
    page.querySelector(".rappel").innerHTML = c.revoir
      ? `Liste ${e(NOMS_LISTES[c.revoir])} seule, sans filtres de genre ni exclusions. Touchez à nouveau la pastille pour revenir à la recherche.`
      : `Les titres de vos quatre listes sont cachés : une pastille affiche sa liste.${ligneListes} TNT et replay : <a href="#/guide">Guide, puis Rechercher</a>.${c.texte ? " La recherche par titre ignore les genres." : ""}`;

    const liste = filtrerCatalogue(catalogue.items, c, r, masques());
    resultats.innerHTML = "";
    if (ouvert) {
      const voir = html(`<button class="bouton plein large">Voir ${liste.length} résultat${liste.length > 1 ? "s" : ""}</button>`);
      voir.addEventListener("click", () => { ouvert = null; dessinerFiltres(); dessinerResultats(); });
      resultats.append(voir);
      return;
    }
    if (!liste.length && c.revoir) {
      resultats.innerHTML = `<div class="vide">Aucun titre dans la liste ${e(NOMS_LISTES[c.revoir])}${c.types.size < 2 ? " pour ce type (filtre Films et séries)" : ""}.</div>`;
      return;
    }
    if (!liste.length) {
      const brut = c.texte ? catalogue.items.find((i) => (i.titre || "").toLowerCase().includes(c.texte.toLowerCase())) : null;
      const raison = brut ? raisonExclusion(brut, r) : null;
      resultats.innerHTML = `<div class="vide">Aucun résultat.${raison ? ` « ${e(brut.titre)} » est écarté par vos exclusions (${e(raison)}).` : ""}${c.texte ? " Le catalogue ne contient que les titres de vos plateformes et des boutiques de location ou d'achat (filtre Accès)." : ""}${c.nouveautes && !c.texte ? " Le filtre Nouveautés est actif." : ""}</div>`;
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
    const el = html(`<div class="carte" style="align-items:flex-start">
      <button class="sans-style" style="all:unset;cursor:pointer;flex:none" aria-label="Fiche de ${e(item.titre)}">${image(item.affiche, "")}</button>
      <div class="corps">
        <button style="all:unset;cursor:pointer;display:block"><div class="titre">${e(item.titre)}</div>
        <div class="meta">${e(ligneInfos(item))}${item.note ? ` · ${e(item.note.toFixed(1))}` : ""}</div>
        ${etat ? `<div class="meta">${item.nb_saisons ? `${e(item.nb_saisons)} saison${item.nb_saisons > 1 ? "s" : ""} · ` : ""}${e(etat.ligne)}</div>` : ""}
        ${c.nouveautes && arriveeSur(item, c.plateformes) ? `<div class="meta">${e(ligneArrivee(item, catalogue))}</div>` : ""}</button>
        <div class="etiquettes">${etiquettesAcces(item, catalogue, c.acces, c.plateformes)}</div>
        <div class="actions compactes">${boutonsListes(item, false)}</div>
      </div>
    </div>`);
    el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-a]");
      if (b) {
        const ajoute = basculerMasque(b.dataset.a, item);
        toast(messageListe(b.dataset.a, ajoute, item));
        // La carte quitte la liste affichée : ajoutée à une liste hors pastille,
        // ou sortie de la liste de la pastille active.
        if (c.revoir ? listeDe(item) !== c.revoir : ajoute) el.remove();
        else el.querySelector(".actions").innerHTML = boutonsListes(item, false);
        return;
      }
      if (ev.target.closest("button")) ficheTitre(item, catalogue, dessinerResultats);
    });
    return el;
  }

  page.querySelector("[data-tri]").addEventListener("change", (ev) => { c.tri = ev.target.value; sauverCriteres(c); dessinerResultats(); });
  for (const b of page.querySelectorAll("[data-revoir]")) {
    b.addEventListener("click", () => { c.revoir = c.revoir === b.dataset.revoir ? false : b.dataset.revoir; sauverCriteres(c); dessinerResultats(); });
  }
  let minuterie;
  page.querySelector("input[type=search]").addEventListener("input", (ev) => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { c.texte = ev.target.value; sauverCriteres(c); limite = PAR_PAGE; dessinerResultats(); }, 200);
  });

  dessinerFiltres();
  dessinerResultats();
}

export { cleItem };
