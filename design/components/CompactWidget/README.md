Le widget flottant PC en format compact : un seul coup d'œil pour savoir si les favoris de l'utilisateur sont touchés.

**Structure, de haut en bas.** Marque + badge de provenance ; pastille de statut global + phrase d'état (`headline`) ; compteur d'incidents (`metric`) ; une seule alerte, la plus grave ; pied avec fraîcheur (`rr-fresh`) et un point par favori.

**Le consommateur fournit** : le statut global (le pire statut parmi les favoris), le nombre d'incidents actifs, l'alerte prioritaire (ligne, titre, lieu, échéance), la liste des favoris avec leur statut, l'heure de dernière mise à jour et la provenance (`fictive`, `estimated`, `confirmed`).

**Règles**
- Largeur fixe 300 px, `radius-lg`, `shadow-float`, posé sur `surface`. Jamais plus de 3 niveaux de texte.
- Une seule alerte affichée ; les autres vont dans le format étendu.
- Les outils (actualiser, agrandir) restent à 60 % d'opacité et s'affirment au survol ou au focus.
- Un changement de statut se fait par fondu + glissement de 3 px (`duration-base`, `ease-in-out`) ; le compteur s'incrémente en 360 ms. Aucun clignotement.
- Le point « en direct » respire en opacité (`duration-breath`) ; il devient ambre et immobile quand le flux a plus de 5 min de retard.
- Tant que les données ne sont pas réelles, le badge « Démo » reste visible dans l'en-tête.
