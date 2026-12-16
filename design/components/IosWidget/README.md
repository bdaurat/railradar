Les trois tailles de widget iPhone (petit, moyen, grand), dessinées aux dimensions iOS réelles en points.

**Le consommateur fournit** le statut global, le nombre d'incidents, jusqu'à 4 favoris avec statut, l'heure de mise à jour et la provenance ; le grand format reçoit aussi le schéma de carte.

**Règles**
- Petit : le chiffre (`metric`, 34 px) et une pastille. Moyen : phrase d'état à gauche, 4 favoris à droite. Grand : état, compteur, schéma, 2 favoris.
- Rayon 22 px (le système arrondit les widgets), marge 14 px.
- Toucher n'importe où ouvre l'app sur l'élément concerné ; pas de boutons dans le petit format.
- Les widgets natifs (WidgetKit / SwiftUI) reprennent ces jetons à l'identique : couleurs par thème, Figtree en police embarquée.
