#!/usr/bin/env python3
"""
build_data.py — Outil de build hors-ligne des donnees Wakfu.

Lance-le quand Ankama patche le jeu. Il :
  1. lit la version courante sur le CDN Ankama (config.json)
  2. telecharge items.json / actions.json / itemTypes.json (cache dans raw/)
  3. decode les stats d'equipement via la table actions.json
  4. filtre les items equipables et trim les champs inutiles
  5. ecrit docs/data/items.min.json (compact) + docs/data/meta.json

Le CDN n'envoie pas d'en-tetes CORS : impossible de le fetch depuis le
navigateur. On fait donc tout ici, cote serveur, et le site GitHub Pages
consomme le JSON compact en meme-origine.

Usage :  python tools/build_data.py            (utilise le cache si present)
         python tools/build_data.py --refresh  (force le re-telechargement)
"""
import json, os, sys, time, urllib.request

CDN = "https://wakfu.cdn.ankama.com/gamedata"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "docs", "data")

# actionId -> (cle_courte, categorie). Categorie : off=offensif, def=defensif,
# crit, carac=contrainte. params[0] = valeur ; pour les effets "multi", on
# garde aussi params[2] = nombre d'elements concernes.
KEEP = {
    # --- Maitrises (offensif) ---
    1068: ("maitrise_elem_multi", "off"), 120: ("maitrise_elem", "off"),
    122: ("maitrise_feu", "off"), 123: ("maitrise_terre", "off"),
    124: ("maitrise_eau", "off"), 125: ("maitrise_air", "off"),
    1052: ("maitrise_melee", "off"), 1053: ("maitrise_distance", "off"),
    1055: ("maitrise_berserk", "off"), 180: ("maitrise_dos", "off"),
    26: ("maitrise_soin", "off"), 149: ("maitrise_critique", "off"),
    # --- Coup critique ---
    150: ("coup_critique", "crit"), 168: ("coup_critique_perte", "crit"),
    # --- Resistances (defensif) ---
    80: ("res_elem", "def"), 82: ("res_feu", "def"), 83: ("res_eau", "def"),
    84: ("res_terre", "def"), 85: ("res_air", "def"),
    1069: ("res_elem_multi", "def"), 988: ("res_critique", "def"),
    71: ("res_dos", "def"), 90: ("res_elem_perte", "def"),
    100: ("res_elem_perte_nocap", "def"),
    # --- PV / Parade (survie) ---
    20: ("pv", "def"), 875: ("parade", "def"), 876: ("parade_perte", "def"),
    # --- Caracteristiques / contraintes ---
    31: ("pa", "carac"), 41: ("pm", "carac"), 191: ("pw", "carac"),
    160: ("portee", "carac"), 173: ("tacle", "carac"),
    175: ("esquive", "carac"), 171: ("initiative", "carac"),
}
# actionIds "multi-element" : params[2] porte le nombre d'elements.
MULTI = {1068, 1069}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "wakfu-build-tool"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def load(name, version, refresh):
    """Charge un gamedata json depuis le cache raw/, sinon le telecharge."""
    path = os.path.join(RAW, name)
    if refresh or not os.path.exists(path):
        url = f"{CDN}/{version}/{name}"
        print(f"  telechargement {url}")
        data = fetch(url)
        os.makedirs(RAW, exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main():
    refresh = "--refresh" in sys.argv
    os.makedirs(OUT, exist_ok=True)

    print("1. version courante…")
    version = json.loads(fetch(f"{CDN}/config.json"))["version"]
    print(f"   -> {version}")

    print("2. chargement des gamedata…")
    items = load("items.json", version, refresh)
    actions = load("actions.json", version, refresh)
    itypes = load("itemTypes.json", version, refresh)

    # itemTypeId -> info de slot (positions sur le perso + 2 mains ?)
    import re
    def clean(t): return re.sub(r"\{.*?\}", "", t).strip()
    slots = {}
    for t in itypes:
        d = t["definition"]
        title = clean(t.get("title", {}).get("fr", ""))
        slots[d["id"]] = {
            "positions": d.get("equipmentPositions", []),
            "name": title,
            "twoHanded": "Deux mains" in title,
        }

    print("3. decodage + filtrage…")
    out = []
    slot_counts = {}
    for it in items:
        item = it["definition"]["item"]
        tid = item["baseParameters"]["itemTypeId"]
        sl = slots.get(tid)
        if not sl or not sl["positions"]:
            continue  # non equipable (ressource, consommable…)

        fx = []
        for e in it["definition"].get("equipEffects", []):
            d = e["effect"]["definition"]
            aid = d["actionId"]
            if aid not in KEEP:
                continue
            p = d["params"]
            val = p[0] if p else 0
            entry = [aid, val]
            if aid in MULTI and len(p) > 2:
                entry.append(int(p[2]))  # nombre d'elements
            fx.append(entry)

        out.append({
            "id": item["id"],
            "n": it.get("title", {}).get("fr", "?"),
            "lv": item["level"],
            "t": tid,
            "slot": "+".join(sl["positions"]),  # clé canonique (anneaux = 2 positions)
            "2h": sl["twoHanded"],
            "r": item["baseParameters"]["rarity"],
            "set": item["baseParameters"].get("itemSetId", -1),
            "fx": fx,
        })
        pos = "+".join(sl["positions"])
        slot_counts[pos] = slot_counts.get(pos, 0) + 1

    # table actionId -> libelle court + categorie, pour le front
    labels = {str(aid): {"k": k, "cat": cat} for aid, (k, cat) in KEEP.items()}

    meta = {
        "version": version,
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "totalEquip": len(out),
        "slotCounts": slot_counts,
        "labels": labels,
    }

    with open(os.path.join(OUT, "items.min.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    size = os.path.getsize(os.path.join(OUT, "items.min.json"))
    print(f"4. ecrit {len(out)} items equipables -> docs/data/items.min.json "
          f"({size/1024:.0f} Ko)")
    print(f"   meta -> docs/data/meta.json (version {version})")


if __name__ == "__main__":
    main()
