# RailRadar

Petit compagnon ferroviaire : en un coup d'œil, savoir si vos gares, trajets ou trains favoris sont perturbés.

**RailRadar est un outil indépendant. Il n'est ni édité ni approuvé par la SNCF.**

## Utiliser

Ouvrir l'app : https://bdaurat.github.io/railradar/

Sur iPhone : ouvrir le lien dans Safari, bouton Partager, puis « Sur l'écran d'accueil ».

## Données

Tout vient de l'open data, sans clé d'API, lu directement par le navigateur :

| Donnée | Flux |
| --- | --- |
| Retards, suppressions, arrêts non desservis | GTFS-RT Trip Updates SNCF, via transport.data.gouv.fr |
| Messages de perturbation et travaux | SIRI Lite Situation Exchange SNCF, via transport.data.gouv.fr |
| Gares (noms, codes UIC, positions) | « Gares de voyageurs », ressources.data.sncf.com |

Couverture : TER, TGV INOUI, OUIGO, Intercités, cars TER. Les RER et Transilien ne sont pas dans ces flux.

Si les flux en direct sont injoignables, l'app affiche `snapshot.json`, un instantané réel daté et signalé comme figé.

## Structure

- `index.html` : l'app complète (générée).
- `src/` : sources (`data.js` lecture des flux et modèle, `app.js` interface, `app.css` styles).
- `design/` : la direction artistique (jetons, composants, règles).
- `tools/build.py` : régénère `index.html` à partir de `src/` et `design/`.
- `tools/snap.py` : régénère `snapshot.json` et `stations.json` (Python, `gtfs-realtime-bindings`).
