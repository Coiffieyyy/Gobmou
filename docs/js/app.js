// app.js — squelette : charge la donnée embarquée et la rend visible.
// Tout est en même-origine (data/*.json) -> aucun CORS.

const SLOT_LABELS = {
  HEAD: "Casque", NECK: "Amulette", CHEST: "Plastron", SHOULDERS: "Épaulettes",
  BACK: "Cape", BELT: "Ceinture", LEGS: "Bottes",
  "LEFT_HAND+RIGHT_HAND": "Anneaux (×2)",
  FIRST_WEAPON: "Arme principale", SECOND_WEAPON: "Seconde main",
  ACCESSORY: "Accessoire",
};
const RARITY = ["Commun", "Inhabituel", "Rare", "Mythique", "Légendaire",
                "Relique", "Souvenir", "Épique"];

const CAT_LABELS = {
  off: "offensif", def: "défensif", crit: "critique", carac: "caractéristique",
};

let META = null;
let ITEMS = [];
let ITEM_BY_ID = new Map();
const BANNED = new Set();         // ids d'items bannis
const FORCED = new Map();         // id -> item imposé dans le build

async function boot() {
  try {
    const [meta, items] = await Promise.all([
      fetch("data/meta.json").then(r => r.json()),
      fetch("data/items.min.json").then(r => r.json()),
    ]);
    META = meta;
    ITEMS = items;
    ITEM_BY_ID = new Map(items.map(it => [it.id, it]));
    document.getElementById("version").textContent = "v" + meta.version;
    setupSearch();
    setupContext();
    renderChips();
  } catch (e) {
    console.error("Erreur de chargement des données :", e);
  }
}

// Peuple le menu palier et gère le budget de points d'aptitude majeure.
function setupContext() {
  const sel = document.getElementById("palier");
  sel.innerHTML = PALIERS.map(p =>
    `<option value="${p}"${p === 230 ? " selected" : ""}>${p}</option>`).join("");

  const aptIds = ["apt-pa", "apt-pm", "apt-po", "apt-pw", "apt-res"];
  const num = id => +document.getElementById(id).value;
  const chk = id => document.getElementById(id).checked;
  const updateBaseReadout = () => {
    const pa = BASE_STATS.pa + num("class-pa") + (chk("apt-pa") ? 1 : 0);
    const pm = BASE_STATS.pm + num("class-pm") + (chk("apt-pm") ? 1 : 0);
    const pw = BASE_STATS.pw + num("class-pw") + (chk("apt-pw") ? 1 : 0);
    const po = BASE_STATS.po + num("class-po") + (chk("apt-po") ? 1 : 0);
    const res = BASE_STATS.resElem + (chk("apt-res") ? APT_RES_PER_POINT : 0);
    document.getElementById("base-readout").textContent =
      `Base du personnage : ${pa} PA · ${pm} PM · ${pw} PW · ${po} Portée · ${res} résistance/élément`;
  };
  const refresh = () => {
    const avail = aptPointsFor(+sel.value);
    const used = aptIds.filter(id => document.getElementById(id).checked).length;
    document.getElementById("apt-counter").textContent = `${used} / ${avail}`;
    for (const id of aptIds) {
      const el = document.getElementById(id);
      el.disabled = !el.checked && used >= avail;     // bloque au-delà du budget
    }
    updateBaseReadout();
  };
  for (const id of ["class-pa", "class-pm", "class-pw", "class-po"])
    document.getElementById(id).addEventListener("input", updateBaseReadout);

  // menus des 2 axes de la frontière (vides par défaut -> bouton désactivé)
  const opts = '<option value="">— Choisir —</option>'
    + AXIS_ORDER.map(k => `<option value="${k}">${AXES[k].label}</option>`).join("");
  const ax = document.getElementById("axis-x"), ay = document.getElementById("axis-y");
  ax.innerHTML = opts; ay.innerHTML = opts;
  const computeBtn = document.getElementById("compute");
  const warn = document.getElementById("axis-warn");
  const updateComputeBtn = () => {
    const x = ax.value, y = ay.value;
    const msg = (!x || !y) ? "Choisis les 2 critères ci-dessus pour activer le calcul."
      : x === y ? "Choisis deux critères différents." : "";
    computeBtn.disabled = !!msg;
    warn.textContent = msg;
    warn.style.display = msg ? "" : "none";
  };
  for (const el of [ax, ay])
    el.addEventListener("change", () => {
      updateComputeBtn();
      if (!computeBtn.disabled && FRONTIER.length) computeFrontier();
    });
  updateComputeBtn();
  sel.addEventListener("change", () => {
    const avail = aptPointsFor(+sel.value);
    let used = aptIds.filter(id => document.getElementById(id).checked).length;
    for (const id of aptIds) {                          // décoche l'excédent si on baisse le palier
      if (used <= avail) break;
      const el = document.getElementById(id);
      if (el.checked) { el.checked = false; used--; }
    }
    refresh();
  });
  for (const id of aptIds) document.getElementById(id).addEventListener("change", refresh);
  refresh();
}

// Décode la liste fx d'un item en stats lisibles via meta.labels.
function decode(item) {
  return item.fx.map(([aid, val, nbElem]) => {
    const info = META.labels[aid] || { k: "action_" + aid, cat: "carac" };
    return {
      key: info.k, cat: info.cat, value: val,
      nbElem: nbElem,           // pour les effets multi-éléments
    };
  });
}

