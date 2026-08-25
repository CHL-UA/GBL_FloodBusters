// ══════════════════════════════════════════════════════════════
// GAME ENGINE, pure, DOM-free calculation helpers shared by app.js,
// vote.js, and (Phase 3) tools/simulate-balance.js. Nothing here touches
// document/window, mutates shared game state, or makes network calls,
// callers (app.js) own state; these functions only compute from the
// inputs they're given.
//
// Depends on GAME_CONFIG (js/game-config.js), load that file first. In
// the browser this relies on the same shared top-level script scope
// STRINGS/app.js already use across separate <script src> tags. Under
// Node (tools/simulate-balance.js, Phase 3) there's no such shared scope,
// so pull it in explicitly there instead.
// ══════════════════════════════════════════════════════════════
if (typeof module !== 'undefined' && module.exports && typeof GAME_CONFIG === 'undefined') {
  global.GAME_CONFIG = require('./game-config.js');
}

// ── Hazard categories / compound rule (spec §5) ─────────────────
function getHazardCategory(hazard) {
  const entry = GAME_CONFIG.hazards[hazard];
  return entry ? entry.category : null;
}

// Cross-driver compound only: two different hazards in the SAME category
// (e.g. Storm Surge + High Tide, both coastal) are NOT compound. Two
// identical hazards are never compound.
function isCompoundHazard(hazard1, hazard2) {
  if (!hazard1 || !hazard2 || hazard1 === hazard2) return false;
  const c1 = getHazardCategory(hazard1), c2 = getHazardCategory(hazard2);
  if (!c1 || !c2) return false;
  return c1 !== c2;
}

// ── Tree maturation (spec §8), per-asset, not shared/pooled ────
function getTreeProtection(asset, currentRound) {
  const cfg = GAME_CONFIG.adaptations.trees;
  const roundsGrown = Math.max(0, currentRound - asset.builtRound);
  const grown = asset.baseProtection + cfg.growthPerLaterRound * roundsGrown;
  return Math.min(cfg.maximumProtectionPerInvestment, grown);
}

// ── Portfolio summary, resolves each asset's CURRENT protection
// (trees grow, walls/sandbags carry their own stored value) without
// mutating the portfolio passed in.
function getPortfolioSummary(portfolio, currentRound) {
  const p = portfolio || {};
  const trees = (p.trees || []).map(function(a) {
    return Object.assign({}, a, { currentProtection: getTreeProtection(a, currentRound) });
  });
  const walls = (p.walls || []).map(function(a) {
    return Object.assign({}, a, { currentProtection: a.currentProtection != null ? a.currentProtection : a.baseProtection });
  });
  const sandbags = (p.temporarySandbags || []).map(function(a) {
    return Object.assign({}, a, { currentProtection: a.currentProtection != null ? a.currentProtection : a.baseProtection });
  });
  const persistentProtection = trees.reduce(function(s, a) { return s + a.currentProtection; }, 0)
                              + walls.reduce(function(s, a) { return s + a.currentProtection; }, 0);
  const temporaryProtection = sandbags.reduce(function(s, a) { return s + a.currentProtection; }, 0);
  return {
    trees: trees, walls: walls, sandbags: sandbags,
    persistentProtection: persistentProtection,
    temporaryProtection: temporaryProtection,
    totalProtection: persistentProtection + temporaryProtection
  };
}

function getSuitabilityLabel(multiplier) {
  if (multiplier >= 0.8) return 'Strong';
  if (multiplier >= 0.5) return 'Moderate';
  if (multiplier > 0) return 'Limited';
  return 'None';
}

