#!/usr/bin/env python3
"""Actus ciné et TV pour Zapette.

Produit data/actus.json :
- en_salles      films sortis en salles en France cette semaine (TMDB) ;
- prochainement  sorties en salles en France dans les 8 semaines (TMDB) ;
- articles       titre, lien et date publiés par les sites dans leurs flux RSS.
                 Ni extrait, ni article, ni images : Télérama interdit toute
                 rediffusion, même partielle, et le dépôt est public.

Si un flux échoue, ses articles de la veille restent en place.
Uniquement la bibliothèque standard de Python (3.10 ou plus).

Commande :
  python scripts/actus.py [--sortie data/actus.json]
"""

from __future__ import annotations

import argparse
import datetime as dt
import email.utils
import html
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmdb_api  # noqa: E402
from catalogue import compact, couper, ecrire_atomique, lire_json  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
RACINE = Path(__file__).resolve().parent.parent

# Flux vérifiés le 15/12/2026 (AlloCiné). Télérama : adresse trouvée dans un
# annuaire de flux, non vérifiée ; s'il échoue, il est simplement ignoré.
FLUX = [
    {"source": "AlloCiné", "url": "https://www.allocine.fr/rss/news-cine.xml", "rubrique": "cinema"},
    {"source": "AlloCiné", "url": "https://www.allocine.fr/rss/news-series.xml", "rubrique": "series"},
    {"source": "AlloCiné", "url": "https://www.allocine.fr/rss/news.xml", "rubrique": None},
    {"source": "Télérama", "url": "https://www.telerama.fr/rss/cinema.xml", "rubrique": "cinema"},
    {"source": "Télérama", "url": "https://www.telerama.fr/rss/television.xml", "rubrique": "tv"},
    {"source": "Télérama", "url": "https://www.telerama.fr/rss/series-tv.xml", "rubrique": "series"},
]
ARTICLES_MAX = 80


def sans_html(texte: str | None) -> str:
    texte = re.sub(r"<[^>]+>", " ", texte or "")
    return " ".join(html.unescape(texte).split())


def rubrique(categorie: str | None, defaut: str | None) -> str:
    c = (categorie or "").lower()
    if defaut:
        return defaut
    if "série" in c or "serie" in c:
        return "series"
    if "ciné" in c or "cine" in c or "film" in c or "box" in c:
        return "cinema"
    return "tv"


# Un article de cinéma ou de séries qui parle d'une diffusion à la télé
# apparaît aussi dans la rubrique TV.
DIFFUSION_TV = re.compile(
    r"(à la télé|à la tv|\bsur (TF1|France ?[2-5]|M6|Arte|W9|TMC|TFX|6ter|Gulli|Canal\+|LCP|RMC Story|France\.tv|TF1\+|M6\+)\b"
    r"|\baudiences?\b|\btéléfilm)",
    re.IGNORECASE,
)


def rubriques(principale: str, titre: str) -> list[str]:
    liste = [principale]
    if principale != "tv" and DIFFUSION_TV.search(titre):
        liste.append("tv")
    return liste


def lire_flux(contenu: bytes, flux: dict) -> list[dict]:
    racine = ET.fromstring(contenu)
    articles = []
    for item in racine.iter("item"):
        titre = sans_html(item.findtext("title"))
        lien = (item.findtext("link") or "").strip()
        if not titre or not lien.startswith("https://"):
            continue
        date = None
        if item.findtext("pubDate"):
            try:
                date = email.utils.parsedate_to_datetime(item.findtext("pubDate")).astimezone(PARIS).isoformat(timespec="minutes")
            except (TypeError, ValueError):
                date = None
        principale = rubrique(item.findtext("category"), flux["rubrique"])
        articles.append(
            {
                "source": flux["source"],
                "flux": flux["url"],
                "rubrique": principale,
                "rubriques": rubriques(principale, titre),
                "titre": titre,
                "lien": lien,
                "date": date,
            }
        )
    return articles


def telecharger(url: str) -> bytes:
    requete = urllib.request.Request(url, headers={"User-Agent": "Zapette/1.0 (lecteur RSS personnel)"})
    with urllib.request.urlopen(requete, timeout=20) as r:
        return r.read()


