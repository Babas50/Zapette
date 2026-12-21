// Tests des fonctions pures de l'appli. Lancer : node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../app/js/logique.js";

test("heures de Paris, hiver et été", () => {
  assert.equal(L.instantParis("2026-12-15", 21, 10).toISOString(), "2026-12-15T20:10:00.000Z");
  assert.equal(L.instantParis("2026-07-14", 21, 0).toISOString(), "2026-07-14T19:00:00.000Z");
  assert.equal(L.jourParis(new Date("2026-12-15T23:30:00Z")), "2026-12-16");
  assert.equal(L.ajouterJours("2026-12-31", 1), "2027-01-01");
  assert.equal(L.jourLong("2026-12-15"), "Mardi 15 décembre");
  assert.equal(L.duree(95), "1 h 35");
});

function index() {
  const p = (chaine, debut, fin, titre, categorie = "Film") => ({ chaine, debut, fin, titre, categorie, duree: (new Date(fin) - new Date(debut)) / 60000 });
  return L.indexerProgrammes({
    chaines: [{ id: "TF1.fr", nom: "TF1", ordre: 1 }, { id: "France2.fr", nom: "France 2", ordre: 2 }, { id: "Gulli.fr", nom: "Gulli", ordre: 3 }],
    programmes: [
      p("TF1.fr", "2026-12-15T20:45:00+01:00", "2026-12-15T21:10:00+01:00", "Court"),
      p("TF1.fr", "2026-12-15T21:10:00+01:00", "2026-12-15T23:45:00+01:00", "Avengers"),
      p("France2.fr", "2026-12-15T21:05:00+01:00", "2026-12-15T22:00:00+01:00", "Série", "Série policière"),
      p("Gulli.fr", "2026-12-15T21:00:00+01:00", "2026-12-15T22:00:00+01:00", "Dessin", "Dessin animé"),
    ],
  });
}

test("soirée, en cours, recherche TNT sans exclusion", () => {
  const i = index();
  assert.deepEqual(L.soiree(i, "2026-12-15").map((x) => x.programme.titre), ["Avengers", "Série", "Dessin"]);
  const maintenant = new Date("2026-12-15T21:30:00+01:00");
  assert.deepEqual(L.enCours(i, maintenant).map((x) => x.programme.titre), ["Avengers", "Série", "Dessin"]);
  assert.equal(L.rechercherTnt(i, { texte: "dessin" }, maintenant).length, 1);
  assert.deepEqual(L.rechercherTnt(i, { replay: true, texte: "" }, maintenant).map((x) => x.chaine.id).sort(), ["France2.fr", "Gulli.fr", "TF1.fr", "TF1.fr"]);
  assert.equal(L.familleCategorie("Série Policière"), "Série");
  assert.equal(L.familleCategorie("Dessin animé"), "Jeunesse");
  assert.equal(L.replayDe("W9.fr").nom, "M6+");
});

