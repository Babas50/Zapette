#!/usr/bin/env python3
"""Programmes TNT pour Zapette.

Transforme un guide XMLTV (XML TV Fr, ou la source de secours iptv-org/epg)
en un fichier JSON léger lu par l'appli.

Règles appliquées (voir docs/programmes-tnt.md) :
- seules les données factuelles du guide sont gardées (chaîne, titre,
  horaires, catégorie, épisode, année, signalétique, réalisateurs et
  acteurs principaux). Les résumés et les
  images du guide sont écartés : ils sont protégés par le droit d'auteur
  des sites d'origine ;
- le résumé et l'affiche viennent de TMDB, quand la clé TMDB_API_KEY est
  fournie ;
- le fichier de sortie n'est remplacé que si le nouveau guide passe les
  contrôles : en cas d'échec, la version précédente reste en place.

Uniquement la bibliothèque standard de Python (3.10 ou plus).

Commandes :
  verifier          --source guide.xml[.gz]
  construire        --source guide.xml[.gz] --origine NOM --sortie data/programmes-tnt.json
                    [--cache-tmdb data/cache-tmdb.json]
  chaines-secours   --sortie chaines.channels.xml
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr
from zoneinfo import ZoneInfo

RACINE = Path(__file__).resolve().parent
FICHIER_CHAINES = RACINE / "chaines_tnt.json"
PARIS = ZoneInfo("Europe/Paris")

# Contrôles de qualité du guide
MIN_CHAINES_AVEC_PROGRAMMES = 20
MIN_HEURES_A_VENIR = 48
JOURS_GARDES = 9

# Générique gardé pour la recherche (noms seulement)
MAX_ACTEURS = 6
MAX_REALISATEURS = 2

# TMDB
TMDB_API = "https://api.themoviedb.org/3"
TMDB_IMAGES = "https://image.tmdb.org/t/p/w342"
TMDB_DUREE_CACHE_TROUVE = 30  # jours
TMDB_DUREE_CACHE_ABSENT = 7  # jours
TMDB_MAX_REQUETES = 1500

MOTS_EXCLUS_TMDB = ("anim", "dessin", "enfant", "jeunesse")


class GuideInvalide(Exception):
    pass


# ---------------------------------------------------------------- outils


def normaliser(texte: str) -> str:
    """Minuscules, sans accents ni ponctuation, espaces simples."""
    texte = unicodedata.normalize("NFKD", texte or "")
    texte = "".join(c for c in texte if not unicodedata.combining(c)).lower()
    texte = "".join(c if c.isalnum() else " " for c in texte)
    return " ".join(texte.split())


def lire_chaines() -> list[dict]:
    return json.loads(FICHIER_CHAINES.read_text(encoding="utf-8"))["chaines"]


def lire_xml(chemin: Path) -> ET.Element:
    donnees = chemin.read_bytes()
    if donnees[:2] == b"\x1f\x8b":
        donnees = gzip.decompress(donnees)
    try:
        return ET.fromstring(donnees)
    except ET.ParseError as erreur:
        raise GuideInvalide(f"XML illisible : {erreur}") from erreur


def date_xmltv(valeur: str | None) -> dt.datetime | None:
    """'20261214003300 +0100' -> datetime avec fuseau."""
    if not valeur:
        return None
    valeur = valeur.strip()
    for fmt in ("%Y%m%d%H%M%S %z", "%Y%m%d%H%M %z", "%Y%m%d%H%M%S"):
        try:
            moment = dt.datetime.strptime(valeur, fmt)
        except ValueError:
            continue
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=dt.timezone.utc)
        return moment
    return None


def texte(element: ET.Element, balise: str) -> str | None:
    trouve = element.find(balise)
    if trouve is None or not (trouve.text or "").strip():
        return None
    return trouve.text.strip()


def episode(programme: ET.Element) -> str | None:
    """Numéro d'épisode au format S01E05 (ou tel qu'affiché)."""
    for num in programme.findall("episode-num"):
        valeur = (num.text or "").strip()
        if not valeur:
            continue
        if num.get("system") == "xmltv_ns":
            parties = (valeur.split(".") + ["", ""])[:2]
            try:
                saison = int(parties[0].split("/")[0]) + 1 if parties[0].strip() else None
                ep = int(parties[1].split("/")[0]) + 1 if parties[1].strip() else None
            except ValueError:
                continue
            if saison and ep:
                return f"S{saison:02d}E{ep:02d}"
            if ep:
                return f"E{ep:02d}"
        elif num.get("system") == "onscreen":
            return valeur
    return None


def annee(programme: ET.Element) -> int | None:
    valeur = texte(programme, "date")
    if valeur and valeur[:4].isdigit():
        return int(valeur[:4])
    return None


def personnes(programme: ET.Element, role: str, maximum: int) -> list[str]:
    """Noms du générique (<credits>), sans doublon, dans l'ordre du guide."""
    noms: list[str] = []
    for element in programme.findall(f"credits/{role}"):
        nom = " ".join((element.text or "").split())
        if nom and nom not in noms:
            noms.append(nom)
        if len(noms) >= maximum:
            break
    return noms


