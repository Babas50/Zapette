#!/usr/bin/env python3
"""Catalogue des plateformes et suivi des séries pour Zapette.

Lit config/zapette.json (plateformes choisies, séries suivies) et produit :
- data/catalogue.json   films et séries disponibles en abonnement en France
                        sur les plateformes choisies (source : TMDB, données
                        de disponibilité fournies à TMDB par JustWatch) ;
- data/series.json      état de chaque série suivie (en cours, annoncée,
                        en attente, annulée, terminée) ;
- data/fournisseurs.json liste des services connus de TMDB pour la France,
                        pour proposer d'en ajouter un dans l'appli ;
- data/cache-catalogue.json cache des fiches TMDB.

Envoie une notification ntfy quand l'état d'une série suivie change, si le
secret NTFY_TOPIC est fourni.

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
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmdb_api  # noqa: E402

PARIS = ZoneInfo("Europe/Paris")
RACINE = Path(__file__).resolve().parent.parent

# Découverte : pages de 20 résultats par plateforme et par type.
PAGES_POPULAIRES = 10
PAGES_RECENTES = 3
VOTES_MINIMUM = {"movie": 50, "tv": 20}

# Durée de validité des fiches en cache (jours).
CACHE_FILM = 14
CACHE_SERIE = 3

RESUME_MAX = 320
WORKERS = 8

# Mots-clés TMDB qui signalent un contenu pour adolescents. Imparfait :
# il n'existe pas de critère fiable, d'où les titres masqués.
MOTS_CLES_ADOS = {
    "high school", "teenager", "teen drama", "teen comedy", "teen movie",
    "coming of age", "teenage girl", "teenage boy", "high school student",
    "teen romance", "young adult", "based on young adult novel", "teenage romance",
    "teen horror", "teen series", "teen", "teenage protagonist",
}

# Langues d'origine considérées comme « asiatiques » pour l'exclusion.
LANGUES_ASIATIQUES = {"ja", "ko", "zh", "cn", "th", "hi", "ta", "te", "ml", "kn", "tl", "id", "vi", "ms", "bn", "mr"}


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


def decouvrir(client: tmdb_api.Client, plateformes: list[dict]) -> dict[str, set[int]]:
    """Clés 'movie:603' -> ensemble des plateformes qui les proposent."""
    trouves: dict[str, set[int]] = {}
    taches = []
    for p in plateformes:
        for genre in ("movie", "tv"):
            tri_recent = "primary_release_date.desc" if genre == "movie" else "first_air_date.desc"
            for page in range(1, PAGES_POPULAIRES + 1):
                taches.append((p["id"], genre, "popularity.desc", page))
            for page in range(1, PAGES_RECENTES + 1):
                taches.append((p["id"], genre, tri_recent, page))

    def une(tache):
        pid, genre, tri, page = tache
        params = {
            "language": "fr-FR",
            "watch_region": "FR",
            "with_watch_providers": pid,
            "with_watch_monetization_types": "flatrate",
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
        return pid, genre, [r["id"] for r in reponse.get("results") or []]

    with cf.ThreadPoolExecutor(WORKERS) as pool:
        for futur in cf.as_completed([pool.submit(une, t) for t in taches]):
            try:
                pid, genre, ids = futur.result()
            except tmdb_api.CleRefusee:
                raise
            except RuntimeError as e:
                print(f"Avertissement : {e}", file=sys.stderr)
                continue
            for i in ids:
                trouves.setdefault(f"{genre}:{i}", set()).add(pid)
    return trouves


# ---------------------------------------------------------- fiches TMDB


def reduire(genre: str, d: dict) -> dict:
    """Garde de la fiche TMDB ce dont l'appli a besoin."""
    mots = {normaliser(k.get("name", "")) for k in (d.get("keywords") or {}).get("keywords", [])}
    mots |= {normaliser(k.get("name", "")) for k in (d.get("keywords") or {}).get("results", [])}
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
        "ado": bool(mots & MOTS_CLES_ADOS),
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
            d = self.client.get(f"/{genre}/{ident}", language="fr-FR", append_to_response="keywords")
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


def message_changement(nom: str, avant: dict | None, apres: dict) -> str | None:
    """Texte de la notification, ou None si rien d'important n'a changé."""
    if avant is None:
        return None
    code = apres["code"]
    if code == "annoncee":
        if avant.get("code") == "annoncee" and avant.get("date") == apres.get("date") and avant.get("saison") == apres.get("saison"):
            return None
        quand = f"le {date_fr(apres['date'])}" if apres.get("date") else "date encore inconnue"
        return f"{nom} : saison {apres.get('saison')} annoncée, {quand} (date internationale)."
    if code in ("annulee", "terminee") and avant.get("code") != code:
        return f"{nom} : série {'annulée' if code == 'annulee' else 'terminée'} selon TMDB."
    if code == "en_cours" and avant.get("code") not in ("en_cours",):
        return f"{nom} : la saison {apres.get('saison')} est en cours de diffusion."
    return None


MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def date_fr(valeur: str) -> str:
    d = date_iso(valeur)
    return f"{d.day} {MOIS[d.month - 1]} {d.year}" if d else valeur


def notifier(sujet: str, titre: str, message: str, lien: str) -> None:
    """Notification ntfy (publication JSON, qui accepte les accents)."""
    corps = {"topic": sujet, "title": titre, "message": message, "click": lien, "tags": ["tv"]}
    requete = urllib.request.Request(
        "https://ntfy.sh/",
        data=json.dumps(corps).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(requete, timeout=15):
            pass
    except Exception as e:  # une notification ratée ne doit pas bloquer
        print(f"Avertissement : notification non envoyée ({type(e).__name__}).", file=sys.stderr)


def nettoyer(item: dict) -> dict:
    """Retire les champs internes (préfixés par _) avant publication."""
    return {k: v for k, v in item.items() if not k.startswith("_")}


# -------------------------------------------------------------- commande


def construire(config: dict, dossier: Path, client: tmdb_api.Client, maintenant: dt.datetime) -> dict:
    aujourdhui = maintenant.astimezone(PARIS).date()
    connus = fournisseurs(client)
    plateformes = resoudre_plateformes(config.get("plateformes") or [], connus)
    if not plateformes:
        raise RuntimeError("aucune plateforme reconnue dans config/zapette.json")

    trouves = decouvrir(client, plateformes)
    suivies = [s for s in config.get("series_suivies") or [] if isinstance(s.get("id"), int)]
    cles_suivies = {f"tv:{s['id']}" for s in suivies}
    for cle in cles_suivies:
        trouves.setdefault(cle, set())

    fiches = Fiches(client, lire_json(dossier / "cache-catalogue.json", {}), aujourdhui)
    items = fiches.charger(sorted(trouves), fraiches=cles_suivies)
    if len(items) < 50:
        raise RuntimeError(f"seulement {len(items)} fiches TMDB obtenues, catalogue non remplacé")

    catalogue = []
    for cle, item in items.items():
        if not trouves.get(cle):
            continue  # série suivie absente des plateformes : seulement dans series.json
        entree = dict(item)
        entree["plateformes"] = sorted(trouves[cle])
        if entree["type"] == "tv":
            entree["etat"] = etat_serie(item, aujourdhui)
        catalogue.append(nettoyer(entree))
    catalogue.sort(key=lambda x: (-(x.get("votes") or 0)))

    # Séries suivies et notifications
    precedent = {s["id"]: s.get("etat") for s in lire_json(dossier / "series.json", {}).get("series", [])}
    sujet = os.environ.get("NTFY_TOPIC", "").strip()
    series = []
    for s in suivies:
        item = items.get(f"tv:{s['id']}")
        if not item:
            series.append({"id": s["id"], "titre": s.get("nom"), "introuvable": True})
            continue
        noms = {normaliser(item.get("titre", "")), normaliser(item.get("titre_original", ""))}
        if s.get("nom") and normaliser(s["nom"]) not in noms:
            print(f"Avertissement : la série {s['id']} s'appelle « {item.get('titre')} » sur TMDB, pas « {s['nom']} ».", file=sys.stderr)
        etat = etat_serie(item, aujourdhui)
        entree = nettoyer(item)
        entree["etat"] = etat
        entree["plateformes"] = sorted(trouves.get(f"tv:{s['id']}", set()))
        series.append(entree)
        message = message_changement(item.get("titre", ""), precedent.get(s["id"]), etat)
        if message and sujet:
            notifier(sujet, "Zapette", message, f"https://www.themoviedb.org/tv/{s['id']}")
        if message:
            print(f"Changement : {message}")

    genere = maintenant.astimezone(PARIS).isoformat(timespec="seconds")
    attribution = [
        "Données films et séries : TMDB (themoviedb.org). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.",
        "Disponibilité sur les plateformes : JustWatch, via TMDB.",
    ]
    ecrire_atomique(
        dossier / "catalogue.json",
        compact({"version": 1, "genere_le": genere, "attribution": attribution,
                 "plateformes": plateformes, "items": catalogue}),
    )
    ecrire_atomique(
        dossier / "series.json",
        compact({"version": 1, "genere_le": genere, "attribution": attribution, "series": series}),
    )
    ecrire_atomique(dossier / "fournisseurs.json", compact({"version": 1, "genere_le": genere, "fournisseurs": connus}))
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
        f"Catalogue : {bilan['catalogue']} titres. Séries suivies : {bilan['series']}. "
        f"TMDB : {bilan['requetes']} requêtes, {bilan['erreurs']} erreurs."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
