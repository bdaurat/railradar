RailRadar est un compagnon ferroviaire discret : il dit en une seconde si une gare, une ligne ou un train suivi rencontre une perturbation. L'interface s'inspire de l'univers ferroviaire français (prune et magenta, ardoise bleutée, typographie géométrique chaleureuse) **sans reprendre aucun logo ni laisser croire à un service officiel**. RailRadar est un outil indépendant.

## Principes

1. **Calme d'abord.** Le widget reste à l'écran toute la journée : surfaces sombres et mates, une seule couleur vive à la fois, aucun clignotement.
2. **L'état avant le détail.** Ordre de lecture : statut → phrase d'état → chiffre → une alerte. Le reste attend le format étendu.
3. **Honnêteté des données.** Chaque écran affiche l'heure de mise à jour et la provenance. Ce qui est fictif est marqué « Données fictives » ou « Démo », toujours.
4. **Jamais la couleur seule.** Chaque statut = couleur + forme d'icône + mot.

## Ton et rédaction

- Français, vouvoiement implicite, phrases courtes à l'indicatif : « Trafic perturbé sur vos favoris », « Circulation interrompue », « Reprise estimée 14:30 ».
- Casse de phrase partout ; capitales seulement dans les surtitres (`overline`).
- Heures au format 24 h `HH:MM` en mono (`time`) ; « Màj 12:41 » pour la fraîcheur.
- Pas d'emoji, pas de points d'exclamation, pas de jargon interne (on écrit « travaux », pas « INTERV »).
- Ne jamais écrire « SNCF » dans l'interface hors citation d'une source de données (« Source : SNCF Open Data »).

## Couleur

- Deux thèmes : **Nuit** (`dark`, par défaut, ardoise bleutée) et **Jour** (`light`). Le widget suit le thème du système.
- Fond `bg`, widgets et cartes sur `surface`, puits internes et survols sur `surface-2`, pression sur `surface-3`.
- Texte `ink` ; secondaire `ink-muted` ; métadonnées `ink-faint`. Tous ≥ 4,5:1 sur `bg`, `surface` et `surface-2` dans les deux thèmes.
- Marque : dégradé à 135° de `brand` (prune) vers `brand-end` (magenta), réservé au bouton principal, à la chip active et à la marque. Texte dessus : `on-brand`. Texte coloré de marque : `brand-ink`.
- Statuts : `status-ok` (normal), `status-delay` (perturbé), `status-major` (interrompu), `status-works` (travaux), `status-unknown`. Chaque statut a un fond `-soft` pour les pastilles. Vert et rouge ont des luminances proches : ils ne sont jamais distingués par la couleur seule, l'icône et le mot sont obligatoires.
- Contours de contrôles en `line-strong` (≥3:1) ; filets décoratifs en `line`.
- Focus clavier : anneau plein 2 px `focus`, décalé de 2 px, ≥3:1 sur toutes les surfaces.

## Typographie

- **Figtree** (Google Fonts) pour toute l'interface : géométrique, humaine, très lisible en petit. Chiffres tabulaires activés (`tnum`).
- **IBM Plex Mono** pour les heures, numéros de train et codes de ligne (`time`, `rr-line`).
- Échelle : `display` 32 (app web seulement), `metric` 28 (compteur), `title` 18, `headline` 15 (état du widget), `body` 13, `label` 12, `overline` 11 en capitales espacées.
- Graisses : 500 pour le texte, 600 pour les libellés, 700 pour titres et chiffres. Jamais de 300.

## Espacement, rayons, ombres

- Pas de 4 px : `space-1` 2 → `space-7` 32. Widget compact en `space-4` (12), cartes en `space-5` (16).
- Rayons : `radius-lg` 22 pour les widgets flottants, `radius-md` 16 pour cartes et puits, `radius-sm` 10 pour boutons, `radius-pill` pour pastilles et chips, `radius-xs` 6 pour badges.
- Ombres : `shadow-float` pour ce qui flotte (widget PC, panneaux sur la carte), `shadow-card` à peine visible pour les cartes. Pas d'autre ombre.

## Mouvement

- Durées : `duration-fast` 140 ms (survol, pression), `duration-base` 240 ms (changement de statut, valeurs actualisées), `duration-slow` 420 ms (déplier, ouvrir l'étendu), `duration-breath` 2,4 s (point « en direct »).
- Courbes : `ease-out` pour entrer et déplier, `ease-in-out` pour changer en place.
- Un changement de valeur = fondu + glissement de 3 px. Un compteur s'incrémente, il ne saute pas. Actualiser = une rotation de l'icône.
- Interdits : clignotement, rebond, secousse, pulsation de couleur. Seules animations en boucle : la respiration du point « en direct » (opacité) et l'onde lente d'un incident majeur sur la carte.
- `prefers-reduced-motion` : toutes les transitions passent à 1 ms.

## Iconographie

- Jeu d'icônes propre à RailRadar (`RailRadar.icon(name)` dans `components/bundle.js`) : trait 1,8 px, extrémités arrondies, grille 16 px, `currentColor`.
- Formes de statut : rond coché (normal), horloge (perturbé), octogone barré (interrompu), losange (travaux), rond pointillé (inconnu).
- Marque : carré arrondi en dégradé prune → magenta, un rail horizontal et deux arcs de balayage (`RailRadar.mark()`). Dessin original ; aucun logo tiers n'est utilisé ni imité.

## Données

- Tant qu'aucune source n'est branchée, toutes les données sont celles de `RailRadar.demo` (`provenance: "fictive"`) et chaque écran porte le badge `rr-data--fictive`.
- Sources prévues : flux GTFS-RT (retards, annulations) et SIRI SX (messages de perturbation) publiés sur les portails open data ferroviaires et transport.data.gouv.fr. Une donnée issue de ces flux passe en `rr-data--confirmed` ; un calcul RailRadar en `rr-data--estimated`.

## Composants

Widgets : `CompactWidget`, `ExpandedWidget`, `IosWidget`. Statuts : `StatusPill`, `DataProvenance`. Actions : `Button`, `FilterChip`. Contenu : `IncidentCard`, `LineBadge`. Chacun a ses règles dans `components/<Comp>/README.md`.

Pour les utiliser : charger `tokens.css`, puis `components/bundle.css` (qui importe Figtree et IBM Plex Mono), puis `components/bundle.js` (expose `window.RailRadar`). `RailRadar.widget(element, { scenario, expanded })` monte le widget complet.