function setupSearch() {
  const input = document.getElementById("search");
  const results = document.getElementById("results");
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    results.innerHTML = "";
    if (q.length < 2) return;
    const hits = ITEMS
      .filter(it => it.n.toLowerCase().includes(q))
      .sort((a, b) => b.lv - a.lv)
      .slice(0, 12);
    for (const it of hits) {
      const row = document.createElement("div");
      row.className = "result-row";
      row.innerHTML = `<span>${it.n}</span><span class="lv">Niveau ${it.lv} · ${SLOT_LABELS[it.slot] || it.slot}</span>`;
      row.onclick = () => showItem(it);
      results.appendChild(row);
    }
  });
}

function showItem(it) {
  const el = document.getElementById("item-detail");
  const stats = decode(it);
  const lines = stats.map(s => {
    let label = s.key.replace(/_/g, " ");
    if (s.nbElem) label += ` (${s.nbElem} élém.)`;
    return `<div class="stat-line">
      <span>${label}<span class="tag ${s.cat}">${CAT_LABELS[s.cat] || s.cat}</span></span>
      <span class="v">${s.value > 0 ? "+" : ""}${s.value}</span>
    </div>`;
  }).join("");
  el.innerHTML = `
    <div class="title">${it.n}</div>
    <div class="meta">Niveau ${it.lv} · ${SLOT_LABELS[it.slot] || it.slot}
      · ${RARITY[it.r] || "rareté " + it.r}${it["2h"] ? " · deux mains" : ""}</div>
    <div class="item-actions">
      <button class="mini" onclick="forceItem(${it.id})">✓ Imposer dans le build</button>
      <button class="mini ban" onclick="banItem(${it.id})">✗ Bannir</button>
    </div>
    ${lines || '<div class="hint">aucun effet d\'équipement décodé</div>'}`;
}

// ---- Items imposés / bannis ----

function forceItem(id) {
  const it = ITEM_BY_ID.get(id);
  if (!it) return;
  // épique/relique : un seul de chaque parmi les imposés
  const special = it.r === 7 ? 7 : it.r === 5 ? 5 : 0;
  if (special) {
    for (const f of FORCED.values())
      if (f.r === special && f.id !== id) {
        alert(`Un seul item ${special === 7 ? "Épique" : "Relique"} possible : retire d'abord « ${f.n} ».`);
        return;
      }
  }
  // un seul item par slot simple (les anneaux en acceptent 2)
  if (it.slot !== "LEFT_HAND+RIGHT_HAND") {
    for (const f of FORCED.values())
      if (f.slot === it.slot && f.id !== id) FORCED.delete(f.id);
  } else {
    const rings = [...FORCED.values()].filter(f => f.slot === it.slot);
    if (rings.length >= 2 && !FORCED.has(id)) {
      alert("Deux anneaux imposés au maximum."); return;
    }
  }
  BANNED.delete(id);
  FORCED.set(id, it);
  renderChips();
  if (FRONTIER.length) computeFrontier();
}

function banItem(id) {
  const it = ITEM_BY_ID.get(id);
  if (!it) return;
  FORCED.delete(id);
  BANNED.add(id);
  renderChips();
  if (FRONTIER.length) computeFrontier();
}

function unforce(id) { FORCED.delete(id); renderChips(); if (FRONTIER.length) computeFrontier(); }
function unban(id) { BANNED.delete(id); renderChips(); if (FRONTIER.length) computeFrontier(); }

// Copie dans le presse-papier + petit retour visuel.
function copyText(text, label) {
  navigator.clipboard.writeText(text).then(
    () => toast("Copié : " + label),
    () => toast("Échec de la copie")
  );
}
function copyItem(id) {
  const it = ITEM_BY_ID.get(id);
  if (it) copyText(it.n, it.n);
}
let CURRENT_BUILD = null;
function copyAllItems() {
  if (!CURRENT_BUILD) return;
  const names = CURRENT_BUILD.items.map(it => it.n).join("\n");
  copyText(names, `${CURRENT_BUILD.items.length} items`);
}
let toastTimer = null;
function toast(msg) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1600);
}

function renderChips() {
  const chip = (it, fn) =>
    `<span class="chip">${it.n} <span class="lv">(${RARITY[it.r] || it.r})</span>`
    + `<button onclick="${fn}(${it.id})" title="retirer">×</button></span>`;
  const f = [...FORCED.values()], b = [...BANNED].map(id => ITEM_BY_ID.get(id)).filter(Boolean);
  document.getElementById("forced-chips").innerHTML =
    f.length ? f.map(it => chip(it, "unforce")).join("") : '<span class="hint">aucun</span>';
  document.getElementById("banned-chips").innerHTML =
    b.length ? b.map(it => chip(it, "unban")).join("") : '<span class="hint">aucun</span>';
}

// ---- Frontière efficiente ----

// Bases du personnage (constantes Wakfu). On part de 100 de résistance élém.
const BASE_STATS = { pa: 6, pm: 3, po: 0, pw: 6, resElem: 100 };
const APT_RES_PER_POINT = 50;                         // Résistance élém. majeure
const PALIERS = [20, 35, 50, 65, 80, 95, 110, 125, 140, 155, 170, 185, 200, 215, 230, 245];
const APT_THRESHOLDS = [35, 80, 125, 170, 215];       // niveaux où on gagne 1 point majeur
const aptPointsFor = palier => APT_THRESHOLDS.filter(t => t <= palier).length;

