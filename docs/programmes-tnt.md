# Programmes TNT

Le workflow `.github/workflows/programmes-tnt.yml` publie chaque nuit `data/programmes-tnt.json`, que l'appli lit. Aucune clé n'est côté client.

## Sources

| Rôle | Source | Remarques |
|---|---|---|
| Principale | [XML TV Fr](https://xmltvfr.fr), fichier `xmltv_tnt.xml.gz` | 30 chaînes, environ 8 jours. L'auteur autorise l'usage avec une mention du projet. |
| Secours | [iptv-org/epg](https://github.com/iptv-org/epg) sur programme-tv.net | Lancé seulement si la principale échoue, dans un job sans secret. |
| Résumés, affiches | [TMDB](https://www.themoviedb.org) | Films, téléfilms et séries seulement, avec un cache de 30 jours (`data/cache-tmdb.json`). |

## Règles

- Le guide ne fournit que des données factuelles : chaîne, titre, sous-titre, horaires, durée, catégorie, épisode, année, signalétique CSA, et les noms du générique (2 réalisateurs et 6 acteurs au plus, pour la recherche). Ses résumés et ses images sont écartés, parce qu'ils sont protégés par le droit d'auteur des sites d'origine.
- Un guide est refusé s'il couvre moins de 20 chaînes ou moins de 48 h à venir. Dans ce cas, le fichier précédent reste en place.
- Si les deux sources échouent, le workflow échoue et GitHub prévient par e-mail. Comme le guide couvre environ 8 jours, l'appli reste utilisable quelques jours.
- L'appli doit afficher `genere_le` et les lignes d'`attribution`, ce que demandent XML TV Fr et TMDB.

## Format de `data/programmes-tnt.json`

```json
{
  "version": 1,
  "genere_le": "2026-12-16T05:46:12+01:00",
  "source": "xmltvfr",
  "attribution": ["…"],
  "chaines": [{"id": "TF1.fr", "nom": "TF1", "ordre": 1}],
  "programmes": [{
    "chaine": "TF1.fr", "debut": "2026-12-16T21:10:00+01:00", "fin": "2026-12-16T22:55:00+01:00",
    "duree": 105, "titre": "…", "sous_titre": "…", "categorie": "Film", "episode": "S03E05",
    "annee": 2019, "csa": "-12",
    "tmdb": {"id": 603, "type": "movie", "resume": "…", "affiche": "https://image.tmdb.org/t/p/w342/….jpg", "genres": [28, 878]}
  }]
}
```

Les champs vides sont omis. `tmdb.genres` contient les identifiants de genres TMDB, par exemple 16 pour l'animation, 10751 pour le familial et 10762 pour les enfants. L'appli s'en servira pour les exclusions.

## Commandes utiles

```sh
python -m unittest discover -s tests
python scripts/programmes_tnt.py verifier --source guide.xml.gz
TMDB_API_KEY=… python scripts/programmes_tnt.py construire --source guide.xml.gz --origine xmltvfr \
  --sortie data/programmes-tnt.json --cache-tmdb data/cache-tmdb.json
```

Pour ajouter ou retirer une chaîne, il faut modifier `scripts/chaines_tnt.json`.
