"""Tests du script des programmes TNT. Lancer : python -m unittest discover -s tests"""

import datetime as dt
import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import programmes_tnt as pt  # noqa: E402

MAINTENANT = dt.datetime(2026, 12, 15, 18, 0, tzinfo=dt.timezone.utc)


def fmt(moment):
    return moment.strftime("%Y%m%d%H%M%S %z")


def guide(nb_chaines=25, jours=8, extra=""):
    """Construit un guide XMLTV synthétique autour de MAINTENANT."""
    chaines = pt.lire_chaines()[:nb_chaines]
    debut = MAINTENANT.astimezone(pt.PARIS).replace(hour=6, minute=0, second=0)
    lignes = ['<?xml version="1.0" encoding="UTF-8"?>', "<tv>"]
    for c in chaines:
        lignes.append(f'<channel id="{c["id"]}"><display-name>{c["nom"]}</display-name></channel>')
    for c in chaines:
        for j in range(jours):
            d = debut + dt.timedelta(days=j)
            lignes.append(
                f'<programme start="{fmt(d)}" stop="{fmt(d + dt.timedelta(hours=2))}" channel="{c["id"]}">'
                f'<title lang="fr">Émission {j}</title><desc lang="fr">Résumé protégé</desc>'
                f'<category lang="fr">Magazine</category><icon src="https://exemple.test/img.jpg"/>'
                f"</programme>"
            )
    lignes.append(extra)
    lignes.append("</tv>")
    return "\n".join(lignes)


class Extraction(unittest.TestCase):
    def test_champs_factuels_seulement(self):
        racine = pt.ET.fromstring(guide())
        programmes = pt.extraire(racine, pt.lire_chaines(), MAINTENANT)["programmes"]
        self.assertTrue(programmes)
        for p in programmes:
            self.assertNotIn("desc", p)
            self.assertNotIn("icon", p)
            self.assertNotIn("resume", p)
        self.assertEqual(programmes[0]["duree"], 120)

    def test_episode_annee_csa_et_chaines_ignorees(self):
        d = MAINTENANT + dt.timedelta(hours=3)
        extra = (
            f'<programme start="{fmt(d)}" stop="{fmt(d + dt.timedelta(minutes=50))}" channel="TF1.fr">'
            '<title>Les Experts</title><sub-title>Le piège</sub-title><category>Série Policière</category>'
            '<episode-num system="xmltv_ns">2.4.</episode-num><date>2019</date>'
            '<rating system="CSA"><value>-12</value></rating></programme>'
            f'<programme start="{fmt(d)}" stop="{fmt(d + dt.timedelta(hours=1))}" channel="Inconnue.fr">'
            "<title>Hors liste</title></programme>"
        )
        programmes = pt.extraire(pt.ET.fromstring(guide(extra=extra)), pt.lire_chaines(), MAINTENANT)["programmes"]
        experts = [p for p in programmes if p["titre"] == "Les Experts"][0]
        self.assertEqual(experts["episode"], "S03E05")
        self.assertEqual(experts["annee"], 2019)
        self.assertEqual(experts["csa"], "-12")
        self.assertEqual(experts["sous_titre"], "Le piège")
        self.assertFalse([p for p in programmes if p["titre"] == "Hors liste"])

    def test_generique_noms_seulement(self):
        d = MAINTENANT + dt.timedelta(hours=3)
        acteurs = "".join(f'<actor role="Rôle {i}">Acteur {i}</actor>' for i in range(10))
        extra = (
            f'<programme start="{fmt(d)}" stop="{fmt(d + dt.timedelta(hours=2))}" channel="TF1.fr">'
            '<title>Un film</title><desc>Résumé protégé.</desc>'
            f'<credits><director>Réa  Lisateur</director><director>Réa  Lisateur</director>{acteurs}</credits>'
            "</programme>"
        )
        programmes = pt.extraire(pt.ET.fromstring(guide(extra=extra)), pt.lire_chaines(), MAINTENANT)["programmes"]
        film = [p for p in programmes if p["titre"] == "Un film"][0]
        self.assertEqual(film["realisateurs"], ["Réa Lisateur"])
        self.assertEqual(film["acteurs"], [f"Acteur {i}" for i in range(pt.MAX_ACTEURS)])
        self.assertNotIn("desc", film)
        sans = [p for p in programmes if p["titre"] != "Un film"][0]
        self.assertEqual(pt.sans_vides(sans).get("acteurs"), None)

    def test_fenetre_temporelle(self):
        vieux = MAINTENANT - dt.timedelta(days=3)
        extra = (
            f'<programme start="{fmt(vieux)}" stop="{fmt(vieux + dt.timedelta(hours=1))}" channel="TF1.fr">'
            "<title>Trop vieux</title></programme>"
        )
        programmes = pt.extraire(pt.ET.fromstring(guide(extra=extra)), pt.lire_chaines(), MAINTENANT)["programmes"]
        self.assertFalse([p for p in programmes if p["titre"] == "Trop vieux"])


class Verification(unittest.TestCase):
    def test_guide_valide(self):
        programmes = pt.extraire(pt.ET.fromstring(guide()), pt.lire_chaines(), MAINTENANT)["programmes"]
        pt.verifier(programmes, MAINTENANT)

    def test_trop_peu_de_chaines(self):
        programmes = pt.extraire(pt.ET.fromstring(guide(nb_chaines=5)), pt.lire_chaines(), MAINTENANT)["programmes"]
        with self.assertRaises(pt.GuideInvalide):
            pt.verifier(programmes, MAINTENANT)

    def test_guide_trop_court(self):
        programmes = pt.extraire(pt.ET.fromstring(guide(jours=1)), pt.lire_chaines(), MAINTENANT)["programmes"]
        with self.assertRaises(pt.GuideInvalide):
            pt.verifier(programmes, MAINTENANT)