function readContext() {
  const num = id => +document.getElementById(id).value;
  const chk = id => document.getElementById(id).checked;

  const conditions = new Set();
  const principal = document.getElementById("principal-mastery").value;
  if (principal !== "none") conditions.add(principal);   // une seule maîtrise principale

  const apt = {
    pa: chk("apt-pa") ? 1 : 0, pm: chk("apt-pm") ? 1 : 0, po: chk("apt-po") ? 1 : 0,
    pw: chk("apt-pw") ? 1 : 0, res: chk("apt-res") ? 1 : 0,
  };
  // base = standard Wakfu + bonus de classe (passifs) + aptitudes majeures
  const base = {
    pa: BASE_STATS.pa + num("class-pa") + apt.pa,
    pm: BASE_STATS.pm + num("class-pm") + apt.pm,
    po: BASE_STATS.po + num("class-po") + apt.po,
    pw: BASE_STATS.pw + num("class-pw") + apt.pw,
    resElem: BASE_STATS.resElem + apt.res * APT_RES_PER_POINT,
  };
  const palier = num("palier");

  // items imposés regroupés par slot (pour l'assemblage)
  const forcedBySlot = {};
  for (const it of FORCED.values()) (forcedBySlot[it.slot] ||= []).push(it);

  return {
    B: num("largeur"), niveau: palier, lvmax: palier, palier,
    di: 0, pvBonusPct: 0, coeffParade: 1,           // multiplicateurs uniformes (sans effet sur le classement)
    conditions, apt, base, baseResElem: base.resElem,
    tier: document.getElementById("tier").value,
    allowEpic: chk("allow-epic"), allowRelic: chk("allow-relic"),
    axisX: document.getElementById("axis-x").value,
    axisY: document.getElementById("axis-y").value,
    _forcedBySlot: forcedBySlot,
    cons: {
      pa: num("min-pa"), pm: num("min-pm"), pw: num("min-pw"), po: num("min-po"),
      resPct: num("min-res"), crit: num("min-crit"), esquive: num("min-esquive"),
      tacle: num("min-tacle"), parade: num("min-parade"), mcrit: num("min-mcrit"),
      mdos: num("min-mdos"), mmelee: num("min-mmelee"), mdistance: num("min-mdistance"),
      mberserk: num("min-mberserk"), msoin: num("min-msoin"),
    },
  };
}

// Proxy défensif additif d'un item (pour le balayage du compromis).
function survivalScore(c) {
  // proxy défensif : PV + résistance + parade (res/parade pondérées pour
  // peser face aux PV ; la normalisation par slot lisse l'échelle).
  return c.hp + c.resBrutSum + c.parade * 4;
}

const SIMPLE_SLOTS = ["HEAD", "NECK", "CHEST", "SHOULDERS", "BACK", "BELT", "LEGS", "ACCESSORY"];

const itemHas = (it, aid) => it.fx.some(fx => fx[0] === aid && fx[1] > 0);

// Raretés autorisées selon la gamme + cases épique/relique.
function allowedRarity(ctx) {
  const set = ctx.tier === "low" ? new Set([0, 1, 2])
    : ctx.tier === "medium" ? new Set([0, 1, 2, 3])
      : new Set([0, 1, 2, 3, 4, 6]);              // premium (souvenir inclus)
  if (ctx.allowEpic) set.add(7);
  if (ctx.allowRelic) set.add(5);
  return set;
}

function itemAllowed(it, ctx, rar) {
  if (FORCED.has(it.id)) return true;              // imposé -> bypasse tout filtre
  if (BANNED.has(it.id)) return false;
  if (!rar.has(it.r)) return false;
  const mel = ctx.conditions.has("melee"), dist = ctx.conditions.has("distance");
  if (mel && !dist && itemHas(it, 1053)) return false; // mêlée seule -> exclut les items distance
  if (dist && !mel && itemHas(it, 1052)) return false; // distance seule -> exclut les items mêlée
  return true;
}

function poolBySlot(ctx) {
  const rar = allowedRarity(ctx);
  const bySlot = {};
  for (const it of ITEMS)
    if (it.lv <= ctx.lvmax && itemAllowed(it, ctx, rar)) (bySlot[it.slot] ||= []).push(it);
  return bySlot;
}

// Assemble un build complet : meilleur item/slot selon scoreFn, en respectant
// les items imposés, la règle d'arme (2 mains), 2 anneaux, et la limite
// 1 Épique + 1 Relique (qui peuvent coexister).
function assemble(bySlot, scoreFn, ctx) {
  const forced = (ctx && ctx._forcedBySlot) || {};
  const used = new Set();
  const chosen = [];                               // {item, pool, forced}

  const pickBest = (pool, excl) => {
    let b = null, bs = -Infinity;
    if (pool) for (const it of pool) {
      if (excl.has(it.id)) continue;
      const s = scoreFn(it);
      if (s > bs) { bs = s; b = it; }
    }
    return b;
  };
  const place = (item, pool, isForced) => {
    chosen.push({ item, pool: pool || [], forced: isForced });
    used.add(item.id);
  };

  for (const s of SIMPLE_SLOTS) {
    const f = forced[s] && forced[s][0];
    if (f) place(f, bySlot[s], true);
    else { const b = pickBest(bySlot[s], used); if (b) place(b, bySlot[s], false); }
  }
  // anneaux : imposés d'abord, puis les meilleurs (distincts)
  const ringPool = bySlot["LEFT_HAND+RIGHT_HAND"] || [];
  const fRings = (forced["LEFT_HAND+RIGHT_HAND"] || []).slice(0, 2);
  for (const r of fRings) place(r, ringPool, true);
  for (let k = fRings.length; k < 2; k++) { const b = pickBest(ringPool, used); if (b) place(b, ringPool, false); }
  // arme
  const fw1 = forced["FIRST_WEAPON"] && forced["FIRST_WEAPON"][0];
  const fw2 = forced["SECOND_WEAPON"] && forced["SECOND_WEAPON"][0];
  let w1 = fw1;
  if (!w1) w1 = fw2                                 // seconde main imposée -> arme 1 main requise
    ? pickBest((bySlot["FIRST_WEAPON"] || []).filter(it => !it["2h"]), used)
    : pickBest(bySlot["FIRST_WEAPON"], used);
  if (w1) {
    place(w1, bySlot["FIRST_WEAPON"], !!fw1);
    if (!w1["2h"]) {
      if (fw2) place(fw2, bySlot["SECOND_WEAPON"], true);
      else { const b = pickBest(bySlot["SECOND_WEAPON"], used); if (b) place(b, bySlot["SECOND_WEAPON"], false); }
    }
  }

  enforceLimit(chosen, scoreFn, used, 7);           // 1 Épique max
  enforceLimit(chosen, scoreFn, used, 5);           // 1 Relique max
  return chosen.map(c => c.item);
}

