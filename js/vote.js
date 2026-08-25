// ══════════════════════════════════════════════════════════════
// Flood Busters, Classroom Mode student voting page.
// Students join a room by code, then type their OWN name/education/role
// (so no device can vote as someone else's name), then vote each round
// from their own device. Polls the same Apps Script backend the host
// page uses (see Code.gs).
// ══════════════════════════════════════════════════════════════

const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxWdW5EyrjU41fX8y6hXApC7k8lr0XlUHuCC2oJw4dcoNoEluRkSRalzNWwCsGWffQU/exec";

let roomCode = null;
let myName = null;
let currentRound = 1;
let pollTimer = null;
let surveySelections = {};
let surveyFormShown = false;
let roleBannerShown = false;
let adviceShownForRound = null;
let preSurveyFormShown = false;
let preLikertSelections = {};
let postLikertSelections = {};
let latestRoomData = null; // last roomState poll, used by the chat assistant, see agentGetContext()

// Six paired Likert items, same wording pre and post, so responses join on
// player + session_id for a change score. Fixed order, 5-point scale. Every
// item has a "Prefer not to answer" option, voluntariness is required for
// research (and for minors); a skipped item is simply omitted from the
// submitted JSON (not defaulted to 0 or any other value) so analysis can
// treat it as missing.
const likertQuestions = [
  { id: 'l1', text: 'Sea-level rise poses a serious risk to many coastal communities.' },
  { id: 'l2', text: 'Repeated small floods can create substantial costs over time.' },
  { id: 'l3', text: 'Investing in flood protection before a major flood occurs can be worthwhile.' },
  { id: 'l4', text: "Nature-based measures, such as wetlands, trees, and parks, can be an important part of a city's flood-protection strategy." },
  { id: 'l5', text: 'Maintaining flood-protection infrastructure is important for keeping it effective.' },
  { id: 'l6', text: 'Residents, community organizations, and local governments can work together to reduce community flood risk.' }
];
const LIKERT_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

// Must match the ids/values in app.js's surveyQuestions exactly, so
// responses line up correctly on the host's results screen.
const surveyQuestions = [
  {id:'q1',question:'Which protection strategy was most effective overall for your city during this game?',icon:'🛡️',options:[{label:'Sandbags',value:'sandbags'},{label:'Trees & Parks',value:'trees'},{label:'Flood Wall',value:'wall'},{label:'The most effective strategy depended on the round or situation.',value:'mixed'}]},
  {id:'q2',question:'Which statement best describes how compound-flooding rounds affected your team?',icon:'⚡',options:[{label:'They caused more damage than we expected.',value:'surprised'},{label:'Our earlier planning and protection choices reduced their effects.',value:'prepared'},{label:'They placed greater pressure on our available budget.',value:'budget_hit'},{label:"They had little noticeable effect on our team's outcomes.",value:'no_diff'}]},
  {id:'q3',question:"Which statement best describes how the sea-level-rise event influenced your view of your team's earlier decisions?",icon:'🌊',options:[{label:'Some earlier protection choices were no longer sufficient for the higher coastal flood threat.',value:'regret'},{label:'Our team adjusted its strategy in response to the changing conditions.',value:'adapted'},{label:'The event showed that long-term environmental changes can require earlier plans to be updated.',value:'insight'},{label:'Sea-level rise had little noticeable influence on our decisions.',value:'no_impact'}]},
  {id:'q4',question:'Which statement best reflects your view of the flood-wall maintenance decision in the game?',icon:'🔧',options:[{label:'Paying for maintenance was worthwhile because it kept the Flood Wall at full strength.',value:'pay'},{label:'Skipping maintenance was reasonable because preserving the remaining budget was more important than maintaining full wall protection.',value:'skip'},{label:'The best decision depended on the available budget, expected flood risks, and possible consequences.',value:'depends'},{label:'Cities should plan and reserve funding for future infrastructure-maintenance needs.',value:'fund'}]},
  {id:'q5',question:'Based on your experience in the game, how should cities consider nature-based measures relative to structural measures such as flood walls?',icon:'🌳',options:[{label:'Cities should give greater priority to nature-based measures because they can provide multiple community benefits.',value:'prefer_nature'},{label:'Cities should generally use a combination of nature-based and structural measures.',value:'equal'},{label:'Cities should give greater priority to structural measures when they provide stronger direct protection.',value:'prefer_wall'},{label:"No single approach should always receive priority; the appropriate choice should be determined by the city's flood risks, physical setting, budget, and community needs.",value:'context'}]}
];

const nameHintEl = document.getElementById('nameHintText');
if (nameHintEl) nameHintEl.textContent = STRINGS.nameHint;

function showScreen(id) {
  ['consentScreen', 'consentDeclinedScreen', 'joinScreen', 'preSurveyScreen', 'voteScreen', 'waitScreen', 'surveyScreen', 'microcopyScreen'].forEach(s => {
    document.getElementById(s).style.display = (s === id) ? 'block' : 'none';
  });
}

// ── Research consent (the first gate on this page) ─────────────
// Nothing is collected before "Agree", no join, no pre-survey, no room
// membership, no logging. See STRINGS.consent in strings.js for the
// (placeholder, not-yet-IRB-approved) copy.
let pendingAutoJoinCode = null; // room code to auto-join once consent is given
let consentLoggedForRoom = null; // guards against double-logging the same room on a retry

// This is the ADULT (18+) consent form, the only one written/approved so
// far. The study also covers K-12 minors, who need a separate youth-assent
// + parental-permission flow that has NOT been written (do not invent
// wording, see STRINGS.consent.k12Stub). getConsentMode() is the single
// hook to update once that flow exists AND a way to know a device is in
// K-12 mode before the room code is even entered has been decided, right
// now that's not knowable this early (the room's demographicsMode only
// becomes known after the room code is confirmed, which happens *after*
// this gate), so this always resolves to 'adult'.
function getConsentMode() {
  return 'adult';
}

function renderConsentScreen() {
  const mode = getConsentMode();
  const textEl = document.getElementById('consentText');
  const agreeBtn = document.getElementById('consentAgreeBtn');
  if (mode === 'k12') {
    textEl.textContent = STRINGS.consent.k12Stub;
    if (agreeBtn) agreeBtn.style.display = 'none';
  } else {
    textEl.textContent = STRINGS.consent.text;
    if (agreeBtn) agreeBtn.style.display = '';
  }
  showScreen('consentScreen');
}