test("recherche TNT : mots dans tout ordre, générique, programmes passés", () => {
  const p = (debut, fin, titre, x = {}) => ({ chaine: "TF1.fr", debut, fin, titre, categorie: "Série", duree: 60, ...x });
  const i = L.indexerProgrammes({
    chaines: [{ id: "TF1.fr", nom: "TF1", ordre: 1 }],
    programmes: [
      p("2026-12-15T09:00:00+01:00", "2026-12-15T10:00:00+01:00", "Hier matin"),
      p("2026-12-16T13:55:00+01:00", "2026-12-16T14:40:00+01:00", "Les Feux de l'amour"),
      p("2026-12-16T21:10:00+01:00", "2026-12-16T23:00:00+01:00", "Un film", { categorie: "Film policier", acteurs: ["Jean Réno"], realisateurs: ["Luc Besson"] }),
      p("2026-12-16T08:00:00+01:00", "2026-12-16T09:00:00+01:00", "Télématin", { categorie: "Magazine" }),
      p("2026-12-16T07:00:00+01:00", "2026-12-16T08:00:00+01:00", "Télématin", { categorie: "Magazine" }),
    ],
  });
  const maintenant = new Date("2026-12-16T12:00:00+01:00");
  const depuis = L.instantParis("2026-12-16", 0);
  const titres = (f) => L.rechercherTnt(i, f, maintenant, depuis).map((r) => `${r.programme.titre}${r.passe ? " (passé)" : ""}`);
  assert.deepEqual(titres({ texte: "amour feux" }), ["Les Feux de l'amour"]);
  assert.deepEqual(titres({ texte: "jean reno" }), ["Un film"]);
  assert.deepEqual(titres({ texte: "besson" }), ["Un film"]);
  assert.deepEqual(titres({ texte: "policier" }), ["Un film"]);
  assert.deepEqual(titres({ texte: "TELEMATIN" }), ["Télématin (passé)", "Télématin (passé)"]);
  assert.deepEqual(L.rechercherTnt(i, { texte: "telematin" }, maintenant, depuis).map((r) => r.programme.debut.slice(11, 16)), ["08:00", "07:00"]);
  assert.deepEqual(titres({ texte: "hier" }), []);
  assert.deepEqual(titres({ texte: "feux", famille: "Film" }), []);
  assert.deepEqual(L.personnesTrouvees(i.parChaine.get("TF1.fr").find((x) => x.acteurs), "reno"), ["Jean Réno"]);
});

const item = (x) => ({ type: "movie", id: 1, titre: "T", genres: [28], plateformes: [8], pays: ["US"], langue: "en", note: 7, votes: 10, duree: 120, ...x });
const criteres = (x = {}) => ({ texte: "", plateformes: new Set([8]), genres: new Set(["action"]), types: new Set(["movie", "tv"]), acces: new Set(["abo"]), nouveautes: 0, tri: "populaire", listes: new Set(), ...x });
const sansMasque = { pas_pour_nous: new Set(), deja_vus: new Set(), a_voir: new Set(), a_revoir: new Set() };

test("genres bloquants, note et durée", () => {
  const r = L.REGLAGES_DEFAUT;
  const defaut = new Set(L.GENRES_DEFAUT);
  // Animation décochée par défaut : cachée même avec un genre coché.
  assert.equal(L.raisonExclusion(item({ genres: [16, 28] }), r, defaut), "animation");
  assert.equal(L.raisonExclusion(item({ genres: [16, 28] }), r, new Set([...defaut, "animation"])), null);
  assert.equal(L.raisonExclusion(item({ type: "tv", genres: [10762, 18] }), r, defaut), "séries pour enfants");
  assert.equal(L.raisonExclusion(item({ type: "tv", genres: [10763] }), r, defaut), "talk-show et info");
  // Familial et Feuilleton sont des genres ordinaires : jamais bloquants.
  assert.equal(L.raisonExclusion(item({ genres: [10751, 28] }), r, defaut), null);
  assert.equal(L.raisonExclusion(item({ type: "tv", genres: [10766, 18] }), r, defaut), null);
  // Note minimum 6,5 par défaut ; durée maximum des films seulement.
  assert.equal(L.raisonExclusion(item({ note: 6.4 }), r), "note");
  assert.equal(L.raisonExclusion(item({ note: 6.4 }), { note_min: 6 }), null);
  assert.equal(L.raisonExclusion(item({ duree: 170 }), { duree_max: 150 }), "durée");
  assert.equal(L.raisonExclusion(item({ type: "tv", duree: 170 }), { duree_max: 150 }), null);
});

test("anciens réglages convertis en genres", () => {
  // Réglages par défaut d'avant : animation, jeunesse, téléréalité, talk-show cachés.
  assert.deepEqual(L.migrerGenres(undefined, {}), L.GENRES_DEFAUT);
  // Animation montrée, Horreur exclue à la main, genres d'avant gardés.
  assert.deepEqual(L.migrerGenres(["action", "horreur", "thriller"], { exclure_animation: false, genres_exclus: [27, 10764, 10767] }), ["action", "thriller", "animation"]);
  // Téléréalité et talk-show plus exclus : cochés.
  assert.deepEqual(L.migrerGenres(["drame"], { genres_exclus: [] }), ["drame", "telerealite", "talkshow"]);
  // Une clé inconnue est ignorée.
  assert.deepEqual(L.migrerGenres(["inconnu", "drame"], {}), ["drame"]);
});

