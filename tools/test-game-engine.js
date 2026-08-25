// ══════════════════════════════════════════════════════════════
// Automated test for js/game-engine.js's calculateRoundOutcome(),
// specifically the "potential-then-scale" capacity allocation, which
// replaced an earlier (incorrect) threat-share-first allocation that
// silently discarded protection. Zero dependencies (Node's built-in
// assert only) so it runs anywhere Node is available:
//
//   node tools/test-game-engine.js
//
// This is NOT the full balance simulation (spec §27, Phase 3), that's
// a separate, much larger script. This file only pins down the one
// concrete regression described in the Phase 1 correction: a single
// 16-capacity Flood Wall facing Storm Surge + Heavy Rain must yield
// coastal ≈ 13.33, pluvial ≈ 2.67, total = 16, not ~10.4.
// ══════════════════════════════════════════════════════════════

const assert = require('assert');
const { calculateRoundOutcome } = require('../js/game-engine.js');

function approxEqual(actual, expected, tolerance, label) {
  tolerance = tolerance || 0.01;
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    (label || 'value') + ': expected ' + expected + ', got ' + actual
  );
}

function testWallAllocationUnderCompound() {
  // Storm Surge (severity 9 -> raw damage 27, coastal) + Heavy Rain
  // (severity 7 -> raw damage 21, pluvial) = cross-driver compound (+10).
  // One Flood Wall, capacity 16, effectiveness coastal:1.0/pluvial:0.2/fluvial:0.35.
  const outcome = calculateRoundOutcome({
    hazard1: 'Storm Surge 🌊',
    hazard2: 'Heavy Rain 🌧️',
    portfolio: { trees: [], walls: [{ builtRound: 1, currentProtection: 16 }], temporarySandbags: [] },
    currentRound: 1,
    seaLevelRiseHappened: false,
    newsStormBonus: false
  });

  assert.strictEqual(outcome.hazards[0].rawDamage, 27, 'Storm Surge raw damage');
  assert.strictEqual(outcome.hazards[1].rawDamage, 21, 'Heavy Rain raw damage');
  assert.strictEqual(outcome.isCompound, true, 'Storm Surge + Heavy Rain must be cross-driver compound');
  assert.strictEqual(outcome.compoundAddedDamage, 10, 'compound added damage');

  approxEqual(outcome.effectiveProtectionByCategory.coastal, 13.33, 0.01, 'wall coastal allocation');
  approxEqual(outcome.effectiveProtectionByCategory.pluvial, 2.67, 0.01, 'wall pluvial allocation');
  approxEqual(outcome.effectiveProtectionByCategory.fluvial, 0, 0.01, 'wall fluvial allocation (no fluvial threat this round)');
  approxEqual(outcome.totalEffectiveProtection, 16, 0.01, 'wall total effective protection must equal its own capacity, not ~10.4');

  console.log('✓ testWallAllocationUnderCompound passed');
}

function testAllocationNeverExceedsCapacity() {
  // Sandbags (capacity 10, effectiveness 0.8/0.8/0.6 across all three
  // categories) facing all three drivers at once via two same-round hazards
  // plus SLR-elevated coastal threat, every category is "hungry" for
  // capacity simultaneously, which is exactly the scenario the old
  // threat-share-first algorithm got wrong in the other direction (it
  // could also, in principle, be internally inconsistent under multiple
  // assets). Total effective protection must never exceed the asset's
  // own capacity, no matter how much threat is competing for it.
  const outcome = calculateRoundOutcome({
    hazard1: 'Storm Surge 🌊',
    hazard2: 'River Overflow 🌊',
    portfolio: { trees: [], walls: [], temporarySandbags: [{ builtRound: 1, currentProtection: 10 }] },
    currentRound: 1,
    seaLevelRiseHappened: true,
    newsStormBonus: false
  });

  assert.ok(outcome.totalEffectiveProtection <= 10 + 1e-9, 'sandbag total effective protection must never exceed its own capacity (10)');
  console.log('✓ testAllocationNeverExceedsCapacity passed');
}

testWallAllocationUnderCompound();
testAllocationNeverExceedsCapacity();
console.log('All game-engine tests passed.');
