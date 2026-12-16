Le format étendu du widget PC : favoris, événements et mini-carte, déplié depuis le format compact sans changer de fenêtre.

**Le consommateur fournit** les mêmes données que le compact, plus la liste complète des événements et, pour la carte, les tronçons et gares suivis avec leur statut.

**Règles**
- Passe de 300 à 360 px de large et se déplie en hauteur (`duration-slow`, `ease-out`) ; le contenu apparaît 120 ms après, en fondu.
- Trois vues dans un sélecteur segmenté : Favoris, Événements, Carte. Le curseur glisse d'un onglet à l'autre.
- La mini-carte est un schéma, pas une carte géographique : lignes suivies en `map-rail`, tronçons touchés dans la couleur du statut (travaux en pointillé), incident majeur signalé par une onde lente.
- Toute gare de la carte est focalisable au clavier et nommée au survol.
