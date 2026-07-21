// calc.js — moteur de calcul des deux axes de la frontière efficiente.
// Fonctions pures, sans DOM. Exposé via window.WakfuCalc.
//
// SOURCE DES FORMULES : https://sites.google.com/view/wakfucalc/fr/guides/formules
//
//   Dégâts directs =
//     (((Base × (1 + Σ maîtrises applicables/100) × Orientation × MultCrit
//        × (1 + Σ dommages infligés/100) × (1 - %Résistance/100))
//       + Dégâts fixes) - Barrière) × Coefficient parade
//
//   Orientation      : 1 (face) | 1.1 (côté) | 1.25 (dos)
//   MultCrit         : 1 (non-crit) | 1.25 (crit)
//   Coeff parade     : 1 (non bloqué) | 0.8 (bloqué) | 0.68 (subli Expert des Parades)
//   Résistance %     = ⌊(1 - 0.8^(brut/100)) × 100⌋, PLAFONNÉE À 90 %
//   Résistance brute = ⌈100 × log(1 - %/100) / log(0.8)⌉
//   PV totaux        = (50 + Niveau×10 + Σ PV bruts) × (1 + Σ %PV/100)
//
// Maîtrises applicables : élémentaire correspondante + Mêlée (portée 1-2) OU
// Distance (3+) + Berserk (<50 % PV) + Dos (dans le dos) + Critique (si crit).
//
// Hypothèses de modélisation propres à l'optimiseur (révisables) :
//  - Maîtrise élémentaire : largeur B (mono=1/bi=2/tri=3). Contribution d'une
//    source = valeur × min(N, B) où N = nb d'éléments de la source (générique
//    "tous" = 4, mono/single = 1, "X dans N éléments" = N). Maîtrise élém. du
//    build = somme / B (moyenne par élément attaqué). Items indépendants.
//  - Maîtrises conditionnelles (Mêlée/Distance/Berserk/Dos) : ajoutées à plat
//    (pas /B) seulement si cochées dans le contexte.
//  - Résistance : score moyen sur 4 éléments. Source couvre min(N,4) éléments.
//    resBrutMoy = somme(valeur × min(N,4)) / 4, convertie une fois en %.
//  - %PV des aptitudes = multiplicateur global (1 + %PV/100) sur les PV.
//  - Parade (action 875) : la valeur est DÉJÀ une chance de blocage en % (pas
//    une stat brute -> pas de courbe 0.8^). Un blocage fait subir coeffBloc des
//    dégâts (0.8 normal, 0.68 avec sublimation Expert des Parades). Réduction
//    moyenne = chance_blocage × (1 - coeffBloc). Confirmé via wakfucalc/formules.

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

  const RES_CAP_PCT = 90;   // plafond de résistance en jeu

  // Résistance brute -> %. Le jeu ARRONDIT À L'INFÉRIEUR et PLAFONNE à 90 %.
  function brutToPct(brut) {
    // +1e-7 : absorbe le bruit flottant (0.8^1 -> 19.999999996 % au lieu de 20 %)
    const p = Math.floor((1 - Math.pow(0.8, brut / 100)) * 100 + 1e-7);
    return Math.min(RES_CAP_PCT, p);
  }

  // Inverse : % de résistance visé -> résistance brute nécessaire (arrondi SUPÉRIEUR).
  function brutFromPct(pct) {
    const p = Math.min(RES_CAP_PCT, Math.max(0, pct));
    return Math.ceil(100 * Math.log(1 - p / 100) / Math.log(0.8));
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

  const CRIT_MULT = 1.25;   // multiplicateur critique

  // EM — Effective Masteries. Les deux axes officiels de la frontière avec l'EHP.
  // "Somme de maîtrises que tu aurais si tes % DI/SR et ton % CC étaient
  //  convertis en maîtrises" -> indicateur unique de puissance offensive.
  //
  //   EM       = ((Σ maîtrises + 100) × (Σ %DI + 100) × %Stasis) / 10000 - 100
  //   EMcrit   = (((Σ maîtrises + M.crit + 100) × (Σ %DI crit + 100) × %Stasis) / 10000) × 1.25 - 100
  //   EM moy   = EM + (EMcrit - EM) × %CC
  //
  // ctx.stasis = "% Dégâts et Soins lié au Stasis" (100 = neutre). Sans ce terme
  // le /10000 ne compense qu'un seul facteur en % -> EM 100× trop petite (c'est
  // le bug qui rendait l'EM négative : maîtrise 4852 donnait -50.5 au lieu de 4852).
  function emMoyennes(totals, ctx) {
    const di = ctx.di || 0;
    const stasis = ctx.stasis == null ? 100 : ctx.stasis;
    const maitrise = totals.elemMasterySum / ctx.B + totals.flatMastery;
    const cc = Math.max(0, Math.min(1, totals.critPct / 100));

    const em = (maitrise + 100) * (di + 100) * stasis / 10000 - 100;
    const emCrit = ((maitrise + totals.critMastery + 100) * (di + 100) * stasis / 10000) * CRIT_MULT - 100;
    return { em, emCrit, emMoy: em + (emCrit - em) * cc, maitrise, cc };
  }

  // Dégâts théoriques d'un sort de base 1, sur 0 % de résistance.
  // = formule de dégâts directs (base=1, fixes=0, barrière=0, parade cible=1).
  // Nombre positif et lisible = multiplicateur de dégâts réel du build.
  // ctx.di          = % Dommages infligés global (buffs/classe), uniforme.
  // ctx.orientation = 1 face / 1.1 côté / 1.25 dos (défaut : 1.25 si la maîtrise
  //                   Dos est la maîtrise principale, sinon 1 — cohérence entre
  //                   la maîtrise comptée et la position supposée).
  function theoreticalDamage(totals, ctx) {
    const diMul = 1 + (ctx.di || 0) / 100;
    const orient = ctx.orientation != null ? ctx.orientation
      : (ctx.conditions && ctx.conditions.has("dos") ? 1.25 : 1);
    const M = totals.elemMasterySum / ctx.B + totals.flatMastery;
    const cc = Math.max(0, Math.min(1, totals.critPct / 100));
    const nonCrit = (1 + M / 100) * orient * diMul;
    const crit = (1 + (M + totals.critMastery) / 100) * orient * CRIT_MULT * diMul;
    return { dmg: nonCrit * (1 - cc) + crit * cc, maitrise: M, cc, orient, nonCrit, crit };
  }

  // EHP (survie). ctx.basePv (PV lus sur la fiche du joueur, %PV déjà inclus),
  // ctx.pvBonusPct, ctx.coeffParade (=coeffBloc).
  // PV = (50 + Niveau×10 + Σ PV bruts) × (1 + Σ %PV/100)  [formule officielle]
  // Le terme (50 + Niveau×10) n'est utilisé qu'en repli : la fiche donne le total.
  function ehp(totals, ctx) {
    const pvBase = ctx.basePv != null ? ctx.basePv : 50 + ctx.niveau * 10;
    const pv = (pvBase + totals.hp) * (1 + (ctx.pvBonusPct || 0) / 100);
    // résistance moyenne = base perso (100 + aptitude) + apport équipement.
    const resPct = brutToPct((ctx.baseResElem || 0) + totals.resBrutSum / 4);
    // parade = chance de blocage (%), déjà en points de %. Un blocage fait subir
    // coeffBloc (0.8 normal, 0.68 sublimation EdP) des dégâts.
    const blockChance = Math.max(0, Math.min(100, totals.parade));
    const coeffBloc = ctx.coeffParade == null ? 0.8 : ctx.coeffParade;
    const resTaken = 1 - resPct / 100;                          // part encaissée après résistance
    const blockTaken = 1 - (blockChance / 100) * (1 - coeffBloc); // ... après parade (moyenne)
    return {
      ehp: pv / (resTaken * blockTaken),
      pv, resPct, paradePct: blockChance,
    };
  }

  // Apport du PERSONNAGE NU (fiche saisie à la main), à ajouter aux totaux du
  // stuff. Identique pour tous les builds -> ne change pas leur classement, mais
  // rend l'EM et l'EHP affichés conformes à ce que le joueur verra en jeu.
  // Les PV et les résistances de base passent par ctx.basePv / ctx.baseResElem.
  function personaContribution(ctx) {
    const p = ctx.base || {};
    const m = p.mast || {};
    // maîtrises élém. de base : le perso attaque avec ses B meilleurs éléments
    const elemMasterySum = [m.feu || 0, m.eau || 0, m.terre || 0, m.air || 0]
      .sort((a, b) => b - a).slice(0, ctx.B).reduce((a, b) => a + b, 0);
    // maîtrise conditionnelle de base : seule celle choisie comme principale compte
    const cond = ctx.conditions || new Set();
    const flatMastery = (cond.has("dos") ? p.mdos || 0 : 0)
      + (cond.has("melee") ? p.mmelee || 0 : 0)
      + (cond.has("distance") ? p.mdistance || 0 : 0)
      + (cond.has("berserk") ? p.mberserk || 0 : 0)
      + (cond.has("soin") ? p.msoin || 0 : 0);
    return {
      elemMasterySum, flatMastery,
      critMastery: p.mcrit || 0, critPct: p.crit || 0,
      hp: 0, resBrutSum: 0, parade: p.parade || 0,
    };
  }

  // Calcule les deux axes d'un build complet (stuff + personnage nu).
  function buildAxes(items, ctx) {
    const totals = sumContributions(items, ctx);
    const perso = personaContribution(ctx);
    for (const k in totals) totals[k] += perso[k];
    return {
      totals,
      em: emMoyennes(totals, ctx),              // AXE OFFENSIF : Effective Masteries
      survie: ehp(totals, ctx),                 // AXE DÉFENSIF : Effective Hit Points
      degats: theoreticalDamage(totals, ctx),   // indicatif : dégâts d'un sort base 1
    };
  }

  window.WakfuCalc = {
    itemContribution, sumContributions, personaContribution, emMoyennes,
    theoreticalDamage, ehp, buildAxes, brutToPct, brutFromPct,
    RES_CAP_PCT, CRIT_MULT,
  };
})();
