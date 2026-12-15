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

const item = (x) => ({ type: "movie", id: 1, titre: "T", genres: [28], plateformes: [8], pays: ["US"], langue: "en", note: 7, votes: 10, duree: 120, ...x });
const criteres = (x = {}) => ({ texte: "", plateformes: new Set([8]), genres: new Set(["action"]), origines: new Set(L.ORIGINES.map((o) => o.cle)), type: "tous", tri: "populaire", revoir: false, ...x });
const sansMasque = { pas_pour_nous: new Set(), deja_vus: new Set(), a_voir: new Set(), a_revoir: new Set() };

test("exclusions des plateformes", () => {
  const r = L.REGLAGES_DEFAUT;
  assert.equal(L.raisonExclusion(item({ genres: [16, 28] }), r), "animation");
  assert.equal(L.raisonExclusion(item({ ado: true }), r), "ados");
  assert.equal(L.raisonExclusion(item({ langue: "ko" }), r), "asiatique");
  assert.equal(L.raisonExclusion(item({ duree: 170 }), { duree_max: 150 }), "durée");
  assert.equal(L.raisonExclusion(item({ type: "tv", duree: 170 }), { duree_max: 150 }), null);
  assert.equal(L.raisonExclusion(item({ genres: [16] }), { exclure_animation: false }), null);
});

test("filtrage du catalogue", () => {
  const items = [item({ id: 1, votes: 5 }), item({ id: 2, votes: 9, genres: [35] }), item({ id: 3, votes: 7, plateformes: [119] }), item({ id: 4, votes: 8, pays: ["FR"] })];
  assert.deepEqual(L.filtrerCatalogue(items, criteres(), {}, sansMasque).map((x) => x.id), [4, 1]);
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ origines: new Set(["FR"]) }), {}, sansMasque).map((x) => x.id), [4]);
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ plateformes: new Set() }), {}, sansMasque), []);
  const masques = { pas_pour_nous: new Set(["movie:4"]), deja_vus: new Set(["movie:1"]), a_voir: new Set(["movie:3"]), a_revoir: new Set(["movie:2"]) };
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ revoir: "a_revoir" }), {}, masques).map((x) => x.id), [2]);
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ revoir: "a_voir" }), {}, masques).map((x) => x.id), [3]);
  assert.deepEqual(L.filtrerCatalogue(items, criteres(), {}, masques).map((x) => x.id), []);
  // « À revoir » : seulement cette liste, sans filtre de genre ni exclusion.
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ revoir: true }), L.REGLAGES_DEFAUT, masques).map((x) => x.id), [2]);
  // Hors filtre, un titre « À revoir » disparaît des résultats comme les autres listes.
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ genres: new Set(["comedie"]) }), {}, masques).map((x) => x.id), []);
  // La recherche par titre ignore les genres cochés.
  assert.deepEqual(L.filtrerCatalogue(items, criteres({ texte: "t" }), {}, sansMasque).map((x) => x.id), [2, 4, 1]);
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