// Ramène à 1 le nombre d'items de la rareté donnée (imposés conservés) :
// on garde celui qui apporte le plus vs sa meilleure alternative normale.
function enforceLimit(chosen, scoreFn, used, rarity) {
  const entries = chosen.filter(c => c.item.r === rarity);
  const budget = Math.max(0, 1 - entries.filter(c => c.forced).length);
  const free = entries.filter(c => !c.forced);
  if (free.length <= budget) return;

  const bestAlt = (pool, excl) => {
    let b = null, bs = -Infinity;
    for (const it of pool) {
      if (it.r === 5 || it.r === 7 || excl.has(it.id)) continue; // alternative normale
      const s = scoreFn(it);
      if (s > bs) { bs = s; b = it; }
    }
    return b;
  };
  for (const c of free) {
    const alt = bestAlt(c.pool, used);
    c._adv = scoreFn(c.item) - (alt ? scoreFn(alt) : -1e9);
  }
  free.sort((a, b) => b._adv - a._adv);             // garde les meilleurs
  for (let j = budget; j < free.length; j++) {
    const c = free[j];
    used.delete(c.item.id);
    const alt = bestAlt(c.pool, used);
    if (alt) { c.item = alt; used.add(alt.id); }
    else used.add(c.item.id);                       // pas d'alternative -> conservé (best effort)
  }
}

function fmt(n) { return Math.round(n).toLocaleString("fr"); }

// ---- Génération de la frontière : ~30 builds le long du compromis ----
let FRONTIER = [];
let chart = null;

// Somme brute des valeurs d'un item pour une liste d'actionId.
function sumItem(it, ids) {
  let t = 0;
  for (const fx of it.fx) if (ids.includes(fx[0])) t += fx[1];
  return t;
}

// Cibles de contraintes côté ÉQUIPEMENT (= minimum total - base perso/aptitudes).
function constraintTargets(ctx) {
  const c = ctx.cons, b = ctx.base, T = {};
  const need = (key, minVal, baseVal) => {
    const t = minVal - (baseVal || 0);
    if (t > 1e-9) T[key] = t;
  };
  need("pa", c.pa, b.pa); need("pm", c.pm, b.pm);
  need("pw", c.pw, b.pw); need("po", c.po, b.po);
  if (c.resPct > 0) {
    const target = WakfuCalc.brutFromPct(c.resPct) - b.resElem; // brut équipement requis/élément
    if (target > 1e-9) { T.feu = target; T.eau = target; T.terre = target; T.air = target; }
  }
  // contraintes "gear-only" (stats perso ignorées -> base 0)
  need("crit", c.crit, 0); need("esquive", c.esquive, 0); need("tacle", c.tacle, 0);
  need("parade", c.parade, 0); need("mcrit", c.mcrit, 0); need("mdos", c.mdos, 0);
  need("mmelee", c.mmelee, 0); need("mdistance", c.mdistance, 0);
  need("mberserk", c.mberserk, 0); need("msoin", c.msoin, 0);
  return T;
}

// Contraintes prioritaires (toujours forcées) vs secondaires (au mieux).
const HARD_KEYS = new Set(["pa", "pm", "pw", "po"]);
const MU_SOFT_MAX = 12;   // plafond du poids des contraintes secondaires

