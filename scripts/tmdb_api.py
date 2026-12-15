"""Petit client TMDB partagé par les scripts de Zapette.

La clé vient de la variable d'environnement TMDB_API_KEY (secret GitHub).
Elle n'est jamais écrite dans un fichier. Bibliothèque standard uniquement.
"""

from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.themoviedb.org/3"
IMAGES = "https://image.tmdb.org/t/p/"


class CleRefusee(RuntimeError):
    pass


class Client:
    def __init__(self, cle: str, max_requetes: int = 6000):
        self.cle = cle.strip()
        self.max_requetes = max_requetes
        self.requetes = 0
        self.erreurs = 0
        self._verrou = threading.Lock()

    def get(self, chemin: str, **params) -> dict:
        """Requête GET, avec reprises sur 429 et erreurs réseau."""
        with self._verrou:
            if self.requetes >= self.max_requetes:
                raise RuntimeError("quota de requêtes de l'exécution atteint")
            self.requetes += 1
        en_tetes = {"Accept": "application/json", "User-Agent": "Zapette"}
        if len(self.cle) > 40:  # jeton de lecture (v4)
            en_tetes["Authorization"] = f"Bearer {self.cle}"
        else:  # clé API (v3)
            params = {**params, "api_key": self.cle}
        url = f"{API}{chemin}?{urllib.parse.urlencode(params)}"
        for essai in range(4):
            try:
                requete = urllib.request.Request(url, headers=en_tetes)
                with urllib.request.urlopen(requete, timeout=20) as r:
                    return json.load(r)
            except urllib.error.HTTPError as e:
                if e.code == 429 and essai < 3:
                    time.sleep(int(e.headers.get("Retry-After", "2") or 2))
                    continue
                if e.code in (401, 403):
                    raise CleRefusee(f"TMDB refuse la clé (HTTP {e.code})") from None
                if e.code >= 500 and essai < 3:
                    time.sleep(2)
                    continue
                with self._verrou:
                    self.erreurs += 1
                raise RuntimeError(f"TMDB HTTP {e.code} sur {chemin}") from None
            except (urllib.error.URLError, TimeoutError) as e:
                if essai < 3:
                    time.sleep(2)
                    continue
                with self._verrou:
                    self.erreurs += 1
                raise RuntimeError(f"TMDB injoignable ({type(e).__name__})") from None
        raise RuntimeError("TMDB : trop de tentatives")


def image(chemin: str | None, taille: str = "w342") -> str | None:
    return f"{IMAGES}{taille}{chemin}" if chemin else None
