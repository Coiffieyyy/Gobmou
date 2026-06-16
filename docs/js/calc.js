// calc.js — moteur de calcul des deux axes de la frontière efficiente.
// Fonctions pures, sans DOM. Exposé via window.WakfuCalc.
//
// Hypothèses de modélisation (validées / MVP, révisables) :
//  - Maîtrise élémentaire : largeur B (mono=1/bi=2/tri=3). Contribution d'une
//    source = valeur × min(N, B) où N = nb d'éléments de la source (générique
//    "tous" = 4, mono/single = 1, "X dans N éléments" = N). Maîtrise élém. du
//    build = somme / B (moyenne par élément attaqué). Items indépendants.
//  - Maîtrises conditionnelles (Mêlée/Distance/Berserk/Dos) : ajoutées à plat
//    (pas /B) seulement si cochées dans le contexte.
//  - Résistance : score moyen sur 4 éléments. Source couvre min(N,4) éléments.
//    resBrutMoy = somme(valeur × min(N,4)) / 4, convertie une fois en %.
//  - %PV des aptitudes = multiplicateur global (1 + %PV/100) sur les PV.
//  - Parade : conversion brut→% supposée identique à la résistance. À CONFIRMER.

(function () {
  "use strict";

  // actionId -> catégorie de calcul.
  const ELEM_GENERIC = new Set([120]);          // couvre tous les éléments (N=4)
  const ELEM_SINGLE = new Set([122, 123, 124, 125]); // 1 élément (N=1)
  const ELEM_MULTI = new Set([1068]);           // N dans params (entry[2])
  const COND_MASTERY = { 1052: "melee", 1053: "distance", 1055: "berserk", 180: "dos", 26: "soin" };
  const CRIT_MASTERY = new Set([149]);          // maîtrise appliquée sur les crits
  const CRIT_GAIN = new Set([150]);             // % Coup Critique
  const CRIT_LOSS = new Set([168]);
  const HP = new Set([20]);
  const RES_GENERIC = new Set([80]);            // résistance tous éléments (N=4)
  const RES_SINGLE = new Set([82, 83, 84, 85]); // 1 élément
  const RES_MULTI = new Set([1069]);            // N dans params
  const RES_LOSS = new Set([90, 100]);          // pertes de résistance élém.
  const PARADE_GAIN = new Set([875]);
  const PARADE_LOSS = new Set([876]);

  // Convertit une résistance/parade brute en pourcentage (rendements décroissants).
  function brutToPct(brut) {
    return (1 - Math.pow(0.8, brut / 100)) * 100;
  }

  // Inverse : pourcentage de résistance visé -> résistance brute nécessaire.
  function brutFromPct(pct) {
    const p = Math.min(99.9, Math.max(0, pct));
    return 100 * Math.log(1 - p / 100) / Math.log(0.8);
  }

  // Contributions additives d'UN item, étant donné le contexte {B, conditions:Set}.
  // Tout est additif -> on pourra sommer sur les items du build.
  function itemContribution(item, ctx) {
    const B = ctx.B;
    let elemMasterySum = 0;   // à diviser par B au niveau build
    let flatMastery = 0;      // conditionnelles cochées (pas /B)
    let critMastery = 0;
    let critPct = 0;
    let hp = 0;
    let resBrutSum = 0;       // à diviser par 4 au niveau build
    let parade = 0;

    for (const fx of item.fx) {
      const aid = fx[0], val = fx[1], nbElem = fx[2];
      if (ELEM_GENERIC.has(aid)) elemMasterySum += val * Math.min(4, B);
      else if (ELEM_SINGLE.has(aid)) elemMasterySum += val * Math.min(1, B);
      else if (ELEM_MULTI.has(aid)) elemMasterySum += val * Math.min(nbElem || 1, B);
      else if (COND_MASTERY[aid]) {
        if (ctx.conditions && ctx.conditions.has(COND_MASTERY[aid])) flatMastery += val;
      }
      else if (CRIT_MASTERY.has(aid)) critMastery += val;
      else if (CRIT_GAIN.has(aid)) critPct += val;
      else if (CRIT_LOSS.has(aid)) critPct -= val;
      else if (HP.has(aid)) hp += val;
      else if (RES_GENERIC.has(aid)) resBrutSum += val * 4;
      else if (RES_SINGLE.has(aid)) resBrutSum += val * 1;
      else if (RES_MULTI.has(aid)) resBrutSum += val * Math.min(nbElem || 1, 4);
      else if (RES_LOSS.has(aid)) resBrutSum -= val * 4;
      else if (PARADE_GAIN.has(aid)) parade += val;
      else if (PARADE_LOSS.has(aid)) parade -= val;
    }
    return { elemMasterySum, flatMastery, critMastery, critPct, hp, resBrutSum, parade };
  }

  // Somme des contributions d'une liste d'items.
  function sumContributions(items, ctx) {
    const t = { elemMasterySum: 0, flatMastery: 0, critMastery: 0, critPct: 0, hp: 0, resBrutSum: 0, parade: 0 };
    for (const it of items) {
      const c = itemContribution(it, ctx);
      for (const k in t) t[k] += c[k];
    }
    return t;
  }

  // EM moyennes (indice de puissance offensive du build).
  // ctx.di = % Dommages infligés global (buffs/classe), constant sur tous les builds.
  function emMoyennes(totals, ctx) {
    const di = ctx.di || 0;
    const maitrise = totals.elemMasterySum / ctx.B + totals.flatMastery;
    const cc = Math.max(0, Math.min(1, totals.critPct / 100)); // %CC borné [0,1]

    const EM = ((maitrise + 100) * (di + 100) / 10000) - 100;
    const EMcrit = ((maitrise + totals.critMastery + 100) * (di + 100) / 10000) * 1.25 - 100;
    return {
      em: EM, emCrit: EMcrit, emMoy: EM + (EMcrit - EM) * cc,
      maitrise, cc,
    };
  }

  // Dégâts théoriques d'un sort de base 1, de face, sur 0% de résistance.
  // = la formule de dégâts directs simplifiée (base=1, orientation=1, rés=0,
  //   fixes=0, barrière=0). Nombre positif et lisible = multiplicateur réel.
  function theoreticalDamage(totals, ctx) {
    const diMul = 1 + (ctx.di || 0) / 100;
    const M = totals.elemMasterySum / ctx.B + totals.flatMastery;
    const cc = Math.max(0, Math.min(1, totals.critPct / 100));
    const nonCrit = (1 + M / 100) * diMul;
    const crit = (1 + (M + totals.critMastery) / 100) * 1.25 * diMul;
    return { dmg: nonCrit * (1 - cc) + crit * cc, maitrise: M, cc, nonCrit, crit };
  }

  // EHP (survie). ctx.niveau, ctx.pvBonusPct (aptitudes), ctx.coeffParade.
  function ehp(totals, ctx) {
    const pvBase = 50 + ctx.niveau * 10;
    const pv = (pvBase + totals.hp) * (1 + (ctx.pvBonusPct || 0) / 100);
    // résistance moyenne = base perso (100 + aptitude) + apport équipement.
    const resPct = brutToPct((ctx.baseResElem || 0) + totals.resBrutSum / 4);
    const paradePct = brutToPct(totals.parade); // conversion supposée identique (à confirmer)
    const coeff = ctx.coeffParade == null ? 1 : ctx.coeffParade;
    const denom = (100 - resPct) * (100 - (1 - coeff) * paradePct);
    return {
      ehp: (pv * 10000) / denom,
      pv, resPct, paradePct,
    };
  }

  // Calcule les deux axes d'un build complet.
  function buildAxes(items, ctx) {
    const totals = sumContributions(items, ctx);
    return {
      totals,
      degats: theoreticalDamage(totals, ctx),  // axe dégâts (sort base 1)
      survie: ehp(totals, ctx),                 // axe survie (EHP)
      em: emMoyennes(totals, ctx),              // gardé pour référence
    };
  }

  window.WakfuCalc = {
    itemContribution, sumContributions, emMoyennes, theoreticalDamage,
    ehp, buildAxes, brutToPct, brutFromPct,
  };
})();