// Assemble un build via relaxation lagrangienne avec priorités :
// les contraintes dures (PA/PM/PO/PW) ont un poids illimité (forcées) ;
// les secondaires ont un poids PLAFONNÉ -> on s'en approche sans sacrifier
// l'identité du build pour une cible inatteignable.
function assembleConstrained(bySlot, baseScore, T, ctx) {
  const keys = Object.keys(T);
  if (!keys.length) return { items: assemble(bySlot, baseScore, ctx), hardFeasible: true };
  const softKeys = keys.filter(k => !HARD_KEYS.has(k));

  const hardKeys = keys.filter(k => HARD_KEYS.has(k));
  const mu = {}; keys.forEach(k => mu[k] = 0);
  let items, best = null, bestSoft = -Infinity;     // meilleur build 100% hard-faisable
  let effort = null, effortScore = -Infinity;       // sinon, meilleur effort sur les dures
  for (let iter = 0; iter < 50; iter++) {
    const score = it => {
      let s = baseScore(it);
      for (const k of keys) if (mu[k]) s += mu[k] * (it._c[k] / T[k]);
      return s;
    };
    items = assemble(bySlot, score, ctx);
    const tot = {}; keys.forEach(k => tot[k] = 0);
    for (const it of items) for (const k of keys) tot[k] += it._c[k];

    let hardOK = true, hardFill = 0, soft = 0;
    for (const k of hardKeys) { hardFill += Math.min(1, tot[k] / T[k]); if (tot[k] < T[k] - 1e-6) hardOK = false; }
    for (const k of softKeys) soft += Math.min(1, tot[k] / T[k]);
    if (hardOK && soft > bestSoft) { bestSoft = soft; best = items; }
    const es = hardFill + soft * 1e-4;              // priorité au remplissage des dures
    if (es > effortScore) { effortScore = es; effort = items; }

    let allFeasible = true;
    for (const k of keys) {
      const ratio = tot[k] / T[k];                 // >= 1 -> contrainte satisfaite
      if (ratio < 1 - 1e-6) {
        allFeasible = false;
        mu[k] += 0.8 * (1 - ratio);
        if (!HARD_KEYS.has(k)) mu[k] = Math.min(mu[k], MU_SOFT_MAX); // priorité basse : plafonné
      } else {
        mu[k] = Math.max(0, mu[k] - 0.4 * (ratio - 1));
      }
    }
    if (allFeasible) break;
  }
  // build 100% hard-faisable si trouvé, sinon le meilleur effort (affiché avec ses manques en rouge)
  return best ? { items: best, hardFeasible: true } : { items: effort || items, hardFeasible: false };
}

// Registre des axes sélectionnables pour la frontière.
//  raw(it,ctx,c)      = contribution additive par item (direction du greedy)
//  buildValue(b,ctx)  = valeur réelle de l'axe pour un build complet (plot/affichage)
//  valFmt(v)          = formatage de la valeur affichée
const AXES = {
  degats:   { label: "Dégâts (global)", raw: (it, ctx, c) => c.elemMasterySum / ctx.B + c.flatMastery + c.critMastery * (c.critPct / 100 || 0), buildValue: b => b.ax.degats.dmg, valFmt: v => "×" + v.toFixed(1) },
  survie:   { label: "Survie (PV effectifs)", raw: (it, ctx, c) => survivalScore(c), buildValue: b => b.ax.survie.ehp, valFmt: v => fmt(v) + " PV eff." },
  elem:     { label: "Maîtrise élémentaire", raw: (it, ctx, c) => c.elemMasterySum, buildValue: (b, ctx) => sumElem(b, ctx), valFmt: v => fmt(v) },
  pv:       { label: "Points de vie", raw: (it, ctx, c) => c.hp, buildValue: b => b.ax.survie.pv, valFmt: v => fmt(v) },
  res:      { label: "Résistance moyenne (%)", raw: (it, ctx, c) => c.resBrutSum, buildValue: b => b.ax.survie.resPct, valFmt: v => v.toFixed(1) + " %" },
  melee:    { label: "Maîtrise Mêlée", ids: [1052] },
  distance: { label: "Maîtrise Distance", ids: [1053] },
  berserk:  { label: "Maîtrise Berserk", ids: [1055] },
  dos:      { label: "Maîtrise Dos", ids: [180] },
  soin:     { label: "Maîtrise Soin", ids: [26] },
  crit:     { label: "Maîtrise Critique", ids: [149] },
  critpct:  { label: "Coup critique (%)", ids: [150], neg: [168], valFmt: v => fmt(v) + " %" },
  esquive:  { label: "Esquive", ids: [175] },
  tacle:    { label: "Tacle", ids: [173] },
  parade:   { label: "Parade", ids: [875], neg: [876] },
};
const AXIS_ORDER = ["degats", "survie", "elem", "pv", "res", "melee", "distance", "berserk", "dos", "soin", "crit", "critpct", "esquive", "tacle", "parade"];

function sumElem(build, ctx) {
  let s = 0;
  for (const it of build.items) s += WakfuCalc.itemContribution(it, ctx).elemMasterySum;
  return s / ctx.B;
}
function axisRaw(axis, it, ctx, c) {
  if (axis.raw) return axis.raw(it, ctx, c);
  let t = 0;
  for (const fx of it.fx) {
    if (axis.ids.includes(fx[0])) t += fx[1];
    if (axis.neg && axis.neg.includes(fx[0])) t -= fx[1];
  }
  return t;
}
function axisValue(axis, build, ctx) {
  if (axis.buildValue) return axis.buildValue(build, ctx);
  let t = 0;
  for (const it of build.items) t += axisRaw(axis, it, ctx, null);
  return t;
}
function axisFmt(axis, v) { return axis.valFmt ? axis.valFmt(v) : fmt(v); }