// ── Round outcome, hazard-specific, capacity-safe (spec §10) ───
// input: { hazard1, hazard2, portfolio, currentRound, seaLevelRiseHappened,
//          newsStormBonus }
//
// Method (documented per the ground rule that this math needs comments):
//   1. Raw damage per hazard = severity * damageMultiplier, aggregated by
//      category (coastal/pluvial/fluvial).
//   2. SLR (if active) adds seaLevelRise.coastalThreatIncrease ONCE to the
//      coastal category, only if a coastal hazard is actually active this
//      round, never to pluvial/fluvial-only rounds.
//   3. Compound bonus (if cross-category) is distributed across active
//      categories in proportion to their raw-damage share, not dumped on
//      one category arbitrarily.
//   4. For each portfolio asset, "potential-then-scale" allocation:
//        potential[driver] = min(threatByDriver[driver], totalCapacity * effectiveness[type][driver])
//      i.e. an asset can never usefully commit more capacity to a driver
//      than that driver's own effectiveness multiplier would make
//      possible, AND never more than the driver actually needs. If
//      sum(potential) > totalCapacity, every potential is scaled down by
//      totalCapacity / sum(potential) so the asset's real capacity is
//      never exceeded across all drivers combined. This intentionally
//      replaced an earlier version of this function that allocated
//      capacity by THREAT SHARE first and applied effectiveness after,
//      that ordering silently discarded protection (e.g. it gave a
//      16-capacity Flood Wall only ~10.4 total effective protection
//      against Storm Surge + Heavy Rain, instead of the correct 16).
//   5. Residual (final) damage is the shortfall per category, floored at
//      0 individually (protection allocated to an already-fully-covered
//      category isn't "refunded" to a different one), then summed.
function calculateRoundOutcome(input) {
  const cfg = GAME_CONFIG;
  const hazardNames = [input.hazard1, input.hazard2].filter(Boolean);
  const hazards = hazardNames.map(function(name) {
    const h = cfg.hazards[name] || { category: null, severity: 0 };
    return { name: name, category: h.category, severity: h.severity, rawDamage: h.severity * cfg.damageMultiplier };
  });

  // Optional per-hazard news effect (e.g. Hurricane Warning on Storm
  // Surge) applied to that specific hazard's raw damage before category
  // aggregation, so it flows through the same category math as everything
  // else rather than being a separate bolt-on adjustment.
  if (input.newsStormBonus) {
    hazards.forEach(function(h) { if (h.name === 'Storm Surge 🌊') h.rawDamage = Math.round(h.rawDamage * 1.5); });
  }

  const rawDamageByCategory = {};
  cfg.hazardCategories.forEach(function(c) { rawDamageByCategory[c] = 0; });
  hazards.forEach(function(h) { if (h.category) rawDamageByCategory[h.category] += h.rawDamage; });

  const isCompound = hazardNames.length === 2 && isCompoundHazard(hazardNames[0], hazardNames[1]);
  const compoundAddedDamage = isCompound ? cfg.compound.addedDamage : 0;

  const slrActive = !!input.seaLevelRiseHappened;
  const coastalActive = rawDamageByCategory.coastal > 0;
  const slrAddedDamage = (slrActive && coastalActive) ? cfg.seaLevelRise.coastalThreatIncrease : 0;
  if (slrAddedDamage) rawDamageByCategory.coastal += slrAddedDamage;

  const rawTotal = cfg.hazardCategories.reduce(function(s, c) { return s + rawDamageByCategory[c]; }, 0);

  const totalThreatByCategory = {};
  cfg.hazardCategories.forEach(function(c) {
    const share = rawTotal > 0 ? rawDamageByCategory[c] / rawTotal : 0;
    totalThreatByCategory[c] = rawDamageByCategory[c] + share * compoundAddedDamage;
  });
  const totalThreat = cfg.hazardCategories.reduce(function(s, c) { return s + totalThreatByCategory[c]; }, 0);

  const summary = getPortfolioSummary(input.portfolio, input.currentRound);
  const allAssets = []
    .concat(summary.trees.map(function(a) { return Object.assign({}, a, { adaptationType: 'trees' }); }))
    .concat(summary.walls.map(function(a) { return Object.assign({}, a, { adaptationType: 'wall' }); }))
    .concat(summary.sandbags.map(function(a) { return Object.assign({}, a, { adaptationType: 'sandbags' }); }));

  const effectiveProtectionByCategory = {};
  cfg.hazardCategories.forEach(function(c) { effectiveProtectionByCategory[c] = 0; });
  const assetAllocations = [];

  allAssets.forEach(function(asset) {
    const mult = (cfg.adaptations[asset.adaptationType] || {}).effectiveness || {};
    const totalCapacity = asset.currentProtection;
    // Potential = how much of this asset's capacity COULD usefully apply to
    // each category, capped by both effectiveness and actual threat there.
    const potential = {};
    let potentialSum = 0;
    cfg.hazardCategories.forEach(function(c) {
      const p = Math.min(totalThreatByCategory[c], totalCapacity * (mult[c] || 0));
      potential[c] = p;
      potentialSum += p;
    });
    // Only scale DOWN, never up, an asset with more spare capacity than
    // the threat needs simply doesn't use all of it (that's the residual
    // capacity a player is "over-protected" with), it's not redistributed.
    const scale = potentialSum > totalCapacity && potentialSum > 0 ? totalCapacity / potentialSum : 1;
    const perCategory = {};
    cfg.hazardCategories.forEach(function(c) {
      const effective = potential[c] * scale;
      perCategory[c] = effective;
      effectiveProtectionByCategory[c] += effective;
    });
    assetAllocations.push({ type: asset.adaptationType, builtRound: asset.builtRound, capacity: totalCapacity, byCategory: perCategory });
  });

  const totalEffectiveProtection = cfg.hazardCategories.reduce(function(s, c) { return s + effectiveProtectionByCategory[c]; }, 0);

  const residualDamageByCategory = {};
  cfg.hazardCategories.forEach(function(c) {
    residualDamageByCategory[c] = Math.max(0, totalThreatByCategory[c] - effectiveProtectionByCategory[c]);
  });
  const finalDamage = cfg.hazardCategories.reduce(function(s, c) { return s + residualDamageByCategory[c]; }, 0);

  return {
    hazards: hazards,
    rawDamageByCategory: rawDamageByCategory,
    rawTotal: rawTotal,
    isCompound: isCompound,
    compoundAddedDamage: compoundAddedDamage,
    slrActive: slrActive,
    slrAddedDamage: slrAddedDamage,
    totalThreatByCategory: totalThreatByCategory,
    totalThreat: totalThreat,
    effectiveProtectionByCategory: effectiveProtectionByCategory,
    totalEffectiveProtection: totalEffectiveProtection,
    residualDamageByCategory: residualDamageByCategory,
    finalDamage: Math.round(finalDamage),
    assetAllocations: assetAllocations,
    persistentProtection: summary.persistentProtection,
    temporaryProtection: summary.temporaryProtection
  };
}