function consentAgree() {
  if (pendingAutoJoinCode) {
    const code = pendingAutoJoinCode;
    pendingAutoJoinCode = null;
    joinRoom(code); // consent gets logged inside joinRoom() once the room (and its session_id) is confirmed
  } else {
    showScreen('joinScreen');
  }
}

function consentDecline() {
  showScreen('consentDeclinedScreen');
}

function logConsentIfNeeded(code) {
  if (consentLoggedForRoom === code) return;
  consentLoggedForRoom = code;
  try {
    fetch(GOOGLE_SCRIPT_URL + '?action=logConsent&code=' + code + '&consentVersion=' + encodeURIComponent(STRINGS.consent.version), { method: 'GET' }).catch(() => {});
  } catch (e) {}
}

// ── Just-in-time microcopy + comprehension checks ──────────────
// Fires once per session, the first time each concept's outcome shows up
// in the published team state (see app.js's classroomPublishPhase). Never
// blocks progress, "Continue" always works, but logs whether the
// concept landed (comp_compound / comp_slr) as data, not a gate.
const microcopyShown = { compound: false, slr: false };
let microcopyQueue = [];
let pendingVoteData = null;
let microcopySelectedCorrect = null;
let microcopyCheckedForRound = null;

// ── Voting countdown (student device) ──────────────────────────────
// Mirrors the host's 3-minute voting window (startTimer() in js/app.js) so
// students can see how long they have instead of only the big screen showing
// it. Purely informational: when it reaches zero this device just stops and
// says so, the HOST remains authoritative for actually closing the round
// (classroomForceFinish()), exactly as before. Started per round, so a
// student joining mid-round sees the remainder of their own 3 minutes rather
// than a value synced to the host's clock; the two can differ by a few
// seconds since the room state carries no phase-start timestamp to sync to.
const VOTE_TIMER_SECONDS = 180;
let voteTimerInterval = null, voteTimerRound = null;

function stopVoteTimer() {
  clearInterval(voteTimerInterval);
  voteTimerInterval = null;
}

function startVoteTimer(round) {
  const wrap = document.getElementById('voteTimerWrap');
  const el = document.getElementById('voteTimer');
  if (!wrap || !el) return;
  // Already counting down for this same round, leave it running so the 2s
  // room poll re-rendering the vote screen can't keep resetting the clock.
  if (voteTimerInterval && voteTimerRound === round) return;
  stopVoteTimer();
  voteTimerRound = round;
  let left = VOTE_TIMER_SECONDS;
  const paint = () => {
    const m = Math.floor(left / 60), s = left % 60;
    el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    wrap.classList.toggle('is-low', left <= 30);
  };
  paint();
  voteTimerInterval = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      left = 0;
      paint();
      stopVoteTimer();
      el.textContent = "Time's up";
      return;
    }
    paint();
  }, 1000);
}

function renderVoteScreen(data) {
  document.getElementById('voteRoundLabel').textContent = 'Round ' + data.round + '/4';
  document.getElementById('voteTreeProt').textContent = '$' + (data.treeProtection || 6);
  document.getElementById('voteError').textContent = '';
  showAdvice(data);
  showScreen('voteScreen');
  startVoteTimer(data.round);
}

function queueMicrocopyIfNeeded(data) {
  const ts = (data && data.teamState) || {};
  const queue = [];
  if (ts.lastRoundCompound && !microcopyShown.compound) queue.push('compound');
  if (ts.lastRoundSlrActive && !microcopyShown.slr) queue.push('slr');
  return queue;
}

let currentMicrocopyType = null;

function showNextMicrocopy() {
  if (!microcopyQueue.length) {
    const data = pendingVoteData; pendingVoteData = null;
    if (data) renderVoteScreen(data);
    return;
  }
  const type = microcopyQueue[0];
  currentMicrocopyType = type;
  microcopySelectedCorrect = null;
  document.getElementById('microcopyText').textContent = STRINGS.microcopy[type];
  document.getElementById('microcopyDefinition').style.display = 'none';
  document.getElementById('microcopyDefinition').textContent = STRINGS.terms[type].definition;
  const comp = STRINGS.comprehension[type];
  document.getElementById('microcopyCompQuestion').textContent = comp.question;
  document.getElementById('microcopyCompOptions').innerHTML = comp.options.map((opt, i) =>
    `<button type="button" class="vote-name-btn comp-opt-btn" onclick="selectComprehension('${type}',${i},this)">${opt.label}</button>`
  ).join('');
  showScreen('microcopyScreen');
}

