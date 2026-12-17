"""Tests du catalogue, du suivi des séries et des actus. Lancer : python -m unittest discover -s tests"""

import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import actus  # noqa: E402
import catalogue as cat  # noqa: E402

AUJOURDHUI = dt.date(2026, 12, 15)


def serie(statut="Returning Series", prochain=None, dernier=None, saisons=None):
    return {"statut": statut, "_prochain": prochain, "_dernier": dernier, "_saisons": saisons or []}


class EtatSerie(unittest.TestCase):
    def test_annulee_et_terminee(self):
        self.assertEqual(cat.etat_serie(serie("Canceled", dernier={"date": "2019-08-16", "saison": 2}), AUJOURDHUI)["code"], "annulee")
        self.assertEqual(cat.etat_serie(serie("Ended"), AUJOURDHUI)["code"], "terminee")

    def test_en_cours(self):
        # Tulsa King : saison 4 en cours, finale le 18 décembre
        e = cat.etat_serie(
            serie(
                prochain={"date": "2026-12-18", "saison": 4, "episode": 10},
                dernier={"date": "2026-12-11", "saison": 4, "episode": 9},
                saisons=[[1, "2022-11-13", 9], [4, "2026-10-01", 10]],
            ),
            AUJOURDHUI,
        )
        self.assertEqual(e["code"], "en_cours")
        self.assertEqual((e["saison"], e["date"], e["nb_episodes"]), (4, "2026-12-18", 10))

    def test_annoncee_par_prochain_episode(self):
        # The Rookie : saison 9, épisode 1 le 6 janvier
        e = cat.etat_serie(
            serie(prochain={"date": "2027-01-06", "saison": 9, "episode": 1}, dernier={"date": "2026-05-01", "saison": 8, "episode": 18}),
            AUJOURDHUI,
        )
        self.assertEqual((e["code"], e["saison"], e["date"]), ("annoncee", 9, "2027-01-06"))

    def test_annoncee_par_liste_des_saisons(self):
        # Fallout : « prochain épisode » vide, mais saison 3 datée
        e = cat.etat_serie(
            serie(dernier={"date": "2026-02-04", "saison": 2, "episode": 8}, saisons=[[1, "2024-04-10", 8], [2, "2025-12-17", 8], [3, "2027-06-21", None]]),
            AUJOURDHUI,
        )
        self.assertEqual((e["code"], e["saison"], e["date"]), ("annoncee", 3, "2027-06-21"))

    def test_annoncee_sans_date(self):
        e = cat.etat_serie(serie(dernier={"date": "2026-03-01", "saison": 2}, saisons=[[2, "2026-01-01", 8], [3, None, None]]), AUJOURDHUI)
        self.assertEqual((e["code"], e["date"]), ("annoncee", None))

    def test_en_attente(self):
        e = cat.etat_serie(serie(dernier={"date": "2026-04-15", "saison": 2}, saisons=[[1, "2025-03-04", 9], [2, "2026-03-04", 8]]), AUJOURDHUI)
        self.assertEqual(e, {"code": "attente", "depuis": "2026-04-15"})


class Reduction(unittest.TestCase):
    def test_film(self):
        item = cat.reduire(
            "movie",
            {
                "id": 603, "title": "Matrix", "original_title": "The Matrix", "release_date": "1999-03-30",
                "genres": [{"id": 28}, {"id": 878}], "runtime": 136, "production_countries": [{"iso_3166_1": "US"}],
                "original_language": "en", "vote_average": 8.2, "vote_count": 25000, "poster_path": "/a.jpg",
                "overview": "x" * 500, "keywords": {"keywords": [{"name": "Hacker"}]},
            },
        )
        self.assertEqual((item["annee"], item["duree"], item["pays"], item["genres"]), (1999, 136, ["US"], [28, 878]))
        self.assertNotIn("ado", item)
        self.assertLessEqual(len(item["resume"]), cat.RESUME_MAX)
        self.assertTrue(item["affiche"].endswith("/w185/a.jpg"))

    def test_serie(self):
        item = cat.reduire("tv", {"id": 1, "name": "Lycée", "first_air_date": "2020-01-01", "status": "Ended"})
        self.assertEqual(item["statut"], "Ended")