// ── Counterfactuals (Phase 2 UI wiring; helper lives here per spec §4) ──
// Given the SAME actual hazards and the team's EXISTING persistent
// portfolio (unchanged), computes what this round would have looked like
// under each of the four choices instead of what was actually picked.
// Never mutates the real portfolio, builds a fresh hypothetical one per
// option and reuses calculateRoundOutcome.
function calculateCounterfactuals(input) {
  const options = ['sandbags', 'trees', 'wall', 'hold'];
  const results = {};
  options.forEach(function(type) {
    const cfg = GAME_CONFIG.adaptations[type];
    const hypoPortfolio = {
      trees: (input.portfolio.trees || []).slice(),
      walls: (input.portfolio.walls || []).slice(),
      temporarySandbags: []
    };
    if (type === 'trees') hypoPortfolio.trees = hypoPortfolio.trees.concat([{ builtRound: input.currentRound, baseProtection: cfg.baseProtection }]);
    else if (type === 'wall') hypoPortfolio.walls = hypoPortfolio.walls.concat([{ builtRound: input.currentRound, currentProtection: cfg.baseProtection }]);
    else if (type === 'sandbags') hypoPortfolio.temporarySandbags = [{ builtRound: input.currentRound, currentProtection: cfg.baseProtection }];

    const outcome = calculateRoundOutcome({
      hazard1: input.hazard1, hazard2: input.hazard2,
      portfolio: hypoPortfolio, currentRound: input.currentRound,
      seaLevelRiseHappened: input.seaLevelRiseHappened,
      newsStormBonus: input.newsStormBonus
    });
    results[type] = {
      cost: cfg.cost,
      finalDamage: outcome.finalDamage,
      effectiveProtection: Math.round(outcome.totalEffectiveProtection),
      budgetAfter: (input.budgetBefore != null ? input.budgetBefore : 0) - cfg.cost - outcome.finalDamage,
      persistentProtectionAdded: (type === 'trees' || type === 'wall') ? cfg.baseProtection : 0,
      satisfactionChange: cfg.satisfactionEffect,
      maintenanceRequired: !!cfg.maintenanceRequired,
      duration: cfg.duration
    };
  });
  return results;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getHazardCategory: getHazardCategory,
    isCompoundHazard: isCompoundHazard,
    getTreeProtection: getTreeProtection,
    getPortfolioSummary: getPortfolioSummary,
    calculateRoundOutcome: calculateRoundOutcome,
    calculateCounterfactuals: calculateCounterfactuals,
    getSuitabilityLabel: getSuitabilityLabel
  };
}