def signaletique(programme: ET.Element) -> str | None:
    for note in programme.findall("rating"):
        valeur = texte(note, "value")
        if valeur:
            return valeur
    return None


# ------------------------------------------------------- lecture du guide


def extraire(racine: ET.Element, chaines: list[dict], maintenant: dt.datetime) -> dict:
    """Garde les chaînes suivies et les champs factuels, sur la fenêtre utile."""
    ids = {c["id"] for c in chaines}
    debut_fenetre = maintenant.astimezone(PARIS).replace(hour=0, minute=0, second=0, microsecond=0)
    fin_fenetre = debut_fenetre + dt.timedelta(days=JOURS_GARDES)

    programmes = []
    deja_vus = set()
    for p in racine.iter("programme"):
        chaine = p.get("channel")
        if chaine not in ids:
            continue
        debut, fin = date_xmltv(p.get("start")), date_xmltv(p.get("stop"))
        titre = texte(p, "title")
        if not (debut and fin and titre) or fin <= debut:
            continue
        if fin <= debut_fenetre or debut >= fin_fenetre:
            continue
        cle = (chaine, debut)
        if cle in deja_vus:
            continue
        deja_vus.add(cle)
        programmes.append(
            {
                "chaine": chaine,
                "debut": debut.astimezone(PARIS).isoformat(),
                "fin": fin.astimezone(PARIS).isoformat(),
                "duree": int((fin - debut).total_seconds() // 60),
                "titre": titre,
                "sous_titre": texte(p, "sub-title"),
                "categorie": texte(p, "category"),
                "episode": episode(p),
                "annee": annee(p),
                "csa": signaletique(p),
                "realisateurs": personnes(p, "director", MAX_REALISATEURS),
                "acteurs": personnes(p, "actor", MAX_ACTEURS),
            }
        )
    programmes.sort(key=lambda x: (x["chaine"], x["debut"]))
    return {"programmes": programmes}


def verifier(programmes: list[dict], maintenant: dt.datetime) -> None:
    """Lève GuideInvalide si le guide est vide, trop court ou incomplet."""
    chaines = {p["chaine"] for p in programmes}
    if len(chaines) < MIN_CHAINES_AVEC_PROGRAMMES:
        raise GuideInvalide(
            f"{len(chaines)} chaînes avec des programmes (minimum {MIN_CHAINES_AVEC_PROGRAMMES})"
        )
    dernier = max(dt.datetime.fromisoformat(p["debut"]) for p in programmes)
    heures = (dernier - maintenant).total_seconds() / 3600
    if heures < MIN_HEURES_A_VENIR:
        raise GuideInvalide(
            f"le guide s'arrête dans {heures:.0f} h (minimum {MIN_HEURES_A_VENIR} h)"
        )


# ------------------------------------------------------------------ TMDB


def type_tmdb(categorie: str | None) -> str | None:
    """'movie', 'tv' ou None (pas d'enrichissement)."""
    c = normaliser(categorie or "")
    if not c or any(mot in c for mot in MOTS_EXCLUS_TMDB):
        return None
    if "film" in c or "cinema" in c:
        return "movie"
    if "serie" in c or "feuilleton" in c or "saga" in c:
        return "tv"
    return None


class Tmdb:
    def __init__(self, cle: str, cache: dict, aujourdhui: dt.date):
        self.cle = cle.strip()
        self.ancien_cache = cache
        self.cache: dict = {}
        self.aujourdhui = aujourdhui
        self.requetes = 0
        self.erreurs = 0

    def _requete(self, chemin: str, params: dict) -> dict:
        en_tetes = {"Accept": "application/json", "User-Agent": "Zapette"}
        if len(self.cle) > 40:  # jeton de lecture (v4)
            en_tetes["Authorization"] = f"Bearer {self.cle}"
        else:  # clé API (v3)
            params = {**params, "api_key": self.cle}
        url = f"{TMDB_API}{chemin}?{urllib.parse.urlencode(params)}"
        for essai in range(4):
            self.requetes += 1
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=en_tetes), timeout=20) as r:
                    return json.load(r)
            except urllib.error.HTTPError as e:
                if e.code == 429 and essai < 3:
                    time.sleep(int(e.headers.get("Retry-After", "2") or 2))
                    continue
                if e.code in (401, 403):
                    raise RuntimeError(f"TMDB refuse la clé (HTTP {e.code})") from None
                raise RuntimeError(f"TMDB HTTP {e.code}") from None
            except (urllib.error.URLError, TimeoutError) as e:
                if essai < 3:
                    time.sleep(2)
                    continue
                raise RuntimeError(f"TMDB injoignable ({type(e).__name__})") from None
        raise RuntimeError("TMDB : trop de tentatives")

    def _chercher(self, genre: str, titre: str, an: int | None) -> dict | None:
        params = {"query": titre, "language": "fr-FR", "include_adult": "false"}
        if genre == "movie" and an:
            params["year"] = an
        resultats = self._requete(f"/search/{genre}", params).get("results") or []
        if not resultats and "year" in params:
            del params["year"]
            resultats = self._requete(f"/search/{genre}", params).get("results") or []
        cible = normaliser(titre)
        choix = None
        for r in resultats:
            noms = {normaliser(r.get(k) or "") for k in ("title", "original_title", "name", "original_name")}
            if cible in noms:
                choix = r
                break
        if choix is None and len(resultats) == 1:
            choix = resultats[0]
        if choix is None:
            return None
        return {
            "id": choix["id"],
            "type": genre,
            "resume": (choix.get("overview") or "").strip() or None,
            "affiche": f"{TMDB_IMAGES}{choix['poster_path']}" if choix.get("poster_path") else None,
            "genres": choix.get("genre_ids") or [],
        }

    def trouver(self, genre: str, titre: str, an: int | None) -> dict | None:
        cle = f"{genre}|{normaliser(titre)}|{an or ''}"
        if cle in self.cache:
            return self.cache[cle]["r"]
        ancien = self.ancien_cache.get(cle)
        if ancien:
            age = (self.aujourdhui - dt.date.fromisoformat(ancien["t"])).days
            duree = TMDB_DUREE_CACHE_TROUVE if ancien["r"] else TMDB_DUREE_CACHE_ABSENT
            if age < duree:
                self.cache[cle] = ancien
                return ancien["r"]
        if self.requetes >= TMDB_MAX_REQUETES:
            if ancien:
                self.cache[cle] = ancien
                return ancien["r"]
            return None
        try:
            resultat = self._chercher(genre, titre, an)
        except RuntimeError as e:
            self.erreurs += 1
            if "refuse la clé" in str(e):
                raise
            print(f"Avertissement : {e} pour « {titre} »", file=sys.stderr)
            if ancien:
                self.cache[cle] = ancien
                return ancien["r"]
            return None
        self.cache[cle] = {"r": resultat, "t": self.aujourdhui.isoformat()}
        return resultat