async function generateFrontier(ctx, n = 30, onProgress = null) {
  const bySlot = poolBySlot(ctx);
  const T = constraintTargets(ctx);
  const X = AXES[ctx.axisX], Y = AXES[ctx.axisY];
  // pré-calcul : scores normalisés par slot + contributions aux contraintes (_c)
  for (const s in bySlot) {
    let maxD = 1e-9, maxS = 1e-9;
    for (const it of bySlot[s]) {
      const c = WakfuCalc.itemContribution(it, ctx);
      it._a = axisRaw(X, it, ctx, c);              // axe horizontal choisi
      it._b = axisRaw(Y, it, ctx, c);              // axe vertical choisi
      const gen = sumItem(it, [80]);               // résistance "tous éléments"
      it._c = {
        pa: sumItem(it, [31]), pm: sumItem(it, [41]), pw: sumItem(it, [191]),
        po: sumItem(it, [160]),
        feu: sumItem(it, [82]) + gen, eau: sumItem(it, [83]) + gen,
        terre: sumItem(it, [84]) + gen, air: sumItem(it, [85]) + gen,
        crit: sumItem(it, [150]) - sumItem(it, [168]), esquive: sumItem(it, [175]),
        tacle: sumItem(it, [173]), parade: sumItem(it, [875]) - sumItem(it, [876]),
        mcrit: sumItem(it, [149]), mdos: sumItem(it, [180]), mmelee: sumItem(it, [1052]),
        mdistance: sumItem(it, [1053]), mberserk: sumItem(it, [1055]), msoin: sumItem(it, [26]),
      };
      if (it._a > maxD) maxD = it._a;
      if (it._b > maxS) maxS = it._b;
    }
    const dA = maxD > 1e-6 ? maxD : 1, dB = maxS > 1e-6 ? maxS : 1;
    for (const it of bySlot[s]) { it._an = Math.max(0, it._a) / dA; it._bn = Math.max(0, it._b) / dB; }
  }
  const builds = [], seen = new Set();
  let anyUnmet = false;
  for (let i = 0; i < n; i++) {
    const lam = i / (n - 1);                        // 0 = full axe Y, 1 = full axe X
    const score = it => lam * it._an + (1 - lam) * it._bn;
    const { items, hardFeasible } = assembleConstrained(bySlot, score, T, ctx);
    if (!hardFeasible) anyUnmet = true;             // contraintes prioritaires non atteignables -> affiché quand même
    const sig = items.map(it => it.id).sort().join(",");
    if (!seen.has(sig)) {
      seen.add(sig);
      const ax = WakfuCalc.buildAxes(items, ctx);
      const build = { items, lam, ax, hardFeasible };
      build.vx = axisValue(X, build, ctx);
      build.vy = axisValue(Y, build, ctx);
      builds.push(build);
    }
    if (onProgress) onProgress((i + 1) / n);
    await new Promise(r => setTimeout(r, 0));        // laisse l'UI rafraîchir la barre
  }
  builds._anyUnmet = anyUnmet;
  return builds;
}

// Désigne le build le plus équilibré : le plus proche du point idéal
// (max sur les deux axes choisis) en coordonnées normalisées.
function balancedBuild(builds) {
  const xs = builds.map(b => b.vx), ys = builds.map(b => b.vy);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const norm = (v, a, b) => b > a ? (v - a) / (b - a) : 0;
  let best = null, bestDist = Infinity;
  for (const b of builds) {
    const xn = norm(b.vx, xMin, xMax), yn = norm(b.vy, yMin, yMax);
    const dist = (1 - xn) ** 2 + (1 - yn) ** 2;   // distance² au point idéal (1,1)
    if (dist < bestDist) { bestDist = dist; best = b; }
  }
  return best;
}

// Fiche de stats à la Wakfu : apport de l'équipement du build.
// (modèle agnostique aux éléments -> maîtrise/résistance élémentaires agrégées,
//  pas de découpage par élément.)
function buildStatSheet(b, ctx) {
  const items = b.items, { survie } = b.ax;
  const sum = ids => {
    let t = 0;
    for (const it of items) for (const fx of it.fx) if (ids.includes(fx[0])) t += fx[1];
    return t;
  };
  // n = valeur, suf = suffixe (% ...). Couleur verte si positif, rouge si négatif.
  const v = (n, suf = "") => {
    const c = n > 0 ? "pos" : n < 0 ? "neg" : "zero";
    return `<span class="sv ${c}">${n > 0 ? "+" : ""}${fmt(n)}${suf}</span>`;
  };
  const row = (label, val) => `<div class="sheet-row"><span>${label}</span>${val}</div>`;
  // Ligne de résistance par élément : brut + % (résistances NON réassignables).
  const resRow = (label, brut, cls) => {
    const pct = WakfuCalc.brutToPct(brut);
    const c = brut > 0 ? "pos" : brut < 0 ? "neg" : "zero";
    return `<div class="sheet-row"><span class="${cls}">${label}</span>`
      + `<span><span class="sv ${c}">${brut > 0 ? "+" : ""}${fmt(brut)}</span> `
      + `<span class="hint">${pct.toFixed(1)} %</span></span></div>`;
  };

  const elemMast = sum([120, 122, 123, 124, 125, 1068]);
  const resGen = sum([80]);  // résistance "tous éléments" -> répartie sur les 4
  const br = ctx.base.resElem;                 // base par élément (100 + aptitude)
  const resFeu = br + sum([82]) + resGen, resEau = br + sum([83]) + resGen;
  const resTerre = br + sum([84]) + resGen, resAir = br + sum([85]) + resGen;
  const resMulti = sum([1069]); // résistance multi-éléments réassignable (exception)
  const crit = sum([150]) - sum([168]);
  const parade = sum([875]) - sum([876]);

  // Totaux caractéristiques principales (base perso + aptitudes majeures + équipement).
  const tot = n => `<b class="sv pos">${fmt(n)}</b>`;
  const totalPA = ctx.base.pa + sum([31]);
  const totalPM = ctx.base.pm + sum([41]);
  const totalPW = ctx.base.pw + sum([191]);
  const totalPO = ctx.base.po + sum([160]);

  return `
  <div class="sheet">
    <div class="sheet-bar">
      <span class="cell">❤️ Points de vie ${tot(survie.pv)}</span>
      <span class="cell">🔵 Points d'action ${tot(totalPA)}</span>
      <span class="cell">🟢 Points de mouvement ${tot(totalPM)}</span>
      <span class="cell">⚪ Points de wakfu ${tot(totalPW)}</span>
      <span class="cell">🎯 Portée ${tot(totalPO)}</span>
    </div>

    <div class="sheet-sec-title">Maîtrises &amp; Résistances</div>
    <div class="sheet-grid">
      ${row("Maîtrise élémentaire <span class='hint'>(équipement)</span>", v(elemMast))}
      ${resMulti ? row("Résistance réassignable", v(resMulti)) : ""}
    </div>
    <div class="sheet-grid res-grid">
      ${resRow("Résistance Feu", resFeu, "el-feu")}
      ${resRow("Résistance Eau", resEau, "el-eau")}
      ${resRow("Résistance Terre", resTerre, "el-terre")}
      ${resRow("Résistance Air", resAir, "el-air")}
    </div>

    <div class="sheet-sec-title">Combat <span class="hint">(apport équipement)</span></div>
    <div class="sheet-grid">
      ${row("Dommages infligés", v(ctx.di, " %"))}
      ${row("Coup critique", v(crit, " %"))}
      ${row("Parade", v(parade) + ` <span class="hint">(${survie.paradePct.toFixed(1)} %)</span>`)}
      ${row("Tacle", v(sum([173])))}
      ${row("Esquive", v(sum([175])))}
      ${row("Initiative", v(sum([171])))}
    </div>

    <div class="sheet-sec-title">Secondaire <span class="hint">(apport équipement)</span></div>
    <div class="sheet-grid">
      ${row("Maîtrise Critique", v(sum([149])))}
      ${row("Résistance Critique", v(sum([988])))}
      ${row("Maîtrise Dos", v(sum([180])))}
      ${row("Résistance Dos", v(sum([71])))}
      ${row("Maîtrise Mêlée", v(sum([1052])))}
      ${row("Maîtrise Distance", v(sum([1053])))}
      ${row("Maîtrise Berserk", v(sum([1055])))}
      ${row("Maîtrise Soin", v(sum([26])))}
    </div>
  </div>`;
}