test("filtrage du catalogue", () => {
  const items = [item({ id: 1, votes: 5 }), item({ id: 2, votes: 9, genres: [35] }), item({ id: 3, votes: 7, plateformes: [119] }), item({ id: 4, votes: 8, pays: ["FR"] })];
  assert.deepEqual(L.filtrerCatalogue(items, criteres(), {}, sansMasque).map((x) => x.id), [4, 1]);
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ plateformes: new Set() }), {}, sansMasque), []);
  const tous = [item({ id: 1, votes: 4 }), item({ id: 2, votes: 3 }), item({ id: 3, votes: 2 }), item({ id: 4, votes: 1 })];
  const masques = { pas_pour_nous: new Set(["movie:4"]), deja_vus: new Set(["movie:1"]), a_voir: new Set(["movie:3"]), a_revoir: new Set(["movie:2"]) };
  // Par défaut, les titres des quatre listes sont cachés.
  assert.deepEqual(L.filtrerCatalogue(tous, criteres(), {}, masques).map((x) => x.id), []);
  // « Montrer aussi » : les listes cochées reviennent, avec les mêmes filtres que les autres.
  assert.deepEqual(L.filtrerCatalogue(tous, criteres({ listes: new Set(["a_voir", "deja_vus"]) }), {}, masques).map((x) => x.id), [1, 3]);
  assert.deepEqual(L.filtrerCatalogue(tous, criteres({ listes: new Set(["a_voir"]), genres: new Set(["comedie"]) }), {}, masques).map((x) => x.id), []);
  // Séries suivies : cachées comme une cinquième liste, sauf si demandées.
  const series = [item({ id: 8, type: "tv", votes: 2 }), item({ id: 9, type: "tv", votes: 1 })];
  const avecSuivies = { ...sansMasque, suivies: new Set(["tv:8"]) };
  assert.deepEqual(L.filtrerCatalogue(series, criteres(), {}, avecSuivies).map((x) => x.id), [9]);
  assert.deepEqual(L.filtrerCatalogue(series, criteres({ listes: new Set(["suivies"]) }), {}, avecSuivies).map((x) => x.id), [8, 9]);
  assert.equal(L.listeDuTitre("tv:8", { ...avecSuivies, a_voir: new Set(["tv:8"]) }), "a_voir");
  assert.equal(L.listeDuTitre("movie:1", masques), "deja_vus");
  assert.equal(L.listeDuTitre("movie:9", masques), null);
  // Recherche par titre : on retrouve les titres rangés dans une liste.
  const nommes = [item({ id: 1, titre: "Dune" }), item({ id: 5, titre: "Dune : deuxième partie" })];
  assert.deepEqual(L.titresEnListe(nommes, "dune", masques).map((x) => [x.item.id, x.liste]), [[1, "deja_vus"]]);
  assert.deepEqual(L.titresEnListe(nommes, "", masques), []);
  // La recherche par titre ignore les genres cochés, sauf les genres bloquants.
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ texte: "t" }), {}, sansMasque).map((x) => x.id), [2, 4, 1]);
  const anime = [item({ id: 7, titre: "Coco", genres: [16, 12] })];
  assert.deepEqual(L.filtrerCatalogue(anime, criteres({ genres: new Set(["aventure"]) }), {}, sansMasque), []);
  assert.deepEqual(L.filtrerCatalogue(anime, criteres({ texte: "coco", genres: new Set(["aventure"]) }), {}, sansMasque), []);
  assert.deepEqual(L.filtrerCatalogue(anime, criteres({ genres: new Set(["aventure", "animation"]) }), {}, sansMasque).map((x) => x.id), [7]);
});