def enrichir(programmes: list[dict], tmdb: Tmdb) -> int:
    trouves = 0
    for p in programmes:
        genre = type_tmdb(p["categorie"])
        if not genre:
            continue
        info = tmdb.trouver(genre, p["titre"], p["annee"] if genre == "movie" else None)
        if info:
            p["tmdb"] = info
            trouves += 1
    return trouves


# ------------------------------------------------------------- écriture


def ecrire_atomique(chemin: Path, contenu: str) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=chemin.parent, delete=False, suffix=".tmp") as f:
        f.write(contenu)
        temporaire = Path(f.name)
    temporaire.replace(chemin)


def sans_vides(programme: dict) -> dict:
    return {k: v for k, v in programme.items() if v not in (None, "", [])}


# ------------------------------------------------------------- commandes


def cmd_verifier(args, maintenant) -> int:
    resultat = extraire(lire_xml(Path(args.source)), lire_chaines(), maintenant)
    if not resultat["programmes"]:
        raise GuideInvalide("aucun programme pour les chaînes suivies")
    verifier(resultat["programmes"], maintenant)
    nb_chaines = len({p["chaine"] for p in resultat["programmes"]})
    print(f"Guide valide : {len(resultat['programmes'])} programmes, {nb_chaines} chaînes.")
    return 0