// Term chip: opens the one-line definition on demand, comprehension never
// depends on tapping this, the microcopy sentence already taught the concept.
function toggleTermDefinition() {
  const el = document.getElementById('microcopyDefinition');
  el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function selectComprehension(type, index, btnEl) {
  const opt = STRINGS.comprehension[type].options[index];
  microcopySelectedCorrect = opt.skip ? null : !!opt.correct;
  document.querySelectorAll('#microcopyCompOptions .comp-opt-btn').forEach(b => b.classList.remove('correct', 'incorrect', 'skipped'));
  btnEl.classList.add(opt.skip ? 'skipped' : (opt.correct ? 'correct' : 'incorrect'));
}

function dismissMicrocopy() {
  const type = microcopyQueue.shift();
  microcopyShown[type] = true;
  try {
    let url = GOOGLE_SCRIPT_URL + '?action=logLearningEvent&code=' + roomCode + '&player=' + encodeURIComponent(myName) + '&microcopyId=' + type;
    if (microcopySelectedCorrect !== null) {
      url += '&comp' + (type === 'compound' ? 'Compound' : 'Slr') + '=' + (microcopySelectedCorrect ? 'correct' : 'incorrect');
    }
    fetch(url, { method: 'GET' }).catch(() => {});
  } catch (e) {}
  showNextMicrocopy();
}

function renderLikertItems(containerId, selections) {
  document.getElementById(containerId).innerHTML = likertQuestions.map(q => `
    <div class="likert-item">
      <p>${q.text}</p>
      <div class="likert-row">
        ${LIKERT_LABELS.map((label, i) => `<button type="button" class="likert-btn" data-q="${q.id}" onclick="selectLikert('${containerId}','${q.id}',${i + 1},this)">${label}</button>`).join('')}
      </div>
      <button type="button" class="likert-skip-btn" data-q="${q.id}" onclick="skipLikert('${containerId}','${q.id}',this)">Prefer not to answer</button>
    </div>
  `).join('');
}

function selectLikert(containerId, qId, value, btnEl) {
  const target = containerId === 'preLikertContainer' ? preLikertSelections : postLikertSelections;
  target[qId] = value;
  document.querySelectorAll(`#${containerId} .likert-btn[data-q="${qId}"]`).forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
  const skipBtn = document.querySelector(`#${containerId} .likert-skip-btn[data-q="${qId}"]`);
  if (skipBtn) skipBtn.classList.remove('selected');
}

function skipLikert(containerId, qId, btnEl) {
  const target = containerId === 'preLikertContainer' ? preLikertSelections : postLikertSelections;
  delete target[qId]; // omit entirely, not a default value, logged as missing
  document.querySelectorAll(`#${containerId} .likert-btn[data-q="${qId}"]`).forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
}

function renderPreSurveyForm() {
  preLikertSelections = {};
  renderLikertItems('preLikertContainer', preLikertSelections);
  document.getElementById('preSurveyError').textContent = '';
  showScreen('preSurveyScreen');
}

async function submitPreSurveyForm() {
  const errEl = document.getElementById('preSurveyError');
  errEl.textContent = '';
  // Any or all items may be left blank, answering is voluntary.
  try {
    const url = GOOGLE_SCRIPT_URL + '?action=submitPreSurvey&code=' + roomCode
              + '&player=' + encodeURIComponent(myName)
              + '&responses=' + encodeURIComponent(JSON.stringify(preLikertSelections));
    const resp = await fetch(url, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') { errEl.textContent = (data && data.message) || 'Could not submit, try again.'; return; }
    showScreen('waitScreen');
    document.getElementById('waitMessage').textContent = "✅ You're in! Waiting for the Hazard Officer to start the game…";
  } catch (e) {
    errEl.textContent = 'Could not reach the game server. Check your connection and try again.';
  }
}

async function joinRoom(codeOverride) {
  const code = codeOverride || document.getElementById('roomCodeInput').value.trim();
  const errEl = document.getElementById('joinError');
  errEl.textContent = '';
  if (!/^\d{4}$/.test(code)) { errEl.textContent = 'Enter the 4-digit code from the big screen.'; return; }
  try {
    const resp = await fetch(GOOGLE_SCRIPT_URL + '?action=roomState&code=' + code, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') { errEl.textContent = (data && data.message) || 'Room not found. Check the code and try again.'; return; }
    if (data.phase !== 'joining') { errEl.textContent = 'This room has already started, ask your teacher for a new code.'; return; }
    roomCode = code;
    logConsentIfNeeded(code); // only reachable via consentAgree(), see the consent gate above
    showScreen('joinScreen'); // parent screen is hidden by default now (consent shows first), must be shown explicitly for the auto-join path
    document.getElementById('joinDetailsForm').style.display = 'block';
  } catch (e) {
    errEl.textContent = 'Could not reach the game server. Check your connection and try again.';
  }
}

async function submitJoin(event) {
  event.preventDefault();
  const errEl = document.getElementById('joinDetailsError');
  errEl.textContent = '';

  const name = document.getElementById('myNameInput').value.trim();
  if (!name) { errEl.textContent = 'Enter your name.'; return false; }

  const education = '';

  let role = document.getElementById('myRole').value;
  if (!role) { errEl.textContent = 'Choose your student level.'; return false; }

  try {
    const url = GOOGLE_SCRIPT_URL + '?action=join&code=' + roomCode
              + '&name=' + encodeURIComponent(name)
              + '&education=' + encodeURIComponent(education)
              + '&role=' + encodeURIComponent(role);
    const resp = await fetch(url, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') { errEl.textContent = (data && data.message) || 'Could not join, try again.'; return false; }
    myName = name;
    try { localStorage.setItem('floodBustersVoteIdentity', JSON.stringify({ roomCode, myName })); } catch (e) {}
    showChatButton();
    startPolling();
  } catch (e) {
    errEl.textContent = 'Could not reach the game server. Check your connection and try again.';
  }
  return false;
}

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(pollRoom, 2000);
  pollRoom();
}

async function pollRoom() {
  try {
    const resp = await fetch(GOOGLE_SCRIPT_URL + '?action=roomState&code=' + roomCode, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') {
      clearInterval(pollTimer);
      showScreen('waitScreen');
      document.getElementById('waitMessage').textContent = 'Lost connection to the room. Ask your teacher for a new code and refresh this page.';
      return;
    }
    handleRoomState(data);
  } catch (e) {
    // transient network hiccup, just try again on the next tick
  }
}

function renderRoleBanner(role) {
  if (!role || roleBannerShown) return;
  roleBannerShown = true;
  document.getElementById('myRoleIcon').textContent = role.icon || '🎭';
  document.getElementById('myRoleName').textContent = role.name || '';
  document.getElementById('myRoleGoal').textContent = role.goal || '';
  document.getElementById('myRoleBanner').style.display = 'block';
}

async function callClaude(systemPrompt, userMessage, maxTokens) {
  const body = { model: 'claude-sonnet-4-6', max_tokens: maxTokens || 180, system: systemPrompt, messages: [{ role: 'user', content: userMessage }] };
  const url = GOOGLE_SCRIPT_URL + '?action=llm&body=' + encodeURIComponent(JSON.stringify(body));
  const resp = await fetch(url, { method: 'GET', redirect: 'follow' });
  const data = await resp.json();
  return (data.content?.[0]?.text || data.text || '').trim();
}

// Deterministic fallback if the live AI call fails, mirrors the logic
// app.js uses for the host's own Science Advisor (getRoleCoaching), adapted
// to the team-state snapshot published to the room rather than live globals.
function getRoleCoachingFallback(role, teamState, myVoteHistory) {
  const ts = teamState || {};
  const choices = myVoteHistory.map(v => v.choice);
  const counts = choices.reduce((a, c) => { a[c] = (a[c] || 0) + 1; return a; }, {});
  const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const switched = new Set(choices).size > 1;
  const lastChoice = myVoteHistory.length ? myVoteHistory[myVoteHistory.length - 1].choice : null;

  let behaviourLine = '';
  if (myVoteHistory.length === 0) behaviourLine = 'This is your first vote, think carefully about your role goal before choosing. ';
  else if (!switched) behaviourLine = `You've consistently chosen ${dominant ? dominant[0] : 'the same option'} every round. `;
  else behaviourLine = `You've been adapting your strategy each round, last round you picked ${lastChoice}. `;

  if (ts.forecastShown) behaviourLine += `Forecast: ${ts.forecastShown}. `;

  if (!role) return behaviourLine + `Consider the team's budget ($${ts.sharedBudget != null ? ts.sharedBudget : '?'} left) and protection before voting.`;

  if (role.id === 'mayor') {
    const risky = (ts.sharedBudget || 0) < 60;
    return behaviourLine + (risky ? `Budget is tight at $${ts.sharedBudget}, cheaper protection preserves what you need to finish above $100.` : `Budget looks healthy at $${ts.sharedBudget}. Solid protection is affordable this round.`);
  }
  if (role.id === 'scientist') {
    const tb = ts.treesBuilt || 0;
    return behaviourLine + (tb >= 2 ? `Trees built ${tb} times, great! Each round grows protection further.` : tb === 1 ? `You've chosen trees once. Picking them again boosts protection AND satisfaction.` : `You haven't chosen Trees & Parks yet, nature-based solutions grow stronger each round.`);
  }
  if (role.id === 'business') {
    const sat = ts.satisfaction != null ? ts.satisfaction : 100;
    return behaviourLine + (sat >= 80 ? `Satisfaction is high at ${sat}/100. Trees maintain this; walls risk dropping it by ${Math.abs(GAME_CONFIG.adaptations.wall.satisfactionEffect)}.` : sat >= 70 ? `Satisfaction at ${sat}/100, right at your threshold. Avoid walls; trees or sandbags are safer.` : `Satisfaction dropped to ${sat}/100, below your goal. Push for trees (+${GAME_CONFIG.adaptations.trees.satisfactionEffect} sat) to recover.`);
  }
  if (role.id === 'emergency') {
    const td = ts.totalDamage || 0, headroom = Math.max(0, 50 - td);
    return behaviourLine + (td === 0 ? `Zero damage so far, excellent! Keep protection high; compound events can spike damage unexpectedly.` : headroom > 20 ? `$${td} damage so far, $${headroom} headroom left. On track, maintain protection.` : headroom > 0 ? `Only $${headroom} headroom before you miss your goal. Maximum protection is critical this round.` : `Exceeded $50 in damage. The Flood Wall gives the strongest coastal protection ($${GAME_CONFIG.adaptations.wall.baseProtection}), worth the satisfaction trade-off if a coastal hazard is likely, to minimise further losses now.`);
  }
  return behaviourLine + `Think about what your team needs most this round.`;
}

async function showAdvice(data) {
  if (adviceShownForRound === data.round) return; // already fetched for this round, don't re-call on every poll tick
  adviceShownForRound = data.round;
  const card = document.getElementById('adviceCard');
  const textEl = document.getElementById('adviceText');
  card.style.display = 'block';
  textEl.innerHTML = '<span class="fac-dot"></span><span class="fac-dot"></span><span class="fac-dot"></span> thinking…';

  const role = (data.stakeholderRoles && data.stakeholderRoles[myName]) || null;
  const teamState = data.teamState || {};
  const myVoteHistory = [];
  Object.keys(data.votes || {}).map(Number).sort((a, b) => a - b).forEach(r => {
    const choice = data.votes[String(r)][myName];
    if (choice) myVoteHistory.push({ round: r, choice });
  });

  const fallback = getRoleCoachingFallback(role, teamState, myVoteHistory);
  const systemPrompt = `You are a science-informed game coach for an educational coastal flood resilience game. Give this player ONE piece of advice: 2-3 sentences max, 60 words max. Be warm, direct, grounded in coastal science. Analyse their BEHAVIOURAL PATTERN, are they consistent or adaptive? Reference their past choices. Give one concrete suggestion for this round based on their role goal and team situation. No bullet points. Do NOT say "As a [role]". IMPORTANT: the four options are NOT equally effective, each is matched to different flood drivers. Flood Wall ($${GAME_CONFIG.adaptations.wall.cost}) is strongest against coastal hazards (storm surge, high tide) but weak against rainfall or river flooding, needs maintenance, and lowers satisfaction. Trees & Parks ($${GAME_CONFIG.adaptations.trees.cost}) is strongest against rainfall, persistent, matures automatically each round it's kept (not by choosing it again), and boosts satisfaction. Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}) are moderately effective against all three drivers but only for the current round. No New Investment preserves budget but leaves the team unprotected this round. Reason about which driver the forecast/hazards point to, plus affordability and the player's role goal, never claim one option is simply "better value" than another in the abstract; the right fit depends on the hazard.`;
  const userMsg = `Player: ${myName}
Role: ${role ? role.name + ', Goal: ' + role.goal + ', Hint: ' + role.hint : 'unknown'}
Round: ${data.round}/4
Budget: $${teamState.sharedBudget != null ? teamState.sharedBudget : '?'}
Protection: $${teamState.adaptationValue != null ? teamState.adaptationValue : '?'}
Vote history: ${myVoteHistory.length ? myVoteHistory.map(v => `R${v.round}: ${v.choice}`).join(', ') : 'No votes yet'}
Damage: $${teamState.totalDamage != null ? teamState.totalDamage : '?'}
Compounds: ${teamState.compoundRounds != null ? teamState.compoundRounds : '?'}
SLR: ${!!teamState.seaLevelRiseHappened}
Trees: ${teamState.treesBuilt != null ? teamState.treesBuilt : 0}x
Options: Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}/$${GAME_CONFIG.adaptations.sandbags.baseProtection}, this round only) | Trees ($${GAME_CONFIG.adaptations.trees.cost}/$${data.treeProtection || GAME_CONFIG.adaptations.trees.baseProtection}, persistent, grows) | Wall ($${GAME_CONFIG.adaptations.wall.cost}/$${GAME_CONFIG.adaptations.wall.baseProtection}, persistent, needs maintenance) | No New Investment ($0/$0)
Forecast: ${teamState.forecastShown || 'not yet available'}`;

  try {
    const answer = await callClaude(systemPrompt, userMsg, 180);
    textEl.textContent = (answer && answer.length > 10) ? answer : fallback;
  } catch (e) {
    textEl.textContent = fallback;
  }
  // Count this consult whether it came from the live model or the fallback,
  // matches how the host's original per-consult counting worked before the
  // advisor moved to devices. Fire-and-forget; a missed count isn't worth
  // blocking or retrying over.
  try {
    fetch(GOOGLE_SCRIPT_URL + '?action=logAdvisorCall&code=' + roomCode + '&player=' + encodeURIComponent(myName), { method: 'GET' }).catch(() => {});
  } catch (e) {}
}

function handleRoomState(data) {
  currentRound = data.round;
  latestRoomData = data; // cached for the chat assistant's agentGetContext(), which runs outside the poll cycle
  renderRoleBanner(data.stakeholderRoles && data.stakeholderRoles[myName]);
  if (data.phase === 'ended') {
    clearInterval(pollTimer);
    showScreen('waitScreen');
    document.getElementById('waitMessage').textContent = "🎉 Game complete! Thanks for playing, check the big screen for your city's results.";
    return;
  }
  if (data.phase === 'joining') {
    const preDone = data.preSurveyResponses && Object.prototype.hasOwnProperty.call(data.preSurveyResponses, myName);
    if (preDone) {
      preSurveyFormShown = false;
      showScreen('waitScreen');
      document.getElementById('waitMessage').textContent = "✅ You're in! Waiting for the Hazard Officer to start the game…";
    } else if (!preSurveyFormShown) {
      // Only build the form once per load, polling runs every 2s in the
      // background and re-rendering on every tick would wipe out whatever
      // the student has already picked. A genuine refresh mid-fill just
      // shows a fresh blank form again, which is expected.
      preSurveyFormShown = true;
      renderPreSurveyForm();
    }
    return;
  }
  if (data.phase === 'survey') {
    const surveyDone = data.surveyResponses && Object.prototype.hasOwnProperty.call(data.surveyResponses, myName);
    if (surveyDone) {
      surveyFormShown = false;
      showScreen('waitScreen');
      document.getElementById('waitMessage').textContent = '✅ Submitted, thanks for playing! Check the big screen for full results.';
    } else if (!surveyFormShown) {
      // Only build the form once, polling keeps running every 2s in the
      // background, and re-rendering on every tick would wipe out whatever
      // the student has already picked.
      surveyFormShown = true;
      renderSurveyForm();
    }
    return;
  }
  const roundVotes = (data.votes && data.votes[String(data.round)]) || {};
  const alreadyVoted = Object.prototype.hasOwnProperty.call(roundVotes, myName);
  if (data.phase === 'voting' && !alreadyVoted) {
    if (microcopyCheckedForRound !== data.round) {
      microcopyCheckedForRound = data.round;
      const queue = queueMicrocopyIfNeeded(data);
      if (queue.length) {
        microcopyQueue = queue;
        pendingVoteData = data;
        showNextMicrocopy();
        return;
      }
    }
    if (microcopyQueue.length || pendingVoteData) return; // still working through microcopy from an earlier poll tick
    renderVoteScreen(data);
  } else {
    stopVoteTimer(); // left the vote screen (voted, or phase moved on)
    showScreen('waitScreen');
    document.getElementById('waitMessage').textContent = alreadyVoted
      ? ('✅ Vote submitted for Round ' + data.round + '/4, waiting for your teammates and the big screen…')
      : data.phase === 'discussion'
        ? '💬 Team discussion in progress, review the forecast on the big screen. Voting opens next.'
        : 'Waiting for the next round to start…';
  }
}

async function submitVote(choice) {
  const errEl = document.getElementById('voteError');
  errEl.textContent = '';
  try {
    const url = GOOGLE_SCRIPT_URL + '?action=vote&code=' + roomCode + '&round=' + currentRound
              + '&player=' + encodeURIComponent(myName) + '&choice=' + choice;
    const resp = await fetch(url, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') { errEl.textContent = (data && data.message) || 'Could not submit your vote, try again.'; return; }
    stopVoteTimer();
    showScreen('waitScreen');
    document.getElementById('waitMessage').textContent = '✅ Vote submitted for Round ' + currentRound + '/4, waiting for your teammates and the big screen…';
  } catch (e) {
    errEl.textContent = 'Could not reach the game server. Check your connection and try again.';
  }
}

function renderSurveyForm() {
  surveySelections = {};
  postLikertSelections = {};
  renderLikertItems('postLikertContainer', postLikertSelections);
  const letters = ['A', 'B', 'C', 'D'];
  document.getElementById('surveyQuestionsContainer').innerHTML = surveyQuestions.map(q => `
    <div style="margin-bottom:18px;">
      <p style="font-family:'Nunito',sans-serif;font-weight:700;color:var(--luxe-text);font-size:0.92em;margin-bottom:8px;">${q.icon} ${q.question}</p>
      ${q.options.map((opt, i) => `<button type="button" class="vote-name-btn survey-opt-btn" data-q="${q.id}" onclick="selectSurveyOpt('${q.id}','${opt.value}',this)">${letters[i]}. ${opt.label}</button>`).join('')}
      <button type="button" class="likert-skip-btn" data-q="${q.id}" onclick="skipSurveyOpt('${q.id}',this)">Prefer not to answer</button>
    </div>
  `).join('');
  document.getElementById('surveyError').textContent = '';
  showScreen('surveyScreen');
}

function selectSurveyOpt(qId, value, btnEl) {
  surveySelections[qId] = value;
  document.querySelectorAll(`.survey-opt-btn[data-q="${qId}"]`).forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
  const skipBtn = document.querySelector(`.likert-skip-btn[data-q="${qId}"]`);
  if (skipBtn) skipBtn.classList.remove('selected');
}

function skipSurveyOpt(qId, btnEl) {
  delete surveySelections[qId]; // omit entirely, logged as missing, not a default
  document.querySelectorAll(`.survey-opt-btn[data-q="${qId}"]`).forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
}

async function submitSurvey() {
  const errEl = document.getElementById('surveyError');
  errEl.textContent = '';
  // Any or all questions/items may be left blank, answering is voluntary.
  try {
    const url = GOOGLE_SCRIPT_URL + '?action=submitSurvey&code=' + roomCode
              + '&player=' + encodeURIComponent(myName)
              + '&responses=' + encodeURIComponent(JSON.stringify(surveySelections))
              + '&likert=' + encodeURIComponent(JSON.stringify(postLikertSelections));
    const resp = await fetch(url, { method: 'GET' });
    const data = await resp.json();
    if (!data || data.status !== 'ok') { errEl.textContent = (data && data.message) || 'Could not submit, try again.'; return; }
    surveyFormShown = false;
    showScreen('waitScreen');
    document.getElementById('waitMessage').textContent = '✅ Submitted, thanks for playing! Check the big screen for full results.';
  } catch (e) {
    errEl.textContent = 'Could not reach the game server. Check your connection and try again.';
  }
}

// ── Chat assistant (classroom mode: on each student's own device) ──
// Same "Flood Busters AI" the host used to run alone, moved here for the
// same reason the Science Advisor moved to devices: the host-side version
// keyed off players[currentPlayerIndex], which never advances in classroom
// mode (votes arrive via remote polling, not the turn-based flow), so every
// student would have silently gotten player 1's context. Here it's built
// from myName + the latest polled room snapshot instead.
let _agentHistory = [], _agentBusy = false, _chatOpen = false;
const LLM_MODEL = 'claude-sonnet-4-6';

// Deliberately not reusing the shared body.game-active class here, on
// index.html it also adds padding-top for the host's own fixed header,
// which this page doesn't have and doesn't want.
function showChatButton() {
  const btn = document.getElementById('chatToggleBtn');
  if (btn) btn.style.display = 'flex';
}

function chatToggle() {
  _chatOpen = !_chatOpen;
  const win = document.getElementById('chatWindow');
  const btn = document.getElementById('chatToggleBtn');
  const lbl = document.getElementById('chatToggleLabel');
  if (!win || !btn) return;
  if (_chatOpen) {
    win.classList.add('visible');
    btn.classList.add('open');
    if (lbl) lbl.textContent = 'Close';
    setTimeout(() => { const inp = document.getElementById('chatInput'); if (inp) inp.focus(); }, 300);
  } else {
    win.classList.remove('visible');
    btn.classList.remove('open');
    if (lbl) lbl.textContent = 'Flood Busters AI';
  }
}

function agentGetContext() {
  const data = latestRoomData || {};
  const teamState = data.teamState || {};
  const role = (data.stakeholderRoles && data.stakeholderRoles[myName]) || null;
  const roleInfo = role ? `${role.name} (goal: ${role.goal})` : 'unknown';
  return `LIVE GAME STATE:
Round ${data.round || currentRound}/4 | Phase: ${data.phase || 'unknown'}
You are: ${myName || '?'}
Budget: $${teamState.sharedBudget != null ? teamState.sharedBudget : '?'}/${GAME_CONFIG.startingBudget} | Protection: $${teamState.adaptationValue != null ? teamState.adaptationValue : '?'}
Satisfaction: ${teamState.satisfaction != null ? teamState.satisfaction : '?'}/100
Total damage: $${teamState.totalDamage != null ? teamState.totalDamage : '?'} | Compound events: ${teamState.compoundRounds != null ? teamState.compoundRounds : '?'}
SLR: ${!!teamState.seaLevelRiseHappened} | Trees: ${teamState.treesBuilt != null ? teamState.treesBuilt : 0}x
Your role: ${roleInfo} (other players' roles are secret, never guess or reveal them)
Options: Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}/$${GAME_CONFIG.adaptations.sandbags.baseProtection}, this round only/neutral) | Trees ($${GAME_CONFIG.adaptations.trees.cost}/$${data.treeProtection || GAME_CONFIG.adaptations.trees.baseProtection}, persistent+growing/+${GAME_CONFIG.adaptations.trees.satisfactionEffect}sat) | Wall ($${GAME_CONFIG.adaptations.wall.cost}/$${GAME_CONFIG.adaptations.wall.baseProtection}, persistent, needs maintenance/${GAME_CONFIG.adaptations.wall.satisfactionEffect}sat) | No New Investment ($0/$0)
`;
}

function addChatMsg(role, text, isTyping) {
  const msgs = document.getElementById('chatMessages');
  if (!msgs) return null;
  const div = document.createElement('div');
  div.className = 'chat-msg ' + role + (isTyping ? ' typing' : '');
  if (isTyping) {
    div.innerHTML = '<div class="tdot"></div><div class="tdot"></div><div class="tdot"></div>';
  } else {
    div.innerHTML = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').split('\n').join('<br>');
  }
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
  return div;
}

async function agentSend() {
  const input = document.getElementById('chatInput');
  const q = input ? input.value.trim() : '';
  if (!q || _agentBusy) return;
  if (input) input.value = '';
  agentAsk(q);
}

function logChatTurn() {
  if (!roomCode || !myName) return;
  try {
    fetch(GOOGLE_SCRIPT_URL + '?action=logChatTurn&code=' + roomCode + '&player=' + encodeURIComponent(myName), { method: 'GET' }).catch(() => {});
  } catch (e) {}
}

async function agentAsk(question) {
  if (_agentBusy) return;
  _agentBusy = true;
  const btn = document.getElementById('chatSendBtn');
  if (btn) btn.disabled = true;
  if (!_chatOpen) chatToggle();
  const chips = document.getElementById('chatChips');
  if (chips) chips.style.display = 'none';
  addChatMsg('user', question);
  _agentHistory.push({ role: 'user', content: question });
  const typingEl = addChatMsg('bot', '', true);
  const systemPrompt = `You are Flood Busters AI, a helpful assistant in an educational coastal flood resilience game. Students ask about game rules, flood science, strategy, or real-world examples, but also general climate/coastal concepts even when not tied to a specific game mechanic, e.g. "what is resilience?", "what is vulnerability?", "what is climate adaptation?". Answer those clearly and simply in plain language, then connect it back to the game if there's a natural link. Keep answers short (2-4 sentences). Be warm and educational. If asked about rules: 4 rounds, vote on protection (Sandbags $${GAME_CONFIG.adaptations.sandbags.cost} for one round only, Trees $${GAME_CONFIG.adaptations.trees.cost} persistent and grows automatically each round it's kept, Wall $${GAME_CONFIG.adaptations.wall.cost} persistent, or No New Investment $0), roll 2 dice. Compound flooding requires the two hazards to come from DIFFERENT flood drivers (coastal: storm surge/high tide; rainfall: heavy rain/light rain/thunderstorm; river: river overflow), two hazards from the SAME driver are NOT compound, even if their names differ. Round 2: maintenance decision (only relevant if the team built a Wall, pay $${GAME_CONFIG.maintenance.cost} or lose about a third of wall protection). Rounds 2-3: sea level rise adds +$${GAME_CONFIG.seaLevelRise.coastalThreatIncrease} threat to coastal hazards specifically in every round after, it does NOT weaken protection and does NOT change rainfall/river rounds. Do NOT reveal other players' secret roles. IMPORTANT: the four options are NOT equally effective, each is matched to different flood drivers (Wall strongest vs. coastal, Trees strongest vs. rainfall, Sandbags moderate vs. all three but temporary). If asked which is "best," explain that it depends on the expected hazard, timing, existing protection, and budget, never claim one is universally better.

` + agentGetContext();
  const q_low = question.toLowerCase();
  let fallback;
  if (q_low.includes('compound')) {
    fallback = `⚡ **Compound flooding** occurs when DIFFERENT flood drivers, coastal water, rainfall, or river flow, happen together and interact, like storm surge blocking drainage while heavy rain falls. Two hazards from the SAME driver (e.g. two coastal events) are NOT compound. In this game, cross-driver events add +$10 bonus damage. Hurricane Harvey (2017) hit Houston with surge + extreme rainfall simultaneously, $125B in damage.`;
  } else if (q_low.includes('nature') || q_low.includes('nbs') || q_low.includes('green') || q_low.includes('tree') || q_low.includes('park') || q_low.includes('wetland')) {
    fallback = `🌳 **Nature-based solutions (NbS)** use natural systems for flood protection, trees, wetlands, mangroves, urban parks. They absorb stormwater and buffer storm surge. In this game each Trees & Parks investment grows automatically by $${GAME_CONFIG.adaptations.trees.growthPerLaterRound} protection every round it's kept (up to $${GAME_CONFIG.adaptations.trees.maximumProtectionPerInvestment}) and boosts satisfaction +${GAME_CONFIG.adaptations.trees.satisfactionEffect}, it's strongest against rainfall, weaker against coastal surge. Urban forests can reduce peak flood flows by 30% with extra co-benefits no wall can match.`;
  } else if (q_low.includes('sandbag')) {
    fallback = `🪣 **Sandbags** cost $${GAME_CONFIG.adaptations.sandbags.cost} and add $${GAME_CONFIG.adaptations.sandbags.baseProtection} protection, but only for the round you buy them; they don't carry over. Quick to deploy in emergencies like Houston and New Orleans. Best for an immediate, one-round response, not a lasting fix.`;
  } else if (q_low.includes('wall') || q_low.includes('levee') || q_low.includes('barrier')) {
    fallback = `🧱 **Flood Wall** costs $${GAME_CONFIG.adaptations.wall.cost}, adds $${GAME_CONFIG.adaptations.wall.baseProtection} persistent protection, and matches coastal hazards (storm surge, high tide) best, highest against those, but limited against rainfall or river flooding. Lowers satisfaction by ${Math.abs(GAME_CONFIG.adaptations.wall.satisfactionEffect)} and needs maintenance (skip it and lose about a third of its protection). Like New Orleans levees, strong, but demands upkeep.`;
  } else if (q_low.includes('storm surge') || q_low.includes('surge')) {
    fallback = `🌊 **Storm surge** is wind-driven ocean water pushed inland by hurricanes, severity 9/9. The deadliest coastal flood hazard. Katrina's surge reached 8.5m in Mississippi. Sea level rise directly adds to storm surge threat specifically (not to rainfall or river events).`;
  } else if (q_low.includes('sea level') || q_low.includes('slr')) {
    fallback = `🌊 **Sea level rise** activates between rounds 2-3: it adds +$${GAME_CONFIG.seaLevelRise.coastalThreatIncrease} threat to coastal events (storm surge, high tide) in every round after, it does NOT weaken your protection, and it doesn't change rainfall- or river-only rounds. This mirrors near-term IPCC projections for US coastal cities.`;
  } else if (q_low.includes('maintenance')) {
    fallback = `🔧 Maintenance only applies to a **Flood Wall**, Trees and Sandbags never need it. Pay $${GAME_CONFIG.maintenance.cost} to keep full wall protection, or skip and lose about ${Math.round(GAME_CONFIG.maintenance.skippedWallLossFraction*100)}% of your wall's protection. New Orleans deferred levee maintenance before Katrina, real cities face this same short-term vs long-term trade-off every budget cycle.`;
  } else if (q_low.includes('high tide') || q_low.includes('tidal')) {
    fallback = `🌑 **High tide flooding** (sunny-day flooding) happens with no storm at all. Severity 5/9. Annapolis, MD had 9.5 tidal floods in 2022, NOAA projects 300-400% increase by 2050. Sea level rise amplifies every tide.`;
  } else if (q_low.includes('heavy rain') || q_low.includes('rainfall')) {
    fallback = `🌧️ **Heavy rain** (severity 7/9) exceeds soil absorption and drainage. Houston drainage was designed for 100-year storms, Harvey dropped a 1000-year rainfall in 4 days. Climate change is making extreme rainfall more frequent.`;
  } else if (q_low.includes('rule') || (q_low.includes('how') && q_low.includes('play'))) {
    const rn = latestRoomData ? latestRoomData.round : currentRound;
    fallback = `📖 **Game rules:** 4 rounds. Each round: vote on protection (majority wins), then roll 2 dice. Two hazards from DIFFERENT flood drivers (coastal/rainfall/river) = compound flood +$10 damage, same-driver pairs don't compound. Each adaptation is more or less effective depending on which driver actually occurs. Round 2: maintenance decision (Wall only). Rounds 2-3: sea level rise (coastal threat only). Currently on round ${rn}/4.`;
  } else if (q_low.includes('role') || q_low.includes('mayor') || q_low.includes('secret') || q_low.includes('goal')) {
    fallback = `🎭 **Secret roles:** Mayor (keep budget $100+), Environmental Scientist (choose Trees 2+ times), Business Owner (satisfaction 70+), Emergency Manager (total damage below $50). Roles create tension, the best team choice might not match your personal goal!`;
  } else if (q_low.includes('damage') || q_low.includes('formula') || q_low.includes('calculate')) {
    fallback = `🧮 **Damage formula:** Each event's raw threat = severity × $3. Cross-driver-category events (e.g. coastal + rainfall) add a +$10 compound bonus. Your protection isn't one flat number, each adaptation is more or less effective per flood driver (Wall strongest vs. coastal, Trees strongest vs. rainfall, Sandbags decent vs. all three but only this round), so the SAME protection value reduces damage differently depending on which hazard actually shows up.`;
  } else if (q_low.includes('progress') || q_low.includes('doing') || q_low.includes('team')) {
    const ts = (latestRoomData && latestRoomData.teamState) || {};
    fallback = `📊 Round ${latestRoomData ? latestRoomData.round : currentRound}/4 | Budget: $${ts.sharedBudget != null ? ts.sharedBudget : 200} | Protection: $${ts.adaptationValue != null ? ts.adaptationValue : 0} | Damage so far: $${ts.totalDamage != null ? ts.totalDamage : 0}${ts.seaLevelRiseHappened ? ' | ⚠️ SLR active' : ''}`;
  } else if (q_low.includes('climate') || q_low.includes('warming') || q_low.includes('ipcc')) {
    fallback = `🌍 **Climate change** is why compound flooding is worsening. IPCC AR6 projects 0.3-1.0m sea level rise by 2100 for most US coastal cities. Warmer air holds more moisture = heavier rain. Warmer oceans = stronger hurricanes. This game models near-term projections.`;
  } else if (q_low.includes('resilien')) {
    fallback = `🛡️ **Resilience** is a community's ability to absorb a flood, recover quickly, and come back stronger so the next event hurts less, it's not just about stopping water, it's about bouncing back. In this game, resilience comes from balancing protection, budget reserves, and community satisfaction together, not maximizing just one. Real coastal cities build it through infrastructure, insurance, early warning systems, and social support.`;
  } else if (q_low.includes('vulnerab')) {
    fallback = `⚠️ **Vulnerability** describes how exposed and unprepared a place or community is to a hazard, low-lying land, aging infrastructure, and fewer resources to recover all raise it. Two cities can face the same storm surge but suffer very differently depending on vulnerability. The Emergency Manager role in this game exists to keep that damage as low as possible.`;
  } else if (q_low.includes('win') || q_low.includes('strategy') || q_low.includes('best way')) {
    fallback = `🏆 **Strategy tips:** Build protection consistently, Trees compound over time. Pay maintenance in round 2 (saves 30% protection value for $2). Watch SLR, it hits round 3 and amplifies everything. Balance budget, satisfaction, and protection across all 4 rounds.`;
  } else if (q_low.includes('katrina') || q_low.includes('harvey') || q_low.includes('sandy') || q_low.includes('hurricane')) {
    fallback = `🌀 **Real cases:** Hurricane Harvey (2017), surge + rain + river overflow in Houston ($125B). Katrina (2005), 8.5m surge overwhelmed New Orleans levees (1800 deaths, deferred maintenance was a key factor). Sandy (2012), 4.3m surge flooded NYC subway ($65B).`;
  } else if (q_low.includes('river') || q_low.includes('overflow')) {
    fallback = `🌊 **River overflow** (severity 8/9) floods when upstream rainfall saturates watersheds. The 1993 Mississippi flood covered 9 million acres. In compound events, storm surge blocks river mouths, water backs up from both directions simultaneously.`;
  } else {
    fallback = `🌊 Great question! Coastal flooding is becoming more frequent as sea levels rise and storms intensify. The key insight this game teaches is that **compound events**, different flood drivers hitting together, cause disproportionate damage, and that no single adaptation works best against every driver. Try asking about: a specific weather event, game rules, sea level rise, real hurricanes, or your team's current strategy!`;
  }
  try {
    const recentHistory = _agentHistory.slice(-8);
    const body = { model: LLM_MODEL, max_tokens: 180, system: systemPrompt, messages: recentHistory };
    const url = GOOGLE_SCRIPT_URL + '?action=llm&body=' + encodeURIComponent(JSON.stringify(body));
    const resp = await fetch(url, { method: 'GET', redirect: 'follow' });
    const data = await resp.json();
    const answer = (data.content?.[0]?.text || data.text || '').trim();
    if (typingEl) typingEl.remove();
    if (answer.length > 5) {
      addChatMsg('bot', answer);
      _agentHistory.push({ role: 'assistant', content: answer });
      logChatTurn();
    } else throw new Error('empty');
  } catch(e) {
    if (typingEl) typingEl.remove();
    addChatMsg('bot', fallback);
    _agentHistory.push({ role: 'assistant', content: fallback });
    logChatTurn();
  }
  _agentBusy = false;
  if (btn) btn.disabled = false;
}

// On load: only resume a saved identity if it's for the SAME room being
// opened right now (e.g. a page refresh mid-game). A QR code for a
// DIFFERENT room than whatever was last saved on this device must always
// go through fresh name entry, otherwise scanning a new room's code would
// silently resume an old room's identity and skip straight to voting.
//
// Consent gate: a true resume (same room, saved identity) skips consent,
// they already went through it to get that saved identity in the first
// place, and nothing new is being collected. Every other path (fresh
// visit, a different room's QR code, no saved identity) shows the consent
// screen first; nothing is joined/logged until "Agree".
(function init() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('floodBustersVoteIdentity') || 'null'); } catch (e) {}

  const codeFromUrl = new URLSearchParams(location.search).get('code');

  if (codeFromUrl && /^\d{4}$/.test(codeFromUrl)) {
    document.getElementById('roomCodeInput').value = codeFromUrl;
    if (saved && saved.roomCode === codeFromUrl && saved.myName) {
      roomCode = saved.roomCode;
      myName = saved.myName;
      showChatButton();
      startPolling();
    } else {
      try { localStorage.removeItem('floodBustersVoteIdentity'); } catch (e) {}
      pendingAutoJoinCode = codeFromUrl;
      renderConsentScreen();
    }
    return;
  }

  // No code in the URL (page opened directly, not via QR), resume the
  // last known identity on this device, if any.
  if (saved && saved.roomCode && saved.myName) {
    roomCode = saved.roomCode;
    myName = saved.myName;
    showChatButton();
    startPolling();
  } else {
    renderConsentScreen();
  }
})();