test("films et séries, accès, nouveautés", () => {
  const items = [
    item({ id: 1, votes: 9 }),
    item({ id: 2, votes: 8, type: "tv" }),
    item({ id: 3, votes: 7, plateformes: undefined, location: [2] }),
    item({ id: 4, votes: 6, plateformes: undefined, achat: [10] }),
    item({ id: 5, votes: 5, plateformes: [119], location: [2] }),
    item({ id: 6, votes: 4, arrivees: { 8: "2026-12-14" } }),
    item({ id: 7, votes: 3, arrivees: { 8: "2026-11-30" } }),
    item({ id: 8, votes: 2, plateformes: [119], arrivees: { 119: "2026-12-16" } }),
  ];
  const ids = (x) => L.filtrerCatalogue(items, criteres(x), {}, sansMasque, new Date("2026-12-17T10:00:00Z")).map((i) => i.id);
  assert.deepEqual(ids(), [1, 2, 6, 7]);
  assert.deepEqual(ids({ types: new Set(["tv"]) }), [2]);
  assert.deepEqual(ids({ types: new Set() }), []);
  assert.deepEqual(ids({ acces: new Set(["location"]) }), [3, 5]);
  assert.deepEqual(ids({ acces: new Set(["abo", "achat"]) }), [1, 2, 4, 6, 7]);
  assert.deepEqual(ids({ acces: new Set() }), []);
  // Nouveautés : arrivées sur une plateforme cochée, la plus récente d'abord.
  assert.deepEqual(ids({ nouveautes: 7 }), [6]);
  assert.deepEqual(ids({ nouveautes: 30 }), [6, 7]);
  assert.deepEqual(ids({ nouveautes: 30, plateformes: new Set([8, 119]) }), [8, 6, 7]);
});

test("filtre par année de sortie", () => {
  const items = [item({ id: 1, votes: 5, annee: 2026 }), item({ id: 2, votes: 4, annee: 2021 }), item({ id: 3, votes: 3, annee: 2020 }), item({ id: 4, votes: 2, type: "tv", annee: 1994 }), item({ id: 5, votes: 1, annee: undefined })];
  const ids = (annees, date = "2026-12-21T10:00:00Z", x = {}) => L.filtrerCatalogue(items, criteres({ annees, ...x }), {}, sansMasque, new Date(date)).map((i) => i.id);
  assert.deepEqual(ids(null), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids({ moins: 5 }), [1, 2]);
  // La limite suit l'année en cours, à l'heure de Paris.
  assert.deepEqual(ids({ moins: 5 }, "2026-12-31T23:30:00Z"), [1]);
  assert.deepEqual(ids({ de: 1994, a: 2020 }), [3, 4]);
  assert.deepEqual(ids({ de: 1994, a: 1994 }), [4]);
  // Aussi pour une recherche par titre, avec la raison.
  assert.deepEqual(ids({ moins: 5 }, undefined, { texte: "t" }), [1, 2]);
  assert.equal(L.raisonExclusion(items[2], {}, undefined, { de: 2021, a: 2026 }), "année de sortie");
  assert.equal(L.libelleAnnees(null), "");
  assert.equal(L.libelleAnnees({ moins: 1 }), "Moins de 1 an");
  assert.equal(L.libelleAnnees({ moins: 5 }), "Moins de 5 ans");
  assert.equal(L.libelleAnnees({ de: 1990, a: 2005 }), "1990 à 2005");
  assert.equal(L.libelleAnnees({ de: 1994, a: 1994 }), "1994");
  // Valeur enregistrée ou importée : tout ce qui est inattendu est ignoré.
  assert.deepEqual(L.lireAnnees({ moins: 10 }), { moins: 10 });
  assert.deepEqual(L.lireAnnees({ de: 1990, a: 2005 }), { de: 1990, a: 2005 });
  for (const v of [undefined, null, 5, "x", { moins: 3 }, { de: 2005, a: 1990 }, { de: "1990", a: 2005 }, { de: 1, a: 999999999 }]) assert.equal(L.lireAnnees(v), null);
});