def cmd_construire(args, maintenant) -> int:
    chaines = lire_chaines()
    programmes = extraire(lire_xml(Path(args.source)), chaines, maintenant)["programmes"]
    if not programmes:
        raise GuideInvalide("aucun programme pour les chaînes suivies")
    verifier(programmes, maintenant)

    cle = os.environ.get("TMDB_API_KEY", "").strip()
    tmdb_info = "désactivé (pas de clé TMDB_API_KEY)"
    nouveau_cache = None
    if cle and args.cache_tmdb:
        chemin_cache = Path(args.cache_tmdb)
        ancien = json.loads(chemin_cache.read_text(encoding="utf-8")) if chemin_cache.exists() else {}
        tmdb = Tmdb(cle, ancien, maintenant.astimezone(PARIS).date())
        trouves = enrichir(programmes, tmdb)
        nouveau_cache = tmdb.cache
        tmdb_info = f"{trouves} programmes enrichis, {tmdb.requetes} requêtes, {tmdb.erreurs} erreurs"

    presentes = {p["chaine"] for p in programmes}
    sortie = {
        "version": 1,
        "genere_le": maintenant.astimezone(PARIS).isoformat(timespec="seconds"),
        "source": args.origine,
        "attribution": [
            "Programmes : XML TV Fr (xmltvfr.fr)" if args.origine.startswith("xmltvfr")
            else "Programmes : iptv-org/epg (programme-tv.net)",
            "Résumés et affiches : TMDB (themoviedb.org). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.",
        ],
        "chaines": [
            {"id": c["id"], "nom": c["nom"], "ordre": i + 1}
            for i, c in enumerate(chaines)
            if c["id"] in presentes
        ],
        "programmes": [sans_vides(p) for p in programmes],
    }
    ecrire_atomique(Path(args.sortie), json.dumps(sortie, ensure_ascii=False, separators=(",", ":")))
    if nouveau_cache is not None:
        ecrire_atomique(
            Path(args.cache_tmdb),
            json.dumps(dict(sorted(nouveau_cache.items())), ensure_ascii=False, indent=0),
        )
    print(
        f"Écrit {args.sortie} : {len(programmes)} programmes, {len(presentes)} chaînes, "
        f"source {args.origine}. TMDB : {tmdb_info}."
    )
    return 0


def cmd_chaines_secours(args, _maintenant) -> int:
    lignes = ['<?xml version="1.0" encoding="UTF-8"?>', "<channels>"]
    for c in lire_chaines():
        lignes.append(
            f'  <channel site="programme-tv.net" lang="fr" xmltv_id={quoteattr(c["id"])} '
            f'site_id={quoteattr(c["programme_tv_net"])}>{escape(c["nom"])}</channel>'
        )
    lignes.append("</channels>")
    ecrire_atomique(Path(args.sortie), "\n".join(lignes) + "\n")
    print(f"Écrit {args.sortie}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sous = parser.add_subparsers(dest="commande", required=True)

    p = sous.add_parser("verifier")
    p.add_argument("--source", required=True)
    p.set_defaults(fonction=cmd_verifier)

    p = sous.add_parser("construire")
    p.add_argument("--source", required=True)
    p.add_argument("--origine", required=True)
    p.add_argument("--sortie", required=True)
    p.add_argument("--cache-tmdb")
    p.set_defaults(fonction=cmd_construire)

    p = sous.add_parser("chaines-secours")
    p.add_argument("--sortie", required=True)
    p.set_defaults(fonction=cmd_chaines_secours)

    args = parser.parse_args(argv)
    maintenant = dt.datetime.now(dt.timezone.utc)
    try:
        return args.fonction(args, maintenant)
    except GuideInvalide as e:
        print(f"Guide refusé : {e}. Le fichier précédent est conservé.", file=sys.stderr)
        return 1
    except RuntimeError as e:
        print(f"Erreur : {e}. Le fichier précédent est conservé.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