// Rapport de complétion des contraintes pour un build (cible vs atteint).
function constraintReport(build, ctx) {
  const c = ctx.cons, b = ctx.base;
  const sum = ids => {
    let t = 0;
    for (const it of build.items) for (const fx of it.fx) if (ids.includes(fx[0])) t += fx[1];
    return t;
  };
  const rep = [];
  const add = (label, target, actual, unit = "", hard = false) => {
    if (target > 0) rep.push({ label, target, actual: +actual.toFixed(1), unit, hard });
  };
  add("Points d'action", c.pa, b.pa + sum([31]), "", true);
  add("Points de mouvement", c.pm, b.pm + sum([41]), "", true);
  add("Points de wakfu", c.pw, b.pw + sum([191]), "", true);
  add("Portée", c.po, b.po + sum([160]), "", true);
  if (c.resPct > 0) {
    const gen = sum([80]);
    for (const [name, id] of [["Feu", 82], ["Eau", 83], ["Terre", 84], ["Air", 85]])
      add("Résistance " + name, c.resPct, WakfuCalc.brutToPct(b.resElem + sum([id]) + gen), " %");
  }
  add("Coup critique", c.crit, sum([150]) - sum([168]), " %");
  add("Esquive", c.esquive, sum([175]));
  add("Tacle", c.tacle, sum([173]));
  add("Parade", c.parade, sum([875]) - sum([876]));
  add("Maîtrise Critique", c.mcrit, sum([149]));
  add("Maîtrise Dos", c.mdos, sum([180]));
  add("Maîtrise Mêlée", c.mmelee, sum([1052]));
  add("Maîtrise Distance", c.mdistance, sum([1053]));
  add("Maîtrise Berserk", c.mberserk, sum([1055]));
  add("Maîtrise Soin", c.msoin, sum([26]));
  return rep;
}

function constraintReportHtml(build, ctx) {
  const rep = constraintReport(build, ctx);
  if (!rep.length) return "";
  let metCount = 0, scoreSum = 0;
  const rows = rep.map(r => {
    const ratio = Math.min(1, r.actual / r.target);
    scoreSum += ratio;
    const met = r.actual >= r.target - 1e-6;
    if (met) metCount++;
    const cls = met ? "ok" : ratio >= 0.9 ? "near" : "miss";
    const star = r.hard ? ' <span class="hint" title="contrainte prioritaire">★</span>' : "";
    return `<div class="cons-row ${cls}">
      <span>${r.label}${star}</span>
      <span>${r.actual}${r.unit} / ${r.target}${r.unit}</span></div>`;
  }).join("");
  const overall = Math.round(scoreSum / rep.length * 100);
  return `<div class="cons-report">
    <div class="cons-head">Contraintes atteintes : <b>${metCount}/${rep.length}</b>
      <span class="hint">(complétion ${overall} %)</span></div>
    <div class="cons-grid">${rows}</div></div>`;
}