class Arrivees(unittest.TestCase):
    def test_premier_releve_sans_nouveaute(self):
        r = cat.suivre_arrivees(None, {"movie:1": {"abo": {8}}}, dt.date(2026, 12, 17))
        self.assertEqual(r, {"debut": "2026-12-17", "titres": {"movie:1": {"8": [None, "2026-12-17"]}}})
        self.assertEqual(cat.arrivees_recentes(r, "movie:1", {8}, dt.date(2026, 12, 17)), {})

    def test_arrivee_puis_retour(self):
        j1, j2, j3 = dt.date(2026, 12, 17), dt.date(2026, 12, 18), dt.date(2027, 1, 10)
        r = cat.suivre_arrivees(None, {"movie:1": {"abo": {8}}}, j1)
        # Le lendemain : le film passe aussi sur Prime, une série arrive ; location ignorée.
        r = cat.suivre_arrivees(r, {"movie:1": {"abo": {8, 119}}, "tv:2": {"abo": {8}}, "movie:3": {"location": {2}}}, j2)
        self.assertEqual(cat.arrivees_recentes(r, "movie:1", {8, 119}, j2), {"119": "2026-12-18"})
        self.assertEqual(cat.arrivees_recentes(r, "tv:2", {8}, j2), {"8": "2026-12-18"})
        self.assertNotIn("movie:3", r["titres"])
        # Absente quelques semaines puis revenue : garde sa date d'arrivée.
        r = cat.suivre_arrivees(r, {"tv:2": {"abo": {8}}}, j3)
        self.assertEqual(r["titres"]["tv:2"]["8"], ["2026-12-18", "2027-01-10"])
        self.assertEqual(cat.arrivees_recentes(r, "tv:2", {8}, j3), {"8": "2026-12-18"})
        self.assertEqual(cat.arrivees_recentes(r, "tv:2", {8}, dt.date(2027, 1, 30)), {})
        # Absente plus de 90 jours : oubliée, puis nouvelle arrivée si elle revient.
        tard = dt.date(2027, 6, 1)
        r = cat.suivre_arrivees(r, {}, tard)
        self.assertNotIn("tv:2", r["titres"])
        r = cat.suivre_arrivees(r, {"tv:2": {"abo": {8}}}, tard)
        self.assertEqual(cat.arrivees_recentes(r, "tv:2", {8}, tard), {"8": "2027-06-01"})


class Plateformes(unittest.TestCase):
    CONNUS = [
        {"id": 8, "nom": "Netflix", "priorite": 1, "logo": None},
        {"id": 1796, "nom": "Netflix Standard with Ads", "priorite": 30, "logo": None},
        {"id": 119, "nom": "Amazon Prime Video", "priorite": 2, "logo": None},
        {"id": 337, "nom": "Disney Plus", "priorite": 3, "logo": None},
    ]

    def test_resolution(self):
        r = cat.resoudre_plateformes(["Netflix", "Prime Video", "Disney Plus", "Inconnu"], self.CONNUS)
        self.assertEqual([p["id"] for p in r], [8, 119, 337])


RSS = b"""<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<item><category>Sorties cin\xc3\xa9</category><title>Film &amp; co</title><link>https://www.allocine.fr/a1.html</link>
<description><![CDATA[<p>Un extrait <b>court</b>.</p>]]></description><pubDate>Tue, 15 Dec 2026 19:30:00 +0100</pubDate></item>
<item><category>S\xc3\xa9ries \xc3\xa0 la TV</category><title>S\xc3\xa9rie</title><link>https://www.allocine.fr/a2.html</link></item>
<item><category>Audiences</category><title>TV</title><link>https://www.allocine.fr/a3.html</link></item>
<item><title>Sans lien</title><link>javascript:alert(1)</link></item>
</channel></rss>"""


class FauxSorties:
    def get(self, chemin, **params):
        if chemin == "/genre/movie/list":
            return {"genres": [{"id": 28, "name": "Action"}]}
        if params["page"] > 1:
            return {"results": [], "total_pages": 1}
        # TMDB renvoie par popularité décroissante : le plus attendu sort le dernier.
        return {"total_pages": 1, "results": [
            {"id": 1, "title": "Top", "release_date": "2027-01-20", "genre_ids": [28]},
            {"id": 2, "title": "Moyen", "release_date": "2027-01-06"},
        ]}


