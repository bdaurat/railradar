Le badge de provenance et l'indicateur de fraîcheur : toute information affichée dit d'où elle vient et de quand elle date.

**Règles**
- `rr-data--fictive` (bordure pointillée + hachures) sur tout ce qui est démo ou maquette. Obligatoire tant qu'aucune source réelle n'est branchée.
- `rr-data--estimated` (pointillés fins) pour une heure de reprise calculée par RailRadar.
- `rr-data--confirmed` (filet plein + point vert) uniquement pour une donnée issue d'un flux officiel (GTFS-RT, SIRI SX).
- L'heure de mise à jour (`time`, mono) accompagne chaque écran. Flux en retard : point ambre fixe et mention explicite.