function renderBuildDetail(b, titre) {
  const ctx = readContext();
  const X = AXES[ctx.axisX], Y = AXES[ctx.axisY];
  CURRENT_BUILD = b;
  const itemsList = b.items.map(it => {
    const forced = FORCED.has(it.id);
    const rar = it.r === 7 ? '<span class="rar epic">Épique</span>'
      : it.r === 5 ? '<span class="rar relic">Relique</span>' : "";
    const banBtn = forced
      ? '<span class="lock" title="item imposé">🔒</span>'
      : `<button class="ban-btn" title="bannir cet item" onclick="banItem(${it.id})">✗</button>`;
    return `<div class="bi">`
      + `<span class="bi-slot">${SLOT_LABELS[it.slot] || it.slot}</span>`
      + `<span class="bi-right">`
      + `<span class="bi-name" title="cliquer pour copier le nom" onclick="copyItem(${it.id})">${it.n} ${rar}<span class="lv">niv.${it.lv}</span></span>`
      + `${banBtn}</span></div>`;
  }).join("");
  document.getElementById("build-result").innerHTML = `
    <div class="axes">
      <div class="axis ax-x">
        <div class="axis-val">${axisFmt(X, b.vx)}</div>
        <div class="axis-lbl">${X.label}</div>
      </div>
      <div class="axis ax-y">
        <div class="axis-val">${axisFmt(Y, b.vy)}</div>
        <div class="axis-lbl">${Y.label}</div>
      </div>
    </div>
    <div class="hint" style="margin:10px 0 4px">${titre} :</div>
    <div class="dmg-ref">Dégâts théoriques <span class="hint">(sort de base 100 sur 0 % résistance)</span> :
      <b>${fmt(b.ax.degats.dmg * 100)}</b></div>
    ${constraintReportHtml(b, ctx)}
    ${buildStatSheet(b, ctx)}
    <div class="sheet-sec-title">Équipement
      <button class="mini" style="float:right" onclick="copyAllItems()">📋 Copier tous les items</button>
    </div>
    <div class="hint" style="margin-bottom:6px">Clique un item pour copier son nom · ✗ pour le bannir</div>
    <div class="build-items">${itemsList}</div>`;
}

async function computeFrontier() {
  const ctx = readContext();
  const btn = document.getElementById("compute");
  const prog = document.getElementById("progress");
  const fill = prog.querySelector(".progress-fill");
  const lbl = prog.querySelector(".progress-label");

  btn.disabled = true;
  prog.hidden = false;
  FRONTIER = await generateFrontier(ctx, 30, p => {
    fill.style.width = (p * 100).toFixed(0) + "%";
    lbl.textContent = "Calcul des builds… " + Math.round(p * 100) + " %";
  });
  prog.hidden = true;
  btn.disabled = false;

  const resultEl = document.getElementById("build-result");
  if (!FRONTIER.length) {
    if (chart) { chart.destroy(); chart = null; }
    resultEl.innerHTML = `<div class="warn">Aucun item disponible avec ces filtres
      (rareté / banlist / exclusivité). Élargis la gamme ou le palier.</div>`;
    return;
  }
  const warnInfeasible = FRONTIER._anyUnmet
    ? `<div class="warn">Certaines contraintes prioritaires (★ PA / PM / PO / PW) ne sont pas
      atteignables avec ces items — les builds sont affichés quand même, manques en rouge.</div>`
    : "";

  const X = AXES[ctx.axisX], Y = AXES[ctx.axisY];
  const maxXb = FRONTIER.reduce((a, b) => b.vx > a.vx ? b : a);   // max sur l'axe horizontal
  const maxYb = FRONTIER.reduce((a, b) => b.vy > a.vy ? b : a);   // max sur l'axe vertical
  const balanced = balancedBuild(FRONTIER);

  const colorOf = b => b === maxXb ? "#5fd38a" : b === maxYb ? "#f6925b"
    : b === balanced ? "#5b9cf6" : "#5a6472";
  const isKey = b => b === maxXb || b === maxYb || b === balanced;

  // Axes en POURCENTAGES RELATIFS : 100 % = meilleur build de chaque axe.
  const xMax = maxXb.vx || 1, yMax = maxYb.vy || 1;
  const ordered = FRONTIER.slice().sort((a, b) => (isKey(a) ? 1 : 0) - (isKey(b) ? 1 : 0));
  const data = ordered.map(b => ({
    x: +(b.vx / xMax * 100).toFixed(1),
    y: +(b.vy / yMax * 100).toFixed(1),
    b,
  }));

  // légende dynamique selon les axes choisis
  const setLeg = (sel, txt) => { const e = document.querySelector(sel); if (e) e.textContent = "● " + txt; };
  setLeg(".lg-green", "Max " + X.label);
  setLeg(".lg-orange", "Max " + Y.label);
  setLeg(".lg-blue", "Meilleur équilibre");

  if (chart) chart.destroy();
  chart = new Chart(document.getElementById("frontier-chart"), {
    type: "scatter",
    data: {
      datasets: [{
        data,
        pointBackgroundColor: ordered.map(colorOf),
        pointBorderColor: ordered.map(colorOf),
        pointRadius: ordered.map(b => isKey(b) ? 8 : 4),
        pointHoverRadius: 10,
        showLine: false,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { title: { display: true, text: X.label + " (% du max)", color: "#8b94a3" }, grid: { color: "#2a313b" }, ticks: { color: "#8b94a3", callback: v => v + " %" } },
        y: { title: { display: true, text: Y.label + " (% du max)", color: "#8b94a3" }, grid: { color: "#2a313b" }, ticks: { color: "#8b94a3", callback: v => v + " %" } },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c => {
              const b = c.raw.b;
              return `${X.label} : ${axisFmt(X, b.vx)}  ·  ${Y.label} : ${axisFmt(Y, b.vy)}`;
            },
          },
        },
      },
      onClick: (e, els) => {
        if (els.length) {
          const d = chart.data.datasets[0].data[els[0].index];
          if (d.b) renderBuildDetail(d.b, "Build sélectionné");
        }
      },
    },
  });
  renderBuildDetail(balanced, "Meilleur équilibre (point bleu) — clique un point pour explorer");
  if (warnInfeasible) resultEl.insertAdjacentHTML("afterbegin", warnInfeasible);
}

document.getElementById("compute").addEventListener("click", computeFrontier);

boot();