class Construction(unittest.TestCase):
    def lancer(self, contenu, sortie_existante=None, compresse=False):
        dossier = Path(tempfile.mkdtemp())
        source = dossier / ("guide.xml.gz" if compresse else "guide.xml")
        donnees = contenu.encode("utf-8")
        source.write_bytes(gzip.compress(donnees) if compresse else donnees)
        sortie = dossier / "data" / "programmes-tnt.json"
        if sortie_existante is not None:
            sortie.parent.mkdir()
            sortie.write_text(sortie_existante, encoding="utf-8")
        with mock.patch.object(pt.dt, "datetime", wraps=dt.datetime) as faux:
            faux.now.return_value = MAINTENANT
            with mock.patch.dict(pt.os.environ, {"TMDB_API_KEY": ""}):
                code = pt.main(["construire", "--source", str(source), "--origine", "xmltvfr", "--sortie", str(sortie)])
        return code, sortie

    def test_ecrit_le_fichier(self):
        code, sortie = self.lancer(guide(), compresse=True)
        self.assertEqual(code, 0)
        donnees = json.loads(sortie.read_text(encoding="utf-8"))
        self.assertEqual(donnees["source"], "xmltvfr")
        self.assertEqual(len(donnees["chaines"]), 25)
        self.assertNotIn("Résumé protégé", sortie.read_text(encoding="utf-8"))

    def test_garde_la_version_precedente_si_guide_invalide(self):
        code, sortie = self.lancer(guide(nb_chaines=3), sortie_existante="ANCIEN")
        self.assertEqual(code, 1)
        self.assertEqual(sortie.read_text(encoding="utf-8"), "ANCIEN")

    def test_garde_la_version_precedente_si_xml_casse(self):
        code, sortie = self.lancer("<tv><programme", sortie_existante="ANCIEN")
        self.assertEqual(code, 1)
        self.assertEqual(sortie.read_text(encoding="utf-8"), "ANCIEN")


class EnrichissementTmdb(unittest.TestCase):
    def test_type_selon_categorie(self):
        self.assertEqual(pt.type_tmdb("Film"), "movie")
        self.assertEqual(pt.type_tmdb("Téléfilm"), "movie")
        self.assertEqual(pt.type_tmdb("Cinéma"), "movie")
        self.assertEqual(pt.type_tmdb("Série Dramatique"), "tv")
        self.assertIsNone(pt.type_tmdb("Série d'animation"))
        self.assertIsNone(pt.type_tmdb("Dessin animé"))
        self.assertIsNone(pt.type_tmdb("Emission Enfants"))
        self.assertIsNone(pt.type_tmdb("Magazine"))

    def test_correspondance_et_cache(self):
        appels = []

        def fausse_requete(self, chemin, params):
            appels.append((chemin, params))
            return {"results": [
                {"id": 1, "title": "Autre film", "overview": "x"},
                {"id": 603, "title": "Matrix", "original_title": "The Matrix",
                 "overview": "Un hacker…", "poster_path": "/a.jpg", "genre_ids": [28, 878]},
            ]}

        with mock.patch.object(pt.Tmdb, "_requete", fausse_requete):
            tmdb = pt.Tmdb("cle", {}, MAINTENANT.date())
            programmes = [
                {"titre": "Matrix", "categorie": "Film", "annee": 1999},
                {"titre": "MATRIX", "categorie": "Film", "annee": 1999},
                {"titre": "Bluey", "categorie": "Dessin animé", "annee": None},
            ]
            self.assertEqual(pt.enrichir(programmes, tmdb), 2)
        self.assertEqual(len(appels), 1)
        self.assertEqual(programmes[0]["tmdb"]["id"], 603)
        self.assertEqual(programmes[0]["tmdb"]["affiche"], pt.TMDB_IMAGES + "/a.jpg")
        self.assertNotIn("tmdb", programmes[2])

    def test_cache_perime_relance_une_requete(self):
        ancien = {"movie|matrix|1999": {"r": None, "t": "2026-11-01"}}
        with mock.patch.object(pt.Tmdb, "_requete", return_value={"results": []}) as req:
            tmdb = pt.Tmdb("cle", ancien, MAINTENANT.date())
            tmdb.trouver("movie", "Matrix", 1999)
        self.assertTrue(req.called)

    def test_cache_recent_evite_la_requete(self):
        ancien = {"movie|matrix|1999": {"r": {"id": 603}, "t": "2026-12-10"}}
        with mock.patch.object(pt.Tmdb, "_requete") as req:
            tmdb = pt.Tmdb("cle", ancien, MAINTENANT.date())
            self.assertEqual(tmdb.trouver("movie", "Matrix", 1999), {"id": 603})
        self.assertFalse(req.called)


class ChainesSecours(unittest.TestCase):
    def test_fichier_iptv_org(self):
        sortie = Path(tempfile.mkdtemp()) / "chaines.channels.xml"
        pt.main(["chaines-secours", "--sortie", str(sortie)])
        racine = pt.ET.parse(sortie).getroot()
        chaines = racine.findall("channel")
        self.assertEqual(len(chaines), len(pt.lire_chaines()))
        self.assertEqual(chaines[0].get("xmltv_id"), "TF1.fr")
        self.assertEqual(chaines[0].get("site_id"), "tf1-19")


if __name__ == "__main__":
    unittest.main()
