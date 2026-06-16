# Étape 1 — Structure des données Ankama (version 1.91.1.54)

## Fichiers gamedata utiles (CDN : https://wakfu.cdn.ankama.com/gamedata/{version}/)
- `config.json` → donne la `version` courante
- `items.json` (~15 Mo, 8324 items) → les équipements
- `actions.json` (71 entrées) → **table de vérité** : actionId → libellé de la stat
- `itemTypes.json` → itemTypeId → type d'équipement (slot) + hiérarchie parentId
- `states.json`, `equipmentItemTypes.json` → secondaires pour l'instant

## Principe d'encodage (le point central)
Un item n'a PAS de champs nommés `maitrise`/`resistance`. Il a :
```
item.definition.equipEffects[] -> effect.definition { actionId, params[] }
```
- `actionId` = QUELLE stat (à croiser avec actions.json)
- `params[0]` ( = [#1] dans la description) = la VALEUR
- pour les effets multi-éléments, `params[2]` = NOMBRE d'éléments concernés

## Table actionId -> stat (celles qui comptent pour nos formules)

### Maîtrises (offensif)
| actionId | stat | params |
|---|---|---|
| 1068 | Maîtrise élémentaire dans N éléments | [val, 0, N, 0] |
| 120  | Maîtrise élémentaire (générique) | [val, 0] |
| 122/123/124/125 | Maîtrise Feu/Terre/Eau/Air | [val, 0] |
| 1052 | Maîtrise Mêlée | [val, 0] |
| 1053 | Maîtrise Distance | [val, 0] |
| 1055 | Maîtrise Berserk | [val, 0] |
| 180  | Maîtrise Dos | [val, 0] |
| 26   | Maîtrise Soin | [val, 0] |
| 149  | Maîtrise Critique (bonus de maîtrise appliqué sur les coups critiques) | [val, 0] |

### Critique
| 150 | Coup Critique (%) — le %CC | [val, 0] |
| 168 | Perte Coup Critique (%) | [val, 0] |

### Résistances (survie)
| 80 | Résistance élémentaire (générique) | [val, 0] |
| 82/83/84/85 | Résistance Feu/Eau/Terre/Air | [val, 0] |
| 1069 | Résistance dans N éléments | [val, 0, N, 0] |
| 988 | Résistance Critique | [val, 0] |
| 71 | Résistance Dos | [val, 0] |

### PV & parade (survie)
| 20 | Point de Vie (PV) | [val, 0, 1, 0, 0, 0] |
| 875 | Parade | [val, 0] |
| 876 | Perte Parade | [val, 0] |

### Caractéristiques (contraintes)
| 31 | PA | [val, 0, 1, 0, 0, 0] |
| 41 | PM | [val, 0, 1, 0, 0, 0] |
| 191 | PW | [val, 0, 1, 0, 0, 0] |
| 160 | Portée | [val, 0] |
| 175 | Esquive |
| 173 | Tacle |
| 171 | Initiative |

## ⚠️ Découverte importante : pas de stat "% Dommages infligés (DI)"
La recherche dans actions.json ne renvoie AUCUN effet "% Dommages infligés".
Les seuls "Dommage : X" (actionId 1, 1083...) sont les dégâts d'ATTAQUE des armes, pas un bonus d'équipement.
=> En Wakfu moderne, le DI n'est plus une stat d'équipement. Le terme (1 + DI/100) de la formule
   vaut donc 1 (DI=0) si on se base uniquement sur le stuff. À rediscuter avant le moteur de calcul.

## Slots d'équipement (itemTypeId -> itemTypes.json)
14 emplacements perso. Le slot vient de `itemTypes.json` champ `equipmentPositions`.
itemTypeId -> position(s) -> nb items :
- 134 HEAD Casque (913)
- 120 NECK Amulette (730)
- 136 CHEST Plastron (751)
- 138 SHOULDERS Épaulettes (695)
- 132 BACK Cape (798)
- 133 BELT Ceinture (697)
- 119 LEGS Bottes (827)
- 103 LEFT_HAND+RIGHT_HAND Anneau (847)  -> occupe 2 slots
- FIRST_WEAPON : armes (110/112/253/223/108/113/114/115/111/101/254/117...) ~1000
- SECOND_WEAPON : 189 Bouclier / 112 Dague (292)
- 646/537 ACCESSORY Emblème/Outil (132)

Règle arme : une arme "Deux mains" prend FIRST_WEAPON et bloque SECOND_WEAPON.
Une arme "Une main" laisse SECOND_WEAPON libre (bouclier/dague).

7674 items équipables / 8324. Champ `item.level` présent (filtre tranche de niveau).
Champ `baseParameters.itemSetId` = panoplie (bonus de set, à intégrer plus tard).
Élagage prévu : filtre niveau+élément -> dominance de Pareto par slot -> combinaison.
