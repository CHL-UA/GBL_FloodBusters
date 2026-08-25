// ══════════════════════════════════════════════════════════════
// STRINGS, all player-facing copy introduced for the H3 study
// changes (just-in-time microcopy, term chips, comprehension
// checks) lives here, so it can be reviewed or translated without
// touching logic. Region-neutral, plain language (~grade-6 level).
//
// This does NOT yet cover every string in the pre-existing game
// (weather modals, badges, chat fallback text, etc.), only the
// new copy this pass introduces. Migrating the rest is future work,
// flagged separately rather than half-done here.
// ══════════════════════════════════════════════════════════════

const STRINGS = {
  // Research consent, shown as the FIRST gate on vote.html, before
  // anything else. This is PLACEHOLDER TEXT until the UA IRB approves
  // final wording, every [bracket] below must be filled in from the
  // approved protocol before this is used to collect real data. version
  // is written into every consent record (see Code.gs's classroomLogConsent)
  // so a pre-approval test run is unmistakable in the Sheet; bump it when
  // the real text is approved.
  consent: {
    version: "UNAPPROVED-DRAFT-v1",
    text: `We are researchers at the University of Alabama studying how the "Flood Busters" game helps people learn about coastal flood risk and adaptation. We'd like you to play the game and answer a few short questions before and after. Participation is voluntary. We will not ask personal or sensitive questions that might be upsetting.`,
    // K-12 minors need a separate youth-assent + parental-permission flow.
    // Not written, do not invent wording. getConsentMode() in vote.js
    // always resolves to 'adult' for now (see the comment there for why);
    // this stub exists so the branch is visibly wired up and ready, not
    // silently missing, once that flow is designed and approved.
    k12Stub: "[K-12 YOUTH ASSENT + PARENTAL PERMISSION, not yet written or IRB-approved. Do not use this build with minors until this section is completed and approved.]"
  },

  // Shown under the name field on the join screen, anonymous/nickname
  // names are allowed and encouraged; the name is only ever used as a
  // per-session label to pair a player's own votes/surveys together, never
  // collected or stored as a real-identity field.
  nameHint: "You can use a nickname, you don't have to use your real name. We won't store or use your real name.",

  // Just-in-time microcopy, one short sentence, shown once per session,
  // right next to the number that changed, tied to what just happened.
  microcopy: {
    compound: "Compound flooding = different flood drivers (coastal, rainfall, river) hitting together, damage is bigger than either alone.",
    slr: "Sea level rose. Future coastal floods now start higher."
  },

  // Nuisance-flood (NF) round-result framing, the H3/CHI arm lever.
  // {label}/{cost}/{cNF}/{cExtreme} are placeholders app.js fills in; kept
  // as plain text with named placeholders (not a JS template literal) so
  // this stays editable/translatable without touching code. Arm A shows
  // only the current round's incident; Arm B shows the running cumulative
  // comparison instead, same underlying costs either way, framing only.
  nf: {
    armALine: "{label}, ${cost}",
    armBLine: "Small floods so far: ${cNF}  vs  Big storms: ${cExtreme}, the small ones are adding up.",
    // Caption under the Arm-B-only cumulative chart (js/floodingResultsViz.js's
    // frpRenderCumulative). Deliberately factual/data-only, no "keep stacking
    // up" or "rarer" framing, because unlike armBLine above (a fixed framing
    // statement), this sits directly under a chart showing the real numbers,
    // so any interpretive claim here has to actually match whichever session's
    // data it's rendered against, which isn't guaranteed. {round}/{nf}/{extreme}
    // are placeholders (no $ inside the braces, see the $ already in the
    // template text, so the resulting dollar sign is preserved on replace).
    cumulativeCaption: "By round {round}, small floods have cost ${nf} total and big storms have cost ${extreme} total."
  },

  // Tappable term chips, a "?" next to a key term opens this one-line
  // definition on demand. Comprehension does not depend on opening it,
  // the microcopy above already teaches the concept.
  terms: {
    compound: { label: "compound flooding", definition: "When different flood drivers, coastal water, rainfall, or river flow, hit at the same time and make each other worse. Two events from the same driver don't count." },
    slr: { label: "sea level rise", definition: "The ocean's average height slowly going up, raising the starting point for future coastal floods specifically." },
    maintenance: { label: "maintenance", definition: "Ongoing upkeep that keeps flood protection working at full strength over time." },
    nuisanceFlood: { label: "nuisance flood", definition: "A small, frequent flood that rarely makes the news but adds up in cost over time." }
  },

  // One-question comprehension check per core concept, shown once right
  // after that concept's microcopy. Not a gate, always continues either
  // way, but the answer is logged (comp_compound / comp_slr: correct or
  // incorrect) so we can see whether the concept landed, not assume it did.
  comprehension: {
    compound: {
      question: "What can happen when different flood drivers, such as heavy rainfall and storm surge, occur together?",
      options: [
        { label: "They can interact and produce flooding that is deeper, more extensive, or longer-lasting than flooding caused by either driver acting alone.", correct: true },
        { label: "They are considered compound flooding only when they occur during different seasons.", correct: false },
        { label: "Their effects always remain separate and cannot influence one another.", correct: false },
        { label: "Prefer not to answer.", skip: true }
      ]
    },
    slr: {
      question: "How can sea-level rise affect future coastal flooding?",
      options: [
        { label: "It raises mean sea level along the coast, so similar high tides or storm surges can reach higher total water levels and cause deeper or more extensive flooding.", correct: true },
        { label: "It affects only rivers and does not influence coastal flooding.", correct: false },
        { label: "It has no effect on the extent or severity of future coastal floods.", correct: false },
        { label: "Prefer not to answer.", skip: true }
      ]
    }
  },

  practice: {
    intro: "Quick practice round, one hazard, one choice, no risk. This won't count.",
    done: "That's it! Now the real game starts."
  },

  // The 4th protection choice, $0/$0, logged as a real choice like the
  // other three. Lets a player deliberately decline to invest this round
  // instead of being forced into sandbags/trees/wall.
  hold: {
    cardTitle: "No New Investment",
    cardFact: "Keep funds for future rounds, accept this round's risk.",
    resultText: "Chose to hold funds, no protection built this round, risk accepted."
  }
};
