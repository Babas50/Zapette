# L'appli Zapette

Appli web installable (PWA) en HTML, CSS et JavaScript, sans outil de construction. Elle ne contient aucune clé : elle lit les fichiers que les tâches GitHub Actions publient dans `data/`.

## Mise en service (une seule fois)

1. **Publier l'appli** : dépôt, Settings, Pages. Source : « Deploy from a branch », branche `main`, dossier `/ (root)`. L'adresse sera `https://babas50.github.io/Zapette/`.
2. **Installer sur Android** : ouvrir cette adresse dans Chrome, menu ⋮, « Ajouter à l'écran d'accueil » (ou « Installer l'application »).
3. **Premières données** : onglet Actions, lancer « Catalogue et séries » puis « Actus » (bouton « Run workflow »). Ensuite tout tourne seul.
4. **Alertes séries (facultatif)** : dans l'appli, Nos goûts, Alertes séries. Suivre les 3 étapes (appli ntfy, secret `NTFY_TOPIC`).
5. **Partage entre deux téléphones (facultatif)** : Nos goûts, Synchronisation. Un jeton GitHub « fine-grained » limité au dépôt Zapette, permission Contents en lecture et écriture.

## Tâches automatiques

| Workflow | Quand | Produit |
|---|---|---|
| Programmes TNT | chaque nuit, 5 h 45 | `data/programmes-tnt.json` |
| Catalogue et séries | chaque nuit, 6 h 15, et à chaque modification de `config/zapette.json` | `data/catalogue.json`, `data/series.json`, `data/fournisseurs.json` |
| Actus | 6 h, 11 h, 16 h, 20 h | `data/actus.json` |

Heures de Paris en hiver. Chaque tâche garde le fichier précédent en cas d'échec.

## Réglages partagés

- `config/zapette.json` : plateformes couvertes par le catalogue et séries suivies. Une modification relance le catalogue.
- `config/preferences.json` : titres masqués (« Pas pour nous », « Déjà vus ») et exclusions.

Sans jeton, l'appli garde ces réglages sur le téléphone. Le dépôt est public : ces deux fichiers sont lisibles par tous.

## Sources et règles

- **Programmes TNT** : voir [programmes-tnt.md](programmes-tnt.md). Aucune exclusion dans le guide.
- **Catalogue des plateformes** : TMDB `discover`, disponibilité en abonnement (`flatrate`) en France, fournie à TMDB par JustWatch. Location et achat écartés. Les 200 titres les plus populaires et les 60 plus récents par plateforme et par type.
- **Exclusions** (recherche plateformes seulement) : animation (genre 16), jeunesse (10751, 10762), ados (mots-clés TMDB, imparfait), asiatiques (langue d'origine), genres choisis, note minimum, durée maximum des films.
- **Séries** : statut et dates TMDB, donc dates du pays d'origine. États : en cours, annoncée, en attente, annulée, terminée. La date d'une saison est cherchée dans « prochain épisode », puis dans la liste des saisons.
- **Actus** : flux RSS d'AlloCiné (vérifiés le 15/12/2026) et de Télérama (non vérifié). Seuls le titre, le lien, la date et l'extrait publié dans le flux sont gardés, jamais l'article ni les images. Sorties en salles : TMDB, région FR.
- **Replay** : déduit de la chaîne (TF1+, M6+, France.tv, Arte.tv). Le lien ouvre le service, sans garantie que le programme y soit.

## Développement

```sh
python -m http.server 8000          # puis http://localhost:8000
python -m unittest discover -s tests
node --test tests/*.test.mjs
```

Structure : `index.html`, `sw.js` (hors ligne), `manifest.webmanifest`, `app/style.css`, `app/js/logique.js` (fonctions pures testées), `app/js/etat.js` (données et synchronisation), `app/js/vues/` (un fichier par onglet).
