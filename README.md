# Gobmou — Optimiseur de build Wakfu

Outil web statique qui calcule une **frontière efficiente** entre deux critères
de build au choix (dégâts, survie, maîtrises, PV, résistance…) pour le jeu Wakfu.

- 100 % client (HTML/CSS/JS), hébergé sur GitHub Pages.
- Données issues du CDN officiel Ankama, pré-traitées et embarquées dans `docs/data/`.
- Optimisation sous contraintes (PA/PM/PO/PW prioritaires + minimums secondaires),
  gestion rareté / épique-relique / items imposés et bannis.

## Mettre à jour les données (quand Ankama patche)

```
python tools/build_data.py --refresh
```

Régénère `docs/data/items.min.json` + `meta.json` depuis le CDN.

## Développement local

```
cd docs
python -m http.server 8765
```

Puis ouvrir http://localhost:8765
