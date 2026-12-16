# RailRadar pour Android

Un widget d'écran d'accueil, gratuit, qui reprend le widget iPhone : vos trajets favoris, le trajet de l'heure
mis en avant, « Tout roule » quand tout va bien, sinon le bandeau passe en couleur et donne le plan B.

**Outil indépendant, ni édité ni approuvé par la SNCF.** Données : open data SNCF (GTFS-RT via transport.data.gouv.fr), sans compte ni clé.

## Installer (5 minutes, gratuit)

1. Sur le téléphone, ouvrir la page des versions : https://github.com/bdaurat/railradar/releases/latest
2. Toucher le fichier **RailRadar-x.y.apk** pour le télécharger.
3. Ouvrir le fichier téléchargé. Android demande d'autoriser l'installation depuis Chrome (ou « Fichiers ») : accepter, puis **Installer**.
   Play Protect peut avertir que l'app est inconnue (elle ne vient pas du Play Store) : « Plus d'infos » puis « Installer quand même ».
4. L'app **RailRadar** s'ouvre sur « Mes favoris ». Saisir un favori par ligne, toucher **Vérifier** pour voir les gares reconnues, puis **Enregistrer**.
5. Ajouter le widget : appui long sur l'écran d'accueil, **Widgets**, chercher **RailRadar**, le glisser sur l'écran.

Mise à jour : installer la nouvelle version par-dessus, les favoris sont conservés.

## Favoris

Même syntaxe que sur iPhone :

```
Givors > Lyon Part Dieu
Lyon Part Dieu > Givors @16
Lyon Part Dieu
6194
```

- `Départ > Arrivée` : un trajet (un sens ; ajoutez le retour comme un autre trajet).
- `@16` : ce trajet est mis en avant à partir de 16 h.
- Un nom seul : une gare. Un numéro : un train.

## Le widget

- Trois tailles : petit (2×2), moyen (4×2), grand (4×4). Redimensionner le widget change l'affichage.
- Toucher le widget ouvre l'app web RailRadar ; la roue ouvre les favoris ; l'heure (↻) actualise tout de suite.
- Actualisation automatique toutes les 15 minutes environ (minimum imposé par Android ; le téléphone peut l'espacer en économie d'énergie).
- Thème clair ou sombre selon le téléphone.
- Sans réseau, le dernier état réel reste affiché avec la mention « Hors ligne ». Rien n'est jamais inventé.

## Développement

- `app/src/main/java/.../core/` : décodage GTFS-RT et logique (port Kotlin de `widget/RailRadar.js`, mêmes résultats sur les données réelles).
- `RailRadarWidget.kt` (affichage), `UpdateWorker.kt` (actualisation, WorkManager), `SettingsActivity.kt` (favoris).
- `tools/layouts.py` génère les mises en page du widget ; `tools/icons.py` les icônes à partir de `icon-512.png`.
- Compilation : `./gradlew assembleRelease` (JDK 17, SDK Android 35). La CI GitHub (`.github/workflows/android.yml`) compile à chaque modification de `android/` et publie une version GitHub quand `versionName` change.
- Signature : `signing/railradar.p12` (mot de passe `railradar-android`) est volontairement dans le dépôt pour que chaque version s'installe par-dessus la précédente. C'est une clé propre à cette app de loisir, sans autre usage.
