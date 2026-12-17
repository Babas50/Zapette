# L'appli Zapette

Appli web installable (PWA) en HTML, CSS et JavaScript, sans outil de construction. Elle ne contient aucune clé : elle lit les fichiers que les tâches GitHub Actions publient dans `data/`.

## Mise en service (une seule fois)

1. **Publier l'appli** : dépôt, Settings, Pages. Source : « Deploy from a branch », branche `main`, dossier `/ (root)`. L'adresse sera `https://babas50.github.io/Zapette/`.
2. **Installer sur Android** : ouvrir cette adresse dans Chrome, menu ⋮, « Ajouter à l'écran d'accueil » (ou « Installer l'application »).
3. **Premières données** : onglet Actions, lancer « Catalogue et séries » puis « Actus » (bouton « Run workflow »). Ensuite tout tourne seul.

## Tâches automatiques

| Workflow | Quand | Produit |
|---|---|---|
| Programmes TNT | chaque nuit, 5 h 45 | `data/programmes-tnt.json` |
| Catalogue et séries | chaque nuit, 6 h 15, et quand la liste des plateformes (`config/zapette.json`) change | `data/catalogue.json`, `data/series.json`, `data/fournisseurs.json`, `data/arrivees.json` |
| Actus | 6 h, 11 h, 16 h, 20 h | `data/actus.json` |

Heures de Paris en hiver. Chaque tâche garde le fichier précédent en cas d'échec.

## Profil de chacun

Séries suivies, titres masqués (« Pas pour moi », « Déjà vus », « À voir », « À revoir »), exclusions et choix d'affichage restent dans le stockage local du navigateur de chaque téléphone. Rien de personnel n'est envoyé ni écrit dans le dépôt. L'appli demande au navigateur un stockage persistant (`navigator.storage.persist`), qu'il n'efface pas de lui-même quand l'espace manque. Effacer soi-même les données du navigateur, ou désinstaller l'appli, efface quand même le profil : Réglages propose une sauvegarde : « Exporter » ouvre le menu Partager d'Android avec le fichier (pour le ranger dans ikDrive par exemple), « Télécharger » le dépose dans les Téléchargements en secours, « Importer » le relit via le sélecteur de fichiers, vérifie le format et montre ce qui va changer avant de remplacer. Le fichier partagé porte l'extension `.txt` car Chrome sur Android refuse de partager un `.json` ; son contenu reste du JSON et l'import accepte les deux.

Le dépôt ne contient que des données publiques : programmes, catalogue des plateformes et état de toutes les séries connues. `config/zapette.json` liste les plateformes couvertes par le catalogue.

## Alertes séries

Pas de notification poussée : elle demanderait que le serveur connaisse vos séries. À l'ouverture, l'appli compare l'état de chaque série suivie (état, saison, date annoncée) avec celui de votre dernière visite. Une différence affiche une pastille sur l'onglet Séries et une mention « Nouveau » sur la série.

## Sources et règles

- **Programmes TNT** : voir [programmes-tnt.md](programmes-tnt.md). Aucune exclusion dans le guide.
- **Catalogue des plateformes** : TMDB `discover`, disponibilité en France fournie à TMDB par JustWatch (TMDB exige de citer JustWatch : c'est fait en pied de la Recherche, sur chaque fiche et dans À propos). Abonnement (`flatrate`) sur les plateformes de `config/zapette.json` : les 200 titres les plus populaires et les 60 plus récents par plateforme et par type. Location (`rent`) et achat (`buy`) dans les boutiques de `config/zapette.json` : 200 populaires et 60 récents par boutique, type et mode. Pas de prix.
- **Filtres de la Recherche** : Mes plateformes (abonnements cochés), Films et séries, Accès (inclus dans l'abonnement par défaut, location, achat), Nouveautés (7 ou 30 jours), Note TMDB (6,5 et plus par défaut), Genres, Animation et jeunesse, Origine.
- **Nouveautés** : TMDB ne donne pas la date d'arrivée d'un titre sur une plateforme. `data/arrivees.json` garde la date à laquelle le relevé de chaque nuit a vu le titre pour la première fois sur chaque plateforme d'abonnement. Le premier relevé ne compte rien comme nouveau. Un titre absent plus de 90 jours qui revient compte comme une nouvelle arrivée. Limite : un titre ancien qui entre dans les 200 plus populaires est compté comme arrivé.
- **Exclusions** (recherche plateformes seulement) : animation (genre 16) et jeunesse (séries « Enfants », 10762) dans le filtre « Animation et jeunesse » de la Recherche, cochés par défaut ; le genre Familial (10751) n'est plus exclu d'office. Genres choisis et durée maximum des films dans Réglages, Exclusions avancées.
- **Listes** : À voir, À revoir, Déjà vus, Pas pour moi. Un titre n'est que dans une liste à la fois. Par défaut la Recherche cache les titres des quatre listes ; une pastille par liste n'affiche que cette liste. Une recherche par titre signale les titres rangés dans une liste.
- **Séries** : environ 2 000 séries connues, celles des plateformes plus les séries populaires, très notées ou en cours de diffusion (TMDB). Une série hors de cette base ne peut pas être suivie. Statut et dates TMDB, donc dates du pays d'origine, rafraîchis chaque nuit. États : en cours, annoncée, en attente, annulée, terminée. La date d'une saison est cherchée dans « prochain épisode », puis dans la liste des saisons.
- **Actus** : flux RSS d'AlloCiné et de Télérama (cinéma, télévision, séries), vérifiés le 15/12/2026. Seuls le titre, le lien et la date sont gardés : pas d'extrait, car les mentions légales de Télérama interdisent toute rediffusion même partielle et le dépôt est public. Toucher un article ouvre le site d'origine. Sorties en salles : TMDB, région FR.
- **Replay** : déduit de la chaîne (TF1+, M6+, France.tv, Arte.tv). Le lien ouvre le service, sans garantie que le programme y soit.

## Développement

```sh
python -m http.server 8000          # puis http://localhost:8000
python -m unittest discover -s tests
node --test tests/*.test.mjs
```

Structure : `index.html`, `sw.js` (hors ligne), `manifest.webmanifest`, `app/style.css`, `app/js/logique.js` (fonctions pures testées), `app/js/etat.js` (données et profil local), `app/js/vues/` (un fichier par onglet).
