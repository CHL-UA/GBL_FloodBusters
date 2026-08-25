    // ══════════════════════════════════════════════════════════════
    // GOOGLE SHEETS INTEGRATION
    // ══════════════════════════════════════════════════════════════
    // STEP 1: Paste your Google Apps Script Web App URL below.
    // STEP 2: Deploy the Apps Script as: Execute as Me, Anyone can access.
    const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxWdW5EyrjU41fX8y6hXApC7k8lr0XlUHuCC2oJw4dcoNoEluRkSRalzNWwCsGWffQU/exec";
    let gameSessionId = null;
	let saveInProgress = false;
	let queuedCheckpointStatus = null;
	let playerFormSubmitting = false; // guards against #playerForm's async submit handler firing twice from a double-click
	gameSessionId = createSessionId();
	
	function createSessionId() {
		return (typeof crypto !== "undefined" && crypto.randomUUID)
		? crypto.randomUUID()
		: `${Date.now()}_${Math.random().toString(16).slice(2)}`;
	}
	
	// Players and rounds rows are now written incrementally, straight from
    // Code.gs, the moment each fact exists (join, pre-survey, each vote,
    // each round's result, post-survey), see classroomJoinRoom,
    // classroomCastVote, classroomLogRoundResult, classroomSubmitSurvey in
    // Code.gs. This payload only ever finalizes the ONE sessions-level row
    // (ended_at / final n_players / slr_event_round) at game end; a session
    // that never reaches this point still has its player/round rows intact,
    // which is exactly what makes an abandoned game still analyzable.
    // Cumulative Loss Balance Index, a simple readout of which cost stream
    // dominated this session. +1 means all NF, -1 means all extreme, 0
    // means an even split. Blank (not 0) if neither stream ever fired,
    // since 0/0 isn't a meaningful ratio. Function name/backend field are
    // still "chi"/"Compound Hazard Index" for backward compatibility with
    // earlier logged rows, see buildGameResultsPayload()'s clbi field and
    // Code.gs, which write the SAME value under the correct name.
    function computeCHI() {
      if (cNF + cExtreme === 0) return '';
      return (cNF - cExtreme) / (cNF + cExtreme);
    }

    function buildGameResultsPayload() {
      return {
        sessionId: gameSessionId,
        arm: classroomArm || '',
        roomCode: classroomRoomCode || '',
        classroomId: classroomId || '',
        groupName: classroomGroupName || '',
        createdAt: gameStartTime ? gameStartTime.getTime() : Date.now(),
        endedAt: Date.now(),
        nPlayers: players.length,
        slrEventRound: seaLevelRiseHappened ? 3 : '',
        chi: computeCHI(),
        // clbi (spec §21), "Cumulative Loss Balance Index," the correct
        // name for this same measure; chi is kept only for backward
        // compatibility with earlier rows.
        clbi: computeCHI()
      };
    }

    async function submitResultsToGoogleSheet() {
      if (resultsSubmitted) return;
      resultsSubmitted = true;

      const strip = document.getElementById('sheetsStatusStrip');
      function showStrip(cls, msg) {
        if (!strip) return;
        strip.className = cls;
        strip.style.display = 'block';
        strip.textContent = msg;
      }
      showStrip('sending', '📊 Saving session data to research database…');
      const payload = buildGameResultsPayload();
      const jsonBody = JSON.stringify(payload);

      // ── Strategy 1: GET request with data as URL parameter ──────
      // Apps Script always allows GET with CORS. We encode the payload
      // as a base64 query param to avoid URL length limits for small payloads,
      // and fall back to a form-encoded POST via an iframe for larger ones.
      try {
        // Try GET first (works for payloads under ~2000 chars when encoded)
        const encoded = encodeURIComponent(jsonBody);
        const getUrl = GOOGLE_SCRIPT_URL + '?data=' + encoded;

        if (getUrl.length < 7500) {
          // Safe to use GET, Apps Script supports CORS on GET responses
          const resp = await fetch(getUrl, { method: 'GET' });
          if (resp.ok) {
            const result = await resp.json().catch(() => ({ status: 'success' }));
            if (result.status === 'success' || result.status === undefined) {
              console.log('✓ Results submitted via GET.');
              showStrip('success', '✅ Session data saved to research database.');
              setTimeout(() => { strip.style.display = 'none'; }, 4000);
              return;
            }
          }
        }
        throw new Error('GET failed or payload too large, trying POST');
      } catch (e1) {
        console.warn('GET attempt:', e1.message);
      }

      // ── Strategy 2: POST no-cors (fire-and-forget fallback) ─────
      try {
        await fetch(GOOGLE_SCRIPT_URL, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: jsonBody
        });
        // no-cors means we can't read the response, but if we got here
        // without a network error the request was sent successfully
        console.log('✓ Results submitted via POST (no-cors).');
        showStrip('success', '✅ Session data saved to research database.');
        setTimeout(() => { strip.style.display = 'none'; }, 4000);
      } catch (error) {
        console.error('✗ Both submission attempts failed:', error);
        // Last resort: save to localStorage
        try {
          localStorage.setItem('unsentGameResults_' + Date.now(), jsonBody);
        } catch(e) { /* ignore */ }
        showStrip('error', '⚠️ Could not reach database, data saved locally. Check your URL or network.');
        setTimeout(() => { strip.style.display = 'none'; }, 8000);
      }
    }

    // Note: there's deliberately no pagehide/beacon "abandoned game" handler
    // here anymore. Under the incremental-write model, a session that never
    // reaches game end simply keeps whatever players/rounds rows were
    // already written (join, pre-survey, each vote, each round result) and
    // its sessions row keeps a blank ended_at, which is itself the correct
    // signal that the session didn't finish. Per-player completed/
    // last_round_reached (also written incrementally) shows exactly how far
    // each player got, which is more precise than the old single
    // "abandoned in section X" host-side guess this replaced.
    // ══════════════════════════════════════════════════════════════
    // END GOOGLE SHEETS INTEGRATION
    // ══════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════
    // CLASSROOM MODE, students vote from their own devices.
    // Host (this page) creates a room + polls for tallies; students use
    // vote.html on their own phones. See Code.gs for the backend actions.
    // ══════════════════════════════════════════════════════════════
    let classroomMode = false;
    let classroomRoomCode = null;
    let classroomArm = null; // 'A' or 'B', assigned server-side from the room code, see Code.gs
    let classroomId = '';
    let classroomGroupName = '';
    let classroomFinalRoomSnapshot = null; // last full room read, right when the post-survey completes, used to pull surveyResponses onto the host's own on-screen debrief (Sheet rows are already written incrementally, see Code.gs)
    let classroomPollTimer = null;
    let classroomVotedSet = new Set();

    async function classroomCreateRoom() {
      try {
        // gameSessionId is the stable research identifier, pass it through
        // so the room (and every tidy-sheet row) keys on it, not on the
        // ephemeral 4-digit room code, which gets reused across sessions.
        const url = GOOGLE_SCRIPT_URL + '?action=createRoom&treeProtection=6&sessionId=' + encodeURIComponent(gameSessionId)
                  + '&gameVersion=' + encodeURIComponent(GAME_CONFIG.gameVersion) + '&balanceVersion=' + encodeURIComponent(GAME_CONFIG.balanceVersion)
                  + '&classroomId=' + encodeURIComponent(classroomId || '') + '&groupName=' + encodeURIComponent(classroomGroupName || '');
        const resp = await fetch(url, { method: 'GET' });
        const data = await resp.json();
        if (data && data.status === 'ok') {
          classroomArm = (data.room && data.room.arm) || null;
          return data.code;
        }
        return null;
      } catch (e) {
        console.warn('classroomCreateRoom failed', e);
        return null;
      }
    }

    // Single-device (pass-the-device) mode has no separate join UI, the
    // host already collected each player's name/education/role on the setup
    // form, so this just registers them into the same silently-created room
    // that classroom mode's students would otherwise join themselves. Lets
    // single-device sessions reuse the exact same vote/pre-survey/survey
    // backend actions and tidy-sheet logging as classroom mode.
    async function hostSilentJoin(name, education, role) {
      if (!classroomRoomCode) return;
      try {
        const url = GOOGLE_SCRIPT_URL + '?action=join&code=' + classroomRoomCode
                  + '&name=' + encodeURIComponent(name)
                  + '&education=' + encodeURIComponent(education || '')
                  + '&role=' + encodeURIComponent(role || '');
        await fetch(url, { method: 'GET' });
      } catch (e) {
        console.warn('hostSilentJoin failed', e);
      }
    }

    // Mirrors vote.js's submitVote(), fires the same backend action from
    // the host's own turn-based UI instead of a remote student device, so a
    // single-device game's rounds rows get written incrementally too.
    async function syncVoteToBackend(name, type) {
      if (!classroomRoomCode) return;
      try {
        const url = GOOGLE_SCRIPT_URL + '?action=vote&code=' + classroomRoomCode + '&round=' + (roundCount + 1)
                  + '&player=' + encodeURIComponent(name) + '&choice=' + type;
        await fetch(url, { method: 'GET' });
      } catch (e) {
        console.warn('syncVoteToBackend failed', e);
      }
    }

    // Reports the just-computed round outcome (damage/compound/SLR/NF/etc)
    // to the backend so it can patch it onto each player's round row,
    // that row already exists from their vote, with just the choice
    // recorded. nfIncident/nfCost/cNfRunning/cExtremeRunning/cTotalRunning
    // are the H3 nuisance-flood stream, logged separately from damage per
    // the ground rule not to collapse the two cost streams together.
    // forecastShown is the displayed forecast text for this round (see
    // showForecastAndNews), logged so forecast -> choice -> outcome is
    // analyzable; the pre-selected hazards themselves are already logged
    // as w1/w2 in teamRoundLog (rollDice now always reveals exactly them).
    // roundData (spec §24) carries the newer hazard-specific/portfolio
    // fields as one encoded JSON blob, added alongside the existing
    // individual params rather than replacing them, so this call stays
    // backward compatible; see classroomLogRoundResult in Code.gs.
    async function classroomLogRoundResult(roundNum, compoundFlag, slrActive, budgetAfter, damage, nfIncident, nfCost, cNfRunning, cExtremeRunning, cTotalRunning, forecastShown, roundData) {
      if (!classroomRoomCode) return;
      try {
        const url = GOOGLE_SCRIPT_URL + '?action=logRoundResult&code=' + classroomRoomCode + '&round=' + roundNum
                  + '&compoundFlag=' + (!!compoundFlag) + '&slrActive=' + (!!slrActive)
                  + '&maintenanceChoice=' + encodeURIComponent(maintenanceChoiceRecord ? maintenanceChoiceRecord.choice : '')
                  + '&budgetAfter=' + budgetAfter + '&damage=' + damage
                  + '&nfIncident=' + encodeURIComponent(nfIncident || '') + '&nfCost=' + nfCost
                  + '&cNfRunning=' + cNfRunning + '&cExtremeRunning=' + cExtremeRunning + '&cTotalRunning=' + cTotalRunning
                  + '&forecastShown=' + encodeURIComponent(forecastShown || '')
                  + '&roundData=' + encodeURIComponent(JSON.stringify(roundData || {}));
        await fetch(url, { method: 'GET' });
      } catch (e) {
        console.warn('classroomLogRoundResult failed', e);
      }
    }

    let classroomLobbyTimer = null;
    let classroomLobbyRoster = []; // [{name, education, role}], live from the room, until Start Game is clicked

    function isClassroomModeSelected() {
      const btn = document.getElementById('classroomModeToggleBtn');
      return !!btn && btn.getAttribute('data-active') === 'true';
    }

    function toggleClassroomMode() {
      const btn = document.getElementById('classroomModeToggleBtn');
      const on = !isClassroomModeSelected();
      btn.setAttribute('data-active', String(on));
      btn.textContent = on ? '📱 Classroom Mode: ON (tap to switch back)' : '📱 Enable Classroom Mode';
      btn.style.background = on ? 'linear-gradient(135deg,#43a047,#2e7d32)' : '#90a4ae';
      document.getElementById('classicPlayerRows').style.display = on ? 'none' : 'block';
      document.getElementById('classroomModeNote').style.display = on ? 'block' : 'none';
      document.getElementById('classroomReportingFields').style.display = on ? 'block' : 'none';
      const p1 = document.getElementById('player1'); if (p1) p1.required = !on;
      document.getElementById('playerFormSubmitBtn').textContent = on ? '📱 Create Classroom Room' : '🚀 Launch Mission!';
    }

    async function classroomStartLobby() {
      classroomRoomCode = null;
      classroomLobbyRoster = [];
      document.getElementById('classroomJoinModal').style.display = 'none';
      const code = await classroomCreateRoom();
      if (!code) {
        alert('Could not create a classroom room. Check that Code.gs (with the classroom actions) is deployed on your Apps Script project.');
        return;
      }
      classroomRoomCode = code;
      const identity = document.getElementById('classroomReportIdentity');
      if (identity) identity.textContent = '🏫 ' + classroomId + ' · 👥 ' + classroomGroupName;
      const voteUrl = location.href.replace(/index\.html.*$/, '') + 'vote.html?code=' + code;
      document.getElementById('classroomVoteUrl').textContent = voteUrl;
      document.getElementById('classroomRoomCodeDisplay').textContent = code;
      classroomRenderQr(voteUrl);
      renderClassroomLobby([]);
      document.getElementById('classroomJoinModal').style.display = 'block';
      classroomStartLobbyPolling();
    }

    function classroomStartLobbyPolling() {
      clearInterval(classroomLobbyTimer);
      classroomLobbyTimer = setInterval(classroomPollLobby, 2000);
      classroomPollLobby();
    }

    function classroomStopLobbyPolling() {
      clearInterval(classroomLobbyTimer);
      classroomLobbyTimer = null;
    }

    async function classroomPollLobby() {
      if (!classroomRoomCode) return;
      try {
        const resp = await fetch(GOOGLE_SCRIPT_URL + '?action=roomState&code=' + classroomRoomCode, { method: 'GET' });
        const data = await resp.json();
        if (!data || data.status !== 'ok') return;
        const roster = (data.players || []).map(name => ({
          name,
          education: (data.playerInfo && data.playerInfo[name] && data.playerInfo[name].education) || 'Not specified',
          role: (data.playerInfo && data.playerInfo[name] && data.playerInfo[name].role) || 'Not specified'
        }));
        classroomLobbyRoster = roster;
        renderClassroomLobby(roster);
      } catch (e) {
        console.warn('classroomPollLobby failed', e);
      }
    }

    function renderClassroomLobby(roster) {
      document.getElementById('classroomLobbyCount').textContent = roster.length;
      document.getElementById('classroomLobbyList').innerHTML = roster.length
        ? roster.map(p => `<div class="classroom-vote-row">🦸 ${p.name}</div>`).join('')
        : '<div style="color:#999;font-size:0.85em;">Waiting for students to join…</div>';
      document.getElementById('classroomStartGameBtn').disabled = roster.length < 1;
    }

    function classroomStartGameFromLobby() {
      if (!classroomLobbyRoster.length) return;
      classroomStopLobbyPolling();
      players = classroomLobbyRoster.map(p => p.name);
      playerEducation = {}; playerOccupation = {};
      classroomLobbyRoster.forEach(p => { playerEducation[p.name] = p.education; playerOccupation[p.name] = p.role; });
      gameStartTime = new Date();
      playerLog = {}; teamRoundLog = []; maintenanceChoiceRecord = null; voteTimestamps = {}; cNF=0; cExtreme=0;
      adaptationPortfolio={trees:[],walls:[],temporarySandbags:[]};
      players.forEach(p => { playerLog[p] = { votes: [], roundsAsFirst: 0 }; });
      const ct = cityTypes['coastal'];
      sharedBudget = ct.startBudget; satisfaction = 100; treesBuilt = 0; earnedBadges = []; adaptationValue = 0;
      totalHomesFlooded = 0; totalRoadsFlooded = 0; totalPeopleImpacted = 0;
      resultsSubmitted = false;
      document.getElementById('classroomVotingPanelCode').textContent = classroomRoomCode;
      document.getElementById('classroomJoinModal').style.display = 'none';
      assignRoles();
      classroomPublishRoles();
      document.getElementById('playerSetup').style.display = 'none';
      document.getElementById('playerList').style.display = 'block';
      document.getElementById('gameContainer').style.display = 'block';
      document.body.classList.add('game-active');
      renderPlayerList(); updateStatus(); updateTreesLabel();
      document.getElementById('instructionsModal').style.display = 'block';
    }

    function classroomRenderQr(url) {
      const el = document.getElementById('classroomQrCode');
      if (!el) return;
      try {
        const qr = qrcode(0, 'L');
        qr.addData(url);
        qr.make();
        el.innerHTML = qr.createSvgTag(5);
      } catch (e) {
        console.warn('classroomRenderQr failed', e);
        el.innerHTML = '';
      }
    }

    async function classroomPublishPhase(round, phase) {
      if (!classroomRoomCode) return;
      try {
        const lastRound = teamRoundLog.length ? teamRoundLog[teamRoundLog.length - 1] : null;
        const teamState = {
          sharedBudget, adaptationValue, satisfaction,
          totalDamage: teamRoundLog.reduce((s,r)=>s+r.damage,0),
          compoundRounds: teamRoundLog.filter(r=>r.isCompound).length,
          treesBuilt, seaLevelRiseHappened,
          // Lets each student's device detect "that last round was a compound/
          // SLR event" once, to fire the just-in-time microcopy + comprehension
          // check, see vote.js's queueMicrocopyIfNeeded.
          lastRoundCompound: lastRound ? !!lastRound.isCompound : false,
          lastRoundSlrActive: lastRound ? (lastRound.seaLevelEffect || 0) > 0 : false,
          // This round's displayed forecast (see showForecastAndNews), read
          // by vote.js's Science Advisor so its advice reflects the coming
          // risk, not just the player's role objective.
          forecastShown: forecastWeather || ''
        };
        const url = GOOGLE_SCRIPT_URL + '?action=setPhase&code=' + classroomRoomCode
                  + '&round=' + round + '&phase=' + phase + '&treeProtection=' + getTreesProtection()
                  + '&teamState=' + encodeURIComponent(JSON.stringify(teamState));
        await fetch(url, { method: 'GET' });
      } catch (e) {
        console.warn('classroomPublishPhase failed', e);
      }
    }

    async function classroomPublishRoles() {
      if (!classroomRoomCode) return;
      try {
        const rolesPayload = {};
        players.forEach(p => { const r = playerRoles[p]; if (r) rolesPayload[p] = { id: r.id, name: r.name, goal: r.goal, hint: r.hint, icon: r.icon }; });
        const url = GOOGLE_SCRIPT_URL + '?action=setPhase&code=' + classroomRoomCode
                  + '&roles=' + encodeURIComponent(JSON.stringify(rolesPayload));
        await fetch(url, { method: 'GET' });
      } catch (e) {
        console.warn('classroomPublishRoles failed', e);
      }
    }

    function classroomUpdateVotingUI() {
      const opts = document.getElementById('protectionOptions');
      const panel = document.getElementById('classroomVotingPanel');
      if (opts) opts.style.display = classroomMode ? 'none' : 'grid';
      if (panel) panel.style.display = classroomMode ? 'block' : 'none';
    }

    function classroomBeginVotingPhase() {
      // Backend sync: fires whenever a room exists (classroom OR single-
      // device, both silently get one now), so classroomCastVote's
      // room.phase==='voting' check passes for either mode's vote calls.
      if (classroomRoomCode) classroomPublishPhase(roundCount + 1, 'voting');
      if (!classroomMode) return;
      classroomUpdateVotingUI();
      classroomStartPolling();
    }

    function classroomStartPolling() {
      classroomVotedSet = new Set();
      renderClassroomVoteStatus();
      clearInterval(classroomPollTimer);
      classroomPollTimer = setInterval(classroomPollVotes, 2000);
      classroomPollVotes();
    }

    function classroomStopPolling() {
      clearInterval(classroomPollTimer);
      classroomPollTimer = null;
    }

    async function classroomPollVotes() {
      if (!classroomMode || !classroomRoomCode || currentPhase !== 'voting') return;
      try {
        const url = GOOGLE_SCRIPT_URL + '?action=roomState&code=' + classroomRoomCode;
        const resp = await fetch(url, { method: 'GET' });
        const data = await resp.json();
        if (!data || data.status !== 'ok') return;
        const roundVotes = (data.votes && data.votes[String(roundCount + 1)]) || {};
        Object.keys(roundVotes).forEach(playerName => {
          if (classroomVotedSet.has(playerName)) return;
          if (!players.includes(playerName)) return;
          classroomVotedSet.add(playerName);
          remoteCastVote(playerName, roundVotes[playerName]);
        });
      } catch (e) {
        console.warn('classroomPollVotes failed', e);
      }
    }

    function remoteCastVote(name, type) {
      if (currentPhase !== 'voting') return;
      if (votes.some(v => v.player === name)) return;
      votes.push({ player: name, choice: type });
      if (!playerLog[name]) playerLog[name] = { votes: [], isFirstVoter: false, roundsAsFirst: 0 };
      const timeSpent = 180 - timeLeft, isFirst = votes.length === 1;
      playerLog[name].votes.push({ round: roundCount + 1, choice: type, choiceName: protectionTypes[type].name, cost: protectionTypes[type].cost, protection: protectionTypes[type].protection, timeSpent, wasFirst: isFirst, budgetAtVote: sharedBudget, votedAt: Date.now(), voteSource: 'player' });
      if (isFirst) playerLog[name].roundsAsFirst = (playerLog[name].roundsAsFirst || 0) + 1;
      voteTimestamps[name] = voteTimestamps[name] || [];
      voteTimestamps[name].push(timeSpent);
      renderClassroomVoteStatus();
      if (votes.length === players.length) {
        classroomStopPolling();
        document.getElementById('classroomJoinModal').style.display = 'none';
        finishVoting();
        clearInterval(timer);
        document.getElementById('roleBadge').style.display = 'none';
      }
    }

    function renderClassroomVoteStatus() {
      const el = document.getElementById('classroomVoteStatusList');
      if (!el) return;
      el.innerHTML = players.map(p => {
        const voted = votes.some(v => v.player === p);
        return `<div class="classroom-vote-row">${voted ? '✅' : '⏳'} ${p}</div>`;
      }).join('');
    }

    // Backend record of a single player's non-response (spec §22), mirrors
    // classroomLogAdvisorCall/classroomLogChatTurn's fire-and-forget pattern.
    // Reuses the same silently-created room single-device mode already has,
    // so this fires in both modes without a classroomMode check.
    function logTimeoutToBackend(playerName) {
      if (!classroomRoomCode) return;
      try {
        fetch(GOOGLE_SCRIPT_URL + '?action=logTimeout&code=' + classroomRoomCode + '&round=' + (roundCount + 1) + '&player=' + encodeURIComponent(playerName), { method: 'GET' }).catch(() => {});
      } catch (e) {}
    }

    // A student device that never submits a vote before the timer runs out
    // contributes NO choice, never a randomly generated one, since a
    // system-generated pick can't be analyzed as that student's decision
    // (spec §22). Non-responders are logged with vote_source:
    // 'timeout_no_response' and an empty choice, and stay out of `votes`
    // entirely, so finishVoting()'s tally only ever counts real submissions.
    function classroomForceFinish() {
      players.forEach(p => {
        if (votes.some(v => v.player === p)) return;
        if (!playerLog[p]) playerLog[p] = { votes: [], isFirstVoter: false, roundsAsFirst: 0 };
        playerLog[p].votes.push({ round: roundCount + 1, choice: '', choiceName: '', cost: 0, protection: 0, timeSpent: 180 - timeLeft, wasFirst: false, budgetAtVote: sharedBudget, votedAt: Date.now(), voteSource: 'timeout_no_response' });
        logTimeoutToBackend(p);
      });
      classroomStopPolling();
      document.getElementById('classroomJoinModal').style.display = 'none';
      finishVoting();
      clearInterval(timer);
      document.getElementById('roleBadge').style.display = 'none';
    }

    // ── Core game state ──────────────────────────────────────────
    let players = [], currentPlayerIndex = 0;
	let playerEducation = {};
    let playerOccupation = {};
    let sharedBudget = 200, adaptationValue = 0;
    let votes = [], compoundShown = false;
    const shownWeathers = new Set();
    let timer;
    let timeLeft = 180;
    let discussionTimer;
    let discussionTimeLeft = 90;
    let roundCount = 0;
    let currentAdaptation = "None";
    let currentPhase = "voting";
    let seaLevelRiseHappened = false;

    // Per-player tracking
    let playerLog = {};
    let gameStartTime = null;
    let teamRoundLog = [];
    let pendingRoundData = {};
    let maintenanceChoiceRecord = null;
    let voteTimestamps = {};

    // Fixed coastal city
    let selectedCityType = 'coastal';
    const cityTypes = {
      coastal: { name:'Coastal City', icon:'🌊', startBudget:200,
                 modifiers:{}, bonus:null, treeBoost:1.0,
                 desc:'A coastal city facing rising seas and compound flood risk.' },
    };
    function selectCity(type) {}

    // Satisfaction
    let satisfaction = 100;
    const MAX_SATISFACTION = 100;
    const satisfactionEffects = { sandbags:0, trees:10, wall:-5 };

    function updateSatisfaction(delta) {
      satisfaction = Math.max(0, Math.min(MAX_SATISFACTION, satisfaction + delta));
      document.getElementById('satisfactionDisplay').textContent = satisfaction;
      const pct = satisfaction / MAX_SATISFACTION * 100;
      const fill = document.getElementById('satisfactionBarFill');
      fill.style.width = pct + '%';
      fill.style.background = 'var(--teal-bar-grad)';
      document.getElementById('satisfactionBarLabel').textContent =
        `😊 Community Satisfaction: ${satisfaction}/100`;
    }

    // Trees growth
    let treesBuilt = 0;
    // Returns the STARTING protection a NEW tree investment would provide
    // if bought right now, used only for card/advisor display text. Each
    // investment then matures independently once purchased (spec §8); see
    // getTreeProtection(asset, currentRound) in js/game-engine.js for the
    // per-asset math actually used in scoring. This is no longer a shared
    // value that grows with every prior tree purchase.
    function getTreesProtection() {
      return GAME_CONFIG.adaptations.trees.baseProtection;
    }
    function updateTreesLabel() {
      const el = document.getElementById('trProtLabel');
      if (el) el.textContent = '$' + getTreesProtection();
    }

    // Secret roles
    const allRoles = [
      // hint    = second person, read by the player themselves (single-device
      //           pass-the-device mode).
      // hintHost = same meaning in the third person, for the classroom-mode
      //           main screen, which the facilitator reads about the students
      //           rather than a player reading about themselves.
      { id:'mayor', icon:'🏛️', name:'Mayor', goal:'Keep budget above $100 at the end.', color:'#ffd740', hint:'Budget matters most to you.', hintHost:'Budget matters most to this player.', satisfies:(budget,sat,damage,treesCount)=>budget>=100 },
      { id:'scientist', icon:'🔬', name:'Environmental Scientist', goal:'Choose Trees & Parks at least 2 times.', color:'#66bb6a', hint:'You believe in nature-based solutions.', hintHost:'This player believes in nature-based solutions.', satisfies:(budget,sat,damage,treesCount)=>treesCount>=2 },
      { id:'business', icon:'💼', name:'Business Owner', goal:'Keep community satisfaction above 70.', color:'#ffa726', hint:'Happy residents = thriving commerce.', hintHost:'For this player, happy residents mean thriving commerce.', satisfies:(budget,sat,damage,treesCount)=>sat>=70 },
      { id:'emergency', icon:'🚨', name:'Emergency Manager', goal:'Total flood damage below $50.', color:'#ef9a9a', hint:'Your job is to minimize disaster impact.', hintHost:"This player's job is to minimize disaster impact.", satisfies:(budget,sat,damage,treesCount)=>damage<50 },
    ];
    let playerRoles = {};
    function assignRoles() {
      playerRoles = {};
      const shuffled = [...allRoles].sort(()=>Math.random()-0.5);
      players.forEach((p,i)=>{ playerRoles[p]=shuffled[i%shuffled.length]; });
    }
    function closeRolesModal() {
      document.getElementById('rolesModal').style.display='none';
      updateTeacherPrompt();
      openPreVoteDiscussion();
    }
    function showRolesModal() {
      const rc = document.getElementById('rolesContent');
      rc.innerHTML = players.map(p => {
        const r = playerRoles[p];
        return `<div class="role-card ${r.id}">
          <div class="role-icon">${r.icon}</div>
          <div>
            <div class="role-name">${r.name}</div>
            <div class="role-goal">🎯 Goal: ${r.goal}</div>
            <div class="role-goal">💡 Hint: ${r.hint}</div>
            <div class="role-player">👤 Assigned to: ${p}</div>
          </div>
        </div>`;
      }).join('');
      document.getElementById('rolesModal').style.display = 'block';
    }

    // News events
    const newsEvents = [
      { text:'🏛️ Federal Grant received! City gets +$15 bonus.', effect:()=>{sharedBudget+=15;updateStatus();}, label:'Federal Grant' },
      { text:'🌿 Wetland Restoration Program active! Trees provide +2 protection this round.', effect:()=>{newsTreeBonus=2;}, label:'Wetland Bonus' },
      { text:'📈 Inflation! All adaptations cost +$1 this round.', effect:()=>{newsInflation=true;}, label:'Inflation' },
      { text:'🌀 Hurricane Season Warning! Storm surge damage increased 50% this round.', effect:()=>{newsStormBonus=true;}, label:'Hurricane Warning' },
      { text:'🌱 Community Garden Initiative! +5 satisfaction!', effect:()=>{updateSatisfaction(5);}, label:'Garden Initiative' },
      { text:'💸 Emergency Flood Relief Fund! +$10 to budget.', effect:()=>{sharedBudget+=10;updateStatus();}, label:'Relief Fund' },
    ];
    let currentNews=null, newsTreeBonus=0, newsInflation=false, newsStormBonus=false;

    const weatherList=Object.keys(GAME_CONFIG.hazards); // single source of truth (spec §4), was a separately hardcoded duplicate list
    // forecastWeather now holds the DISPLAYED forecast line (post-noise,
    // see below), not a ground-truth draw, kept for round-result logging
    // and for feeding the Science Advisor's context, so its advice reflects
    // the same imperfect hint the player saw.
    let forecastWeather=null;
    // Just the hazard name behind forecastWeather (no "% chance of" text),
    // kept separately so the pre-vote discussion question (updateTeacherPrompt,
    // further down) can reference the same forecast the player just saw.
    let forecastHazardName='';
    // This round's two actual hazards, chosen ONCE here at round start.
    // rollDice() below must consume these same two values, never draw new
    // ones, so the forecast and the eventual dice reveal are never
    // statistically independent (the bug this fixes).
    let preselectedHazards=[];

    function showForecastAndNews() {
      newsTreeBonus=0; newsInflation=false; newsStormBonus=false;
      const newsBanner=document.getElementById('newsBanner');
      if(Math.random()<0.5){
        currentNews=newsEvents[Math.floor(Math.random()*newsEvents.length)];
        currentNews.effect();
        const nt=document.getElementById('newsText'); if(nt) nt.textContent=currentNews.text;
        if(newsBanner) newsBanner.style.display='block';
      } else { currentNews=null; if(newsBanner) newsBanner.style.display='none'; }
      preselectedHazards=[weatherList[Math.floor(Math.random()*weatherList.length)],weatherList[Math.floor(Math.random()*weatherList.length)]];
      const accurate=Math.random()<0.7;
      const forecastEl=document.getElementById('forecastBanner');
      const forecastTextEl=document.getElementById('forecastText');
      // Forecast headlines whichever pre-selected hazard is more severe, a
      // probabilistic, imperfect hint (not a reveal): 70% of the time it
      // names the true headline hazard, 30% of the time a random decoy.
      const actual=(weatherSeverity[preselectedHazards[0]]||0)>=(weatherSeverity[preselectedHazards[1]]||0)?preselectedHazards[0]:preselectedHazards[1];
      const displayed=accurate?actual:weatherList[Math.floor(Math.random()*weatherList.length)];
      const chances={'River Overflow 🌊':80,'High Tide 🌓':60,'Thunderstorm ⛈️':65,'Light Rain 🌦️':40,'Heavy Rain 🌧️':70,'Storm Surge 🌊':75};
      const pct=chances[displayed]||60;
      forecastHazardName=displayed.replace(/[\u{1F000}-\u{1FFFF}]/gu,'').trim();
      forecastWeather=`${pct}% chance of ${forecastHazardName}`;
      forecastTextEl.textContent=forecastWeather;
      forecastEl.style.display='block';
      updateRoleBadge();
    }
    function updateRoleBadge() {
      const rb=document.getElementById('roleBadge');
      const rbt=document.getElementById('roleBadgeText');
      // Classroom mode: this screen belongs to the facilitator, not to any one
      // player, and currentPlayerIndex never advances there (everyone votes in
      // parallel from their own phone), so the single-player "you" badge would
      // be both wrongly addressed and permanently stuck on player 1. Show every
      // player's role instead, worded in the third person (hintHost).
      // Names are student-entered, so these are built as text nodes rather
      // than innerHTML.
      if(classroomMode){
        if(currentPhase!=='voting'||!players.length){ rb.style.display='none'; return; }
        const rows=players.map(p=>{
          const r=playerRoles[p];
          if(!r) return null;
          const d=document.createElement('div');
          d.textContent=`${r.icon} ${p}: ${r.name}, ${r.hintHost||r.hint}`;
          return d;
        }).filter(Boolean);
        if(!rows.length){ rb.style.display='none'; return; }
        rbt.replaceChildren(...rows);
        rb.style.display='block';
        return;
      }
      const player=players[currentPlayerIndex];
      const role=playerRoles[player];
      if(role&&currentPhase==='voting'){ rbt.textContent=`${role.icon} ${player}: ${role.name}, ${role.hint}`; rb.style.display='block'; }
      else { rb.style.display='none'; }
    }

    // Impact tracking
    let totalHomesFlooded=0, totalRoadsFlooded=0, totalPeopleImpacted=0;
    function damageToImpact(damage){ return { homes:Math.round(damage*1.8), roads:Math.round(damage*0.4), people:Math.round(damage*7.5) }; }
    function showImpactBanner(damage){
      const imp=document.getElementById('impactDisplay');
      if(damage===0){imp.style.display='none';return;}
      const{homes,roads,people}=damageToImpact(damage);
      totalHomesFlooded+=homes; totalRoadsFlooded+=roads; totalPeopleImpacted+=people;
      document.getElementById('impactText').innerHTML=`🏠 <strong>${homes}</strong> homes flooded &nbsp;|&nbsp; 🚧 <strong>${roads}</strong> road closures &nbsp;|&nbsp; 👥 <strong>${people}</strong> people impacted`;
      imp.style.display='block';
    }

    // Badges
    // Thresholds are set to require at least a B-grade outcome on the
    // matching report-card dimension (see gradeScore()'s cutoffs in
    // showGameOverScreen/buildSurveyResultsScreen), and checkBadges()
    // recomputes the whole list fresh from current state on every call
    // instead of accumulating, so a badge earned from a momentary good
    // stretch (e.g. a healthy budget in round 1) can't keep showing after
    // later rounds drop that same stat into D/F territory. Only the last
    // call, at game end, is ever actually displayed.
    let earnedBadges=[];
    const badgeDefs=[
      {id:'nature_hero',icon:'🌳',label:'Nature Hero',check:()=>treesBuilt>=3},
      {id:'budget_master',icon:'💰',label:'Budget Master',check:()=>sharedBudget>=100}, // budgetPct 50 → grade B (cutoff 45)
      {id:'resilient',icon:'🛡️',label:'Resilience Champion',check:()=>{ const totalDamage=teamRoundLog.reduce((s,r)=>s+r.damage,0); const damageScore=100-Math.min(100,totalDamage*1.2); return damageScore>=55; }}, // same formula as the damage grade, grade B (cutoff 55)
      {id:'compound_exp',icon:'⚡',label:'Compound Expert',check:()=>teamRoundLog.filter(r=>r.isCompound).length>=3},
      {id:'happy_city',icon:'😊',label:'Happy City',check:()=>satisfaction>=80}, // grade A (cutoff 80)
      {id:'zero_damage',icon:'🏆',label:'Zero Damage Round',check:()=>teamRoundLog.some(r=>r.damage===0)},
      {id:'climate_ready',icon:'🌍',label:'Climate Ready',check:()=>seaLevelRiseHappened&&sharedBudget>=60}, // implies climateScore 80 → grade A
    ];
    function checkBadges(){ earnedBadges=badgeDefs.filter(b=>b.check()); }

    function getRoleResults(){
      const totalDamage=teamRoundLog.reduce((s,r)=>s+r.damage,0);
      return players.map(p=>{
        const role=playerRoles[p];
        if(!role) return null;
        return {player:p,role,achieved:role.satisfies(sharedBudget,satisfaction,totalDamage,treesBuilt)};
      }).filter(Boolean);
    }

    // Protection types, a thin compatibility VIEW over GAME_CONFIG.adaptations
    // (js/game-config.js), kept in this {name,cost,protection} shape because
    // dozens of existing call sites (renderVotes, castVote, playerLog, the
    // report builder, etc.) already read protectionTypes[type].name/.cost/
    // .protection for DISPLAY purposes. The actual scoring math no longer
    // uses .protection from here at all, see adaptationPortfolio and
    // calculateRoundOutcome() (js/game-engine.js) below.
    // 'hold' (not 'none') so this never collides with the existing
    // currentAdaptation="None" string used for the 2-player tie/no-
    // agreement case in finishVoting(). Always $0/$0, never bumped by
    // Inflation, see the cost calc in finishVoting().
    const protectionTypes={};
    Object.keys(GAME_CONFIG.adaptations).forEach(key=>{
      const a=GAME_CONFIG.adaptations[key];
      protectionTypes[key]={name:key==='hold'?STRINGS.hold.cardTitle:a.name,cost:a.cost,protection:a.baseProtection};
    });

    // ── Adaptation portfolio (spec §6), the actual source of truth for
    // protection. trees/walls are persistent assets (one entry per
    // investment, each maturing/degrading independently); temporarySandbags
    // exist only for the round they were bought in, cleared right after
    // that round's outcome is calculated (see showResults()).
    // adaptationValue below is a DERIVED display value recomputed from this
    // portfolio via syncAdaptationValueFromPortfolio(), never mutated
    // directly (existing code, e.g. the report/badges/grades, still reads
    // adaptationValue as a plain number, so it's kept in sync rather than
    // replaced everywhere with a function call).
    let adaptationPortfolio={trees:[],walls:[],temporarySandbags:[]};
    function syncAdaptationValueFromPortfolio(){
      adaptationValue=getPortfolioSummary(adaptationPortfolio,roundCount+1).totalProtection;
    }

    // ── Nuisance-flood (NF) cost stream, separate from extreme-flood
    // damage, the H3/CHI manipulation. Drawn once per round, independent
    // of the hazard dice; always costs money and is NOT reduced by
    // protection, that's the point (chronic, small, unstoppable), unlike
    // extreme damage which protection directly offsets. See showResults()
    // for where it's drawn/applied, and armBCumulativeCostFraming's
    // replacement (nfResultsFraming) for the A/B display split.
    const NF_INCIDENTS=[
      {label:"Road closure",cost:2},
      {label:"Delayed business activity",cost:1},
      {label:"Sewer backup cleanup",cost:3},
      {label:"School / public-service interruption",cost:2},
      {label:"Minor public-health response",cost:1}
    ];
    let cNF=0, cExtreme=0; // running totals for the whole session, reset alongside teamRoundLog

    const weatherInfoData={
      "River Overflow 🌊":{explain:"Rivers overflow when prolonged rainfall saturates the watershed upstream. Unlike storm surge, this flooding can last days to weeks.",realworld:"🌎 A major river flood in the 1990s covered millions of acres across several states. River overflow is a leading cause of flood losses worldwide.",discuss:"💬 Why might communities built on floodplains historically have accepted this risk? What trade-offs led them to build there?"},
      "High Tide 🌓":{explain:"Also called sunny-day flooding - tidal floods happen when high tides push water into low-lying streets with no storm at all.",realworld:"🌎 Some coastal towns now see 10+ tidal floods a year, a record high. Scientists project a 300-400% increase in such events by 2050.",discuss:"💬 If this happens without any storm, what does it tell us about how much sea level has already risen?"},
      "Thunderstorm ⛈️":{explain:"Intense, localized rainfall overwhelms urban drainage in minutes - especially in areas covered by roads and parking lots.",realworld:"🌎 A sudden thunderstorm in a major city once killed over a dozen people in basement apartments within hours. Flash floods are among the deadliest weather hazards.",discuss:"💬 Why does urban flash flooding often hit low-income neighborhoods hardest? What infrastructure would help?"},
      "Light Rain 🌦️":{explain:"Light rain alone is low risk, but it saturates soils and fills drainage - making any storm that follows far more dangerous.",realworld:"🌎 Hydrologists study antecedent moisture as a key driver of flood size. Saturated soils can triple peak river discharge.",discuss:"💬 A storm after weeks of rain can be far worse than the same storm in a dry season. How should cities plan for this?"},
      "Heavy Rain 🌧️":{explain:"Sustained heavy rainfall exceeds both soil absorption and drainage system design limits, causing widespread flooding.",realworld:"🌎 A major city's drainage was designed for a 100-year storm. One storm dropped a 1000-year rainfall in 4 days, overwhelming everything.",discuss:"💬 Most infrastructure was designed using old rainfall data. If climate change is shifting rain patterns, what does that mean for those designs?"},
      "Storm Surge 🌊":{explain:"Storm surge is wind-driven ocean water pushed inland by hurricanes - sometimes rising 5-6 meters above normal sea level. It is the deadliest coastal flood hazard.",realworld:"🌎 One major hurricane's surge reached over 8 meters in low-lying areas. Another storm's surge flooded a major city's subway system and caused tens of billions in damage.",discuss:"💬 Sea level rise directly adds to every storm surge height. What areas that are safe today might be newly vulnerable in 30 years?"},
    };
    // Derived from GAME_CONFIG.hazards (js/game-config.js) rather than
    // duplicated here, single source of truth for hazard icon/severity/
    // category (spec §4).
    const weatherIcons={}, weatherSeverity={};
    Object.keys(GAME_CONFIG.hazards).forEach(name=>{
      weatherIcons[name]=GAME_CONFIG.hazards[name].icon;
      weatherSeverity[name]=GAME_CONFIG.hazards[name].severity;
    });

    function renderVotes(){
      const dv=document.getElementById('votingStatus');
      dv.innerHTML=votes.map(v=>`<strong>${v.player}</strong> voted: ${protectionTypes[v.choice].name}`).join('<br>');
      dv.style.display='block';
    }
    function formatTime(seconds){ const m=Math.floor(seconds/60),s=seconds%60; return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`; }
    // ── Classroom mode: hold the voting clock until the phones are ready ──
    // When a round follows a compound or sea-level-rise event, each student
    // first gets a just-in-time concept card + comprehension check on their
    // own phone (see queueMicrocopyIfNeeded/showNextMicrocopy in js/vote.js).
    // Starting the 3-minute voting clock at the same moment would spend that
    // time on reading rather than deciding, so the clock waits until every
    // student has cleared this round's checks. Each completion is already
    // recorded server-side in room.microcopyFired (classroomLogLearningEvent
    // in Code.gs) and returned by roomState, so no new endpoint is needed.
    // Single-device mode is unaffected: there are no phones to wait for.
    let classroomReadyGateTimer=null;
    const CLASSROOM_READY_MAX_WAIT_MS=60000; // safety cap, see below

    // Which concept checks this round's phones will show, derived from the
    // same lastRound flags classroomPublishPhase sends to the devices.
    function classroomDueMicrocopyIds(){
      const lastRound=teamRoundLog.length?teamRoundLog[teamRoundLog.length-1]:null;
      if(!lastRound) return [];
      const due=[];
      if(lastRound.isCompound) due.push('compound');
      if((lastRound.seaLevelEffect||0)>0) due.push('slr');
      return due;
    }

    function setTimerGateWaiting(on){
      const label=document.querySelector('#roundTimerRow .rt-label');
      const t=document.getElementById('timer');
      if(label) label.textContent=on?'⏳ Concept check on phones':'⏱ Time left';
      if(t&&on) t.textContent='--:--';
    }

    function classroomStopReadyGate(){
      clearInterval(classroomReadyGateTimer);
      classroomReadyGateTimer=null;
      setTimerGateWaiting(false);
    }

    function classroomStartTimerWhenReady(){
      classroomStopReadyGate();
      const due=classroomDueMicrocopyIds();
      if(!due.length){ startTimer(); return; } // no check this round, start immediately
      // Nothing should be counting down while we hold: stop any clock still
      // running from the previous phase so the held display can't tick.
      clearInterval(timer);
      setTimerGateWaiting(true);
      const deadline=Date.now()+CLASSROOM_READY_MAX_WAIT_MS;
      const open=()=>{ classroomStopReadyGate(); startTimer(); };
      const check=async()=>{
        // The round moved on (or mode changed) while waiting, drop the gate
        // without starting a clock for a phase that is no longer running.
        if(!classroomMode||currentPhase!=='voting'){ classroomStopReadyGate(); return; }
        let ready=false;
        try{
          const resp=await fetch(GOOGLE_SCRIPT_URL+'?action=roomState&code='+classroomRoomCode,{method:'GET'});
          const data=await resp.json();
          if(data&&data.status==='ok'){
            const fired=data.microcopyFired||{};
            ready=players.every(p=>{
              const done=fired[p]||[];
              return due.every(id=>done.indexOf(id)!==-1);
            });
          }
        }catch(e){ /* transient network error, try again on the next tick */ }
        // The cap keeps one student who never answers (phone closed, dropped
        // connection) from stalling the whole class indefinitely.
        if(ready||Date.now()>deadline) open();
      };
      classroomReadyGateTimer=setInterval(check,2000);
      check();
    }

    // Mirrors the student-device timer's low-time cue (see js/vote.js) now
    // that the countdown sits under the Round x/4 indicator on the board.
    function paintTimerLowState(){
      const row=document.getElementById('roundTimerRow');
      if(row) row.classList.toggle('is-low', currentPhase==='voting' && timeLeft<=30);
    }
    function startTimer(){
      clearInterval(timer); timeLeft=180;
      document.getElementById('timer').textContent=formatTime(timeLeft);
      paintTimerLowState();
      timer=setInterval(()=>{
        timeLeft--;
        document.getElementById('timer').textContent=formatTime(timeLeft);
        paintTimerLowState();
        if(timeLeft<=0){ clearInterval(timer); if(currentPhase==="voting"&&votes.length<players.length){
              if(classroomMode){ classroomForceFinish(); }
              else { forceFinishVotingOnTimeout(); }
            } }
      },1000);
    }

    // A player who hasn't voted when the timer hits 0 contributes NO
    // choice, never a randomly generated one, since a system-generated
    // pick can't be analyzed as that player's own decision (spec §22).
    // Non-responders are logged with vote_source:'timeout_no_response' and
    // an empty choice, and are never pushed into `votes`, so finishVoting's
    // tally only ever counts real submissions.
    function forceFinishVotingOnTimeout(){
      players.forEach(name=>{
        if(votes.some(v=>v.player===name)) return;
        if(!playerLog[name]) playerLog[name]={votes:[],isFirstVoter:false,roundsAsFirst:0};
        playerLog[name].votes.push({round:roundCount+1,choice:'',choiceName:'',cost:0,protection:0,timeSpent:180-timeLeft,wasFirst:false,budgetAtVote:sharedBudget,votedAt:Date.now(),voteSource:'timeout_no_response'});
        logTimeoutToBackend(name);
      });
      finishVoting();
      document.getElementById('roleBadge').style.display='none';
    }

    // ── Research consent (single-device mode only, shown AFTER "Launch
    // Mission!" is clicked, see the playerForm submit handler below) ──
    // Nothing is collected before "Agree", no room creation, no join, no
    // logging. See STRINGS.consent in js/strings.js for the (placeholder,
    // not-yet-IRB-approved) copy, same source vote.html's consent screen
    // uses, so both forms stay in sync automatically. Classroom mode never
    // reaches this screen: each student consents individually on their own
    // device via vote.html's own consent gate instead.
    let consentLoggedForRoom = null; // guards against double-logging on a retry

    // Same reasoning as vote.js's getConsentMode(): the K-12/adult
    // demographics toggle lives on the (now consent-gated) playerSetup
    // form, so which mode this session will use isn't knowable yet at
    // consent time. Always resolves to 'adult' for now, see
    // STRINGS.consent.k12Stub, do not invent youth-assent wording.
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
      document.getElementById('consentDeclinedScreen').style.display = 'none';
      document.getElementById('consentScreen').style.display = 'block';
    }

    function consentAgree() {
      document.getElementById('consentScreen').style.display = 'none';
      startSingleDeviceGameAfterConsent();
    }

    function consentDecline() {
      document.getElementById('consentScreen').style.display = 'none';
      document.getElementById('consentDeclinedScreen').style.display = 'block';
    }

    function logConsentIfNeeded(code) {
      if (consentLoggedForRoom === code) return;
      consentLoggedForRoom = code;
      try {
        fetch(GOOGLE_SCRIPT_URL + '?action=logConsent&code=' + code + '&consentVersion=' + encodeURIComponent(STRINGS.consent.version), { method: 'GET' }).catch(() => {});
      } catch (e) {}
    }

    // Picks up right where the playerForm submit handler leaves off once
    // "Agree" is clicked, roster/roles are already collected at this point
    // (see the submit handler below), so this just creates the room and
    // starts the game, same as the old inline logic did before consent
    // moved to after "Launch Mission!".
    async function startSingleDeviceGameAfterConsent() {
      gameStartTime=new Date();
      playerLog={}; teamRoundLog=[]; maintenanceChoiceRecord=null; voteTimestamps={}; cNF=0; cExtreme=0;
      adaptationPortfolio={trees:[],walls:[],temporarySandbags:[]};
      players.forEach(p=>{playerLog[p]={votes:[],roundsAsFirst:0};});
      const ct=cityTypes['coastal'];
      sharedBudget=ct.startBudget; satisfaction=100; treesBuilt=0; earnedBadges=[]; adaptationValue=0;
      totalHomesFlooded=0; totalRoadsFlooded=0; totalPeopleImpacted=0;
      resultsSubmitted=false;  // reset for new game
      classroomRoomCode=null; classroomArm=null;
      assignRoles();

      // Silently create the same kind of research "room" classroom mode
      // uses, no QR code or lobby UI is ever shown, but it reuses the
      // exact same backend actions (join/vote/submitPreSurvey/
      // logRoundResult/submitSurvey) so arm assignment and tidy incremental
      // Sheet logging work the same way in single-device mode. If the
      // backend is unreachable, classroomRoomCode stays null and every
      // sync call below becomes a no-op, the game still plays normally,
      // just without arm/tidy-logging, same as it already did before.
      // Fire-and-forget, NOT awaited: classroomCreateRoom() is a single
      // Apps Script round-trip that can easily take several seconds
      // (worse on a cold start), and nothing the player sees next (the
      // pre-survey) actually needs classroomRoomCode yet, every backend
      // sync call downstream already no-ops safely if it's still null. By
      // the time the player finishes clicking through the pre-survey
      // questions, this has almost always resolved in the background.
      (async()=>{
        const code=await classroomCreateRoom();
        if(code){
          classroomRoomCode=code;
          logConsentIfNeeded(code); // only reachable via consentAgree(), see the consent gate above
          // Parallel, not sequential, each join is an independent network
          // round-trip and the backend (classroomJoinRoom in Code.gs) already
          // serializes writes itself via LockService, so running them
          // concurrently here just cuts wall-clock wait time, with no
          // change in server-side behavior.
          await Promise.all(players.map(p => hostSilentJoin(p, playerEducation[p], playerOccupation[p])));
          classroomPublishRoles();
        }
      })();

      document.getElementById('playerList').style.display='block';
      document.getElementById('gameContainer').style.display='block';
      document.body.classList.add('game-active');
      renderPlayerList(); updateStatus(); updateTreesLabel();
      startPreSurvey();
    }

    document.getElementById('playerForm').addEventListener('submit',async e=>{
      e.preventDefault();
      // Guard against a double-click firing this async handler twice,
      // classroomCreateRoom()/hostSilentJoin() below are sequential awaited
      // network calls that can take a couple of seconds with no visual
      // feedback, and a second concurrent run would reset players/roles and
      // re-run startPreSurvey() mid-flow, corrupting the pre-survey queue
      // for whichever player is mid-turn.
      if (playerFormSubmitting) return;
      playerFormSubmitting = true;
      const submitBtn = document.getElementById('playerFormSubmitBtn');
      if (submitBtn) submitBtn.disabled = true;
      try {
        classroomMode=isClassroomModeSelected();
        updateChatVisibilityForMode();

        if(classroomMode){
          classroomId=(document.getElementById('classroomIdInput').value||'').trim();
          classroomGroupName=(document.getElementById('classroomGroupInput').value||'').trim();
          if(!classroomId) return alert('Please enter a classroom ID or name so this group can be included in the classroom report.');
          if(!classroomGroupName) return alert('Please enter a group name or number.');
          await classroomStartLobby();
          return;
        }

        players=[]; playerEducation={}; playerOccupation={};
        for(let i=1;i<=4;i++){
          const nm=document.getElementById(`player${i}`).value.trim();
          if(!nm) continue;
          let role=document.getElementById(`role${i}`).value;
          if(!role) return alert(`Please choose ${nm}'s student level.`);
          players.push(nm);
          playerEducation[nm]='';
          playerOccupation[nm]=role;
        }
        if(!players.length) return alert('Enter at least one player name.');

        // Single-device (pass-the-device) mode: gate on research consent
        // now that the roster is collected, rather than before, see
        // consentAgree()/startSingleDeviceGameAfterConsent() above, which
        // pick up right where this leaves off. Nothing is created or
        // logged until "Agree".
        document.getElementById('playerSetup').style.display='none';
        renderConsentScreen();
      } finally {
        playerFormSubmitting = false;
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    function closeInstructionsModal(){
      document.getElementById('instructionsModal').style.display='none';
      showRolesModal();
    }

    function renderPlayerList(){
      const ul=document.getElementById('playerList');
      let inner=ul.querySelector('.player-list-inner');
      if(!inner){ inner=document.createElement('div'); inner.className='player-list-inner'; ul.appendChild(inner); }
      inner.innerHTML='';
      for(let i=0;i<4;i++){
        const d=document.createElement('div');
        if(i<players.length){
          const voted=votes.some(v=>v.player===players[i]);
          d.className='player-item'+(i===currentPlayerIndex&&!voted&&currentPhase==='voting'?' active':'')+(voted?' done':'');
          d.textContent=(i===currentPlayerIndex&&currentPhase==='voting'&&!voted?'👉 ':'')+players[i];
        } else { d.className='player-item'; d.style.opacity='0.25'; d.textContent='- empty -'; }
        inner.appendChild(d);
      }
    }

    function updateStatus(){
		document.getElementById('sharedBudget').textContent = sharedBudget;
		document.getElementById('adaptationValue').textContent = adaptationValue;

	const roundCounter = document.getElementById('roundCounter');
	if (roundCounter) {
		roundCounter.textContent = roundCount + 1;
	}

	renderPlayerList();
    }

    function castVote(type){
      if(currentPhase!=="voting") return;
      const name=players[currentPlayerIndex];
      if(votes.some(v=>v.player===name)) return alert('You already voted.');
      votes.push({player:name,choice:type});
      syncVoteToBackend(name,type);
      if(!playerLog[name]) playerLog[name]={votes:[],isFirstVoter:false,roundsAsFirst:0};
      const timeSpent=180-timeLeft, isFirst=votes.length===1;
      playerLog[name].votes.push({round:roundCount+1,choice:type,choiceName:protectionTypes[type].name,cost:protectionTypes[type].cost,protection:protectionTypes[type].protection,timeSpent,wasFirst:isFirst,budgetAtVote:sharedBudget,votedAt:Date.now(),voteSource:'player'});
      if(isFirst) playerLog[name].roundsAsFirst=(playerLog[name].roundsAsFirst||0)+1;
      voteTimestamps[name]=voteTimestamps[name]||[];
      voteTimestamps[name].push(timeSpent);
      renderVotes();
      if(votes.length===players.length){ finishVoting(); clearInterval(timer); document.getElementById('roleBadge').style.display='none'; }
      else { currentPlayerIndex=(currentPlayerIndex+1)%players.length; updateStatus(); updateRoleBadge(); timeLeft=180; document.getElementById('timer').textContent=formatTime(timeLeft); }
    }

    // Set by finishVoting() each round, read by showResults() for logging
    // (spec §22's team_decision_source): 'plurality' | 'random_tie' |
    // 'two_player_no_consensus' | 'no_valid_votes'. lastRoundPersistentProtectionBefore/
    // lastRoundAdaptationCost are likewise snapshotted here (before the
    // portfolio mutates) for the same round's backend log in showResults().
    let lastTeamDecisionSource=null;
    let lastRoundPersistentProtectionBefore=0;
    let lastRoundAdaptationCost=0;

    function finishVoting(){
      classroomStopPolling();
      classroomStopReadyGate(); // voting is over, never open the clock after this
      lastRoundPersistentProtectionBefore=getPortfolioSummary(adaptationPortfolio,roundCount+1).persistentProtection;
      lastRoundAdaptationCost=0;
      const tally={};
      votes.forEach(v=>tally[v.choice]=(tally[v.choice]||0)+1);
      const dv=document.getElementById('votingStatus');
      dv.innerHTML=votes.length?Object.keys(tally).map(k=>`${protectionTypes[k].name}: ${tally[k]}`).join('<br>'):'No votes were submitted this round.';
      dv.style.display='block';
      let title,text,sel;
      // A player who never voted (timeout) contributes NO entry to `votes`
      // (see forceFinishVotingOnTimeout/classroomForceFinish), never a
      // randomly generated choice, so `votes.length===0` here genuinely
      // means nobody on the team responded in time (spec §22).
      if(votes.length===0){
        sel='hold'; lastTeamDecisionSource='no_valid_votes';
        title='No Votes Submitted'; text='Nobody voted before time ran out, no new investment was made this round.';
      } else {
        const max=Math.max(...Object.values(tally));
        const top=Object.keys(tally).filter(k=>tally[k]===max);
        if(players.length===2&&top.length>1){
          sel=null; lastTeamDecisionSource='two_player_no_consensus';
          title='No Adaptation Built'; text='No agreement reached; no adaptation built this round.'; currentAdaptation="None";
        } else {
          sel=top.length>1?top[Math.floor(Math.random()*top.length)]:top[0];
          lastTeamDecisionSource=top.length>1?'random_tie':'plurality';
        }
      }

      if(sel){
        const cfg=GAME_CONFIG.adaptations[sel];
        // 'hold' means no purchase happens at all, so it stays $0 even
        // during an Inflation news event (which only raises the cost of an
        // actual adaptation purchase).
        const cost=sel==='hold'?0:cfg.cost+(newsInflation?1:0);
        lastRoundAdaptationCost=cost;
        sharedBudget-=cost;
        if(sharedBudget<0) sharedBudget=0;
        if(sel==='trees'){ adaptationPortfolio.trees.push({builtRound:roundCount+1,baseProtection:cfg.baseProtection+(newsTreeBonus||0)}); treesBuilt++; }
        else if(sel==='wall'){ adaptationPortfolio.walls.push({builtRound:roundCount+1,currentProtection:cfg.baseProtection}); }
        else if(sel==='sandbags'){ adaptationPortfolio.temporarySandbags.push({builtRound:roundCount+1,currentProtection:cfg.baseProtection}); }
        currentAdaptation=cfg.name;
        syncAdaptationValueFromPortfolio();
        updateSatisfaction(cfg.satisfactionEffect||0);
        if(sel==='hold'&&lastTeamDecisionSource!=='no_valid_votes'){ text=STRINGS.hold.resultText; title=STRINGS.hold.cardTitle; }
        else if(lastTeamDecisionSource!=='no_valid_votes'){ text=`Built ${cfg.name} for $${cost}.`; title=`Adaptation Built: ${cfg.name}`; }
      }
      updateTreesLabel();
      document.getElementById('adaptTitle').textContent=title;
      document.getElementById('adaptText').textContent=text;
      document.getElementById('adaptModal').style.display='block';
      updateStatus();
    }

    function closeAdaptModal(){
      document.getElementById('adaptModal').style.display='none';
      switchToWeatherPhase();
    }
    // Just-in-time reveal (spec: convert intro to just-in-time reveals),
    // shown from the round-outcome handler the first time the two rolled
    // hazards are actually cross-driver, not eagerly before round 1.
    function closeCompoundModal(){ document.getElementById('compoundModal').style.display='none'; }

    // Each entry has a {{hazard}} placeholder so the question stays tied to
    // the forecast the player just saw (forecastHazardName, set by
    // showForecastAndNews) instead of asking about protection trade-offs in
    // the abstract.
    const teacherPromptTemplates=[
      'The forecast points to {{hazard}}. Would you rather save money with a cheap option that only helps this one round, or spend more now on something built to last against this threat? Some of you may care more about saving money, others about staying protected, talk it through.',
      "Last round's weather is in, and the forecast now points to {{hazard}}. Does that change how you want to vote this round? Is that rational planning or just reacting?",
      'Sea level has now risen, and the forecast points to {{hazard}}. How does your earlier protection hold up against this? What would you do differently if you could go back?',
      'Final round! The forecast points to {{hazard}}. What single change to your strategy would have helped most over the whole game?'
    ];
    function updateTeacherPrompt(){
      const el=document.getElementById('teacherPromptText');
      const template=teacherPromptTemplates[roundCount];
      if(el&&template) el.textContent=template.replace('{{hazard}}', forecastHazardName||'this round’s hazard');
    }

    // LLM upgrade of the discussion question above (same callClaude/Google
    // Script proxy the Science Advisor and chat agent already use, see
    // callClaude() further down). updateTeacherPrompt()'s template is shown
    // first as an instant, always-correct fallback; this quietly swaps in a
    // sharper, round-specific question once the LLM responds. _teacherPromptRequestId
    // guards against a slow response landing after the round has already moved on.
    let _teacherPromptCache={}, _teacherPromptRequestId=0;
    async function updateTeacherPromptLLM(){
      const el=document.getElementById('teacherPromptText');
      if(!el) return;
      const cacheKey=`R${roundCount}_${forecastHazardName}`;
      if(_teacherPromptCache[cacheKey]){ el.textContent=_teacherPromptCache[cacheKey]; return; }
      const requestId=++_teacherPromptRequestId;
      const systemPrompt=`You write ONE short discussion question for a team of students (some as young as K-12) playing an educational coastal flood resilience game, to be discussed together right before they vote on flood protection this round. The question MUST be built directly from the forecast given to you below, that forecast is your prompt, not background color. Anchor the question in that specific hazard (what it threatens, how it behaves) before bringing in trade-offs. Requirements: one or two short sentences, under 45 words total, plain everyday language a middle-schooler would understand, ends with a question mark, names the forecasted hazard by name. Spell out the actual trade-off in concrete terms readers can picture, e.g. name what's cheap-but-temporary versus what's pricier-but-lasting for THIS hazard, or contrast saving money now versus staying protected, never end on a vague abstract tag like "why might you disagree?" with nothing to disagree about. Never a yes/no question. Plain text only, no markdown, no quotation marks.`;
      const userMsg=`FORECAST (base the question on this): ${forecastWeather||forecastHazardName}

Round ${roundCount+1}/4. Team budget: $${sharedBudget}. Current protection: $${adaptationValue}. Sea level already risen: ${seaLevelRiseHappened}. Options this round, Sandbags $${GAME_CONFIG.adaptations.sandbags.cost} (any hazard, this round only) | Trees & Parks $${GAME_CONFIG.adaptations.trees.cost} (persistent, grows, best vs. rainfall) | Flood Wall $${GAME_CONFIG.adaptations.wall.cost} (persistent, needs maintenance, best vs. coastal hazards) | No New Investment $0.`;
      try{
        const q=await callClaude(systemPrompt,userMsg,80);
        console.log('[discussPrompt] LLM raw response:', JSON.stringify(q));
        if(requestId!==_teacherPromptRequestId){ console.log('[discussPrompt] discarded, superseded by a later round/forecast'); return; }
        // Enforced, not just requested: if the model's answer doesn't actually
        // name this round's forecasted hazard, discard it and keep the
        // deterministic template (which always names it) rather than show an
        // off-forecast question.
        const mentionsForecast=!forecastHazardName || q.toLowerCase().includes(forecastHazardName.toLowerCase());
        if(q && q.length>15 && mentionsForecast){
          _teacherPromptCache[cacheKey]=q;
          el.textContent=q;
          llmLog.push({type:'discussPrompt', round:roundCount+1, question:q, ts:Date.now()});
        } else {
          console.warn('[discussPrompt] rejected, length ok:', q&&q.length>15, 'mentionsForecast:', mentionsForecast, 'hazard:', forecastHazardName);
        }
      }catch(e){ console.error('[discussPrompt] callClaude threw:', e); /* keep the deterministic template already shown by updateTeacherPrompt() */ }
    }

    function renderPreVotePlayers() {
      const list = document.getElementById('preVotePlayers');
      if (!list) return;
      list.replaceChildren();
      players.forEach((player, index) => {
        const chip = document.createElement('span');
        chip.className = 'pre-vote-player-chip';
        chip.textContent = `🦸 ${player}`;
        chip.style.setProperty('--chip-delay', `${index * 70}ms`);
        list.appendChild(chip);
      });
    }

    function openPreVoteDiscussion() {
      currentPhase = 'discussion';
      clearInterval(timer);
      clearInterval(discussionTimer);
      classroomStopPolling();
      showForecastAndNews();
      updateTeacherPrompt();
      updateTeacherPromptLLM();
      renderPreVotePlayers();

      discussionTimeLeft = 90;
      document.getElementById('preVoteRound').textContent = roundCount + 1;
      document.getElementById('preVoteTimer').textContent = formatTime(discussionTimeLeft);
      document.getElementById('timer').textContent = formatTime(discussionTimeLeft);
      document.getElementById('preVoteModal').style.display = 'flex';
      document.getElementById('preVoteReadyBtn').focus();

      if (classroomRoomCode) classroomPublishPhase(roundCount + 1, 'discussion');

      discussionTimer = setInterval(() => {
        discussionTimeLeft -= 1;
        const formatted = formatTime(Math.max(0, discussionTimeLeft));
        document.getElementById('preVoteTimer').textContent = formatted;
        document.getElementById('timer').textContent = formatted;
        if (discussionTimeLeft <= 0) beginVotingAfterDiscussion();
      }, 1000);
    }

    function beginVotingAfterDiscussion() {
      if (currentPhase !== 'discussion') return;
      clearInterval(discussionTimer);
      document.getElementById('preVoteModal').style.display = 'none';
      currentPhase = 'voting';
      classroomUpdateVotingUI();
      renderPlayerList();
      updateStatus();
      updateRoleBadge();
      if(classroomMode){
        // Publish 'voting' FIRST so the phones can advance into their concept
        // check, then hold the clock until they have all cleared it.
        classroomBeginVotingPhase();
        classroomStartTimerWhenReady();
      } else {
        startTimer();
        classroomBeginVotingPhase();
      }
    }

    function showWeatherInfoModal(weatherName){
      const data=weatherInfoData[weatherName]; if(!data) return;
      document.getElementById('weatherInfoTitle').textContent=weatherName;
      document.getElementById('weatherInfoExplain').textContent=data.explain;
      document.getElementById('weatherInfoRealworld').textContent=data.realworld;
      document.getElementById('weatherInfoDiscuss').textContent=data.discuss;
      document.getElementById('weatherInfoModal').style.display='block';
    }
    function closeWeatherInfoModal(){
      document.getElementById('weatherInfoModal').style.display='none';
      if(bothDiceRolled){ setTimeout(showResults,500); bothDiceRolled=false; }
    }

    function switchToWeatherPhase() {
     currentPhase = "weather";

     pendingRoundData = {
      votes: votes.map(vote => ({
       player: `P${players.indexOf(vote.player) + 1}`,
       choice: vote.choice,
       choiceName: protectionTypes[vote.choice].name
     }))
    };

  document.getElementById("phaseTitle").innerHTML =
    '<h2>Weather Events</h2><span class="round-indicator">Round <span>' +
    (roundCount + 1) +
    "</span>/4</span>";

  votes = [];

  const dv = document.getElementById("votingStatus");
  dv.style.display = "none";
  dv.innerHTML = "";

  document.getElementById("protectionOptions").style.display = "none";
  document.getElementById("diceArea").style.display = "flex";
  document.getElementById("diceModal").style.display = "flex";

  // Voting is over, so the classroom "waiting for votes from student
  // devices" panel (and its Force-finish button) is stale here, leaving it
  // up during the dice phase reads as though the round is still waiting on
  // students. classroomUpdateVotingUI() shows it again at the start of the
  // next voting phase (see beginVotingAfterDiscussion).
  const cvp = document.getElementById("classroomVotingPanel");
  if (cvp) cvp.style.display = "none";

  updateStatus();
  clearInterval(timer);
}

    let rolledDice=[], bothDiceRolled=false;

    function rollDice(num){
      // Consumes this round's pre-selected hazard (set in showForecastAndNews)
      // rather than drawing a new one, the reveal must match the forecast.
      const w=preselectedHazards[num-1];
      const el=document.getElementById(`dice${num}`);
      el.querySelector('.weather-icon').textContent=weatherIcons[w];
      el.querySelector('.weather-text').textContent=w;
      rolledDice.push(w);
    }

    // Finish the staggered dice animation first, then keep both revealed
    // hazards visible for two seconds before the next popup covers them.
    const DICE_STAGGER_MS=150;
    const DICE_CYCLE_MS=650;
    const DICE_REVEAL_HOLD_MS=2000;

    function rollBothDice(){
      lockDiceCards();
      rollDice(1);
      rollDice(2);
      setTimeout(()=>{
        // Same "only explain a hazard once per game" behavior as before,
        // if both rolled hazards are new this game, only the later one's
        // info is shown (matches the original code's effective behavior,
        // since it overwrote the modal's content synchronously anyway).
        let toShow=null;
        rolledDice.forEach(w=>{ if(!shownWeathers.has(w)){ shownWeathers.add(w); toShow=w; } });
        if(toShow){ bothDiceRolled=true; showWeatherInfoModal(toShow); }
        else { showResults(); }
      }, DICE_STAGGER_MS+DICE_CYCLE_MS+DICE_REVEAL_HOLD_MS);
    }

    // Dice cards themselves are the roll trigger now (no separate button),
    // diceCardsLocked guards against a second tap re-triggering mid-roll,
    // the same job button.disabled used to do.
    let diceCardsLocked=false;
    function handleDiceCardClick(){
      if(diceCardsLocked) return;
      rollBothDice();
    }
    function lockDiceCards(){
      diceCardsLocked=true;
      const d1=document.getElementById('dice1'), d2=document.getElementById('dice2');
      if(d1) d1.classList.add('dice-disabled');
      if(d2) d2.classList.add('dice-disabled');
    }
    function unlockDiceCards(){
      diceCardsLocked=false;
      const d1=document.getElementById('dice1'), d2=document.getElementById('dice2');
      if(d1) d1.classList.remove('dice-disabled');
      if(d2) d2.classList.remove('dice-disabled');
    }

    // H3/CHI arm manipulation (display-only, the NF cost itself is
    // identical in both arms; only the framing text differs). This
    // supersedes the earlier armBCumulativeCostFraming, which reframed
    // extreme-flood damage, the actual H3 lever is the NF stream, kept
    // fully separate from extreme damage per the ground rules.
    // Arm A: just this round's incident + cost. Arm B: the running
    // cumulative NF total plus a comparison against cumulative extreme
    // damage, the "small ones are adding up" framing that maps to CHI.
    function nfResultsFraming(incident,nfCost,cNfTotal,cExtremeTotal){
      if (classroomArm === 'B') {
        return `<div style="margin-top:10px;padding:10px 12px;background:none;border-left:none;border-radius:6px;font-size:0.88em;color:#000000;">${STRINGS.nf.armBLine.replace('${cNF}',cNfTotal).replace('${cExtreme}',cExtremeTotal)}</div>`;
      }
      return `<div style="margin-top:10px;padding:10px 12px;background:none;border-left:none;border-radius:6px;font-size:0.88em;color:#000000;">💧 ${STRINGS.nf.armALine.replace('{label}',incident.label).replace('{cost}',nfCost)}</div>`;
    }

    function showResults(){
      // Hazard-specific outcome (spec §10), replaces the old flat
      // "sum severities, subtract one pooled adaptationValue" math. All
      // damage/protection/threat numbers below are DERIVED from this one
      // call; nothing here recomputes hazards or re-rolls anything.
      const satisfactionBefore=satisfaction;
      const outcome=calculateRoundOutcome({
        hazard1:rolledDice[0], hazard2:rolledDice[1],
        portfolio:adaptationPortfolio, currentRound:roundCount+1,
        seaLevelRiseHappened, newsStormBonus
      });

      // Per-weather data for the icon-pill display (js/floodingResultsViz.js)
      //, reuses the engine's own per-hazard raw damage (already includes
      // any news-event bonus) instead of recomputing it separately.
      const weatherEvents=outcome.hazards.map(h=>{
        let note='';
        if(newsStormBonus&&h.name==='Storm Surge 🌊') note='🌀 Hurricane Warning: storm surge damage increased';
        // Strip the weather's emoji AND its trailing variation selector
        // (U+FE0F) and misc-symbols-range emoji (U+2600-27BF, e.g. ⛈️'s
        // base codepoint), the old 1F000-1FFFF-only regex left a stray
        // invisible glyph after names like "Heavy Rain" and didn't strip
        // "Thunderstorm" at all.
        return {name:h.name.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu,'').trim(),icon:weatherIcons[h.name]||'🌦️',severity:h.severity,cost:Math.round(h.rawDamage),note};
      });

      const compoundEffect=outcome.compoundAddedDamage;
      const seaLevelEffect=outcome.slrAddedDamage;
      const totalDamage=Math.round(outcome.rawTotal-seaLevelEffect); // weather-only portion, matching the waterfall caption's existing breakdown
      const totalThreat=Math.round(outcome.totalThreat);
      const mitigatedDamage=outcome.finalDamage;
      if(mitigatedDamage>30) updateSatisfaction(-10);
      else if(mitigatedDamage>15) updateSatisfaction(-5);
      else if(mitigatedDamage===0) updateSatisfaction(5);
      showImpactBanner(mitigatedDamage);

      // Nuisance-flood incident, drawn independently of the hazard dice,
      // every round, both arms, same cost. Not reduced by protection.
      const nfIncident=NF_INCIDENTS[Math.floor(Math.random()*NF_INCIDENTS.length)];
      const nfCost=nfIncident.cost;
      cExtreme+=mitigatedDamage; cNF+=nfCost;
      const cTotalRunning=cNF+cExtreme;

      const budgetBefore=sharedBudget;
      const budgetAfterBoth=Math.max(0,budgetBefore-mitigatedDamage-nfCost);
      teamRoundLog.push({round:roundCount+1,w1:rolledDice[0],w2:rolledDice[1],isCompound:outcome.isCompound,compoundEffect,seaLevelEffect,totalThreat,protection:adaptationValue,damage:mitigatedDamage,adaptation:currentAdaptation,budgetBefore,budgetAfter:budgetAfterBoth,votesThisRound: pendingRoundData.votes || [],nfIncident:nfIncident.label,nfCost,cNfRunning:cNF,cExtremeRunning:cExtreme,cTotalRunning,forecastShown:forecastWeather,teamDecisionSource:lastTeamDecisionSource,outcome});
      // roundData (spec §24), the newer hazard-specific/portfolio fields,
      // sent alongside the existing individual params for backward compat.
      const roundData={
        teamAdaptation:currentAdaptation, teamDecisionSource:lastTeamDecisionSource,
        hazard1:outcome.hazards[0]?outcome.hazards[0].name:'', hazard1Category:outcome.hazards[0]?outcome.hazards[0].category:'', hazard1RawDamage:outcome.hazards[0]?Math.round(outcome.hazards[0].rawDamage):'',
        hazard2:outcome.hazards[1]?outcome.hazards[1].name:'', hazard2Category:outcome.hazards[1]?outcome.hazards[1].category:'', hazard2RawDamage:outcome.hazards[1]?Math.round(outcome.hazards[1].rawDamage):'',
        compoundAddedDamage:outcome.compoundAddedDamage, slrAddedDamage:outcome.slrAddedDamage,
        persistentProtectionBefore:lastRoundPersistentProtectionBefore, persistentProtectionAfter:outcome.persistentProtection,
        temporaryProtection:outcome.temporaryProtection, effectiveProtection:Math.round(outcome.totalEffectiveProtection),
        effectiveProtectionByDriverJson:JSON.stringify(outcome.effectiveProtectionByCategory),
        residualDamageByDriverJson:JSON.stringify(outcome.residualDamageByCategory),
        rawThreat:totalThreat, finalDamage:mitigatedDamage, adaptationCost:lastRoundAdaptationCost,
        budgetBefore, budgetAfter:budgetAfterBoth, satisfactionBefore, satisfactionAfter:satisfaction,
        gameVersion:GAME_CONFIG.gameVersion, balanceVersion:GAME_CONFIG.balanceVersion
      };
      if(classroomRoomCode) classroomLogRoundResult(roundCount+1, outcome.isCompound, seaLevelEffect>0, budgetAfterBoth, mitigatedDamage, nfIncident.label, nfCost, cNF, cExtreme, cTotalRunning, forecastWeather, roundData);
      const{homes,roads,people}=damageToImpact(mitigatedDamage);

      const nfEl=document.getElementById('nfResults');
      if(nfEl) nfEl.innerHTML=nfResultsFraming(nfIncident,nfCost,cNF,cExtreme);

      sharedBudget=budgetAfterBoth;
      // Clear this round's temporary sandbags AFTER the outcome above has
      // used them (spec §7, sandbags never persist past the round they
      // were bought in), then resync the displayed protection value to
      // whatever's left (persistent trees/walls only).
      adaptationPortfolio.temporarySandbags=[];
      syncAdaptationValueFromPortfolio();
	  updateStatus();
      checkBadges();
      showCompoundViz(rolledDice[0],rolledDice[1]);

      // Just-in-time compound-flooding reveal, fires once, the first
      // round the two rolled hazards are actually cross-driver (not on a
      // fixed round number). Layers on top of the results modal below via
      // #compoundModal's higher z-index; closeCompoundModal() just hides it.
      if(outcome.isCompound && !compoundShown){
        compoundShown=true;
        document.getElementById('compoundModal').style.display='block';
      }

      // ── Flooding Results popup visuals (js/floodingResultsViz.js), same
      // values computed above, only how they're displayed changes. See
      // flooding-results-popup.html for the standalone design reference.
      // Rendered AFTER the modal is shown (not before) since the SVG line-
      // draw animations call getTotalLength(), which some browsers get
      // wrong on paths inside a still-display:none ancestor.
      document.getElementById('diceModal').style.display='none';
      document.getElementById('resultsModal').style.display='block';
      frpRenderWeatherPills(document.getElementById('frpWeatherPills'), weatherEvents);
      frpRenderWaterfall(document.getElementById('frpWaterfall'), {weatherDamage:totalDamage,compoundEffect,seaLevelEffect,totalThreat,protection:Math.round(outcome.totalEffectiveProtection),damage:mitigatedDamage});
      frpRenderImpact(document.getElementById('frpImpact'), {damage:mitigatedDamage,homes,roads,people});
      const startBudget=cityTypes[selectedCityType].startBudget;
      const budgetHistory=[startBudget,...teamRoundLog.map(r=>r.budgetAfter)];
      frpRenderBudget(document.getElementById('frpBudget'), {history:budgetHistory,budgetBefore,budgetAfter:budgetAfterBoth,mitigatedDamage,nfCost});
      // Cumulative "small floods vs big storms" chart, Arm B only, the H3
      // manipulation itself; arm logic/value is read here, not changed.
      const cumEl=document.getElementById('frpCumulative');
      if(cumEl){
        if(classroomArm==='B') frpRenderCumulative(cumEl, {history:teamRoundLog.map(r=>({round:r.round,cNf:r.cNfRunning,cExtreme:r.cExtremeRunning}))});
        else cumEl.innerHTML='';
      }

      rolledDice=[]; bothDiceRolled=false; preselectedHazards=[];
    }

    function closeResultsModal(){
      document.getElementById('resultsModal').style.display='none';
      roundCount++;
      if(roundCount>=4){ showGameOverScreen(); return; }
      if(roundCount===2){
        // Maintenance only applies to Flood Wall assets (spec §9), a team
        // with no wall gets a short informational message instead of a
        // meaningless choice.
        if(adaptationPortfolio.walls.length===0){
          document.getElementById('maintenanceSkipModal').style.display='block';
        } else {
          const wallTotal=Math.round(getPortfolioSummary(adaptationPortfolio,roundCount+1).walls.reduce((s,a)=>s+a.currentProtection,0));
          const afterSkip=Math.round(wallTotal*(1-GAME_CONFIG.maintenance.skippedWallLossFraction));
          const plural=adaptationPortfolio.walls.length>1;
          document.getElementById('maintenanceWallSummary').textContent=`Your wall${plural?'s':''} currently provide${plural?'':'s'} ${wallTotal} protection. Paying $${GAME_CONFIG.maintenance.cost} preserves all ${wallTotal}. Skipping maintenance reduces wall protection to approximately ${afterSkip}.`;
          document.getElementById('maintenanceModal').style.display='block';
        }
      }
      else { startNextRound(); }
    }

    function closeMaintenanceSkipModal(){
      document.getElementById('maintenanceSkipModal').style.display='none';
      maintenanceChoiceRecord={choice:'no_wall',costPaid:0,protectionLost:0};
      if(roundCount===2){ showSeaLevelRiseModal(); } else { startNextRound(); }
    }

    function showGameOverScreen(){
      classroomStopPolling();
      if(classroomRoomCode) classroomPublishPhase(roundCount,'survey');
      const startBudget=cityTypes[selectedCityType].startBudget;
      const ct=cityTypes[selectedCityType];
      players.forEach(p=>{ if(playerLog[p]) playerLog[p].finalBudget=sharedBudget; });
      checkBadges();
      const totalDamage=teamRoundLog.reduce((s,r)=>s+r.damage,0);
      function gradeScore(score,thresholds){ if(score>=thresholds[0])return['A','rg-A']; if(score>=thresholds[1])return['B','rg-B']; if(score>=thresholds[2])return['C','rg-C']; if(score>=thresholds[3])return['D','rg-D']; return['F','rg-F']; }
      const budgetPct=sharedBudget/startBudget*100;
      const[bGrade,bCls]=gradeScore(budgetPct,[70,45,20,5]);
      const[sGrade,sCls]=gradeScore(satisfaction,[80,60,40,20]);
      const[pGrade,pCls]=gradeScore(adaptationValue,[20,12,6,2]);
      const damageScore=100-Math.min(100,totalDamage*1.2);
      const[dGrade,dCls]=gradeScore(damageScore,[75,55,35,15]);
      const climateScore=seaLevelRiseHappened&&sharedBudget>startBudget*0.25?80:seaLevelRiseHappened?50:70;
      const[cGrade,cCls]=gradeScore(climateScore,[75,55,40,20]);
      document.getElementById('rsCityIcon').textContent=ct.icon;
      document.getElementById('rsCityName').textContent=ct.name;
      let outcomeText;
      if(sharedBudget>=startBudget*0.5) outcomeText='🌟 Your city stayed safe and the budget is healthy!';
      else if(sharedBudget>=startBudget*0.25) outcomeText='✅ Your city made it through all four flood seasons.';
      else if(sharedBudget>0) outcomeText='⚠️ Your city made it, but resources are nearly gone.';
      else outcomeText='🚨 The floods overwhelmed your city\'s resources.';
      document.getElementById('rsSubtitle').textContent=outcomeText;
      document.getElementById('rsGradesGrid').innerHTML=`<div class="rs-grade-cell"><div class="rs-grade-letter ${bCls}">${bGrade}</div><div class="rs-grade-label">💰 Budget</div></div><div class="rs-grade-cell"><div class="rs-grade-letter ${sCls}">${sGrade}</div><div class="rs-grade-label">😊 Satisfaction</div></div><div class="rs-grade-cell"><div class="rs-grade-letter ${pCls}">${pGrade}</div><div class="rs-grade-label">🛡️ Protection</div></div><div class="rs-grade-cell"><div class="rs-grade-letter ${dCls}">${dGrade}</div><div class="rs-grade-label">🌊 Damage</div></div><div class="rs-grade-cell"><div class="rs-grade-letter ${cCls}">${cGrade}</div><div class="rs-grade-label">🌍 Climate</div></div>`;
      const bc=document.getElementById('rsBadgesContent');
      if(earnedBadges.length>0){ bc.innerHTML=earnedBadges.map((b,i)=>`<span class="rs-badge-chip" style="animation-delay:${i*0.12}s">${b.icon} ${b.label}</span>`).join(''); }
      else { bc.innerHTML='<div class="rs-no-badge">No badges this round, try different strategies!</div>'; }
      document.getElementById('rsHomes').textContent=totalHomesFlooded.toLocaleString();
      document.getElementById('rsRoads').textContent=totalRoadsFlooded.toLocaleString();
      document.getElementById('rsPeople').textContent=totalPeopleImpacted.toLocaleString();
      const roleResults=getRoleResults();
      if(roleResults.length>0){
        document.getElementById('rsRolesContent').innerHTML=roleResults.map(r=>`<div class="rs-role-row"><div class="rr-icon">${r.role.icon}</div><div class="rs-role-info"><strong>${r.player}</strong> <span>· ${r.role.name}</span><br><span>${r.role.goal}</span></div><div class="rs-role-result ${r.achieved?'rr-win':'rr-loss'}">${r.achieved?'✅ Done!':'❌ Missed'}</div></div>`).join('');
        document.getElementById('rsRolesSection').style.display='block';
      } else { document.getElementById('rsRolesSection').style.display='none'; }
      const chiEl=document.getElementById('rsChiLine');
      if(chiEl){
        const chi=computeCHI();
        if(classroomArm==='B' && chi!==''){
          chiEl.textContent=`🔬 Host only, Cumulative Loss Balance Index: ${chi.toFixed(2)} (+1 = all nuisance-flood cost, -1 = all extreme-flood cost). NF total: $${cNF} · Extreme total: $${cExtreme}.`;
          chiEl.style.display='block';
        } else { chiEl.style.display='none'; }
      }
      document.getElementById('resultsScreen').style.display='block';
      window.scrollTo(0,0);
      window._lastGrades={bGrade,sGrade,pGrade,dGrade,cGrade,totalDamage,startBudget};
    }

    function showSeaLevelRiseModal(){
      const modal=document.getElementById('seaLevelRiseModal');
      modal.style.display='block';
      // SLR no longer applies a blanket -10% to all protection regardless
      // of hazard type (spec §11), it directly raises coastal threat by
      // GAME_CONFIG.seaLevelRise.coastalThreatIncrease, only in rounds
      // where a coastal hazard is actually active, via
      // calculateRoundOutcome() in showResults(). No protection penalty.
      seaLevelRiseHappened=true;
      updateStatus();
      const st=document.getElementById('slrStats');
      if(st){st.style.opacity='0';st.style.transition='none';}
      clearTimeout(window._slrTimer);
      cancelAnimationFrame(window._slrRaf);
      window._slrRaf=null;
      const canvas2d=document.getElementById('slrCanvas');
      const canvas3d=document.getElementById('slr3dCanvas');
      // Real 3D popup when WebGL/three.js is available, otherwise the
      // existing 2D canvas animation, same modal, same stats/button,
      // only the centerpiece visual differs. Never a black canvas: if 3D
      // fails to even start, slr3dShow() returns false and we fall back.
      if(typeof slr3dIsAvailable==='function' && slr3dIsAvailable()){
        canvas2d.style.display='none';
        canvas3d.style.display='block';
        const started=slr3dShow(canvas3d);
        if(!started){ canvas3d.style.display='none'; canvas2d.style.display='block'; window._slrTimer=setTimeout(startSLRDraw,200); }
      } else {
        canvas3d.style.display='none';
        canvas2d.style.display='block';
        window._slrTimer=setTimeout(startSLRDraw,200);
      }
    }

    function closeSeaLevelRiseModal(){
      const modal=document.getElementById('seaLevelRiseModal');
      modal.style.display='none';
      clearTimeout(window._slrTimer);
      cancelAnimationFrame(window._slrRaf);
      window._slrRunning=false;
      if(typeof slr3dStop==='function') slr3dStop();
      startNextRound();
    }

    function startSLRDraw(){
      if(window._slrRunning) return;
      window._slrRunning=true;
      cancelAnimationFrame(window._slrRaf);
      const canvas=document.getElementById('slrCanvas');
      if(!canvas){window._slrRunning=false;return;}
      const ctx=canvas.getContext('2d');
      if(!ctx){window._slrRunning=false;return;}
      const W=800,H=420;
      canvas.width=W; canvas.height=H;
      canvas.style.width='100%'; canvas.style.height=H+'px';
      ctx.fillStyle='#9fdcff'; ctx.fillRect(0,0,W,H);
      // OLD_SEA_Y sits just below where drawLand's sand starts at rest
      // (GROUND_Y-10=330), so the "before" water line is clearly below
      // ground, not already lapping over the beach, before the rise begins.
      const GROUND_Y=340,OLD_SEA_Y=332,NEW_SEA_Y=205,RISE_DELAY=60,RISE_FRAMES=300;
      const HOUSES=[[120,268,'#ffffff'],[210,262,'#ffe082'],[305,265,'#e3f2fd'],[400,258,'#ffccbc'],[495,252,'#c8e6c9'],[585,246,'#f8bbd9']];
      let splashes=[],debris=[];
      function spawnSplash(x,y){ for(let i=0;i<7;i++){ const angle=-Math.PI-Math.random()*Math.PI,speed=1.5+Math.random()*3; splashes.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed-2,life:1,decay:0.04+Math.random()*0.03,r:2+Math.random()*3}); } }
      function spawnDebris(x,y){ const shapes=['🪵','📦','🛖','🪑']; debris.push({x,y,vx:(Math.random()-0.5)*2,vy:-1-Math.random(),rot:Math.random()*Math.PI*2,rotV:(Math.random()-0.5)*0.15,emoji:shapes[Math.floor(Math.random()*shapes.length)],life:1,decay:0.005}); }
      let frame=0,lastSeaY=OLD_SEA_Y,splashBudget=0;
      function easeInOutCubic(t){ return t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2; }
      function drawSky(t){ const r=Math.round(159-t*60),g=Math.round(220-t*60),b=Math.round(255-t*40); ctx.fillStyle=`rgb(${r},${g},${b})`; ctx.fillRect(0,0,W,H); ctx.save(); ctx.globalAlpha=0.3+t*0.6; ctx.fillStyle=`rgb(${80+Math.round(t*60)},${80+Math.round(t*40)},${80+Math.round(t*40)})`; const cx1=120+frame*0.1; [[cx1,55],[cx1+250,38]].forEach(([cx,cy])=>{ ctx.beginPath(); ctx.arc(cx%(W+80)-40,cy,22,0,Math.PI*2); ctx.arc((cx%(W+80)-40)+32,cy-12,28,0,Math.PI*2); ctx.arc((cx%(W+80)-40)+68,cy,24,0,Math.PI*2); ctx.fill(); }); ctx.restore(); ctx.save(); ctx.globalAlpha=Math.max(0,1-t*2); ctx.fillStyle='#ffd54f'; ctx.beginPath(); ctx.arc(720,55,32,0,Math.PI*2); ctx.fill(); ctx.restore(); }
      function drawLand(seaY,t){ const sandTop=GROUND_Y-10+t*30; ctx.fillStyle='#d4a84b'; ctx.beginPath(); ctx.moveTo(0,sandTop); ctx.lineTo(W,sandTop-15); ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill(); if(seaY>GROUND_Y-30){ ctx.fillStyle='#5ba04a'; const grassTop=Math.min(GROUND_Y-30,seaY-5); ctx.beginPath(); ctx.moveTo(0,grassTop+5); ctx.lineTo(120,grassTop-5); ctx.lineTo(250,grassTop); ctx.lineTo(400,grassTop-8); ctx.lineTo(W,grassTop-12); ctx.lineTo(W,GROUND_Y); ctx.lineTo(0,GROUND_Y); ctx.closePath(); ctx.fill(); } if(seaY>GROUND_Y-20){ ctx.fillStyle='#333'; ctx.fillRect(100,GROUND_Y-20,380,16); ctx.strokeStyle='#ffeb3b'; ctx.lineWidth=2; ctx.setLineDash([18,10]); ctx.beginPath(); ctx.moveTo(110,GROUND_Y-12); ctx.lineTo(470,GROUND_Y-12); ctx.stroke(); ctx.setLineDash([]); } }
      function drawPalm(x,baseY,seaY){ const submerged=Math.max(0,baseY-seaY)/80; ctx.save(); ctx.globalAlpha=0.4+submerged*0.6; const sway=Math.sin(frame*0.04)*(2+(1-submerged)*4); ctx.strokeStyle='#795548'; ctx.lineWidth=7; ctx.beginPath(); ctx.moveTo(x,baseY); ctx.quadraticCurveTo(x+sway*3,baseY-50,x-8+sway*5,baseY-80); ctx.stroke(); ctx.strokeStyle='#2e7d32'; ctx.lineWidth=4; for(let a=-75;a<=75;a+=37){ const tipX=x-8+sway*5+Math.cos(a*Math.PI/180+sway*0.05)*42; const tipY=baseY-80+Math.sin(a*Math.PI/180)*26; ctx.beginPath(); ctx.moveTo(x-8+sway*5,baseY-80); ctx.lineTo(tipX,tipY); ctx.stroke(); } ctx.restore(); }
      function drawHouse(x,groundY,wallColor,seaY){ const roofH=26,wallH=42,wallW=50,roofY=groundY-wallH-roofH,wallY=groundY-wallH; ctx.fillStyle=wallColor; ctx.fillRect(x,wallY,wallW,wallH); ctx.fillStyle='#b71c1c'; ctx.beginPath(); ctx.moveTo(x-4,wallY); ctx.lineTo(x+wallW/2,roofY); ctx.lineTo(x+wallW+4,wallY); ctx.closePath(); ctx.fill(); ctx.fillStyle='#5d4037'; ctx.fillRect(x+19,wallY+20,13,22); ctx.fillStyle='#64b5f6'; ctx.fillRect(x+5,wallY+8,9,9); ctx.fillRect(x+36,wallY+8,9,9); if(seaY<groundY){ const floodTop=Math.max(seaY,roofY-roofH); const floodBot=groundY; if(floodBot>floodTop){ ctx.save(); ctx.fillStyle='rgba(33,150,243,0.45)'; ctx.fillRect(x,floodTop,wallW,floodBot-floodTop); ctx.fillStyle='rgba(183,28,28,0.35)'; ctx.fillRect(x,Math.max(seaY,wallY),wallW,Math.max(0,groundY-Math.max(seaY,wallY))); ctx.restore(); } } }
      function drawWater(seaY){ const grad=ctx.createLinearGradient(0,seaY,0,H); grad.addColorStop(0,'rgba(13,71,161,0.92)'); grad.addColorStop(0.3,'rgba(21,101,192,0.85)'); grad.addColorStop(1,'rgba(0,40,120,0.95)'); ctx.fillStyle=grad; ctx.beginPath(); ctx.moveTo(0,seaY); for(let x=0;x<=W;x+=6){ const w1=Math.sin(x*0.035+frame*0.07)*5; const w2=Math.sin(x*0.07+frame*0.11)*2.5; ctx.lineTo(x,seaY+w1+w2); } ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill(); ctx.fillStyle='rgba(255,255,255,0.82)'; for(let x=0;x<W;x+=14){ const w=Math.sin(x*0.035+frame*0.07)*5+Math.sin(x*0.07+frame*0.11)*2.5; ctx.beginPath(); ctx.arc(x,seaY+w,2.5,0,Math.PI*2); ctx.fill(); } ctx.fillStyle='rgba(255,255,255,0.45)'; for(let x=7;x<W;x+=22){ const w=Math.sin(x*0.025+frame*0.045)*6; ctx.beginPath(); ctx.arc(x,seaY+w+8,1.8,0,Math.PI*2); ctx.fill(); } }
      function drawSplashes(){ splashes.forEach(p=>{ ctx.save(); ctx.globalAlpha=p.life*0.85; ctx.fillStyle='rgba(150,210,255,1)'; ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill(); ctx.restore(); p.x+=p.vx; p.y+=p.vy; p.vy+=0.18; p.life-=p.decay; }); splashes=splashes.filter(p=>p.life>0); }
      function drawDebris(){ debris.forEach(d=>{ ctx.save(); ctx.globalAlpha=d.life; ctx.font='16px serif'; ctx.translate(d.x,d.y); ctx.rotate(d.rot); ctx.fillText(d.emoji,-8,8); ctx.restore(); d.x+=d.vx; d.y+=d.vy; d.vy+=0.05; d.rot+=d.rotV; d.life-=d.decay; }); debris=debris.filter(d=>d.life>0); }
      function drawLabels(seaY,t){ ctx.save(); ctx.strokeStyle='rgba(255,255,255,0.6)'; ctx.setLineDash([8,6]); ctx.lineWidth=1.5; ctx.beginPath(); ctx.moveTo(0,OLD_SEA_Y); ctx.lineTo(W,OLD_SEA_Y); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle='rgba(255,255,255,0.75)'; ctx.font='12px Arial'; ctx.fillText('▶ Before SLR',6,OLD_SEA_Y-5); ctx.restore(); if(t>0.05){ ctx.save(); ctx.globalAlpha=Math.min(t*3,1); ctx.fillStyle='#ef5350'; ctx.font='bold 13px Arial'; ctx.fillText('▼ Rising now',6,seaY-8); ctx.restore(); } if(t>0.5){ const alpha=Math.min((t-0.5)*2,1); ctx.save(); ctx.globalAlpha=alpha; const midX=W-65; ctx.strokeStyle='#ef5350'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(midX,seaY); ctx.lineTo(midX,OLD_SEA_Y); ctx.stroke(); [[midX,seaY,-1],[midX,OLD_SEA_Y,1]].forEach(([ax,ay,dir])=>{ ctx.beginPath(); ctx.moveTo(ax,ay); ctx.lineTo(ax-5,ay+dir*8); ctx.lineTo(ax+5,ay+dir*8); ctx.closePath(); ctx.fillStyle='#ef5350'; ctx.fill(); }); const riseM=((OLD_SEA_Y-seaY)/(OLD_SEA_Y-NEW_SEA_Y)*0.5).toFixed(2); ctx.fillStyle='white'; ctx.font='bold 12px Arial'; ctx.fillText(`+${riseM}m`,midX-18,(seaY+OLD_SEA_Y)/2+5); ctx.restore(); } if(t>0.75){ const alpha=Math.min((t-0.75)*4,1); ctx.save(); ctx.globalAlpha=alpha; ctx.fillStyle='rgba(183,28,28,0.88)'; ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(30,22,400,46,10); else ctx.rect(30,22,400,46); ctx.fill(); ctx.fillStyle='white'; ctx.font='bold 19px Arial'; ctx.fillText('⚠  Flooding is now much more frequent!',46,52); ctx.restore(); } }
      function draw(){
        const riseFrame=Math.max(0,frame-RISE_DELAY);
        const t=Math.min(riseFrame/RISE_FRAMES,1);
        const easedT=easeInOutCubic(t);
        const seaY=OLD_SEA_Y+(NEW_SEA_Y-OLD_SEA_Y)*easedT;
        if(t>0&&t<1){ splashBudget+=(OLD_SEA_Y-seaY)*0.04; if(Math.floor(lastSeaY)>Math.floor(seaY)&&Math.random()<0.4){ spawnSplash(Math.random()*W,seaY+(Math.random()-0.5)*6); } HOUSES.forEach(([hx,,,gy])=>{ const groundY=gy||GROUND_Y; if(lastSeaY>groundY-38&&seaY<=groundY-38){ spawnSplash(hx+25,seaY); spawnDebris(hx+25,seaY-5); } }); }
        lastSeaY=seaY;
        ctx.clearRect(0,0,W,H);
        drawSky(easedT); drawLand(seaY,easedT); drawPalm(55,GROUND_Y,seaY);
        HOUSES.forEach(([hx,gy,col])=>drawHouse(hx,gy||GROUND_Y,col,seaY));
        drawWater(seaY); drawSplashes(); drawDebris(); drawLabels(seaY,easedT);
        if(easedT>=0.95){ const st=document.getElementById('slrStats'); if(st&&st.style.opacity!=='1'){ st.style.opacity='1'; st.style.transition='opacity 1s ease'; } }
        frame++;
        window._slrRaf=requestAnimationFrame(draw);
      }
      draw();
    }

    function payMaintenance(){
      sharedBudget-=GAME_CONFIG.maintenance.cost;
      maintenanceChoiceRecord={choice:'paid',costPaid:GAME_CONFIG.maintenance.cost,protectionLost:0};
      document.getElementById('maintenanceModal').style.display='none';
      if(roundCount===2){ showSeaLevelRiseModal(); } else { startNextRound(); }
    }
    function skipMaintenance(){
      // Wall-specific (spec §9): only wall assets lose capacity, Trees and
      // temporary sandbags are never touched by maintenance.
      const before=getPortfolioSummary(adaptationPortfolio,roundCount+1).walls.reduce((s,a)=>s+a.currentProtection,0);
      adaptationPortfolio.walls.forEach(w=>{ w.currentProtection=w.currentProtection*(1-GAME_CONFIG.maintenance.skippedWallLossFraction); });
      syncAdaptationValueFromPortfolio();
      const after=getPortfolioSummary(adaptationPortfolio,roundCount+1).walls.reduce((s,a)=>s+a.currentProtection,0);
      maintenanceChoiceRecord={choice:'skipped',costPaid:0,protectionLost:Math.round(before-after)};
      document.getElementById('maintenanceModal').style.display='none';
      if(roundCount===2){ showSeaLevelRiseModal(); } else { startNextRound(); }
    }

    function startNextRound(){
      currentPhase="discussion";
      document.getElementById('phaseTitle').innerHTML='<h2>Vote on Protection</h2><span class="round-indicator">Round <span>'+(roundCount+1)+'</span>/4</span>';
      document.getElementById('diceArea').style.display='none';
      document.getElementById('diceModal').style.display='none';
      document.getElementById('votingStatus').style.display='none';
      document.getElementById('votingStatus').innerHTML='';
      const dice1=document.getElementById('dice1'); const dice2=document.getElementById('dice2');
      dice1.querySelector('.weather-icon').textContent='🎲'; dice1.querySelector('.weather-text').textContent='Tap to roll';
      dice2.querySelector('.weather-icon').textContent='🎲'; dice2.querySelector('.weather-text').textContent='Tap to roll';
      unlockDiceCards();
      currentPlayerIndex=0; votes=[]; updateStatus(); updateTeacherPrompt(); updateTreesLabel();
      openPreVoteDiscussion();
    }

    function resetGame(){
      // "Play Again" starts a distinct research session. Reusing the prior
      // UUID makes the backend upsert over the previous sessions row, which
      // can also carry report/email state into the new game.
      gameSessionId=createSessionId();
      consentLoggedForRoom=null;
      _teacherPromptCache={}; _teacherPromptRequestId++;
      classroomStopPolling();
      classroomStopReadyGate();
      classroomStopLobbyPolling();
      classroomStopSurveyPolling();
      clearInterval(discussionTimer);
      classroomMode=false; classroomRoomCode=null; classroomArm=null; classroomId=''; classroomGroupName=''; classroomFinalRoomSnapshot=null; classroomVotedSet=new Set(); classroomLobbyRoster=[];
      updateChatVisibilityForMode();
      document.getElementById('classroomJoinModal').style.display='none';
      document.getElementById('classroomVotingPanel').style.display='none';
      document.getElementById('classroomSurveyPanel').style.display='none';
      document.getElementById('preVoteModal').style.display='none';
      const surveyStartBtn=document.getElementById('classroomSurveyStartBtn'); if(surveyStartBtn) surveyStartBtn.style.display='';
      const cmt=document.getElementById('classroomModeToggleBtn');
      if(cmt){ cmt.setAttribute('data-active','false'); cmt.textContent='📱 Enable Classroom Mode'; cmt.style.background='#90a4ae'; }
      const p1reset=document.getElementById('player1'); if(p1reset) p1reset.required=true;
      const rows=document.getElementById('classicPlayerRows'); if(rows) rows.style.display='block';
      const note=document.getElementById('classroomModeNote'); if(note) note.style.display='none';
      const reportingFields=document.getElementById('classroomReportingFields'); if(reportingFields) reportingFields.style.display='none';
      const submitBtn=document.getElementById('playerFormSubmitBtn'); if(submitBtn) submitBtn.textContent='🚀 Launch Mission!';
      players=[]; currentPlayerIndex=0; sharedBudget=200; adaptationValue=0;
      adaptationPortfolio={trees:[],walls:[],temporarySandbags:[]};
      votes=[]; compoundShown=false; shownWeathers.clear(); roundCount=0;
      currentAdaptation="None"; currentPhase="voting"; seaLevelRiseHappened=false;
      playerLog={}; teamRoundLog=[]; maintenanceChoiceRecord=null; voteTimestamps={}; gameStartTime=null; cNF=0; cExtreme=0; preselectedHazards=[]; forecastWeather=null;
      surveyResponses={}; surveyPlayerQueue=[]; surveyCurrentPlayer=null; surveyCurrentQIdx=0;
      preSurveyPlayerQueue=[]; preSurveyCurrentPlayer=null; preSurveyResponses={}; postLikertByPlayer={}; hostLikertSelections={};
      resultsSubmitted=false;
      document.getElementById('surveyScreen').style.display='none';
      document.getElementById('surveyResultsScreen').style.display='none';
      document.getElementById('preSurveyScreen').style.display='none';
      document.getElementById('postLikertScreen').style.display='none';
      const preOverlay=document.getElementById('preSurveyDoneOverlay'); if(preOverlay) preOverlay.remove();
      const doneOverlay=document.getElementById('surveyDoneOverlay'); if(doneOverlay) doneOverlay.remove();
      satisfaction=100; treesBuilt=0; earnedBadges=[];
      totalHomesFlooded=0; totalRoadsFlooded=0; totalPeopleImpacted=0;
      playerRoles={}; newsTreeBonus=0; newsInflation=false; newsStormBonus=false;
      selectedCityType='coastal';
      const nb=document.getElementById('newsBanner'); if(nb) nb.style.display='none'; // #newsBanner doesn't exist in the current markup, guarded so this can't crash the rest of the reset
      document.getElementById('forecastBanner').style.display='none';
      document.getElementById('roleBadge').style.display='none';
      document.getElementById('impactDisplay').style.display='none';
      resultsSubmitted = false;  // reset for new game
      document.getElementById('sheetsStatusStrip').style.display='none';
      document.getElementById('resultsScreen').style.display='none';
      document.getElementById('gameContainer').style.display='none';
      document.getElementById('playerList').style.display='none';
      document.getElementById('consentScreen').style.display='none';
      document.getElementById('playerSetup').style.display='block'; // consent (single-device mode) is re-asked on next submit, see the playerForm handler
      document.body.classList.remove('game-active');
      for(let i=1;i<=4;i++) document.getElementById(`player${i}`).value='';
      document.getElementById('phaseTitle').innerHTML='<h2>Vote on Protection</h2><span class="round-indicator">Round <span id="roundCounter">1</span>/4</span>';
      document.getElementById('protectionOptions').style.display='grid';
      document.getElementById('diceArea').style.display='none';
      document.getElementById('diceModal').style.display='none';
      document.getElementById('votingStatus').style.display='none'; document.getElementById('votingStatus').innerHTML='';
      const dice1=document.getElementById('dice1'); const dice2=document.getElementById('dice2');
      dice1.querySelector('.weather-icon').textContent='🎲'; dice1.querySelector('.weather-text').textContent='Tap to roll';
      dice2.querySelector('.weather-icon').textContent='🎲'; dice2.querySelector('.weather-text').textContent='Tap to roll';
      unlockDiceCards();
      clearInterval(timer);
    }

    // ══════════════════════════════════════════════════════════════
    // SURVEY ENGINE
    // ══════════════════════════════════════════════════════════════
    const surveyQuestions=[
      {id:'q1',question:'Which protection strategy was most effective overall for your city during this game?',icon:'🛡️',options:[{label:'Sandbags',value:'sandbags'},{label:'Trees & Parks',value:'trees'},{label:'Flood Wall',value:'wall'},{label:'The most effective strategy depended on the round or situation.',value:'mixed'}]},
      {id:'q2',question:'Which statement best describes how compound-flooding rounds affected your team?',icon:'⚡',options:[{label:'They caused more damage than we expected.',value:'surprised'},{label:'Our earlier planning and protection choices reduced their effects.',value:'prepared'},{label:'They placed greater pressure on our available budget.',value:'budget_hit'},{label:"They had little noticeable effect on our team's outcomes.",value:'no_diff'}]},
      {id:'q3',question:"Which statement best describes how the sea-level-rise event influenced your view of your team's earlier decisions?",icon:'🌊',options:[{label:'Some earlier protection choices were no longer sufficient for the higher coastal flood threat.',value:'regret'},{label:'Our team adjusted its strategy in response to the changing conditions.',value:'adapted'},{label:'The event showed that long-term environmental changes can require earlier plans to be updated.',value:'insight'},{label:'Sea-level rise had little noticeable influence on our decisions.',value:'no_impact'}]},
      {id:'q4',question:'Which statement best reflects your view of the flood-wall maintenance decision in the game?',icon:'🔧',options:[{label:'Paying for maintenance was worthwhile because it kept the Flood Wall at full strength.',value:'pay'},{label:'Skipping maintenance was reasonable because preserving the remaining budget was more important than maintaining full wall protection.',value:'skip'},{label:'The best decision depended on the available budget, expected flood risks, and possible consequences.',value:'depends'},{label:'Cities should plan and reserve funding for future infrastructure-maintenance needs.',value:'fund'}]},
      {id:'q5',question:'Based on your experience in the game, how should cities consider nature-based measures relative to structural measures such as flood walls?',icon:'🌳',options:[{label:'Cities should give greater priority to nature-based measures because they can provide multiple community benefits.',value:'prefer_nature'},{label:'Cities should generally use a combination of nature-based and structural measures.',value:'equal'},{label:'Cities should give greater priority to structural measures when they provide stronger direct protection.',value:'prefer_wall'},{label:"No single approach should always receive priority; the appropriate choice should be determined by the city's flood risks, physical setting, budget, and community needs.",value:'context'}]},
    ];
    let surveyResponses={}, surveyPlayerQueue=[], surveyCurrentPlayer=null, surveyCurrentQIdx=0;
    const SURVEY_PLAYER_EMOJIS=['🦸','🦹','🧑‍🚒','🧑‍🔬'];

    // Must match vote.js's likertQuestions/LIKERT_LABELS exactly, same
    // duplication pattern already used for surveyQuestions above, since
    // this page and vote.html don't share a script include.
    const likertQuestions=[
      {id:'l1',text:'Sea-level rise poses a serious risk to many coastal communities.'},
      {id:'l2',text:'Repeated small floods can create substantial costs over time.'},
      {id:'l3',text:'Investing in flood protection before a major flood occurs can be worthwhile.'},
      {id:'l4',text:"Nature-based measures, such as wetlands, trees, and parks, can be an important part of a city's flood-protection strategy."},
      {id:'l5',text:'Maintaining flood-protection infrastructure is important for keeping it effective.'},
      {id:'l6',text:'Residents, community organizations, and local governments can work together to reduce community flood risk.'}
    ];
    const LIKERT_LABELS=['Strongly disagree','Disagree','Neutral','Agree','Strongly agree'];

    // Scratch object for whichever single player is currently answering
    // Likert items (pre- or post-game), pass-the-device means only one
    // player is ever mid-answer at a time, same as the existing 5-question
    // survey engine already assumes via surveyCurrentPlayer.
    let hostLikertSelections={};
    function renderHostLikertItems(containerId){
      document.getElementById(containerId).innerHTML=likertQuestions.map(q=>`
        <div class="likert-item">
          <p>${q.text}</p>
          <div class="likert-row">
            ${LIKERT_LABELS.map((label,i)=>`<button type="button" class="likert-btn" data-q="${q.id}" onclick="selectHostLikert('${containerId}','${q.id}',${i+1},this)">${label}</button>`).join('')}
          </div>
          <button type="button" class="likert-skip-btn" data-q="${q.id}" onclick="skipHostLikert('${containerId}','${q.id}',this)">Prefer not to answer</button>
        </div>
      `).join('');
    }
    function selectHostLikert(containerId,qId,value,btnEl){
      hostLikertSelections[qId]=value;
      document.querySelectorAll(`#${containerId} .likert-btn[data-q="${qId}"]`).forEach(b=>b.classList.remove('selected'));
      btnEl.classList.add('selected');
      const skipBtn=document.querySelector(`#${containerId} .likert-skip-btn[data-q="${qId}"]`);
      if(skipBtn) skipBtn.classList.remove('selected');
    }
    function skipHostLikert(containerId,qId,btnEl){
      delete hostLikertSelections[qId]; // omit entirely, logged as missing, not a default
      document.querySelectorAll(`#${containerId} .likert-btn[data-q="${qId}"]`).forEach(b=>b.classList.remove('selected'));
      btnEl.classList.add('selected');
    }

    // ── Pre-game survey (pass-the-device, single-device mode only) ──
    // Same 6 Likert items students get on their own device in classroom
    // mode, asked here once per player right after roles are assigned,
    // before round 1, mirrors the existing post-game survey queue below.
    let preSurveyPlayerQueue=[], preSurveyCurrentPlayer=null, preSurveyResponses={};

    function startPreSurvey(){
      preSurveyPlayerQueue=[...players]; preSurveyResponses={};
      players.forEach(p=>{ preSurveyResponses[p]={}; });
      advancePreSurveyPlayer();
    }
    function advancePreSurveyPlayer(){
      if(preSurveyPlayerQueue.length===0){
        document.getElementById('preSurveyScreen').style.display='none';
        document.getElementById('instructionsModal').style.display='block';
        return;
      }
      preSurveyCurrentPlayer=preSurveyPlayerQueue.shift();
      showPreSurveyScreen();
    }
    function showPreSurveyScreen(){
      const playerIdx=players.indexOf(preSurveyCurrentPlayer);
      const overlay=document.getElementById('preSurveyDoneOverlay'); if(overlay) overlay.remove();
      document.getElementById('preSurveyPlayerHeader').style.display='';
      document.getElementById('preSurveyCard').style.display='';
      document.getElementById('preSurveyPlayerEmoji').textContent=SURVEY_PLAYER_EMOJIS[playerIdx]||'🦸';
      document.getElementById('preSurveyPlayerName').textContent=preSurveyCurrentPlayer;
      const remaining=preSurveyPlayerQueue.length;
      document.getElementById('preSurveyPlayerSub').textContent=remaining>0?`${remaining} player${remaining>1?'s':''} will answer after you`:'You\'re the last player!';
      document.getElementById('preSurveyError').textContent='';
      hostLikertSelections={};
      renderHostLikertItems('preLikertContainer');
      document.getElementById('preSurveyScreen').style.display='block';
    }
    async function submitPreSurveyForHost(){
      const errEl=document.getElementById('preSurveyError');
      errEl.textContent='';
      // Any or all items may be left blank, answering is voluntary.
      preSurveyResponses[preSurveyCurrentPlayer]=Object.assign({},hostLikertSelections);
      // Fire-and-forget, NOT awaited, same reasoning as
      // startSingleDeviceGameAfterConsent()'s room-creation call: this is
      // a per-player Apps Script round-trip that shouldn't block the UI
      // from advancing to the next player/question while it's in flight.
      if(classroomRoomCode){
        const capturedPlayer=preSurveyCurrentPlayer, capturedResponses=hostLikertSelections;
        (async()=>{
          try{
            const url=GOOGLE_SCRIPT_URL+'?action=submitPreSurvey&code='+classroomRoomCode
                    +'&player='+encodeURIComponent(capturedPlayer)
                    +'&responses='+encodeURIComponent(JSON.stringify(capturedResponses));
            await fetch(url,{method:'GET'});
          } catch(e){ console.warn('submitPreSurveyForHost failed', e); }
        })();
      }
      showPreSurveyDone();
    }
    function showPreSurveyDone(){
      if(preSurveyPlayerQueue.length===0){ advancePreSurveyPlayer(); return; }
      const nextPlayer=preSurveyPlayerQueue[0];
      document.getElementById('preSurveyPlayerHeader').style.display='none';
      document.getElementById('preSurveyCard').style.display='none';
      const oldOverlay=document.getElementById('preSurveyDoneOverlay'); if(oldOverlay) oldOverlay.remove();
      const overlay=document.createElement('div');
      overlay.id='preSurveyDoneOverlay';
      overlay.innerHTML=`<div style="text-align:center;padding:16px 0;"><div style="font-size:3em;margin-bottom:10px;">✅</div><div style="font-family:'Fredoka One',cursive;color:white;font-size:1.4em;margin-bottom:8px;">${preSurveyCurrentPlayer}, done!</div><div style="color:rgba(255,255,255,0.7);font-size:0.88em;margin-bottom:24px;">Pass the device to <strong style="color:white;">${nextPlayer}</strong></div><button onclick="this.disabled=true;advancePreSurveyPlayer()" style="background:linear-gradient(135deg,#1565c0,#0d47a1);color:white;border:none;border-radius:16px;padding:14px 28px;font-family:'Fredoka One',cursive;font-size:1.1em;cursor:pointer;box-shadow:0 4px 16px rgba(21,101,192,0.4);">I'm ${nextPlayer}, Ready! →</button></div>`;
      document.getElementById('preSurveyWrapper').appendChild(overlay);
    }

    // ── Post-game Likert prefix (pass-the-device, single-device mode
    // only), shown per player before their existing 5-question survey
    // below; both submit together in one action=submitSurvey call once the
    // player finishes the 5 questions (see advanceSurveyQuestion below).
    let postLikertByPlayer={};
    function showPostLikertScreen(){
      const playerIdx=players.indexOf(surveyCurrentPlayer);
      document.getElementById('postLikertPlayerEmoji').textContent=SURVEY_PLAYER_EMOJIS[playerIdx]||'🦸';
      document.getElementById('postLikertPlayerName').textContent=surveyCurrentPlayer;
      document.getElementById('postLikertError').textContent='';
      hostLikertSelections={};
      renderHostLikertItems('postLikertContainer');
      document.getElementById('postLikertScreen').style.display='block';
    }
    function continueFromPostLikert(){
      // Any or all items may be left blank, answering is voluntary.
      postLikertByPlayer[surveyCurrentPlayer]=Object.assign({},hostLikertSelections);
      document.getElementById('postLikertScreen').style.display='none';
      showSurveyScreen();
    }
    async function submitPlayerSurveyToBackend(player){
      if(!classroomRoomCode) return;
      try{
        const url=GOOGLE_SCRIPT_URL+'?action=submitSurvey&code='+classroomRoomCode
                +'&player='+encodeURIComponent(player)
                +'&responses='+encodeURIComponent(JSON.stringify(surveyResponses[player]||{}))
                +'&likert='+encodeURIComponent(JSON.stringify(postLikertByPlayer[player]||{}));
        await fetch(url,{method:'GET'});
      } catch(e){ console.warn('submitPlayerSurveyToBackend failed', e); }
    }

    function startSurveyFromResults(){
      if(classroomMode){ classroomStartSurveyWait(); return; }
      document.getElementById('resultsScreen').style.display='none';
      startSurvey();
    }

    // ── Classroom Mode: reflection survey collected from student devices ──
    let classroomSurveyPollTimer=null;

    function classroomStartSurveyWait(){
      document.getElementById('classroomSurveyStartBtn').style.display='none';
      document.getElementById('classroomSurveyPanelCode').textContent=classroomRoomCode||'----';
      document.getElementById('classroomSurveyPanel').style.display='block';
      renderClassroomSurveyStatus({});
      clearInterval(classroomSurveyPollTimer);
      classroomSurveyPollTimer=setInterval(classroomPollSurvey,2000);
      classroomPollSurvey();
    }

    function classroomStopSurveyPolling(){
      clearInterval(classroomSurveyPollTimer);
      classroomSurveyPollTimer=null;
    }

    async function classroomPollSurvey(){
      if(!classroomRoomCode) return;
      try{
        const resp=await fetch(GOOGLE_SCRIPT_URL+'?action=roomState&code='+classroomRoomCode,{method:'GET'});
        const data=await resp.json();
        if(!data||data.status!=='ok') return;
        const responses=data.surveyResponses||{};
        renderClassroomSurveyStatus(responses);
        if(players.every(p=>Object.prototype.hasOwnProperty.call(responses,p))){
          classroomFinishSurvey(data);
        }
      } catch(e){ console.warn('classroomPollSurvey failed', e); }
    }

    function renderClassroomSurveyStatus(responses){
      const el=document.getElementById('classroomSurveyStatusList');
      if(!el) return;
      el.innerHTML=players.map(p=>{
        const done=Object.prototype.hasOwnProperty.call(responses,p);
        return `<div class="classroom-vote-row">${done?'✅':'⏳'} ${p}</div>`;
      }).join('');
    }

    function classroomFinishSurvey(roomData){
      classroomStopSurveyPolling();
      // Keep the full room snapshot, buildGameResultsPayload() pulls
      // preSurveyResponses/postLikert/advisorCalls out of it below.
      classroomFinalRoomSnapshot = roomData || {};
      const responses = classroomFinalRoomSnapshot.surveyResponses || {};
      surveyResponses={};
      players.forEach(p=>{ surveyResponses[p]=responses[p]||{}; });
      document.getElementById('resultsScreen').style.display='none';
      buildSurveyResultsScreen();
      document.getElementById('surveyResultsScreen').style.display='block';
      window.scrollTo(0,0);
      classroomPublishPhase(roundCount,'ended');
    }

    async function classroomForceFinishSurvey(){
      try{
        const resp=await fetch(GOOGLE_SCRIPT_URL+'?action=roomState&code='+classroomRoomCode,{method:'GET'});
        const data=await resp.json();
        classroomFinishSurvey(data && data.status==='ok' ? data : {});
      } catch(e){ classroomFinishSurvey({}); }
    }
    function startSurvey(){
      surveyPlayerQueue=[...players]; surveyResponses={};
      players.forEach(p=>{ surveyResponses[p]={}; });
      advanceSurveyPlayer();
    }
    function advanceSurveyPlayer(){
      if(surveyPlayerQueue.length===0){ document.getElementById('surveyScreen').style.display='none'; buildSurveyResultsScreen(); document.getElementById('surveyResultsScreen').style.display='block'; window.scrollTo(0,0); return; }
      surveyCurrentPlayer=surveyPlayerQueue.shift(); surveyCurrentQIdx=0; showPostLikertScreen();
    }
    function showSurveyScreen(){
      const playerIdx=players.indexOf(surveyCurrentPlayer);
      const overlay=document.getElementById('surveyDoneOverlay'); if(overlay) overlay.remove();
      document.getElementById('surveyPlayerHeader').style.display='';
      ['surveyQNum','surveyQuestion','surveyOptions'].forEach(id=>{ document.getElementById(id).style.display=''; });
      document.getElementById('surveyPlayerEmoji').textContent=SURVEY_PLAYER_EMOJIS[playerIdx]||'🦸';
      document.getElementById('surveyPlayerName').textContent=surveyCurrentPlayer;
      const remaining=surveyPlayerQueue.length;
      document.getElementById('surveyPlayerSub').textContent=remaining>0?`${remaining} player${remaining>1?'s':''} will answer after you`:'You\'re the last player!';
      document.getElementById('surveyScreen').style.display='block';
      renderSurveyQuestion();
    }
    function renderSurveyQuestion(){
      const q=surveyQuestions[surveyCurrentQIdx]; const total=surveyQuestions.length;
      const dotsEl=document.getElementById('surveyDots');
      dotsEl.innerHTML=surveyQuestions.map((_,i)=>{ const ans=surveyResponses[surveyCurrentPlayer]?.[surveyQuestions[i].id]; let cls='survey-dot'; if(i<surveyCurrentQIdx) cls+=ans?' answered':' skipped'; else if(i===surveyCurrentQIdx) cls+=' current'; return `<div class="${cls}"></div>`; }).join('');
      document.getElementById('surveyQNum').textContent=`${q.icon}  Question ${surveyCurrentQIdx+1} of ${total}`;
      document.getElementById('surveyQuestion').textContent=q.question;
      const letters=['A','B','C','D'], optColors=['#72383D','#77836A','#55707E','#9A7B5F']; // frozen LUXE, excluded survey screen
      document.getElementById('surveyOptions').innerHTML=q.options.map((opt,i)=>`<button class="survey-option" onclick="selectSurveyOption('${q.id}','${opt.value}',this)" style="--opt-color:${optColors[i]};"><span class="opt-letter">${letters[i]}</span>${opt.label}</button>`).join('');
      const card=document.getElementById('surveyCard'); card.style.opacity='0'; card.style.transform='translateY(16px)';
      requestAnimationFrame(()=>{ card.style.transition='opacity 0.3s ease,transform 0.3s ease'; card.style.opacity='1'; card.style.transform='translateY(0)'; });
    }
    function selectSurveyOption(qId,value,btnEl){
      document.querySelectorAll('#surveyOptions .survey-option').forEach(b=>b.classList.remove('selected'));
      btnEl.classList.add('selected');
      surveyResponses[surveyCurrentPlayer][qId]=value;
      setTimeout(()=>advanceSurveyQuestion(),600);
    }
    function skipSurveyQuestion(){ const q=surveyQuestions[surveyCurrentQIdx]; delete surveyResponses[surveyCurrentPlayer][q.id]; advanceSurveyQuestion(); }
    function advanceSurveyQuestion(){ surveyCurrentQIdx++; if(surveyCurrentQIdx>=surveyQuestions.length){ document.getElementById('surveyScreen').style.display='none'; submitPlayerSurveyToBackend(surveyCurrentPlayer); showPlayerSurveyDone(); } else { renderSurveyQuestion(); } }
    function showPlayerSurveyDone(){
      if(surveyPlayerQueue.length===0){ advanceSurveyPlayer(); return; }
      const nextPlayer=surveyPlayerQueue[0];
      document.getElementById('surveyScreen').style.display='block';
      document.getElementById('surveyDots').innerHTML='';
      document.getElementById('surveyPlayerHeader').style.display='none';
      ['surveyQNum','surveyQuestion','surveyOptions'].forEach(id=>{ document.getElementById(id).style.display='none'; });
      const oldOverlay=document.getElementById('surveyDoneOverlay'); if(oldOverlay) oldOverlay.remove();
      const overlay=document.createElement('div');
      overlay.id='surveyDoneOverlay';
      overlay.innerHTML=`<div style="text-align:center;padding:16px 0;"><div style="font-size:3em;margin-bottom:10px;">✅</div><div style="font-family:'Fredoka One',cursive;color:white;font-size:1.4em;margin-bottom:8px;">${surveyCurrentPlayer}, done!</div><div style="color:rgba(255,255,255,0.7);font-size:0.88em;margin-bottom:24px;">Pass the device to <strong style="color:white;">${nextPlayer}</strong></div><button onclick="advanceSurveyPlayer()" style="background:linear-gradient(135deg,#1565c0,#0d47a1);color:white;border:none;border-radius:16px;padding:14px 28px;font-family:'Fredoka One',cursive;font-size:1.1em;cursor:pointer;box-shadow:0 4px 16px rgba(21,101,192,0.4);">I'm ${nextPlayer}, Ready! →</button></div>`;
      document.getElementById('surveyCard').appendChild(overlay);
    }

    // ── Build survey results screen, submits to Google Sheets here ──
    function buildAIInsights() {
      const advisorLogs = llmLog.filter(l => l.type === 'advisor');
      const chatLogs = llmLog.filter(l => l.type === 'chat');
      let alignedCount = 0, totalCheckable = 0;
      advisorLogs.forEach(l => {
        const pVotes = (playerLog[l.player]?.votes) || [];
        const roundVote = pVotes.find(v => v.round === l.round);
        if (!roundVote) return;
        totalCheckable++;
        const advice = (l.answer || '').toLowerCase();
        const choiceWords = { sandbags:['sandbag'], trees:['tree','park'], wall:['wall'] };
        const words = choiceWords[roundVote.choice] || [];
        if (words.some(w => advice.includes(w))) alignedCount++;
      });
      const alignPct = totalCheckable > 0 ? Math.round(alignedCount/totalCheckable*100) : null;
      const perPlayer = players.map(p => ({
        player: p,
        advisor: advisorLogs.filter(l => l.player === p).length,
        chat: chatLogs.filter(l => l.player === p).length
      }));
      return { totalAdvisorConsults: advisorLogs.length, totalChatQuestions: chatLogs.length, alignPct, totalCheckable, perPlayer };
    }

    // ── Build survey results screen, submits to Google Sheets here ──
    function buildSurveyResultsScreen(){
      // Store survey data
      players.forEach(p=>{ if(playerLog[p]) playerLog[p].surveyResponses=surveyResponses[p]||{}; });

      // ── Submit to Google Sheets (fires once, after survey complete) ──
      submitResultsToGoogleSheet();

      const ct=cityTypes[selectedCityType];
      const startBudget=ct.startBudget;
      const totalDamage=teamRoundLog.reduce((s,r)=>s+r.damage,0);
      const date=gameStartTime?gameStartTime.toLocaleDateString():new Date().toLocaleDateString();
      document.getElementById('srsPrintMeta').textContent=`${date} · ${ct.name} · Players: ${players.join(', ')} · Final Budget: $${sharedBudget} · Satisfaction: ${satisfaction}/100`;
      let outcomeText=sharedBudget>=startBudget*0.5?'🌟 Strong outcome, city well protected':sharedBudget>=startBudget*0.25?'✅ City survived all four flood seasons':sharedBudget>0?'⚠️ City survived but resources nearly gone':'🚨 Budget depleted, floods overwhelmed defenses';
      document.getElementById('srsGameSummary').innerHTML=`<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;"><div style="font-size:2.5em;">${ct.icon}</div><div style="flex:1;min-width:160px;"><div style="font-family:'Fredoka One',cursive;font-size:1.2em;margin-bottom:4px;">${ct.name}, ${outcomeText}</div><div style="font-size:0.8em;opacity:0.8;">${date} · ${players.length} players · ${teamRoundLog.filter(r=>r.isCompound).length}/4 compound floods · Trees built ${treesBuilt}×</div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;min-width:200px;"><div style="text-align:center;background:rgba(255,255,255,0.15);border-radius:10px;padding:8px 4px;"><div style="font-family:'Fredoka One',cursive;font-size:1.4em;">$${sharedBudget}</div><div style="font-size:0.65em;opacity:0.8;">Budget left</div></div><div style="text-align:center;background:rgba(255,255,255,0.15);border-radius:10px;padding:8px 4px;"><div style="font-family:'Fredoka One',cursive;font-size:1.4em;">${satisfaction}</div><div style="font-size:0.65em;opacity:0.8;">Satisfaction</div></div><div style="text-align:center;background:rgba(255,255,255,0.15);border-radius:10px;padding:8px 4px;"><div style="font-family:'Fredoka One',cursive;font-size:1.4em;">$${totalDamage}</div><div style="font-size:0.65em;opacity:0.8;">Total damage</div></div></div></div>`;
      function gradeScore(score,t){ if(score>=t[0])return['A','rg-A']; if(score>=t[1])return['B','rg-B']; if(score>=t[2])return['C','rg-C']; if(score>=t[3])return['D','rg-D']; return['F','rg-F']; }
      const[bG,bC]=gradeScore(sharedBudget/startBudget*100,[70,45,20,5]);
      const[sG,sC]=gradeScore(satisfaction,[80,60,40,20]);
      const[pG,pC]=gradeScore(adaptationValue,[20,12,6,2]);
      const[dG,dC]=gradeScore(100-Math.min(100,totalDamage*1.2),[75,55,35,15]);
      const clim=seaLevelRiseHappened&&sharedBudget>startBudget*0.25?80:seaLevelRiseHappened?50:70;
      const[cG,cC]=gradeScore(clim,[75,55,40,20]);
      document.getElementById('srsGradesGrid').innerHTML=`<div class="rs-grade-cell" style="background:#f8fbff;"><div class="rs-grade-letter ${bC}">${bG}</div><div class="rs-grade-label">💰 Budget</div></div><div class="rs-grade-cell" style="background:#f8fbff;"><div class="rs-grade-letter ${sC}">${sG}</div><div class="rs-grade-label">😊 Satisfaction</div></div><div class="rs-grade-cell" style="background:#f8fbff;"><div class="rs-grade-letter ${pC}">${pG}</div><div class="rs-grade-label">🛡️ Protection</div></div><div class="rs-grade-cell" style="background:#f8fbff;"><div class="rs-grade-letter ${dC}">${dG}</div><div class="rs-grade-label">🌊 Damage</div></div><div class="rs-grade-cell" style="background:#f8fbff;"><div class="rs-grade-letter ${cC}">${cG}</div><div class="rs-grade-label">🌍 Climate</div></div>`;
      const letters=['A','B','C','D'], optColors=['var(--garnet)','var(--emerald)','var(--sapphire)','var(--amethyst)'];
      const ai = buildAIInsights();
      const aiEl = document.getElementById('srsAIInsights');
      if (aiEl) {
        aiEl.innerHTML = `
          <h2 style="font-family:'Fredoka One',cursive;color:#0d47a1;margin:0 0 14px;font-size:1.2em;">🤖 AI Usage &amp; Impact</h2>
          <div class="metrics-grid">
            <div class="metric-card"><div class="metric-val">${ai.totalAdvisorConsults}</div><div class="metric-lbl">Science Advisor Tips Shown</div></div>
            <div class="metric-card"><div class="metric-val">${ai.totalChatQuestions}</div><div class="metric-lbl">Chat Questions Asked</div></div>
            <div class="metric-card ${ai.alignPct !== null && ai.alignPct >= 50 ? 'good' : ''}">
              <div class="metric-val">${ai.alignPct !== null ? ai.alignPct + '%' : '-'}</div>
              <div class="metric-lbl">Advice-to-Decision Match<br><small>(${ai.totalCheckable} consults checked)</small></div>
            </div>
          </div>
          <h3 style="color:#1565c0;font-size:0.95em;margin:14px 0 8px;">Per-player AI engagement</h3>
          <table class="decision-log-table">
            <thead><tr><th>Player</th><th>Advisor tips seen</th><th>Chat questions asked</th></tr></thead>
            <tbody>${ai.perPlayer.map(p => `<tr><td>${p.player}</td><td>${p.advisor}</td><td>${p.chat}</td></tr>`).join('')}</tbody>
          </table>
          <p style="font-size:0.75em;color:#999;margin-top:10px;">Advice-to-decision match estimates whether a player's next vote mentioned the same protection type the AI advisor had just suggested, a rough signal, not a precise measure.</p>
        `;
      }
      // Aggregate counts only, no per-player names or chips anywhere here,
      // per the "host shows aggregate/class-level stats only, never any
      // individual player's survey answers" research-privacy requirement.
      const statsEl=document.getElementById('srsClassStats');
      statsEl.innerHTML=surveyQuestions.map(q=>{ const counts={}; q.options.forEach(o=>{counts[o.value]=0;}); let skippedCount=0; players.forEach(p=>{ const ans=surveyResponses[p]?.[q.id]; if(ans&&counts[ans]!==undefined) counts[ans]++; else skippedCount++; }); const total=players.length; const barsHTML=q.options.map((opt,i)=>{ const n=counts[opt.value]||0; const pct=total>0?Math.round(n/total*100):0; return `<div class="stat-bar-row"><div class="stat-bar-label"><span><strong>${letters[i]}.</strong> ${opt.label}</span><span style="font-weight:700;color:${optColors[i]};margin-left:8px;">${n}/${total}</span></div><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct}%;background:${optColors[i]};">${pct>=15?pct+'%':''}</div></div></div>`; }).join(''); const skipped=skippedCount>0?`<div style="font-size:0.75em;color:#aaa;margin-top:6px;">⚠️ ${skippedCount} skipped</div>`:''; return `<div class="stat-question-block srs-player-block"><h4>${q.icon} ${q.question}</h4>${barsHTML}${skipped}</div>`; }).join('');
    }

    function startNewGame(){ document.getElementById('surveyResultsScreen').style.display='none'; resetGame(); }

    // ── Compound interaction data ────────────────────────────────
    const compoundInteractions={
      "Storm Surge+Heavy Rain":{txt:"Storm surge blocks drainage outlets, so heavy rain has nowhere to go, water backs up from both directions at once.",amplify:true},
      "Storm Surge+River Overflow":{txt:"Ocean surge pushes against river mouths, preventing rivers from draining. This backs up flow inland, doubling the flood source.",amplify:true},
      "Storm Surge+Thunderstorm":{txt:"Storm surge raises the coastal baseline; any extra rain from a thunderstorm immediately adds to already-flooded streets.",amplify:true},
      "Storm Surge+High Tide":{txt:"High tide raises the sea level right as surge arrives, the surge rides on top of an already elevated ocean, reaching further inland.",amplify:true},
      "Heavy Rain+River Overflow":{txt:"Rain saturates soils upstream so rivers can absorb nothing more, rainfall directly becomes river flow, spiking levels far faster than either alone.",amplify:true},
      "Heavy Rain+High Tide":{txt:"High tide prevents coastal drainage just as heavy rain falls, water cannot drain seaward, pooling across low-lying areas.",amplify:true},
      "Thunderstorm+River Overflow":{txt:"Sudden intense rainfall on a saturated watershed sends a flash surge into already-swollen rivers.",amplify:true},
      "Thunderstorm+High Tide":{txt:"Storm runoff hits coastal areas exactly when high tide blocks drainage, flash flooding meets backed-up tidal water.",amplify:true},
      "River Overflow+High Tide":{txt:"High tide reduces the river gradient to sea, slowing river flow and causing water to back up well inland beyond normal flood zones.",amplify:true},
      "Light Rain+Storm Surge":{txt:"Light rain alone is minor, but it pre-saturates soils and fills drainage before surge arrives, making surge impact worse.",amplify:false},
      "Light Rain+Heavy Rain":{txt:"Two rain events in close succession, the second arrives on already saturated ground, with no capacity left to absorb it.",amplify:false},
      "Light Rain+River Overflow":{txt:"Persistent light rain keeps topping up river levels, preventing them from receding between events.",amplify:false},
      "Light Rain+High Tide":{txt:"Even small amounts of rain cannot drain during high tide, slowly building up in urban areas.",amplify:false},
      "Light Rain+Thunderstorm":{txt:"Light rain saturates drainage ahead of a thunderstorm, reducing capacity right when it is needed most.",amplify:false},
    };
    function getInteractionKey(w1,w2){ const clean=w=>w.replace(/[\u{1F000}-\u{1FFFF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|\uFE0F|\s+$/gu,'').trim(); const c1=clean(w1),c2=clean(w2); for(const k of Object.keys(compoundInteractions)){ const parts=k.split('+'); if((c1.includes(parts[0])&&c2.includes(parts[1]))||(c2.includes(parts[0])&&c1.includes(parts[1]))) return k; } return null; }

    function drawInteractionCanvas(dmg1,dmg2,compound,protection){
      const canvas=document.getElementById('interactionCanvas'); if(!canvas) return;
      canvas.width=canvas.offsetWidth||340; const ic=canvas.getContext('2d'); const W=canvas.width,H=160; canvas.height=H;
      ic.clearRect(0,0,W,H); ic.fillStyle='#fafafa'; ic.fillRect(0,0,W,H);

      const total=dmg1+dmg2+compound, maxVal=Math.max(total,10);
      const PAD=10, barH=20, barGap=6, rowGap=16, segGap=2, radius=4;
      const trackX=PAD, trackW=W-PAD*2;
      const damageColor='#ef5350', compoundColor='#ffa726', protectedColor='#43a047';
      const compact=W<260, labelFont=(compact?'bold 10px':'bold 11px')+' sans-serif', legendFont=(compact?'9px':'10px')+' sans-serif';

      function seg(x,w,y,color){
        if(w<=0.5) return;
        ic.fillStyle=color; ic.beginPath();
        if(ic.roundRect) ic.roundRect(x,y,Math.max(w,1),barH,radius); else ic.rect(x,y,Math.max(w,1),barH);
        ic.fill();
      }

      // ── Legend (always shown, three distinct meanings share the two damage bars) ──
      let y=14;
      ic.textBaseline='alphabetic'; ic.font=legendFont; ic.textAlign='left';
      let lx=PAD;
      [['Damage',damageColor],['Compound bonus',compoundColor],['Protected',protectedColor]].forEach(([label,color])=>{
        ic.fillStyle=color; ic.fillRect(lx,y-7,8,8);
        ic.fillStyle='#666'; ic.fillText(label,lx+11,y);
        lx+=11+ic.measureText(label).width+14;
      });
      y+=22;

      // ── Rows: fixed header line (label + value) above a purely-visual bar ──
      function row(label,valueText,drawBar){
        ic.font=labelFont; ic.textAlign='left'; ic.fillStyle='#333'; ic.fillText(label,PAD,y);
        ic.textAlign='right'; ic.fillText(valueText,W-PAD,y);
        const barY=y+barGap;
        drawBar(barY);
        y=barY+barH+rowGap;
      }

      row('Event 1','$'+dmg1,barY=>{
        seg(trackX,(dmg1/maxVal)*trackW,barY,damageColor);
      });

      row('Event 2', compound>0?('$'+dmg2+'  +$'+compound+' ⚡'):('$'+dmg2), barY=>{
        const w2=(dmg2/maxVal)*trackW;
        seg(trackX,w2,barY,damageColor);
        if(compound>0) seg(trackX+w2+segGap,(compound/maxVal)*trackW,barY,compoundColor);
      });

      row('Combined','$'+total+' threat', barY=>{
        const combW=(total/maxVal)*trackW;
        const protW=Math.min((protection/maxVal)*trackW,combW);
        if(protW>=combW-0.5){ seg(trackX,combW,barY,protectedColor); return; }
        seg(trackX,protW,barY,protectedColor);
        const remX=trackX+protW+(protW>0.5?segGap:0);
        seg(remX,combW-(remX-trackX),barY,damageColor);
      });
    }

    function showCompoundViz(w1,w2){
      const sev1=weatherSeverity[w1]||0,sev2=weatherSeverity[w2]||0;
      // isCompound now uses the shared cross-category rule (spec §5) instead
      // of "any two different weather labels", two coastal hazards (e.g.
      // Storm Surge + High Tide) are no longer compound here either.
      // NOTE: dmg1/dmg2/total/afterProt below stay a simplified same-formula
      // preview (not the hazard-specific engine output from showResults())
      //, reconciling this popup's numbers with the real per-category
      // outcome is results-popup-extension work (Phase 2, spec §25), not
      // this pass's hazard-category/compound-rule fix.
      const dmg1=sev1*3,dmg2=sev2*3,isCompound=isCompoundHazard(w1,w2),compound=isCompound?GAME_CONFIG.compound.addedDamage:0,total=dmg1+dmg2+compound,afterProt=Math.max(0,total-adaptationValue);
      document.getElementById('cvIcon1').textContent=weatherIcons[w1]||'🌊';
      document.getElementById('cvIcon2').textContent=weatherIcons[w2]||'🌊';
      document.getElementById('cvName1').textContent=w1.replace(/[^\w\s]/gu,'').trim();
      document.getElementById('cvName2').textContent=w2.replace(/[^\w\s]/gu,'').trim();
      document.getElementById('cvSev1').textContent='Severity '+sev1+'/9';
      document.getElementById('cvSev2').textContent='Severity '+sev2+'/9';
      document.getElementById('cvDmg1').textContent='$'+dmg1+' damage';
      document.getElementById('cvDmg2').textContent='$'+dmg2+' damage';
      document.getElementById('cvIndividual').textContent='$'+(dmg1+dmg2);
      document.getElementById('cvCompoundVal').textContent=isCompound?'+$10':'+$0';
      document.getElementById('cvCompoundLabel').textContent=isCompound?'⚡ Compound Bonus':'No Compound';
      document.getElementById('cvCombined').textContent='$'+total;
      document.getElementById('cvAfterProt').textContent='$'+afterProt+' damage';
      const badge=document.getElementById('cvBadge');
      if(isCompound){badge.textContent='⚡ COMPOUND FLOOD';badge.className='cv-badge';document.getElementById('cvConnectorLabel').textContent='AMPLIFIES';}
      else{badge.textContent='SAME EVENT ×2';badge.className='cv-badge single';document.getElementById('cvConnectorLabel').textContent='REPEATS';}
      const key=getInteractionKey(w1,w2),explainEl=document.getElementById('cvExplain');
      if(isCompound&&key&&compoundInteractions[key]){const info=compoundInteractions[key];const ampWord=info.amplify?'⚡ <strong>Amplifying:</strong>':'🔗 <strong>Contributing:</strong>';explainEl.innerHTML=ampWord+' '+info.txt;}
      else if(isCompound){explainEl.innerHTML='⚡ <strong>Compound effect:</strong> Two different hazards striking together overwhelm defenses designed for only one, adding +$10 extra damage.';}
      else{explainEl.innerHTML='🔁 <strong>Same event twice:</strong> No compound bonus this time, but double severity means the total damage is still significant.';}
      setTimeout(()=>drawInteractionCanvas(dmg1,dmg2,compound,adaptationValue),80);
    }
    function hideCompoundViz(){ const modal=document.getElementById('interactionModal'); if(modal) modal.style.display='none'; }

    // ── Cross-section SVG engine ─────────────────────────────────
    const roundHistory=[];
    const cityCanvas=document.getElementById('cityCanvas');
    const ctx=cityCanvas?cityCanvas.getContext('2d'):{clearRect:()=>{}};
    let floodLevel=0,floodTarget=0,floodAnim=null,builtAdaptations=[];
    function resizeCityCanvas(){}
    const WEATHER_MAP={
      'Storm Surge 🌊':{pillId:'pill-surge',zone:'coastal',cloud:'csCoastalCloud',rain:'csCoastalWaves'},
      'High Tide 🌓':{pillId:'pill-tide',zone:'coastal',cloud:'csCoastalCloud',rain:null},
      'Heavy Rain 🌧️':{pillId:'pill-rain',zone:'inland',cloud:'csUplandCloud',rain:'csUplandRain'},
      'Light Rain 🌦️':{pillId:'pill-lightrain',zone:'inland',cloud:'csMidCloud',rain:'csMidRain'},
      'Thunderstorm ⛈️':{pillId:'pill-thunder',zone:'inland',cloud:'csMidCloud',rain:'csMidRain'},
      'River Overflow 🌊':{pillId:'pill-river',zone:'inland',cloud:'csUplandCloud',rain:'csUplandRain'},
    };
    const ALL_PILLS=['pill-surge','pill-tide','pill-rain','pill-lightrain','pill-river','pill-thunder','pill-compound','pill-slr'];
    let svgFloodLevel=0,svgFloodTarget=0,svgFloodRaf=null,wavePhase=0,waveRafActive=false,lightningActive=false;
    function showPill(id,delayMs){ setTimeout(()=>{ const el=document.getElementById(id); if(el) el.classList.add('show'); },delayMs); }
    function hidePill(id){ const el=document.getElementById(id); if(el) el.classList.remove('show'); }
    function hideAllPills(){ ALL_PILLS.forEach(hidePill); }
    function setSkyStorm(intensity){ const el=document.getElementById('csSun'); const sky=document.getElementById('csSkyBg'); if(!el||!sky) return; el.style.opacity=Math.max(0,1-intensity*1.2); const r=Math.round(135-intensity*80),g=Math.round(206-intensity*100),b=Math.round(235-intensity*90); sky.style.fill=`rgb(${r},${g},${b})`; }
    function activateWeatherVisuals(w1,w2){
      ['csCoastalCloud','csMidCloud','csUplandCloud'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.opacity='0';});
      ['csCoastalWaves','csMidRain','csUplandRain','csLightningBolt'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.opacity='0';});
      document.getElementById('csCompoundArrow').style.opacity='0';
      const weathers=[w1,w2].filter(Boolean); let totalSeverity=0;
      weathers.forEach(w=>{ const m=WEATHER_MAP[w]; if(!m) return; totalSeverity+=(weatherSeverity[w]||3); if(m.cloud){const cl=document.getElementById(m.cloud);if(cl)cl.style.opacity='1';} if(m.rain){const rl=document.getElementById(m.rain);if(rl)setTimeout(()=>{rl.style.transition='opacity 0.5s';rl.style.opacity='1';},500);} });
      if(weathers.some(w=>w.includes('Thunder'))){ startLightning(); } else { stopLightning(); }
      setSkyStorm(Math.min(1,totalSeverity/16));
      const isCompound=w1&&w2&&w1!==w2;
      if(isCompound){ const m1=WEATHER_MAP[w1],m2=WEATHER_MAP[w2]; const hasBothZones=m1&&m2&&m1.zone!==m2.zone; if(hasBothZones){ setTimeout(()=>{document.getElementById('csCompoundArrow').style.transition='opacity 0.6s';document.getElementById('csCompoundArrow').style.opacity='1';},800); } }
    }
    let _lightningTimer=null;
    function startLightning(){ lightningActive=true; function flash(){ if(!lightningActive) return; const bolt=document.getElementById('csLightningBolt'); if(bolt){bolt.style.transition='none';bolt.style.opacity='1';setTimeout(()=>{bolt.style.transition='opacity 0.15s';bolt.style.opacity='0';},80);} _lightningTimer=setTimeout(flash,1800+Math.random()*2200); } flash(); }
    function stopLightning(){ lightningActive=false; clearTimeout(_lightningTimer); const bolt=document.getElementById('csLightningBolt'); if(bolt) bolt.style.opacity='0'; }
    function animateFloodSvg(target){ svgFloodTarget=target; if(svgFloodRaf) cancelAnimationFrame(svgFloodRaf); function step(){ svgFloodLevel+=(svgFloodTarget-svgFloodLevel)*0.055; renderFloodOverlay(); if(Math.abs(svgFloodTarget-svgFloodLevel)>0.001){svgFloodRaf=requestAnimationFrame(step);}else{svgFloodLevel=svgFloodTarget;renderFloodOverlay();if(svgFloodLevel<0.01)stopWaveRaf();} } if(target>0) startWaveRaf(); svgFloodRaf=requestAnimationFrame(step); }
    function renderFloodOverlay(){ const ov=document.getElementById('csFloodOverlay'),wl=document.getElementById('csFloodWave'); if(!ov) return; if(svgFloodLevel<=0.005){ov.setAttribute('opacity','0');if(wl)wl.setAttribute('opacity','0');return;} const totalH=250,maxFloodH=90,floodH=svgFloodLevel*maxFloodH,floodY=totalH-floodH; ov.setAttribute('y',String(floodY)); ov.setAttribute('height',String(floodH)); ov.setAttribute('opacity',String(Math.min(0.88,0.2+svgFloodLevel*0.7))); if(wl){let d=`M 0 ${floodY}`; for(let x=0;x<=960;x+=7){const wy=floodY+Math.sin(x*0.038+wavePhase)*3.5+Math.sin(x*0.07+wavePhase*1.3)*1.5;d+=` L ${x} ${wy}`;} wl.setAttribute('d',d); wl.setAttribute('opacity','0.75');} }
    function startWaveRaf(){ if(waveRafActive) return; waveRafActive=true; function tick(){if(!waveRafActive) return; wavePhase+=0.065; renderFloodOverlay(); requestAnimationFrame(tick);} requestAnimationFrame(tick); }
    function stopWaveRaf(){waveRafActive=false;}
    function triggerDamageFlash(){ const fl=document.getElementById('csDamageFlash'); if(!fl) return; fl.style.transition='none'; fl.setAttribute('opacity','0.32'); setTimeout(()=>{fl.style.transition='opacity 0.7s ease';fl.setAttribute('opacity','0');},150); }
    function updateCsSvgAdaptations(){ const show=(id,on)=>{const el=document.getElementById(id);if(el)el.style.opacity=on?'1':'0';}; show('csNatureTrees',builtAdaptations.includes('trees')); show('csSandbags',builtAdaptations.includes('sandbags')); show('csFloodWall',builtAdaptations.includes('wall')); }
    function updateSlrMarker(){ const el=document.getElementById('csSlrMarker'); if(el) el.style.opacity=seaLevelRiseHappened?'1':'0'; }
    function drawCity(){ updateCsSvgAdaptations(); updateSlrMarker(); }
    function animateFlood(target){ floodLevel=target; floodTarget=target; animateFloodSvg(target); }
    // Water sits fully hidden (0) through rounds 1-2, nothing to see before
    // any flooding. Once sea level rise fires (round 3+), the resting
    // baseline between rounds permanently rises to roughly the houses'
    // foundation line (~y=193-196 of the 250-tall viewBox, house4 through
    // house1) instead of dropping back to 0, "every future flood now
    // starts higher." 0.65 puts floodY (250 - 0.65*90 = 191.5) right at
    // that foundation line.
    const FLOOD_BASELINE_AFTER_SLR = 0.65;
    function getFloodBaseline(){ return seaLevelRiseHappened ? FLOOD_BASELINE_AFTER_SLR : 0; }
    function updateCsPanel(w1,w2,damage,isCompound){ activateWeatherVisuals(w1,w2); hideAllPills(); const weathers=[w1,w2].filter(Boolean); let delay=200; weathers.forEach(w=>{const m=WEATHER_MAP[w];if(!m)return; showPill(m.pillId,delay); delay+=250;}); if(isCompound){showPill('pill-compound',delay);delay+=300;} if(seaLevelRiseHappened){showPill('pill-slr',delay);} if(damage>0) triggerDamageFlash(); }

    // ── Budget bar ─────────────────────────────────────────────────
    function updateBudgetBar(){ const pct=Math.max(0,Math.min(100,(sharedBudget/200)*100)); const fill=document.getElementById('budgetBarFill'); const label=document.getElementById('budgetBarLabel'); if(!fill) return; fill.style.width=pct+'%'; fill.style.background='var(--amethyst-grad)'; label.textContent='Budget: $'+sharedBudget+' / $200 ('+Math.round(pct)+'%)'; }

    // ── Round dots ─────────────────────────────────────────────────
    function updateRoundDots(){ for(let i=0;i<4;i++){const dot=document.getElementById('dot'+i);if(!dot)continue; dot.className='round-dot '+(i<roundCount?'done':i===roundCount?'active':'future');} }

    // ── History chart ──────────────────────────────────────────────
    function drawHistoryChart(){ const canvas=document.getElementById('historyChart'); if(!canvas||roundHistory.length===0) return; canvas.style.display='block'; canvas.width=canvas.offsetWidth||400; const hctx=canvas.getContext('2d'); const W=canvas.width,H=90;
      /* Canvas 2D fillStyle can't read CSS var() directly, so these are the
         literal values of --panel-solid/--garnet/--emerald/--on-dark(-mut)
         from css/style.css's :root, keep them in sync if the palette changes. */
      const CHART_BG='#14374D', CHART_TRACK='#0F2C3F', CHART_DMG='#C2455E', CHART_PROT='#2E9E76', CHART_TEXT='#E8F1F6', CHART_TEXT_MUT='#7FA3B8';
      hctx.clearRect(0,0,W,H); hctx.fillStyle=CHART_BG; hctx.fillRect(0,0,W,H); const n=roundHistory.length; const barW=Math.floor((W-40)/4)-6; const maxVal=80; roundHistory.forEach((r,i)=>{ const x=20+i*((W-40)/4); const dmgH=Math.min((r.damage/maxVal)*(H-25),H-25); hctx.fillStyle=dmgH>0?CHART_DMG:CHART_TRACK; hctx.fillRect(x,H-10-dmgH,barW*0.45,dmgH||2); const protH=Math.min((r.protection/maxVal)*(H-25),H-25); hctx.fillStyle=CHART_PROT; hctx.fillRect(x+barW*0.5,H-10-protH,barW*0.45,protH||2); hctx.fillStyle=CHART_TEXT_MUT; hctx.font='10px sans-serif'; hctx.textAlign='center'; hctx.fillText('R'+r.round,x+barW*0.45,H-1); }); hctx.fillStyle=CHART_DMG; hctx.fillRect(W-90,4,10,8); hctx.fillStyle=CHART_TEXT; hctx.font='9px sans-serif'; hctx.textAlign='left'; hctx.fillText('Damage',W-76,12); hctx.fillStyle=CHART_PROT; hctx.fillRect(W-90,16,10,8); hctx.fillText('Protection',W-76,24); }

    // ── Severity bar ───────────────────────────────────────────────
    function showSeverityBar(weatherName){ const sev=weatherSeverity[weatherName]||0; const pct=(sev/9)*100; const fill=document.getElementById('severityFill'); const lbl=document.getElementById('severityLabel'); const num=document.getElementById('severityNum'); if(!fill) return; if(sev<=3) fill.style.background='var(--emerald)'; else if(sev<=6) fill.style.background='var(--amethyst)'; else fill.style.background='var(--garnet)'; fill.style.width='0%'; setTimeout(()=>{fill.style.width=pct+'%';},80); lbl.textContent=sev+'/9'; num.textContent=sev; }

    // ── PATCH HOOKS ────────────────────────────────────────────────
    const _origUpdateStatus=updateStatus;
    updateStatus=function(){ _origUpdateStatus(); updateBudgetBar(); updateRoundDots(); drawCity(); drawHistoryChart(); };

    const _origShowWeatherInfo=showWeatherInfoModal;
    showWeatherInfoModal=function(weatherName){ _origShowWeatherInfo(weatherName); showSeverityBar(weatherName); };

    const _origShowResults=showResults;
    showResults=function(){
      const prevBudget=sharedBudget;
      const w1=(typeof rolledDice!=='undefined'&&rolledDice[0])||null;
      const w2=(typeof rolledDice!=='undefined'&&rolledDice[1])||null;
      const isCompound=isCompoundHazard(w1,w2);
      _origShowResults();
      const damage=prevBudget-sharedBudget;
      animateFlood(Math.max(getFloodBaseline(),Math.min(1,damage/60)));
      updateCsPanel(w1,w2,damage,isCompound);
      if(damage>0){ document.getElementById('gameContainer').classList.add('damage-flash'); setTimeout(()=>document.getElementById('gameContainer').classList.remove('damage-flash'),900); }
      roundHistory.push({round:roundCount+1,damage,protection:adaptationValue,budget:sharedBudget});
      drawHistoryChart();
    };

    const _origStartNextRound=startNextRound;
    startNextRound=function(){
      _origStartNextRound(); animateFlood(getFloodBaseline()); hideAllPills(); stopLightning(); setSkyStorm(0);
      ['csCoastalCloud','csMidCloud','csUplandCloud'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.opacity='0';});
      ['csCoastalWaves','csMidRain','csUplandRain','csLightningBolt','csCompoundArrow'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.opacity='0';});
      hideCompoundViz(); /* builtAdaptations intentionally NOT reset, persist across rounds */ drawCity(); updateBudgetBar(); updateRoundDots();
    };

    const _origFinishVoting=finishVoting;
    finishVoting=function(){ _origFinishVoting(); setTimeout(()=>{ const a=currentAdaptation.toLowerCase(); if(a.includes('sandbag')) builtAdaptations.push('sandbags'); else if(a.includes('tree')||a.includes('park')) builtAdaptations.push('trees'); else if(a.includes('wall')) builtAdaptations.push('wall'); drawCity(); },100); };

    const _origGameOver=showGameOverScreen;
    showGameOverScreen=function(){ _origGameOver(); setTimeout(drawGameOverChart, 200); };

    const _origReset=resetGame;
    resetGame=function(){ _origReset(); floodLevel=0;floodTarget=0;svgFloodLevel=0;svgFloodTarget=0;builtAdaptations=[];roundHistory.length=0;hideAllPills();stopLightning();setSkyStorm(0);['csCoastalCloud','csMidCloud','csUplandCloud','csCoastalWaves','csMidRain','csUplandRain','csCompoundArrow'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.opacity='0';});drawCity();setTimeout(()=>{updateBudgetBar();updateRoundDots();},100); };

    // Dice reveal, made more of a moment: instead of the true result
    // appearing instantly under a shake, each die cycles through random
    // weather icons like a slot machine, then lands on the real result with
    // a bounce-in pop and a glow colored by that hazard's severity (same
    // emerald/amethyst/garnet thresholds as showSeverityBar above). Dice 2
    // starts a beat after dice 1 so the two reveals feel sequential, not
    // simultaneous. rolledDice/shownWeathers etc. are still only touched
    // by _origRollDice, at the very end of the cycle, well within
    // rollBothDice()'s animation-plus-reveal buffer, so nothing downstream
    // needs to know this takes slightly longer now than a synchronous call.
    const _origRollDice=rollDice;
    const _diceCycleIcons=Object.values(weatherIcons);
    rollDice=function(num){
      const dice=document.getElementById('dice'+num);
      if(!dice){ _origRollDice(num); return; }
      const cube=dice.querySelector('.die-cube');
      const iconEl=dice.querySelector('.weather-icon');
      const textEl=dice.querySelector('.weather-text');
      const stagger=(num-1)*DICE_STAGGER_MS;
      const cycleMs=DICE_CYCLE_MS;
      setTimeout(()=>{
        dice.classList.add('rolling');
        const cycleTimer=setInterval(()=>{
          iconEl.textContent=_diceCycleIcons[Math.floor(Math.random()*_diceCycleIcons.length)];
          textEl.textContent='Rolling…';
        },90);
        setTimeout(()=>{
          clearInterval(cycleTimer);
          dice.classList.remove('rolling');
          _origRollDice(num);
          const w=preselectedHazards[num-1];
          const sev=weatherSeverity[w]||0;
          const face=Math.max(1,weatherList.indexOf(w)+1);
          if(cube){
            cube.classList.remove('die-land-1','die-land-2','die-land-3','die-land-4','die-land-5','die-land-6');
            cube.classList.add('die-land-'+face);
          }
          dice.classList.remove('sev-calm','sev-moderate','sev-severe');
          dice.classList.add(sev<=3?'sev-calm':sev<=6?'sev-moderate':'sev-severe');
          dice.classList.add('dice-reveal-pop');
          setTimeout(()=>dice.classList.remove('dice-reveal-pop'),600);
        },cycleMs);
      },stagger);
    };

    // ── Fun layer ──────────────────────────────────────────────────
    function makeRain(){ const container=document.getElementById('rainContainer'); if(!container) return; for(let i=0;i<28;i++){const drop=document.createElement('div');drop.className='raindrop';drop.style.left=Math.random()*100+'%';drop.style.height=(14+Math.random()*22)+'px';drop.style.animationDuration=(0.6+Math.random()*0.9)+'s';drop.style.animationDelay=(Math.random()*2)+'s';container.appendChild(drop);} }
    makeRain();
    function emojiBurst(x,y,emojis){ emojis.forEach((em,i)=>{const el=document.createElement('div');el.className='emoji-burst';el.textContent=em;const angle=(i/emojis.length)*Math.PI*2;const dist=60+Math.random()*60;el.style.setProperty('--ex',Math.cos(angle)*dist+'px');el.style.setProperty('--ey',Math.sin(angle)*dist-40+'px');el.style.left=(x-14)+'px';el.style.top=(y-14)+'px';document.body.appendChild(el);setTimeout(()=>el.remove(),1200);}); }
    const _origCastVote=castVote;
    castVote=function(type){ const card=document.querySelector('.protection-card:hover')||document.body; const rect=card.getBoundingClientRect(); const bursts={sandbags:['🪣','💪','👍','✨'],trees:['🌳','🍃','💚','✨'],wall:['🧱','🏗️','💪','✨']}; emojiBurst(rect.left+rect.width/2,rect.top+rect.height/2,bursts[type]||['✨']); _origCastVote(type); };
    const weatherReactions={'Light Rain 🌦️':{emojis:['😴','☕','🌂','yawn…'],msg:'Meh, just a drizzle!'},'High Tide 🌓':{emojis:['🌊','😬','🐟','oh no'],msg:'The ocean called, it wants its water back!'},'Thunderstorm ⛈️':{emojis:['⚡','😱','🌩️','BOOM!'],msg:'BOOM! Splashville got zapped!'},'Heavy Rain 🌧️':{emojis:['🌧️','😤','☔','SPLAT!'],msg:'It is absolutely BUCKETING down!'},'River Overflow 🌊':{emojis:['🏊','🦆','🐊','splash!'],msg:'The river QUIT staying in its banks!'},'Storm Surge 🌊':{emojis:['🌊','😨','🚨','RUN!'],msg:'MAYDAY! The ocean is INVADING!'}};
    function showReactionBar(w1,w2){ const bar=document.getElementById('reactionBar'); if(!bar) return; const isCompound=isCompoundHazard(w1,w2); let html=''; if(isCompound){html='<span class="reaction-emoji" style="animation-delay:0s">⚡</span><span class="reaction-emoji" style="animation-delay:0.1s">😱</span><span class="reaction-emoji" style="animation-delay:0.2s">💥</span><span class="reaction-emoji" style="animation-delay:0.3s">🌊</span><span class="reaction-emoji" style="animation-delay:0.4s">😱</span><span class="reaction-emoji" style="animation-delay:0.5s">⚡</span><br><span style="font-size:0.7em;color:var(--garnet);font-weight:700;font-family:Fredoka One,cursive;">DOUBLE TROUBLE! Compound Flood!</span>';}else{const r=weatherReactions[w1];html=(r?r.emojis:['🌊','💦','😬']).map((e,i)=>`<span class="reaction-emoji" style="animation-delay:${i*0.12}s">${e}</span>`).join('');} bar.innerHTML=html; bar.style.display='block'; }
    const _origShowCompoundViz=showCompoundViz;
    showCompoundViz=function(w1,w2){ _origShowCompoundViz(w1,w2); showReactionBar(w1,w2); };
    const _origStartNextRoundFun=startNextRound;
    startNextRound=function(){ _origStartNextRoundFun(); const bar=document.getElementById('reactionBar'); if(bar) bar.style.display='none'; };

    // Report functions (stubs kept for email button)
    function openReport(){ buildReport(); document.getElementById('reportModal').style.display='block'; }
    function closeReport(){ document.getElementById('reportModal').style.display='none'; }
    function buildReport() {
      const nav = document.getElementById('reportNav');
      const pages = document.getElementById('reportPages');
      const meta = document.getElementById('reportMeta');
      const gameDuration = gameStartTime ? Math.round((new Date() - gameStartTime) / 60000) + ' min' : 'N/A';
      meta.textContent = `${gameStartTime ? gameStartTime.toLocaleDateString() : 'Today'} · ${players.length} players · ${gameDuration} · Budget $${sharedBudget}`;
      const totalDamage = teamRoundLog.reduce((s,r) => s + r.damage, 0);
      const compoundRounds = teamRoundLog.filter(r => r.isCompound).length;
      const totalProtectionBuilt = teamRoundLog.reduce((s,r) => {
        if (!r.adaptation || r.adaptation === 'None') return s;
        const match = Object.values(protectionTypes).find(pt => pt.name === r.adaptation);
        return s + (match ? match.protection : 0);
      }, 0);
      const adaptTally = {};
      teamRoundLog.forEach(r => { if (r.adaptation && r.adaptation !== 'None') adaptTally[r.adaptation] = (adaptTally[r.adaptation] || 0) + 1; });
      const dominantStrategy = Object.keys(adaptTally).sort((a,b) => adaptTally[b]-adaptTally[a])[0] || 'None';
      nav.innerHTML = '';
      pages.innerHTML = '';
      const summaryDiv = document.createElement('div');
      summaryDiv.className = 'summary-page visible';
      summaryDiv.id = 'teamSummaryPage';
      const slrNote = seaLevelRiseHappened ? '<span style="color:var(--garnet);font-weight:bold;">⚠️ Sea Level Rise occurred (Round 3+)</span>' : '✅ No sea level rise event';
      const maintNote = maintenanceChoiceRecord ? (maintenanceChoiceRecord.choice === 'paid' ? '✅ Paid $2, full protection maintained' : `⚠️ Skipped, protection reduced by $${maintenanceChoiceRecord.protectionLost}`) : 'Not reached';
      const outcomeLabel = sharedBudget >= 100 ? ['🏆 Strong Outcome', 'var(--emerald)'] : sharedBudget >= 50 ? ['👍 Solid Performance', 'var(--sapphire)'] : sharedBudget > 0 ? ['⚠️ Resources Stretched', 'var(--amethyst)'] : ['🚨 Budget Depleted', 'var(--garnet)'];
      summaryDiv.innerHTML = `
        <h2>🏙️ Team Summary</h2>
        <div class="metrics-grid">
          <div class="metric-card ${sharedBudget >= 100 ? 'good' : sharedBudget > 0 ? 'highlight' : 'danger'}">
            <div class="metric-val">$${sharedBudget}</div><div class="metric-lbl">Final Budget Remaining<br><small>(started: $200)</small></div>
          </div>
          <div class="metric-card danger">
            <div class="metric-val">$${totalDamage}</div><div class="metric-lbl">Total Flood Damage Incurred</div>
          </div>
          <div class="metric-card ${compoundRounds > 0 ? 'danger' : 'good'}">
            <div class="metric-val">${compoundRounds}/4</div><div class="metric-lbl">Compound Flood Rounds</div>
          </div>
          <div class="metric-card">
            <div class="metric-val">${totalProtectionBuilt}</div><div class="metric-lbl">Total Protection Value Built ($)</div>
          </div>
          <div class="metric-card highlight">
            <div class="metric-val">${dominantStrategy === 'None' ? '-' : dominantStrategy.split(' ')[0]}</div><div class="metric-lbl">Dominant Strategy Chosen</div>
          </div>
          <div class="metric-card"><div class="metric-val">${players.length}</div><div class="metric-lbl">Team Size</div></div>
        </div>
        <div class="team-section">
          <h3>📋 Round-by-Round Team Log</h3>
          <table class="decision-log-table">
            <thead><tr>
              <th>Round</th><th>Events Rolled</th><th>Compound?</th>
              <th>Threat ($)</th><th>Protection ($)</th><th>Damage ($)</th>
              <th>Budget After</th><th>Adaptation Built</th>
            </tr></thead>
            <tbody>
              ${teamRoundLog.map(r => `<tr>
                <td><strong>R${r.round}</strong></td>
                <td>${r.w1.replace(/[\u{1F000}-\u{1FFFF}]/gu,'').trim()}${r.w2 !== r.w1 ? ' + ' + r.w2.replace(/[\u{1F000}-\u{1FFFF}]/gu,'').trim() : ' ×2'}</td>
                <td>${r.isCompound ? '<span class="badge-compound">YES +$10</span>' : '-'}</td>
                <td>$${r.totalThreat}</td><td>$${r.protection}</td>
                <td style="color:${r.damage > 20 ? 'var(--garnet)' : r.damage > 0 ? 'var(--amethyst)' : 'var(--emerald)'};font-weight:bold;">$${r.damage}</td>
                <td>$${r.budgetAfter}</td><td>${r.adaptation}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="team-section">
          <h3>⚙️ Key Events</h3>
          <p style="font-size:0.88em;color:var(--on-dark-soft);line-height:1.7;">
            🌊 <strong>Sea Level Rise:</strong> ${slrNote}<br>
            🔧 <strong>Maintenance Decision:</strong> ${maintNote}<br>
            🏆 <strong>Final Outcome:</strong> <span style="color:${outcomeLabel[1]};font-weight:bold;">${outcomeLabel[0]}</span>
          </p>
        </div>
        <div class="team-section">
          <h3>🗳️ Strategy Distribution (All Votes)</h3>
          ${(() => {
            const allVotes = { sandbags:0, trees:0, wall:0 };
            players.forEach(p => { (playerLog[p]?.votes || []).forEach(v => { allVotes[v.choice]++; }); });
            const total = Object.values(allVotes).reduce((a,b)=>a+b,0) || 1;
            const colors = { sandbags:'#ffa726', trees:'#66bb6a', wall:'#42a5f5' };
            return Object.entries(allVotes).map(([k,v]) => `
              <div class="vote-bar-row">
                <div class="vote-bar-label">${protectionTypes[k].name}</div>
                <div class="vote-bar-track"><div style="width:${Math.round(v/total*100)}%;height:100%;background:${colors[k]};border-radius:6px;"></div></div>
                <div class="vote-bar-count">${v}</div>
              </div>`).join('');
          })()}
        </div>`;
      pages.appendChild(summaryDiv);

      players.forEach(playerName => {
        const div = document.createElement('div'); div.className = 'report-section-divider'; pages.appendChild(div);
        const pData = playerLog[playerName] || { votes: [], roundsAsFirst: 0 };
        const pVotes = pData.votes || [];
        const sandbagsVotes = pVotes.filter(v => v.choice === 'sandbags').length;
        const treesVotes    = pVotes.filter(v => v.choice === 'trees').length;
        const wallVotes     = pVotes.filter(v => v.choice === 'wall').length;
        const avgTime       = pVotes.length ? Math.round(pVotes.reduce((s,v) => s + v.timeSpent, 0) / pVotes.length) : 0;
        const uniqueChoices = new Set(pVotes.map(v => v.choice)).size;
        const consistencyPct= pVotes.length > 0 ? Math.round((Math.max(sandbagsVotes, treesVotes, wallVotes) / pVotes.length) * 100) : 0;
        const totalProt = pVotes.reduce((s,v) => s + v.protection, 0);
        const totalCost = pVotes.reduce((s,v) => s + v.cost, 0);
        const costEffectRatio = totalCost > 0 ? (totalProt / totalCost).toFixed(1) : '-';
        const riskPct = pVotes.length > 0 ? Math.round((wallVotes / pVotes.length) * 100) : 0;
        const decisionStyle = avgTime <= 30 ? 'Quick Decider' : avgTime <= 90 ? 'Deliberate' : 'Cautious';
        const preferred = wallVotes >= treesVotes && wallVotes >= sandbagsVotes ? 'Flood Wall' : treesVotes >= sandbagsVotes ? 'Trees & Parks' : 'Sandbags';
        let alignedCount = 0;
        pVotes.forEach(v => { const rnd = teamRoundLog.find(r => r.round === v.round); if (rnd && rnd.adaptation === protectionTypes[v.choice].name) alignedCount++; });
        const alignmentPct = pVotes.length > 0 ? Math.round((alignedCount / pVotes.length) * 100) : 0;
        let narrative = '';
        if (pVotes.length === 0) {
          narrative = `${playerName} did not cast any votes during the game. No decision data is available.`;
        } else {
          narrative = `${playerName} participated in ${pVotes.length} voting round(s). `;
          narrative += `Their preferred adaptation was <strong>${preferred}</strong>, `;
          if (uniqueChoices === 1) narrative += `voting for it consistently across all rounds, indicating a stable, committed strategy. `;
          else narrative += `though they switched strategies ${uniqueChoices - 1} time(s), suggesting adaptation to new information. `;
          narrative += `They were the first voter in ${pData.roundsAsFirst} round(s), indicating `;
          narrative += pData.roundsAsFirst >= 2 ? 'a leadership role in shaping group direction. ' : 'a more reflective, observational stance before committing. ';
          narrative += `Their cost-effectiveness ratio (protection/$) was <strong>${costEffectRatio}</strong>, `;
          narrative += parseFloat(costEffectRatio) >= 2 ? 'reflecting efficient resource allocation. ' : 'suggesting cost-conservative choices with lower per-dollar protection. ';
          if (seaLevelRiseHappened) {
            const preChoice = pVotes.filter(v => v.round < 3).map(v => v.choice);
            const postChoice = pVotes.filter(v => v.round >= 3).map(v => v.choice);
            const shifted = preChoice.length > 0 && postChoice.length > 0 && preChoice[preChoice.length-1] !== postChoice[0];
            narrative += shifted ? `After sea level rise (Round 3), ${playerName} shifted strategy, suggesting climate adaptation awareness. ` : `${playerName} maintained their strategy after sea level rise. `;
          }
          narrative += `Their votes aligned with the group's final decision ${alignmentPct}% of the time, `;
          narrative += alignmentPct >= 75 ? 'indicating strong influence on team outcomes.' : alignmentPct >= 50 ? 'indicating moderate consensus alignment.' : 'suggesting divergent preferences from the majority.';
        }
        const barsData = [
          { label: 'Decision Speed (vs 3 min)', val: Math.max(0, 100 - Math.round(avgTime / 180 * 100)), color: '#42a5f5' },
          { label: 'Strategy Consistency (%)', val: consistencyPct, color: '#66bb6a' },
          { label: 'Risk Appetite (wall votes %)', val: riskPct, color: '#ef5350' },
          { label: 'Group Alignment (%)', val: alignmentPct, color: '#ab47bc' },
          { label: 'Leadership (1st voter %)', val: pVotes.length ? Math.round(pData.roundsAsFirst / pVotes.length * 100) : 0, color: '#ffa726' },
        ];
        const playerIndex = players.indexOf(playerName);
        const roleLabel = playerIndex === 0 ? 'Lead Hero' : `Hero ${playerIndex + 1}`;
        const pageDiv = document.createElement('div');
        pageDiv.className = 'player-report-page';
        pageDiv.id = `playerPage_${playerName}`;
        pageDiv.innerHTML = `
          <h2>👤 ${playerName}</h2>
          <div class="player-role-tag">${roleLabel} · ${players.length}-player team</div>
          <div class="metrics-grid">
            <div class="metric-card ${consistencyPct >= 75 ? 'good' : 'highlight'}"><div class="metric-val">${consistencyPct}%</div><div class="metric-lbl">Strategy Consistency</div></div>
            <div class="metric-card"><div class="metric-val">${costEffectRatio}×</div><div class="metric-lbl">Cost-Effectiveness Ratio<br><small>(protection / $ spent)</small></div></div>
            <div class="metric-card ${alignmentPct >= 75 ? 'good' : alignmentPct >= 50 ? '' : 'highlight'}"><div class="metric-val">${alignmentPct}%</div><div class="metric-lbl">Group Alignment Rate</div></div>
            <div class="metric-card"><div class="metric-val">${avgTime}s</div><div class="metric-lbl">Avg Decision Time<br><small>${decisionStyle}</small></div></div>
            <div class="metric-card ${riskPct >= 50 ? 'danger' : riskPct >= 25 ? 'highlight' : 'good'}"><div class="metric-val">${riskPct}%</div><div class="metric-lbl">Risk Appetite<br><small>(% Flood Wall votes)</small></div></div>
            <div class="metric-card"><div class="metric-val">${pData.roundsAsFirst}/${pVotes.length}</div><div class="metric-lbl">Rounds as First Voter<br><small>(leadership indicator)</small></div></div>
          </div>
          <h3 style="color:#1565c0;margin:16px 0 8px;">🗳️ Round-by-Round Decisions</h3>
          <table class="decision-log-table">
            <thead><tr><th>Round</th><th>Vote Cast</th><th>Cost</th><th>Protection</th><th>Decision Time</th><th>1st Voter?</th><th>Match Outcome?</th></tr></thead>
            <tbody>
              ${pVotes.length === 0 ? '<tr><td colspan="7" style="text-align:center;color:#999;">No votes recorded</td></tr>' : pVotes.map(v => {
                const rnd = teamRoundLog.find(r => r.round === v.round);
                const matched = rnd && rnd.adaptation === protectionTypes[v.choice].name;
                return `<tr><td><strong>R${v.round}</strong></td><td>${protectionTypes[v.choice].name}</td><td>$${v.cost}</td><td>$${v.protection}</td><td>${v.timeSpent}s</td><td>${v.wasFirst ? '✅ Yes' : '-'}</td><td>${matched ? '✅ Yes' : '❌ No'}</td></tr>`;
              }).join('')}
            </tbody>
          </table>
          <div class="rationale-section"><h3>📝 Behavioral Profile &amp; Analytical Narrative</h3><p>${narrative}</p></div>
          <div class="rationale-section"><h3>📊 Behavioral Indicators</h3>
            ${barsData.map(b => `<div class="behavior-bar-row"><div class="behavior-bar-label">${b.label}</div><div class="behavior-bar-track"><div class="behavior-bar-fill" style="width:${b.val}%;background:${b.color};"></div></div><div class="behavior-bar-val">${b.val}%</div></div>`).join('')}
          </div>
          <div class="rationale-section" style="background:#f8fbff;border-radius:8px;padding:12px 16px;border:2px solid #e3f2fd;">
            <h3>🔬 Research Metrics (for Paper)</h3>
            <p style="font-size:0.85em;color:#333;line-height:1.75;">
              <strong>Preferred Strategy:</strong> ${preferred}<br>
              <strong>Strategy Variance:</strong> ${uniqueChoices} unique choice(s) across ${pVotes.length} rounds, ${uniqueChoices === 1 ? 'no switching (rigid)' : uniqueChoices === 2 ? 'moderate switching' : 'high switching (adaptive)'}<br>
              <strong>Avg. Decision Latency:</strong> ${avgTime}s (${decisionStyle})<br>
              <strong>Risk Appetite Index:</strong> ${riskPct}% wall preference → ${riskPct >= 50 ? 'Risk-seeking' : riskPct >= 25 ? 'Moderate' : 'Risk-averse'}<br>
              <strong>Leader Frequency:</strong> ${pData.roundsAsFirst}/${pVotes.length} rounds = ${pVotes.length > 0 ? Math.round(pData.roundsAsFirst / pVotes.length * 100) : 0}%<br>
              <strong>Nature-Based Solution Preference:</strong> ${treesVotes}/${pVotes.length} rounds (${pVotes.length > 0 ? Math.round(treesVotes/pVotes.length*100) : 0}%)<br>
              <strong>Cost-Effectiveness Ratio:</strong> ${costEffectRatio}× (protection value per $ spent)<br>
              <strong>Group Alignment Rate:</strong> ${alignmentPct}% → ${alignmentPct >= 75 ? 'Consensus builder' : alignmentPct >= 50 ? 'Moderate influencer' : 'Contrarian/minority voter'}<br>
              <strong>Post-SLR Strategy Shift:</strong> ${seaLevelRiseHappened ? (() => {
                const pre = pVotes.filter(v => v.round < 3); const post = pVotes.filter(v => v.round >= 3);
                return pre.length && post.length && pre[pre.length-1].choice !== post[0].choice ? 'Yes, adapted' : 'No, stable strategy';
              })() : 'N/A (SLR not triggered)'}
            </p>
          </div>`;
        pages.appendChild(pageDiv);
      });
    }
    // ── roundRect polyfill ─────────────────────────────────────────
    if(!CanvasRenderingContext2D.prototype.roundRect){CanvasRenderingContext2D.prototype.roundRect=function(x,y,w,h,r){r=Math.min(r,w/2,h/2);this.beginPath();this.moveTo(x+r,y);this.lineTo(x+w-r,y);this.arcTo(x+w,y,x+w,y+h,r);this.lineTo(x+w,y+h-r);this.arcTo(x+w,y+h,x,y+h,r);this.lineTo(x+r,y+h);this.arcTo(x,y+h,x,y,r);this.lineTo(x,y+r);this.arcTo(x,y,x+w,y,r);this.closePath();return this;};}

    // ── Dice buttons ───────────────────────────────────────────────

    // ══════════════════════════════════════════════════════════════
    // LLM + RIGHT PANEL + AI CHAT + DRIVER PATCH
    // ══════════════════════════════════════════════════════════════
    const LLM_MODEL = 'claude-sonnet-4-6';

    async function callClaude(systemPrompt, userMessage, maxTokens) {
      maxTokens = maxTokens || 200;
      const body = { model: LLM_MODEL, max_tokens: maxTokens, system: systemPrompt, messages: [{ role: 'user', content: userMessage }] };
      const url = GOOGLE_SCRIPT_URL + '?action=llm&body=' + encodeURIComponent(JSON.stringify(body));
      const resp = await fetch(url, { method: 'GET', redirect: 'follow' });
      const data = await resp.json();
      return (data.content?.[0]?.text || data.text || '').trim();
    }

    // ── Science Advisor ──────────────────────────────────────────
    let _facilitatorCache = {};
    let llmLog = [];

    function getRoleCoaching(playerName, roundNum) {
      const role = playerRoles[playerName];
      const pData = playerLog[playerName] || { votes: [] };
      const pVotes = pData.votes || [];
      const totalDamage = teamRoundLog.reduce((s,r) => s+r.damage, 0);
      const choices = pVotes.map(v => v.choice);
      const counts = choices.reduce((a,c) => { a[c]=(a[c]||0)+1; return a; }, {});
      const dominant = Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
      const switched = new Set(choices).size > 1;
      const lastChoice = pVotes.length > 0 ? pVotes[pVotes.length-1].choiceName : null;
      const avgTime = pVotes.length > 0 ? Math.round(pVotes.reduce((s,v)=>s+v.timeSpent,0)/pVotes.length) : 0;
      const isQuick = avgTime > 0 && avgTime < 25;
      const treeProt = typeof getTreesProtection === 'function' ? getTreesProtection() : 6;
      let behaviourLine = '';
      if (pVotes.length === 0) {
        behaviourLine = 'This is your first vote, think carefully about your role goal before choosing. ';
      } else if (!switched) {
        behaviourLine = `You've consistently chosen ${dominant?dominant[0]:'the same option'} every round${isQuick?' and decide quickly':''}. `;
      } else {
        behaviourLine = `You've been adapting your strategy each round, last round you picked ${lastChoice}. `;
      }
      if (forecastWeather) behaviourLine += `Forecast: ${forecastWeather}. `;
      if (!role) return behaviourLine + `Consider the team's budget ($${sharedBudget} left) and protection ($${adaptationValue}) before voting.`;
      const roleId = role.id;
      if (roleId === 'mayor') {
        const risky = sharedBudget < 60;
        return behaviourLine + (risky ? `Budget is tight at $${sharedBudget}, cheaper protection preserves what you need to finish above $100.` : `Budget looks healthy at $${sharedBudget}. Solid protection is affordable this round.`);
      }
      if (roleId === 'scientist') {
        const tb = typeof treesBuilt !== 'undefined' ? treesBuilt : 0;
        return behaviourLine + (tb >= 2 ? `Trees built ${tb} times, great! Each round grows protection to $${treeProt}.` : tb === 1 ? `You've chosen trees once. Picking them again boosts protection AND satisfaction.` : `You haven't chosen Trees & Parks yet, nature-based solutions grow stronger each round.`);
      }
      if (roleId === 'business') {
        const sat = typeof satisfaction !== 'undefined' ? satisfaction : 100;
        return behaviourLine + (sat >= 80 ? `Satisfaction is high at ${sat}/100. Trees maintain this; walls risk dropping it by ${Math.abs(GAME_CONFIG.adaptations.wall.satisfactionEffect)}.` : sat >= 70 ? `Satisfaction at ${sat}/100, right at your threshold. Avoid walls; trees or sandbags are safer.` : `Satisfaction dropped to ${sat}/100, below your goal. Push for trees (+${GAME_CONFIG.adaptations.trees.satisfactionEffect} sat) to recover.`);
      }
      if (roleId === 'emergency') {
        const headroom = Math.max(0, 50 - totalDamage);
        return behaviourLine + (totalDamage === 0 ? `Zero damage so far, excellent! Keep protection high; compound events can spike damage unexpectedly.` : headroom > 20 ? `$${totalDamage} damage so far, $${headroom} headroom left. On track, maintain protection.` : headroom > 0 ? `Only $${headroom} headroom before you miss your goal. Maximum protection is critical this round.` : `Exceeded $50 in damage. The Flood Wall gives the most protection this round ($10), worth the satisfaction trade-off to minimise further losses now.`);
      }
      return behaviourLine + `Think about what your team needs most: $${sharedBudget} budget and $${adaptationValue} in protection.`;
    }

    async function showFacilitatorNudge(playerName) {
      const card = document.getElementById('facilitatorCard');
      const textEl = document.getElementById('facilitatorText');
      if (!card || !textEl) return;
      card.style.display = 'block';
      const ph = document.getElementById('rpPlaceholder');
      if (ph) ph.style.display = 'none';
      textEl.innerHTML = '<div class="fac-loading"><div class="fac-dot"></div><div class="fac-dot"></div><div class="fac-dot"></div> thinking…</div>';
      const cacheKey = playerName + '_R' + (roundCount+1) + '_v' + ((playerLog[playerName]?.votes||[]).length);
      if (_facilitatorCache[cacheKey]) { textEl.innerHTML = _facilitatorCache[cacheKey]; return; }
      const role = playerRoles[playerName];
      const pData = playerLog[playerName] || { votes: [] };
      const pVotes = pData.votes || [];
      const totalDamage = teamRoundLog.reduce((s,r) => s+r.damage, 0);
      const voteHistory = pVotes.length > 0 ? pVotes.map(v => `R${v.round}: ${v.choiceName} ($${v.cost}/$${v.protection})`).join(', ') : 'No votes yet';
      const teamHistory = teamRoundLog.length > 0 ? teamRoundLog.map(r => `R${r.round}: ${r.adaptation}, $${r.damage}${r.isCompound?' (compound)':''}`).join('; ') : 'No rounds completed';
      const treeProt = typeof getTreesProtection === 'function' ? getTreesProtection() : 6;
      const choices = pVotes.map(v => v.choice);
      const counts = choices.reduce((a,c) => { a[c]=(a[c]||0)+1; return a; }, {});
      const dominant = Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
      const switched = new Set(choices).size > 1;
      const lastChoice = pVotes.length > 0 ? pVotes[pVotes.length-1].choiceName : null;
      const avgTime = pVotes.length > 0 ? Math.round(pVotes.reduce((s,v)=>s+v.timeSpent,0)/pVotes.length) : 0;
      const behaviourPattern = pVotes.length === 0 ? 'First vote, no history yet.' :
        (switched ? `Switches strategy (${[...new Set(choices)].join('+')})` : `Consistent: always picks ${dominant?dominant[0]:'same'}`) +
        ` | Last: ${lastChoice} | Avg time: ${avgTime}s${avgTime < 20 ? ' (quick)' : avgTime > 90 ? ' (cautious)' : ''}`;
      const roleProgress = (() => {
        const r = role; if (!r) return 'unknown';
        if (r.id==='mayor') return `Budget: $${sharedBudget}/200, needs $100+ to win`;
        if (r.id==='scientist') return `Trees: ${typeof treesBuilt!=='undefined'?treesBuilt:0}x, needs 2+ to win`;
        if (r.id==='business') return `Satisfaction: ${typeof satisfaction!=='undefined'?satisfaction:100}/100, needs 70+ to win`;
        if (r.id==='emergency') return `Total damage: $${totalDamage}, needs below $50, headroom: $${Math.max(0,50-totalDamage)}`;
        return 'on track';
      })();
      const systemPrompt = `You are a science-informed game coach for an educational coastal flood resilience game. Give this player ONE piece of advice: 2-3 sentences max, 60 words max. Be warm, direct, grounded in coastal science. Analyse their BEHAVIOURAL PATTERN, are they consistent or adaptive? Reference their past choices. Give one concrete suggestion for this round based on their role goal and team situation. No bullet points. Do NOT say "As a [role]". IMPORTANT: the four options are NOT equally effective, each is matched to different flood drivers. Flood Wall ($${GAME_CONFIG.adaptations.wall.cost}) is strongest against coastal hazards (storm surge, high tide) but weak against rainfall or river flooding, needs maintenance, and lowers satisfaction. Trees & Parks ($${GAME_CONFIG.adaptations.trees.cost}) is strongest against rainfall, persistent, matures automatically each round it's kept (not by choosing it again), and boosts satisfaction. Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}) are moderately effective against all three drivers but only for the current round. No New Investment preserves budget but leaves the team unprotected this round. Reason about which driver the forecast/hazards point to, plus affordability and the player's role goal, never claim one option is simply "better value" than another in the abstract; the right fit depends on the hazard.`;
      const userMsg = `Player: ${playerName}
Role: ${role?role.name+', Goal: '+role.goal+', Hint: '+role.hint:'unknown'}
Round: ${roundCount+1}/4
Budget: $${sharedBudget}
Protection: $${adaptationValue}
Vote history: ${voteHistory}
Team history: ${teamHistory}
Damage: $${totalDamage}
Compounds: ${teamRoundLog.filter(r=>r.isCompound).length}
SLR: ${seaLevelRiseHappened}
Trees: ${typeof treesBuilt!=='undefined'?treesBuilt:0}x
Options: Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}/$${GAME_CONFIG.adaptations.sandbags.baseProtection}, this round only) | Trees ($${GAME_CONFIG.adaptations.trees.cost}/$${treeProt}, persistent, grows) | Wall ($${GAME_CONFIG.adaptations.wall.cost}/$${GAME_CONFIG.adaptations.wall.baseProtection}, persistent, needs maintenance) | No New Investment ($0/$0)
Forecast: ${forecastWeather || 'not yet available'}
Behavioural pattern: ${behaviourPattern}
Role progress: ${roleProgress}`;
      try {
        const answer = await callClaude(systemPrompt, userMsg, 180);
        if (answer && answer.length > 10) {
          _facilitatorCache[cacheKey] = answer;
          if (card.style.display !== 'none') textEl.innerHTML = answer;
          llmLog.push({type:'advisor', player:playerName, round:roundCount+1, answer, ts:Date.now()});
        } else throw new Error('empty');
      } catch(e) {
        const fallback = getRoleCoaching(playerName, roundCount+1);
        _facilitatorCache[cacheKey] = fallback;
        if (card.style.display !== 'none') textEl.innerHTML = fallback;
        llmLog.push({type:'advisor', player:playerName, round:roundCount+1, answer:fallback, ts:Date.now()});
      }
    }

    function hideFacilitatorCard() {
      const card = document.getElementById('facilitatorCard');
      if (card) card.style.display = 'none';
    }

    // Hook into updateRoleBadge to show Science Advisor.
    // Classroom mode skips this, the advisor lives on each student's own
    // device there instead (see vote.js), since there's no single "current
    // player" turn order once everyone votes in parallel.
    const _origUpdateRoleBadge = updateRoleBadge;
    updateRoleBadge = function() {
      _origUpdateRoleBadge();
      if (classroomMode) return;
      const player = players[currentPlayerIndex];
      if (player && currentPhase === 'voting') setTimeout(() => showFacilitatorNudge(player), 400);
    };

    // Hook startNextRound to clear card + show for player 0
    const _origStartNextRoundLLM = startNextRound;
    startNextRound = function() {
      hideFacilitatorCard(); _facilitatorCache = {};
      _origStartNextRoundLLM();
      if (classroomMode) return;
      setTimeout(() => { const p = players[0]; if (p && currentPhase === 'voting') showFacilitatorNudge(p); }, 600);
    };

    const _origFinishVotingLLM = finishVoting;
    finishVoting = function() { hideFacilitatorCard(); _origFinishVotingLLM(); };

    const _origGameOverLLM = showGameOverScreen;
    showGameOverScreen = function() { hideFacilitatorCard(); _origGameOverLLM(); };

    // Show compound viz in rightPanel
    const _origShowCompoundVizRP = showCompoundViz;
    showCompoundViz = function(w1, w2) {
      _origShowCompoundVizRP(w1, w2);
      const viz = document.getElementById('compoundViz');
      if (viz) viz.style.display = 'block';
    };

    // ── Floating Chat Agent ────────────────────────────────────────
    let _agentHistory = [], _agentBusy = false, _chatOpen = false;

    // Chat moved to student devices for classroom mode (see js/vote.js),
    // the host copy's context (players[currentPlayerIndex]) never advances
    // in classroom mode, so it can only stay correct for single-device
    // play. Hidden here whenever classroomMode is on; single-device mode
    // is unaffected.
    function updateChatVisibilityForMode() {
      const btn = document.getElementById('chatToggleBtn');
      const win = document.getElementById('chatWindow');
      if (btn) btn.style.display = classroomMode ? 'none' : '';
      if (classroomMode) {
        if (win) win.classList.remove('visible');
        if (btn) btn.classList.remove('open');
        _chatOpen = false;
        const lbl = document.getElementById('chatToggleLabel');
        if (lbl) lbl.textContent = 'Flood Busters AI';
      }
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
    // keep agentToggle as no-op for backward compat
    function agentToggle() {}

    function agentGetContext() {
      const totalDamage = teamRoundLog.reduce((s,r) => s+r.damage, 0);
      const treeProt = typeof getTreesProtection === 'function' ? getTreesProtection() : 6;
      const roundHistory = teamRoundLog.length > 0 ? teamRoundLog.map(r => `R${r.round}: ${r.adaptation} | ${r.w1.replace(/[^\w\s]/gu,'').trim()}+${r.w2.replace(/[^\w\s]/gu,'').trim()} | $${r.damage}${r.isCompound?' (COMPOUND)':''}${r.seaLevelEffect>0?' +SLR':''}`).join('; ') : 'No rounds yet';
      const myRole = playerRoles[players[currentPlayerIndex]];
      const roleInfo = myRole ? `${myRole.name} (goal: ${myRole.goal})` : 'unknown';
      return `LIVE GAME STATE:
Round ${roundCount+1}/4 | Phase: ${currentPhase}
Current player: ${players[currentPlayerIndex]||'?'}
Budget: $${sharedBudget}/${GAME_CONFIG.startingBudget} | Protection: $${adaptationValue}
Satisfaction: ${typeof satisfaction!=='undefined'?satisfaction:'?'}/100
Total damage: $${totalDamage} | Compound events: ${teamRoundLog.filter(r=>r.isCompound).length}
SLR: ${seaLevelRiseHappened} | Trees: ${typeof treesBuilt!=='undefined'?treesBuilt:0}x ($${treeProt})
History: ${roundHistory}
Your role: ${roleInfo} (other players' roles are secret, never guess or reveal them)
Options: Sandbags ($${GAME_CONFIG.adaptations.sandbags.cost}/$${GAME_CONFIG.adaptations.sandbags.baseProtection}, this round only/neutral) | Trees ($${GAME_CONFIG.adaptations.trees.cost}/$${treeProt}, persistent+growing/+${GAME_CONFIG.adaptations.trees.satisfactionEffect}sat) | Wall ($${GAME_CONFIG.adaptations.wall.cost}/$${GAME_CONFIG.adaptations.wall.baseProtection}, persistent, needs maintenance/${GAME_CONFIG.adaptations.wall.satisfactionEffect}sat) | No New Investment ($0/$0)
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
        const rn = typeof roundCount !== 'undefined' ? roundCount + 1 : 1;
        fallback = `📖 **Game rules:** 4 rounds. Each round: vote on protection (majority wins), then roll 2 dice. Two hazards from DIFFERENT flood drivers (coastal/rainfall/river) = compound flood +$10 damage, same-driver pairs don't compound. Each adaptation is more or less effective depending on which driver actually occurs. Round 2: maintenance decision (Wall only). Rounds 2-3: sea level rise (coastal threat only). Currently on round ${rn}/4.`;
      } else if (q_low.includes('role') || q_low.includes('mayor') || q_low.includes('secret') || q_low.includes('goal')) {
        fallback = `🎭 **Secret roles:** Mayor (keep budget $100+), Environmental Scientist (choose Trees 2+ times), Business Owner (satisfaction 70+), Emergency Manager (total damage below $50). Roles create tension, the best team choice might not match your personal goal!`;
      } else if (q_low.includes('damage') || q_low.includes('formula') || q_low.includes('calculate')) {
        fallback = `🧮 **Damage formula:** Each event's raw threat = severity × $3. Cross-driver-category events (e.g. coastal + rainfall) add a +$10 compound bonus. Your protection isn't one flat number, each adaptation is more or less effective per flood driver (Wall strongest vs. coastal, Trees strongest vs. rainfall, Sandbags decent vs. all three but only this round), so the SAME protection value reduces damage differently depending on which hazard actually shows up.`;
      } else if (q_low.includes('progress') || q_low.includes('doing') || q_low.includes('team')) {
        const td = typeof teamRoundLog !== 'undefined' ? teamRoundLog.reduce((s,r)=>s+r.damage,0) : 0;
        fallback = `📊 Round ${typeof roundCount!=='undefined'?roundCount+1:1}/4 | Budget: $${typeof sharedBudget!=='undefined'?sharedBudget:200} | Protection: $${typeof adaptationValue!=='undefined'?adaptationValue:0} | Damage so far: $${td}${typeof seaLevelRiseHappened!=='undefined'&&seaLevelRiseHappened?' | ⚠️ SLR active':''}`;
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
          llmLog.push({type:'chat', player:players[currentPlayerIndex], round:roundCount+1, question, ts:Date.now()});
        } else throw new Error('empty');
      } catch(e) {
        if (typingEl) typingEl.remove();
        addChatMsg('bot', fallback);
        _agentHistory.push({ role: 'assistant', content: fallback });
        llmLog.push({type:'chat', player:players[currentPlayerIndex], round:roundCount+1, question, ts:Date.now()});
      }
      _agentBusy = false;
      if (btn) btn.disabled = false;
    }

    // Reset chat on new game
    const _origResetGameAgent = resetGame;
    resetGame = function() {
      _origResetGameAgent();
      _agentHistory = []; _agentBusy = false; _chatOpen = false;
      llmLog = [];
      _facilitatorCache = {};
      const win = document.getElementById('chatWindow');
      const btn = document.getElementById('chatToggleBtn');
      const lbl = document.getElementById('chatToggleLabel');
      if (win) win.classList.remove('visible');
      if (btn) btn.classList.remove('open');
      if (lbl) lbl.textContent = 'Flood Busters AI';
      const msgs = document.getElementById('chatMessages');
      if (msgs) msgs.innerHTML = '<div class="chat-msg bot">👋 Hi! Ask me about game rules, flood science, resilience concepts, or your team\'s strategy!</div>';
      const chips = document.getElementById('chatChips');
      if (chips) chips.style.display = 'flex';
      const sendBtn = document.getElementById('chatSendBtn');
      if (sendBtn) sendBtn.disabled = false;
    };

    // ── RIGHT PANEL VISUAL HOOKS ──────────────────────────────────
    const _origShowResultsRP = showResults;
    showResults = function() {
      _origShowResultsRP();
    };

    const _origStartNextRoundRP = startNextRound;
    startNextRound = function() {
      _origStartNextRoundRP();
      const viz = document.getElementById('compoundViz');
      if (viz) viz.style.display = 'none';
    };

    // ── DRIVER-ONLY VISUAL CONTROL PATCH ─────────────────────────
    function clearRoundDiceDriverVisuals() {
      if (typeof hideAllPills === 'function') hideAllPills();
      if (typeof stopLightning === 'function') stopLightning();
      if (typeof setSkyStorm === 'function') setSkyStorm(0);
      ['csCoastalCloud','csMidCloud','csUplandCloud','csCoastalWaves','csMidRain','csUplandRain','csLightningBolt','csCompoundArrow'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.style.transition = 'opacity 0.25s ease'; el.style.opacity = '0'; }
      });
    }
    function showOnlyThisRoundDiceDrivers(w1, w2, damage, isCompound) {
      clearRoundDiceDriverVisuals();
      const diceEvents = [w1, w2].filter(Boolean);
      if (!diceEvents.length) return;
      let totalSeverity = 0;
      const shownPills = new Set();
      const zones = new Set();
      diceEvents.forEach((w, idx) => {
        const m = WEATHER_MAP[w]; if (!m) return;
        totalSeverity += weatherSeverity[w] || 3;
        zones.add(m.zone);
        if (m.cloud) { const cl = document.getElementById(m.cloud); if (cl) cl.style.opacity = '1'; }
        if (m.rain) { const rl = document.getElementById(m.rain); if (rl) { rl.style.transition = 'opacity 0.35s ease'; rl.style.opacity = '1'; } }
        if (w.includes('High Tide')) { const wv = document.getElementById('csCoastalWaves'); if (wv) { wv.style.transition = 'opacity 0.35s ease'; wv.style.opacity = '0.65'; } }
        if (w.includes('River Overflow')) { const rv = document.getElementById('csRiverBody'); if (rv) { rv.style.filter = 'drop-shadow(0 0 5px rgba(30,136,229,0.75))'; } }
        if (!shownPills.has(m.pillId)) { shownPills.add(m.pillId); if (typeof showPill === 'function') showPill(m.pillId, 160 + idx * 220); }
      });
      if (diceEvents.some(w => w.includes('Thunderstorm'))) { if (typeof startLightning === 'function') startLightning(); }
      if (typeof setSkyStorm === 'function') setSkyStorm(Math.min(1, totalSeverity / 16));
      // Use the caller's isCompound (cross-driver-category rule, spec §5)
      // rather than recomputing "any two different labels" here, this used
      // to also re-derive its own cross-zone check via WEATHER_MAP's
      // coastal/inland split, which is coarser than the pluvial/fluvial
      // split (both "inland") and would have missed e.g. Heavy Rain +
      // River Overflow as compound.
      if (isCompound && typeof showPill === 'function') showPill('pill-compound', 700);
      if (isCompound) {
        setTimeout(() => { const arr = document.getElementById('csCompoundArrow'); if (arr) { arr.style.transition = 'opacity 0.45s ease'; arr.style.opacity = '1'; } }, 650);
      }
      if (seaLevelRiseHappened && typeof showPill === 'function') showPill('pill-slr', isCompound ? 980 : 760);
      if (damage > 0 && typeof triggerDamageFlash === 'function') triggerDamageFlash();
    }
    updateCsPanel = function(w1, w2, damage, isCompound) { showOnlyThisRoundDiceDrivers(w1, w2, damage, isCompound); };
    const _driverStartNextRound = startNextRound;
    startNextRound = function() { _driverStartNextRound(); clearRoundDiceDriverVisuals(); };
    const _driverSwitch = switchToWeatherPhase;
    switchToWeatherPhase = function() { clearRoundDiceDriverVisuals(); _driverSwitch(); clearRoundDiceDriverVisuals(); };
    const _driverRollDice = rollDice;
    rollDice = function(num) { if (!rolledDice || rolledDice.length === 0) clearRoundDiceDriverVisuals(); _driverRollDice(num); };
    const _driverReset = resetGame;
    resetGame = function() { _driverReset(); clearRoundDiceDriverVisuals(); };
    // ── END DRIVER PATCH ──────────────────────────────────────────

    // Initial draw
    setTimeout(()=>{updateBudgetBar();},300);
  function relocateWidgets() {
      const isNarrow = window.innerWidth <= 900;
      const slot = document.getElementById('mobileWidgetSlot');
      const roleBadge = document.getElementById('roleBadge');
      const facCard = document.getElementById('facilitatorCard');
      const rightPanel = document.getElementById('rightPanel');
      const teamStatus = document.getElementById('teamStatusPanel');
      if (!slot || !roleBadge || !facCard || !rightPanel || !teamStatus) return;
      if (isNarrow) {
        slot.appendChild(teamStatus);
        slot.appendChild(roleBadge);
        slot.appendChild(facCard);
      } else {
        rightPanel.insertBefore(teamStatus, rightPanel.firstChild);
        rightPanel.appendChild(roleBadge);
        rightPanel.appendChild(facCard);
      }
    }
    window.addEventListener('resize', () => {
      clearTimeout(window._relocTimer);
      window._relocTimer = setTimeout(relocateWidgets, 150);
    });
    relocateWidgets();
    document.addEventListener('DOMContentLoaded', relocateWidgets);