def articles(precedents: list[dict]) -> tuple[list[dict], list[str]]:
    tous, en_echec = [], []
    for flux in FLUX:
        try:
            tous += lire_flux(telecharger(flux["url"]), flux)
        except Exception as e:  # un flux en panne ne bloque pas les autres
            print(f"Avertissement : flux {flux['url']} illisible ({type(e).__name__}).", file=sys.stderr)
            en_echec.append(flux["url"])
            tous += [{k: v for k, v in a.items() if k != "extrait"} for a in precedents if a.get("flux") == flux["url"]]
    vus, uniques = set(), []
    for a in sorted(tous, key=lambda a: a.get("date") or "", reverse=True):
        if a["lien"] in vus:
            continue
        vus.add(a["lien"])
        uniques.append(a)
    return uniques[:ARTICLES_MAX], en_echec


def film(f: dict, genres: dict[int, str]) -> dict:
    return {
        k: v
        for k, v in {
            "id": f["id"],
            "titre": f.get("title"),
            "date": f.get("release_date"),
            "genres": [genres.get(g) for g in f.get("genre_ids") or [] if genres.get(g)][:2],
            "langue": f.get("original_language"),
            "affiche": tmdb_api.image(f.get("poster_path"), "w185"),
            "resume": couper(f.get("overview")),
        }.items()
        if v not in (None, "", [])
    }


def sorties(client: tmdb_api.Client, aujourdhui: dt.date) -> tuple[list[dict], list[dict]]:
    """Sorties en salles en France (dates françaises de TMDB)."""
    genres = {g["id"]: g["name"] for g in client.get("/genre/movie/list", language="fr-FR").get("genres", [])}
    mercredi = aujourdhui - dt.timedelta(days=(aujourdhui.weekday() - 2) % 7)

    def chercher(debut: dt.date, fin: dt.date, tri: str, pages: int) -> list[dict]:
        resultats = []
        for page in range(1, pages + 1):
            r = client.get(
                "/discover/movie",
                language="fr-FR",
                region="FR",
                with_release_type="2|3",
                sort_by=tri,
                page=page,
                include_adult="false",
                **{"release_date.gte": debut.isoformat(), "release_date.lte": fin.isoformat()},
            )
            resultats += r.get("results") or []
            if page >= (r.get("total_pages") or 1):
                break
        return resultats

    en_salles = [film(f, genres) for f in chercher(mercredi, mercredi + dt.timedelta(days=6), "popularity.desc", 2)]
    bientot = chercher(mercredi + dt.timedelta(days=7), aujourdhui + dt.timedelta(days=56), "popularity.desc", 3)
    # TMDB les renvoie du plus attendu au moins attendu : « rang » garde cet
    # ordre (1 = le plus populaire) pour que l'appli montre d'abord le top.
    prochainement = sorted(
        ({**film(f, genres), "rang": i} for i, f in enumerate(bientot, 1)), key=lambda f: f.get("date") or ""
    )
    return en_salles, prochainement


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sortie", default=str(RACINE / "data" / "actus.json"))
    args = parser.parse_args(argv)
    sortie = Path(args.sortie)
    precedent = lire_json(sortie, {})
    maintenant = dt.datetime.now(dt.timezone.utc).astimezone(PARIS)

    liste, en_echec = articles(precedent.get("articles", []))
    en_salles, prochainement = precedent.get("en_salles", []), precedent.get("prochainement", [])
    cle = os.environ.get("TMDB_API_KEY", "").strip()
    if cle:
        try:
            en_salles, prochainement = sorties(tmdb_api.Client(cle, max_requetes=50), maintenant.date())
        except RuntimeError as e:
            print(f"Avertissement : sorties en salles non mises à jour ({e}).", file=sys.stderr)
    else:
        print("Avertissement : pas de TMDB_API_KEY, sorties en salles non mises à jour.", file=sys.stderr)

    if len(en_echec) == len(FLUX) and not cle:
        print("Erreur : aucune source joignable. Le fichier précédent est conservé.", file=sys.stderr)
        return 1
    sources = sorted({f["source"] for f in FLUX if f["url"] not in en_echec})
    ecrire_atomique(
        sortie,
        compact(
            {
                "version": 1,
                "genere_le": maintenant.isoformat(timespec="seconds"),
                "attribution": [
                    "Articles : titres publiés par " + ", ".join(sources or ["les sites"]) + " dans leurs flux RSS. Lire l'article sur le site d'origine.",
                    "Sorties en salles : TMDB (themoviedb.org). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.",
                ],
                "en_salles": en_salles,
                "prochainement": prochainement,
                "articles": liste,
            }
        ),
    )
    print(f"Actus : {len(liste)} articles, {len(en_salles)} films en salles, {len(prochainement)} à venir. Flux en échec : {len(en_echec)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