class Actus(unittest.TestCase):
    def test_sorties_rang_de_popularite(self):
        _, bientot = actus.sorties(FauxSorties(), actus.dt.date(2026, 12, 15))
        self.assertEqual([(f["titre"], f["rang"]) for f in bientot], [("Moyen", 2), ("Top", 1)])
        self.assertEqual(bientot[1]["genres"], ["Action"])

    def test_lecture_flux(self):
        a = actus.lire_flux(RSS, {"source": "AlloCiné", "url": "u", "rubrique": None})
        self.assertEqual([x["rubrique"] for x in a], ["cinema", "series", "tv"])
        self.assertEqual(a[0]["titre"], "Film & co")
        self.assertNotIn("extrait", a[0])
        self.assertEqual(a[0]["date"], "2026-12-15T19:30+01:00")

    def test_rubrique_tv_en_plus(self):
        self.assertEqual(actus.rubriques("cinema", "Avengers Infinity War sur TF1 : on ne dit pas merci"), ["cinema", "tv"])
        self.assertEqual(actus.rubriques("cinema", "Ce soir à la télé : le meilleur film de 2018"), ["cinema", "tv"])
        self.assertEqual(actus.rubriques("series", "Ce soir sur Netflix : la série française"), ["series"])
        self.assertEqual(actus.rubriques("tv", "Audiences"), ["tv"])

    def test_flux_en_panne_garde_la_veille(self):
        ancien = [{"flux": actus.FLUX[0]["url"], "lien": "https://x/1", "titre": "Hier", "date": "2026-12-14T10:00+01:00"}]

        def faux(url):
            if url == actus.FLUX[0]["url"]:
                raise OSError("panne")
            return RSS

        with mock.patch.object(actus, "telecharger", side_effect=faux):
            liste, echecs = actus.articles(ancien)
        self.assertEqual(echecs, [actus.FLUX[0]["url"]])
        self.assertIn("Hier", [x["titre"] for x in liste])
        self.assertEqual(len({x["lien"] for x in liste}), len(liste))

    def test_ecriture_sans_cle(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(actus, "telecharger", return_value=RSS), mock.patch.dict("os.environ", {"TMDB_API_KEY": ""}):
            sortie = Path(d) / "actus.json"
            self.assertEqual(actus.main(["--sortie", str(sortie)]), 0)
            donnees = json.loads(sortie.read_text(encoding="utf-8"))
            self.assertEqual(len(donnees["articles"]), 3)


if __name__ == "__main__":
    unittest.main()


class FauxClient:
    """Imite TMDB : 60 films sur une plateforme, des séries populaires hors plateformes."""

    requetes = 0
    erreurs = 0

    def get(self, chemin, **params):
        self.requetes += 1
        if chemin.startswith("/watch/providers/"):
            return {"results": [{"provider_id": 8, "provider_name": "Netflix", "display_priorities": {"FR": 1}},
                                {"provider_id": 2, "provider_name": "Apple TV Store", "display_priorities": {"FR": 5}}]}
        if chemin == "/discover/movie" and params["with_watch_monetization_types"] != "flatrate":
            # Location : un film déjà en abonnement (101) et un autre (900).
            return {"results": [{"id": 101}, {"id": 900}] if params["page"] == 1 and params["with_watch_monetization_types"] == "rent" else []}
        if chemin == "/discover/tv" and params.get("with_watch_monetization_types") in ("rent", "buy"):
            return {"results": []}
        if chemin == "/discover/movie":
            if params["page"] > 3:
                return {"results": []}
            return {"results": [{"id": params["page"] * 100 + i} for i in range(20)]}
        if chemin == "/discover/tv" and "with_watch_providers" in params:
            return {"results": [{"id": 106379}] if params["page"] == 1 else []}
        if chemin in ("/discover/tv", "/tv/on_the_air"):
            return {"results": [{"id": 153312}] if params["page"] == 1 else []}
        genre, ident = chemin.strip("/").split("/")
        if genre == "tv":
            return {"id": int(ident), "name": f"Série {ident}", "status": "Returning Series",
                    "last_episode_to_air": {"air_date": "2026-02-04", "season_number": 2, "episode_number": 8},
                    "seasons": [{"season_number": 3, "air_date": "2027-06-21"}]}
        return {"id": int(ident), "title": f"Film {ident}", "vote_count": int(ident), "release_date": "2020-01-01", "runtime": 100}


class Construction(unittest.TestCase):
    def test_construire(self):
        with tempfile.TemporaryDirectory() as d:
            dossier = Path(d)
            maintenant = dt.datetime(2026, 12, 15, 5, 0, tzinfo=dt.timezone.utc)
            bilan = cat.construire({"plateformes": ["Netflix"], "boutiques": ["Apple TV Store"]}, dossier, FauxClient(), maintenant)
            self.assertEqual(bilan["catalogue"], 62)
            series = {s["id"]: s for s in json.loads((dossier / "series.json").read_text())["series"]}
            # Série d'une plateforme et série populaire hors plateformes, toutes deux suivables.
            self.assertEqual(set(series), {106379, 153312})
            self.assertEqual(series[153312]["plateformes"], [])
            self.assertEqual(series[106379]["etat"]["code"], "annoncee")
            items = json.loads((dossier / "catalogue.json").read_text())["items"]
            self.assertNotIn(153312, [i["id"] for i in items])
            self.assertNotIn("_saisons", items[0])
            self.assertTrue((dossier / "cache-catalogue.json").exists())
            par_id = {i["id"]: i for i in items}
            self.assertEqual((par_id[101]["plateformes"], par_id[101]["location"]), ([8], [2]))
            self.assertEqual((par_id[900].get("plateformes"), par_id[900]["location"]), (None, [2]))
            # Premier relevé : aucune nouveauté.
            self.assertFalse(any("arrivees" in i for i in items))
            # Relevé suivant : le film 950, apparu, est une nouveauté.
            client = FauxClient()
            ancien = client.get
            client.get = lambda chemin, **p: ({"results": [{"id": 950}]} if chemin == "/discover/movie" and p["with_watch_monetization_types"] == "flatrate" and p["page"] == 4 else ancien(chemin, **p))
            cat.construire({"plateformes": ["Netflix"], "boutiques": ["Apple TV Store"]}, dossier, client, maintenant + dt.timedelta(days=1))
            items = json.loads((dossier / "catalogue.json").read_text())["items"]
            self.assertEqual([(i["id"], i["arrivees"]) for i in items if "arrivees" in i], [(950, {"8": "2026-12-16"})])
