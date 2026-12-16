La pastille qui dit l'état d'une gare, d'une ligne ou d'un train : couleur, icône et mot, toujours les trois.

**Le consommateur fournit** `data-status` (`ok`, `delay`, `major`, `works`, `unknown`) ; le libellé par défaut vient de `RailRadar.statusLabel`.

**Règles**
- Le mot n'est jamais omis, sauf la variante point (`rr-pill--dot`) utilisée en liste, qui garde un `title`.
- Chaque statut a sa forme d'icône (rond coché, horloge, octogone barré, losange, rond pointillé) : on les distingue sans la couleur.
- Taille normale 26 px dans les panneaux, `rr-pill--sm` 22 px dans les widgets.
- Le changement d'état anime fond et couleur en `duration-base` et fait glisser le contenu (`rr-swap`).
