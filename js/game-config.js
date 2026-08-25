// ══════════════════════════════════════════════════════════════
// GAME_CONFIG, single source of truth for costs, protection values,
// hazard classifications, and effectiveness multipliers. Loaded before
// strings.js/app.js/vote.js in both index.html and vote.html, and
// require()-able from Node (see tools/simulate-balance.js, Phase 3).
//
// All dollar figures are simplified EDUCATIONAL GAME-BUDGET UNITS, not
// real infrastructure prices, this is stated in the in-game instructions
// (index.html's Instructions modal), not just here.
//
// The values below are frozen, normalized educational parameters for the
// formal study, not exploratory or provisional. balanceVersion must be
// bumped (and logged, see Code.gs) any time a cost, protection, or
// effectiveness number changes after this point, so sessions collected
// under different balance values are never silently pooled together in
// analysis. gameVersion identifies the overall build.
// ══════════════════════════════════════════════════════════════

const GAME_CONFIG = {
  gameVersion: "FloodBusters-v4-study",
  balanceVersion: "balance-2026-07-final-1",
  totalRounds: 4,
  startingBudget: 200,

  // Flood-driver categories (see spec §5). A round is cross-driver
  // compound flooding only when its two hazards fall in different
  // categories here, same-category pairs (e.g. two coastal hazards)
  // are NOT compound. Keys must exactly match the hazard label strings
  // used throughout the game (icon included).
  hazards: {
    'Storm Surge 🌊':    { icon: '🌊', severity: 9, category: 'coastal' },
    'High Tide 🌓':       { icon: '🌑', severity: 5, category: 'coastal' },
    'Heavy Rain 🌧️':      { icon: '🌧️', severity: 7, category: 'pluvial' },
    'Light Rain 🌦️':      { icon: '🌦️', severity: 2, category: 'pluvial' },
    'Thunderstorm ⛈️':    { icon: '⛈️', severity: 6, category: 'pluvial' },
    'River Overflow 🌊':  { icon: '🌊', severity: 8, category: 'fluvial' }
  },
  hazardCategories: ['coastal', 'pluvial', 'fluvial'],

  adaptations: {
    sandbags: {
      name: "Sandbags",
      cost: 8,
      baseProtection: 10,
      duration: "current_round",
      satisfactionEffect: 0,
      maintenanceRequired: false,
      effectiveness: {
        coastal: 0.8,
        pluvial: 0.8,
        fluvial: 0.6
      }
    },
    trees: {
      name: "Trees & Parks",
      cost: 14,
      baseProtection: 6,
      duration: "persistent",
      growthPerLaterRound: 2,
      maximumProtectionPerInvestment: 12,
      satisfactionEffect: 5,
      maintenanceRequired: false,
      effectiveness: {
        coastal: 0.25,
        pluvial: 1.0,
        fluvial: 0.65
      }
    },
    wall: {
      name: "Flood Wall",
      cost: 24,
      baseProtection: 16,
      duration: "persistent",
      satisfactionEffect: -5,
      maintenanceRequired: true,
      effectiveness: {
        coastal: 1.0,
        pluvial: 0.2,
        fluvial: 0.35
      }
    },
    hold: {
      name: "No New Investment",
      cost: 0,
      baseProtection: 0,
      duration: "none",
      satisfactionEffect: 0,
      maintenanceRequired: false,
      effectiveness: {
        coastal: 0,
        pluvial: 0,
        fluvial: 0
      }
    }
  },

  maintenance: {
    cost: 8,
    skippedWallLossFraction: 0.35
  },

  compound: {
    addedDamage: 10
  },

  seaLevelRise: {
    coastalThreatIncrease: 5
  },

  damageMultiplier: 3
};

// Browser: attaches to window implicitly via the top-level const above.
// Node (tools/simulate-balance.js, Phase 3): explicit CommonJS export.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = GAME_CONFIG;
}
