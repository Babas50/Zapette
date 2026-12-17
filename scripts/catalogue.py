#!/usr/bin/env python3
"""Catalogue des plateformes et suivi des séries pour Zapette.

Lit config/zapette.json (plateformes d'abonnement et boutiques de location
ou d'achat couvertes) et produit :
- data/catalogue.json   films et séries disponibles en France : en abonnement
                        sur les plateformes choisies, en location ou à l'achat
                        dans les boutiques choisies (source : TMDB, données de
                        disponibilité fournies à TMDB par JustWatch) ;
- data/series.json      état de chaque série connue (en cours, annoncée,
                        en attente, annulée, terminée) : séries des
                        plateformes, plus les séries populaires, en cours
                        de diffusion ou très notées. Chaque téléphone y
                        retrouve ses séries suivies, qui ne quittent jamais
                        le téléphone ;
- data/fournisseurs.json liste des services connus de TMDB pour la France,
                        pour proposer d'en ajouter un dans l'appli ;
- data/cache-catalogue.json cache des fiches TMDB ;
- data/arrivees.json    date à laquelle Zapette a vu chaque titre arriver sur
                        chaque plateforme d'abonnement, pour le filtre
                        « Nouveautés ». TMDB ne donne pas cette date.

Le fichier précédent reste en place si TMDB échoue trop.
Uniquement la bibliothèque standard de Python (3.10 ou plus).

Commande :
  python scripts/catalogue.py [--config config/zapette.json] [--data data]
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import json
import os
import sys
import tempfile
import unicodedata
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmdb_api  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
RACINE = Path(__file__).resolve().parent.parent

# Découverte : pages de 20 résultats par plateforme et par type.
PAGES_POPULAIRES = 10
PAGES_RECENTES = 3
# Boutiques (location, achat) : moins de pages, par boutique, type et mode.
PAGES_BOUTIQUE_POPULAIRES = 10
PAGES_BOUTIQUE_RECENTES = 3
# Modes d'accès : clé publiée -> valeur TMDB de with_watch_monetization_types.
MODES = {"abo": "flatrate", "location": "rent", "achat": "buy"}
# Nouveautés : un titre disparu des relevés plus longtemps que ceci et qui
# revient compte comme une nouvelle arrivée ; arrivées publiées sur 30 jours.
OUBLI_JOURS = 90
NOUVEAUTE_JOURS = 30
VOTES_MINIMUM = {"movie": 50, "tv": 20}
# Séries suivies possibles hors plateformes : (chemin, paramètres, pages).
SERIES_EN_PLUS = [
    ("/discover/tv", {"sort_by": "popularity.desc", "vote_count.gte": 50}, 25),
    ("/discover/tv", {"sort_by": "vote_count.desc"}, 15),
    ("/tv/on_the_air", {}, 10),
]

# Durée de validité des fiches en cache (jours).
CACHE_FILM = 14
CACHE_SERIE = 1

RESUME_MAX = 320
WORKERS = 8


# ---------------------------------------------------------------- outils


def normaliser(texte: str) -> str:
    texte = unicodedata.normalize("NFKD", texte or "")
    texte = "".join(c for c in texte if not unicodedata.combining(c)).lower()
    texte = "".join(c if c.isalnum() else " " for c in texte)
    return " ".join(texte.split())


def ecrire_atomique(chemin: Path, contenu: str) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=chemin.parent, delete=False, suffix=".tmp") as f:
        f.write(contenu)
        temporaire = Path(f.name)
    temporaire.replace(chemin)


def lire_json(chemin: Path, defaut):
    try:
        return json.loads(chemin.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return defaut


def compact(objet) -> str:
    return json.dumps(objet, ensure_ascii=False, separators=(",", ":"))


def couper(texte: str | None, longueur: int = RESUME_MAX) -> str | None:
    texte = " ".join((texte or "").split())
    if not texte:
        return None
    if len(texte) <= longueur:
        return texte
    return texte[: longueur - 1].rsplit(" ", 1)[0] + "…"


def date_iso(valeur: str | None) -> dt.date | None:
    try:
        return dt.date.fromisoformat(valeur) if valeur else None
    except ValueError:
        return None


# ------------------------------------------------------- plateformes


def fournisseurs(client: tmdb_api.Client) -> list[dict]:
    """Services connus de TMDB pour la France (films et séries fusionnés)."""
    vus: dict[int, dict] = {}
    for genre in ("movie", "tv"):
        reponse = client.get(f"/watch/providers/{genre}", language="fr-FR", watch_region="FR")
        for f in reponse.get("results") or []:
            fid = f["provider_id"]
            priorite = (f.get("display_priorities") or {}).get("FR", f.get("display_priority", 999))
            if fid not in vus:
                vus[fid] = {
                    "id": fid,
                    "nom": f["provider_name"],
                    "logo": tmdb_api.image(f.get("logo_path"), "w92"),
                    "priorite": priorite,
                }
    return sorted(vus.values(), key=lambda f: (f["priorite"], f["nom"]))


def resoudre_plateformes(noms: list[str], connus: list[dict]) -> list[dict]:
    """Associe les noms choisis aux services TMDB (nom exact, sinon inclus)."""
    resultat = []
    for nom in noms:
        cible = normaliser(nom)
        trouve = next((f for f in connus if normaliser(f["nom"]) == cible), None)
        if trouve is None:
            candidats = [f for f in connus if cible and cible in normaliser(f["nom"])]
            # Le plus prioritaire, en évitant les variantes « with Ads », « Channel »…
            candidats.sort(key=lambda f: (len(f["nom"]), f["priorite"]))
            trouve = candidats[0] if candidats else None
        if trouve is None:
            print(f"Avertissement : plateforme « {nom} » inconnue de TMDB pour la France.", file=sys.stderr)
            continue
        if all(p["id"] != trouve["id"] for p in resultat):
            resultat.append({"id": trouve["id"], "nom": nom, "nom_tmdb": trouve["nom"], "logo": trouve["logo"]})
    return resultat


def decouvrir(client: tmdb_api.Client, plateformes: list[dict], boutiques: list[dict] = ()) -> dict[str, dict[str, set[int]]]:
    """Clés 'movie:603' -> {mode: services qui le proposent}, modes abo, location, achat."""
    trouves: dict[str, dict[str, set[int]]] = {}
    taches = []
    for genre in ("movie", "tv"):
        tri_recent = "primary_release_date.desc" if genre == "movie" else "first_air_date.desc"
        for p in plateformes:
            taches += [(p["id"], genre, "abo", "popularity.desc", page) for page in range(1, PAGES_POPULAIRES + 1)]
            taches += [(p["id"], genre, "abo", tri_recent, page) for page in range(1, PAGES_RECENTES + 1)]
        for b in boutiques:
            for mode in ("location", "achat"):
                taches += [(b["id"], genre, mode, "popularity.desc", page) for page in range(1, PAGES_BOUTIQUE_POPULAIRES + 1)]
                taches += [(b["id"], genre, mode, tri_recent, page) for page in range(1, PAGES_BOUTIQUE_RECENTES + 1)]

    def une(tache):
        pid, genre, mode, tri, page = tache
        params = {
            "language": "fr-FR",
            "watch_region": "FR",
            "with_watch_providers": pid,
            "with_watch_monetization_types": MODES[mode],
            "sort_by": tri,
            "page": page,
            "vote_count.gte": VOTES_MINIMUM[genre],
            "include_adult": "false",
        }
        aujourdhui = dt.date.today().isoformat()
        if genre == "movie" and tri.startswith("primary"):
            params["primary_release_date.lte"] = aujourdhui
        if genre == "tv" and tri.startswith("first"):
            params["first_air_date.lte"] = aujourdhui
        reponse = client.get(f"/discover/{genre}", **params)
        return pid, genre, mode, [r["id"] for r in reponse.get("results") or []]

    with cf.ThreadPoolExecutor(WORKERS) as pool:
        for futur in cf.as_completed([pool.submit(une, t) for t in taches]):
            try:
                pid, genre, mode, ids = futur.result()
            except tmdb_api.CleRefusee:
                raise
            except RuntimeError as e:
                print(f"Avertissement : {e}", file=sys.stderr)
                continue
            for i in ids:
                trouves.setdefault(f"{genre}:{i}", {}).setdefault(mode, set()).add(pid)
    return trouves


def suivre_arrivees(ancien: dict | None, trouves: dict[str, dict[str, set[int]]], aujourdhui: dt.date) -> dict:
    """Met à jour les relevés d'arrivée sur les plateformes d'abonnement.

    Format : {"debut": date du premier relevé, "titres": {cle: {pid: [arrivée, dernier vu]}}}.
    Au premier relevé, tout ce qui est déjà là a une arrivée inconnue (null) :
    rien n'est une nouveauté. Ensuite, un titre jamais vu, ou absent depuis
    plus de OUBLI_JOURS, prend la date du jour. Un titre qui sort quelques
    jours du classement de popularité puis revient garde sa date.
    """
    jour = aujourdhui.isoformat()
    premier = not ancien or "titres" not in ancien
    titres: dict = {} if premier else {k: dict(v) for k, v in ancien["titres"].items()}
    for cle, modes in trouves.items():
        for pid in modes.get("abo", ()):
            pid = str(pid)
            entree = titres.setdefault(cle, {})
            avant = entree.get(pid)
            absent = avant and (aujourdhui - dt.date.fromisoformat(avant[1])).days > OUBLI_JOURS
            if avant is None or absent:
                entree[pid] = [None if premier else jour, jour]
            else:
                entree[pid] = [avant[0], jour]
    # Oubli des titres disparus depuis longtemps.
    limite = (aujourdhui - dt.timedelta(days=OUBLI_JOURS)).isoformat()
    for cle in list(titres):
        titres[cle] = {pid: v for pid, v in titres[cle].items() if v[1] >= limite}
        if not titres[cle]:
            del titres[cle]
    return {"debut": jour if premier else ancien.get("debut", jour), "titres": titres}


def arrivees_recentes(releves: dict, cle: str, presents: set[int], aujourdhui: dt.date) -> dict[str, str]:
    """{plateforme: date d'arrivée} des NOUVEAUTE_JOURS derniers jours, pour un titre présent."""
    limite = (aujourdhui - dt.timedelta(days=NOUVEAUTE_JOURS)).isoformat()
    entree = releves["titres"].get(cle, {})
    return {str(p): entree[str(p)][0] for p in sorted(presents)
            if str(p) in entree and entree[str(p)][0] and entree[str(p)][0] >= limite}


def series_en_plus(client: tmdb_api.Client) -> set[str]:
    """Séries populaires, très notées ou en cours de diffusion, toutes plateformes."""
    taches = [(chemin, params, page) for chemin, params, pages in SERIES_EN_PLUS for page in range(1, pages + 1)]

    def une(tache):
        chemin, params, page = tache
        r = client.get(chemin, language="fr-FR", page=page, include_adult="false", **params)
        return [f"tv:{x['id']}" for x in r.get("results") or []]

    cles: set[str] = set()
    with cf.ThreadPoolExecutor(WORKERS) as pool:
        for futur in cf.as_completed([pool.submit(une, t) for t in taches]):
            try:
                cles.update(futur.result())
            except tmdb_api.CleRefusee:
                raise
            except RuntimeError as e:
                print(f"Avertissement : {e}", file=sys.stderr)
    return cles


# ---------------------------------------------------------- fiches TMDB


def reduire(genre: str, d: dict) -> dict:
    """Garde de la fiche TMDB ce dont l'appli a besoin."""
    item = {
        "id": d["id"],
        "type": genre,
        "titre": d.get("title") or d.get("name"),
        "titre_original": d.get("original_title") or d.get("original_name"),
        "genres": [g["id"] for g in d.get("genres") or []],
        "langue": d.get("original_language"),
        "note": round(d.get("vote_average") or 0, 1),
        "votes": d.get("vote_count") or 0,
        "affiche": tmdb_api.image(d.get("poster_path"), "w185"),
        "resume": couper(d.get("overview")),
    }
    if genre == "movie":
        item["annee"] = int(d["release_date"][:4]) if (d.get("release_date") or "")[:4].isdigit() else None
        item["duree"] = d.get("runtime") or None
        item["pays"] = [c["iso_3166_1"] for c in d.get("production_countries") or []]
    else:
        item["annee"] = int(d["first_air_date"][:4]) if (d.get("first_air_date") or "")[:4].isdigit() else None
        durees = d.get("episode_run_time") or []
        item["duree"] = durees[0] if durees else None
        item["pays"] = d.get("origin_country") or []
        item["statut"] = d.get("status")
        item["nb_saisons"] = d.get("number_of_seasons")
        item["_prochain"] = episode_court(d.get("next_episode_to_air"))
        item["_dernier"] = episode_court(d.get("last_episode_to_air"))
        item["_saisons"] = [
            [s.get("season_number"), s.get("air_date"), s.get("episode_count")]
            for s in d.get("seasons") or []
            if (s.get("season_number") or 0) > 0
        ]
    return {k: v for k, v in item.items() if v not in (None, "", [])}


def episode_court(e: dict | None) -> dict | None:
    if not e:
        return None
    return {"date": e.get("air_date"), "saison": e.get("season_number"), "episode": e.get("episode_number")}


class Fiches:
    """Fiches TMDB réduites, avec cache sur disque."""

    def __init__(self, client: tmdb_api.Client, cache: dict, aujourdhui: dt.date):
        self.client = client
        self.ancien = cache
        self.cache: dict = {}
        self.aujourdhui = aujourdhui

    def _valide(self, cle: str, frais: bool) -> dict | None:
        entree = self.ancien.get(cle)
        if not entree or frais:
            return None
        age = (self.aujourdhui - dt.date.fromisoformat(entree["t"])).days
        limite = CACHE_FILM if cle.startswith("movie") else CACHE_SERIE
        return entree if age < limite else None

    def charger(self, cles: list[str], fraiches: set[str] = frozenset()) -> dict[str, dict]:
        resultat: dict[str, dict] = {}
        a_charger = []
        for cle in cles:
            entree = self._valide(cle, cle in fraiches)
            if entree:
                self.cache[cle] = entree
                resultat[cle] = entree["r"]
            else:
                a_charger.append(cle)

        def une(cle):
            genre, ident = cle.split(":")
            d = self.client.get(f"/{genre}/{ident}", language="fr-FR")
            return cle, reduire(genre, d)

        with cf.ThreadPoolExecutor(WORKERS) as pool:
            for futur in cf.as_completed([pool.submit(une, c) for c in a_charger]):
                try:
                    cle, item = futur.result()
                except tmdb_api.CleRefusee:
                    raise
                except RuntimeError as e:
                    print(f"Avertissement : {e}", file=sys.stderr)
                    continue
                self.cache[cle] = {"r": item, "t": self.aujourdhui.isoformat()}
                resultat[cle] = item
        # Une fiche qui n'a pas pu être rechargée garde sa version en cache.
        for cle in cles:
            if cle not in resultat and cle in self.ancien:
                self.cache[cle] = self.ancien[cle]
                resultat[cle] = self.ancien[cle]["r"]
        return resultat


# ------------------------------------------------------ état d'une série


def etat_serie(item: dict, aujourdhui: dt.date) -> dict:
    """État affiché d'une série, d'après sa fiche TMDB réduite.

    Codes : en_cours, annoncee, attente, annulee, terminee.
    Les dates sont celles de TMDB (pays d'origine), pas des dates françaises.
    """
    statut = item.get("statut")
    prochain = item.get("_prochain") or {}
    dernier = item.get("_dernier") or {}
    saison_derniere = dernier.get("saison") or 0
    depuis = dernier.get("date")

    if statut == "Canceled":
        return {"code": "annulee", "depuis": depuis}
    if statut == "Ended":
        return {"code": "terminee", "depuis": depuis}

    date_prochain = date_iso(prochain.get("date"))
    if date_prochain and date_prochain >= aujourdhui - dt.timedelta(days=1):
        meme_saison = prochain.get("saison") == saison_derniere and (prochain.get("episode") or 1) > 1
        if meme_saison:
            fin = None
            for numero, _date, nb in item.get("_saisons") or []:
                if numero == prochain.get("saison"):
                    fin = nb
            return {
                "code": "en_cours",
                "saison": prochain.get("saison"),
                "date": prochain.get("date"),
                "episode": prochain.get("episode"),
                "nb_episodes": fin,
            }
        return {"code": "annoncee", "saison": prochain.get("saison"), "date": prochain.get("date")}

    # Saison listée après la dernière diffusée (cas où « prochain épisode » est vide).
    futures = [s for s in item.get("_saisons") or [] if (s[0] or 0) > saison_derniere]
    datees = sorted(
        (s for s in futures if date_iso(s[1]) and date_iso(s[1]) >= aujourdhui),
        key=lambda s: s[1],
    )
    if datees:
        return {"code": "annoncee", "saison": datees[0][0], "date": datees[0][1]}
    sans_date = [s for s in futures if not s[1]]
    if sans_date:
        return {"code": "annoncee", "saison": sans_date[0][0], "date": None}
    return {"code": "attente", "depuis": depuis}


MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def date_fr(valeur: str) -> str:
    d = date_iso(valeur)
    return f"{d.day} {MOIS[d.month - 1]} {d.year}" if d else valeur


def nettoyer(item: dict) -> dict:
    """Retire les champs internes (préfixés par _) et anciens avant publication."""
    return {k: v for k, v in item.items() if not k.startswith("_") and k not in ("ado", "langue")}


# -------------------------------------------------------------- commande


def construire(config: dict, dossier: Path, client: tmdb_api.Client, maintenant: dt.datetime) -> dict:
    aujourdhui = maintenant.astimezone(PARIS).date()
    connus = fournisseurs(client)
    plateformes = resoudre_plateformes(config.get("plateformes") or [], connus)
    if not plateformes:
        raise RuntimeError("aucune plateforme reconnue dans config/zapette.json")

    boutiques = resoudre_plateformes(config.get("boutiques") or [], connus)
    trouves = decouvrir(client, plateformes, boutiques)
    for cle in series_en_plus(client):
        trouves.setdefault(cle, {})
    releves = suivre_arrivees(lire_json(dossier / "arrivees.json", None), trouves, aujourdhui)

    fiches = Fiches(client, lire_json(dossier / "cache-catalogue.json", {}), aujourdhui)
    items = fiches.charger(sorted(trouves))
    if len(items) < 50:
        raise RuntimeError(f"seulement {len(items)} fiches TMDB obtenues, catalogue non remplacé")

    catalogue, series = [], []
    for cle, item in items.items():
        entree = dict(item)
        modes = trouves.get(cle, {})
        entree["plateformes"] = sorted(modes.get("abo", set()))
        entree["location"] = sorted(modes.get("location", set()))
        entree["achat"] = sorted(modes.get("achat", set()))
        arrivees = arrivees_recentes(releves, cle, modes.get("abo", set()), aujourdhui)
        if arrivees:
            entree["arrivees"] = arrivees
        if entree["type"] == "tv":
            entree["etat"] = etat_serie(item, aujourdhui)
            series.append({k: entree[k] for k in ("id", "titre", "titre_original", "annee", "affiche", "genres", "plateformes", "etat", "nb_saisons") if k in entree})
        if entree["plateformes"] or entree["location"] or entree["achat"]:
            catalogue.append(nettoyer({k: v for k, v in entree.items() if v != []}))
    catalogue.sort(key=lambda x: (-(x.get("votes") or 0)))
    series.sort(key=lambda x: x["id"])

    genere = maintenant.astimezone(PARIS).isoformat(timespec="seconds")
    attribution = [
        "Données films et séries : TMDB (themoviedb.org). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.",
        "Disponibilité sur les plateformes : JustWatch, via TMDB.",
    ]
    ecrire_atomique(
        dossier / "catalogue.json",
        compact({"version": 1, "genere_le": genere, "attribution": attribution,
                 "plateformes": plateformes, "boutiques": boutiques,
                 "nouveautes_depuis": releves["debut"], "items": catalogue}),
    )
    ecrire_atomique(
        dossier / "series.json",
        compact({"version": 2, "genere_le": genere, "attribution": attribution, "series": series}),
    )
    ecrire_atomique(dossier / "fournisseurs.json", compact({"version": 1, "genere_le": genere, "fournisseurs": connus}))
    ecrire_atomique(dossier / "arrivees.json", compact(releves))
    ecrire_atomique(dossier / "cache-catalogue.json", json.dumps(dict(sorted(fiches.cache.items())), ensure_ascii=False, indent=0))
    return {"catalogue": len(catalogue), "series": len(series), "requetes": client.requetes, "erreurs": client.erreurs}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--config", default=str(RACINE / "config" / "zapette.json"))
    parser.add_argument("--data", default=str(RACINE / "data"))
    args = parser.parse_args(argv)

    cle = os.environ.get("TMDB_API_KEY", "").strip()
    if not cle:
        print("Erreur : variable TMDB_API_KEY absente.", file=sys.stderr)
        return 1
    config = lire_json(Path(args.config), None)
    if config is None:
        print(f"Erreur : {args.config} illisible.", file=sys.stderr)
        return 1
    try:
        bilan = construire(config, Path(args.data), tmdb_api.Client(cle), dt.datetime.now(dt.timezone.utc))
    except RuntimeError as e:
        print(f"Erreur : {e}. Les fichiers précédents sont conservés.", file=sys.stderr)
        return 1
    print(
        f"Catalogue : {bilan['catalogue']} titres. Séries connues : {bilan['series']}. "
        f"TMDB : {bilan['requetes']} requêtes, {bilan['erreurs']} erreurs."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