test("libellés des séries", () => {
  const maintenant = new Date("2026-12-15T12:00:00Z");
  assert.equal(L.libelleEtat({ code: "annoncee", saison: 3, date: "2027-06-21" }, maintenant).ligne, "Saison 3 annoncée · 21 juin 2027");
  assert.equal(L.libelleEtat({ code: "en_cours", saison: 4, date: "2026-12-18", episode: 10, nb_episodes: 10 }, maintenant).detail, "Dernier épisode (finale) le 18 déc.");
  assert.match(L.libelleEtat({ code: "attente", depuis: "2026-07-01" }, maintenant).detail, /5 mois/);
  assert.equal(L.idDepuisLien("https://www.themoviedb.org/tv/106379-fallout"), 106379);
  assert.equal(L.idDepuisLien("Fallout"), null);
  assert.ok(L.filtreEtat("annulee", "arretees"));
});

test("sauvegarde : lecture, nettoyage et refus", () => {
  const fichier = {
    application: "Zapette", version: 1, exporte_le: "2026-12-16T08:00:00.000Z",
    profil: {
      series_suivies: [{ id: 1399, nom: "Série A" }, { id: 1399, nom: "doublon" }, { id: "x" }],
      masques: {
        pas_pour_nous: [{ cle: "movie:1", titre: "Film 1" }, { cle: "pirate", titre: "?" }],
        deja_vus: [{ cle: "movie:1", titre: "doublon d'une autre liste" }, { cle: "tv:2", titre: "Série 2" }],
        a_voir: [{ cle: "movie:3", titre: "Film 3" }],
      },
      reglages: { exclure_animation: false, note_min: 6.5, genres_exclus: [16], inconnu: 1, duree_max: "120" },
      etats_vus: { 1399: "annoncee|3|2027-01-01", 42: "x" },
    },
    affichage: { rubrique: "series", recherche: { texte: "" } },
  };
  const s = L.lireSauvegarde("﻿" + JSON.stringify(fichier));
  assert.deepEqual(s.profil.series_suivies, [{ id: 1399, nom: "Série A" }]);
  assert.deepEqual(s.profil.masques.pas_pour_nous, [{ cle: "movie:1", titre: "Film 1" }]);
  assert.deepEqual(s.profil.masques.deja_vus, [{ cle: "tv:2", titre: "Série 2" }]);
  assert.deepEqual(s.profil.masques.a_revoir, []);
  assert.deepEqual(s.profil.reglages, { exclure_animation: false, note_min: 6.5, genres_exclus: [16] });
  assert.deepEqual(s.profil.etats_vus, { 1399: "annoncee|3|2027-01-01" });
  assert.equal(s.affichage.rubrique, "series");
  assert.equal(s.exporte_le, "2026-12-16T08:00:00.000Z");
  assert.deepEqual(L.resumeProfil(s.profil), { series: 1, pas_pour_nous: 1, deja_vus: 1, a_voir: 1, a_revoir: 0 });

  for (const mauvais of ["pas du json", "{}", "[]", JSON.stringify({ application: "Autre", version: 1, profil: fichier.profil }),
    JSON.stringify({ application: "Zapette", version: 1, profil: { masques: {} } })]) {
    assert.throws(() => L.lireSauvegarde(mauvais), /pas une sauvegarde Zapette/);
  }
  assert.throws(() => L.lireSauvegarde(JSON.stringify({ ...fichier, version: 2 })), /plus récente/);
  assert.throws(() => L.lireSauvegarde(JSON.stringify({ ...fichier, profil: { ...fichier.profil, masques: { a_voir: "x" } } })), /illisible/);
  assert.equal(L.nomSauvegarde(new Date("2026-12-15T23:30:00Z"), "txt"), "zapette-profil-2026-12-16.txt");
});
