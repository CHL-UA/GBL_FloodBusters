// ══════════════════════════════════════════════════════════════
// FLOODING RESULTS POPUP, animated SVG/CSS visuals (frp- prefix).
// Ported from flooding-results-popup.html (repo root), the standalone,
// sample-data design reference, into render functions that take the
// REAL per-round values showResults() (js/app.js) already computes.
// This file only builds markup/animates it, it never recomputes
// damage/budget/etc. Pure SVG/CSS/JS, no chart library. Host screen
// only; never loaded by vote.html (the results modal only exists on
// index.html).
//
// Animation technique matches the reference file exactly: waterfall bars
// use a CSS scaleX transition flipped one frame after render; pictograph
// icons use a staggered CSS pop-in keyframe; SVG lines use the classic
// stroke-dasharray/dashoffset "draw" trick via frpDrawAnim(). Count-up
// numbers are plain JS (CSS can't animate text content). All of the above
// check frpReduced() (or rely on css/style.css's prefers-reduced-motion
// override) so reduced-motion users get the final state instantly.
// ══════════════════════════════════════════════════════════════

function frpReduced() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function frpCountUp(el, to, prefix) {
  if (!el) return;
  if (frpReduced()) { el.textContent = (prefix || '') + to; return; }
  let i = 0; const steps = 18;
  const t = setInterval(() => {
    i++;
    el.textContent = (prefix || '') + Math.round(to * i / steps);
    if (i >= steps) { el.textContent = (prefix || '') + to; clearInterval(t); }
  }, 18);
}

function frpIcons(container, emoji, count, per) {
  if (!container) return;
  const n = count > 0 ? Math.max(1, Math.round(count / per)) : 0;
  let h = '';
  for (let i = 0; i < Math.min(n, 14); i++) h += `<span style="animation-delay:${i * 40}ms">${emoji}</span>`;
  container.innerHTML = h;
}

function frpDrawAnim(el) {
  if (!el || frpReduced()) return;
  const len = el.getTotalLength();
  el.style.setProperty('--frp-len', len);
  el.classList.add('frp-draw');
  void el.getBoundingClientRect(); // force reflow so the dasharray/dashoffset are applied before the transition class flips
  requestAnimationFrame(() => el.classList.add('frp-in'));
}

// 1. Weather events as icon pills (icon, name, severity, $).
function frpRenderWeatherPills(container, events) {
  if (!container) return;
  container.innerHTML = (events || []).map(ev =>
    `<div class="frp-pill">${ev.icon} ${ev.name} <small>$${ev.cost}${ev.note ? ' &middot; ' + ev.note : ''}</small></div>`
  ).join('');
}

// 2. Threat -> Protection -> Damage animated waterfall.
function frpRenderWaterfall(container, d) {
  if (!container) return;
  const { weatherDamage, compoundEffect, seaLevelEffect, totalThreat, protection, damage } = d;
  const capParts = [`$${weatherDamage} weather`];
  if (compoundEffect > 0) capParts.push(`$${compoundEffect} compound`);
  if (seaLevelEffect > 0) capParts.push(`$${seaLevelEffect} sea-level rise`);
  container.innerHTML = `
    <div class="frp-wf">
      <div class="frp-row"><span>Total threat</span><div class="frp-track"><div class="frp-fill threat" id="frpWfThreat"></div></div><span class="frp-num" id="frpNThreat">$0</span></div>
      <div class="frp-row"><span>Protection</span><div class="frp-track"><div class="frp-fill prot" id="frpWfProt"></div></div><span class="frp-num" id="frpNProt">$0</span></div>
      <div class="frp-row"><span>Final damage</span><div class="frp-track"><div class="frp-fill dmg" id="frpWfDmg"></div></div><span class="frp-num" id="frpNDmg">$0</span></div>
    </div>
    <div class="frp-wf-cap">${capParts.join(' + ')} = $${totalThreat} total threat</div>`;
  const T = Math.max(1, totalThreat); // guard divide-by-zero; totalThreat is always >0 in practice
  const elT = document.getElementById('frpWfThreat'), elP = document.getElementById('frpWfProt'), elD = document.getElementById('frpWfDmg');
  elT.style.transform = 'scaleX(0)'; elP.style.transform = 'scaleX(0)'; elD.style.transform = 'scaleX(0)';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    elT.style.transform = 'scaleX(1)';
    elP.style.transform = 'scaleX(' + Math.min(1, protection / T) + ')';
    elD.style.transform = 'scaleX(' + Math.min(1, damage / T) + ')';
  }));
  frpCountUp(document.getElementById('frpNThreat'), totalThreat, '$');
  frpCountUp(document.getElementById('frpNProt'), protection, '$');
  frpCountUp(document.getElementById('frpNDmg'), damage, '$');
}

// 3. Impacts as an icon pictograph (homes, road closures, people) + counts.
function frpRenderImpact(container, d) {
  if (!container) return;
  const { damage, homes, roads, people } = d;
  if (damage === 0) {
    container.innerHTML = `<p class="frp-zero-damage">🏆 Zero damage! Your city is fully protected!</p>`;
    return;
  }
  container.innerHTML = `
    <div class="frp-picto">
      <div class="frp-grp"><div class="frp-icons" id="frpIcHomes"></div><div class="frp-cnt">${homes.toLocaleString()} homes</div></div>
      <div class="frp-grp"><div class="frp-icons" id="frpIcRoads"></div><div class="frp-cnt">${roads.toLocaleString()} roads</div></div>
      <div class="frp-grp"><div class="frp-icons" id="frpIcPeople"></div><div class="frp-cnt">${people.toLocaleString()} people</div></div>
    </div>`;
  frpIcons(document.getElementById('frpIcHomes'), '🏠', homes, 1);
  frpIcons(document.getElementById('frpIcRoads'), '🚧', roads, 1);
  frpIcons(document.getElementById('frpIcPeople'), '👥', people, 5);
}

// 4. Budget as a small line dropping each round, with the existing
// "$before -> $after (-$storm, -$nuisance)" line beneath (same wording
// as the previous plain-text version).
function frpRenderBudget(container, d) {
  if (!container) return;
  const { history, budgetBefore, budgetAfter, mitigatedDamage, nfCost } = d;
  const W = 380, H = 90, pad = 14;
  const maxB = Math.max(1, ...history);
  const xs = i => history.length > 1 ? pad + (i / (history.length - 1)) * (W - 2 * pad) : W / 2;
  const ys = v => H - 12 - (v / maxB) * (H - 24);
  const pts = history.map((v, i) => [xs(i), ys(v)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const area = line + ` L${pts[pts.length - 1][0].toFixed(1)},${H - 12} L${pts[0][0].toFixed(1)},${H - 12} Z`;
  container.innerHTML = `
    <svg class="frp-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <path d="${area}" fill="#8A6BC122"/>
      <path id="frpBudgetLine" d="${line}" fill="none" stroke="#8A6BC1" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      ${pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" fill="#8A6BC1"/>`).join('')}
    </svg>
    <div class="frp-budget-line">$${budgetBefore} &rarr; <span class="frp-down">$${budgetAfter}</span> <span style="color:#7FA3B8;font-weight:700;">(&minus;$${mitigatedDamage} storm, &minus;$${nfCost} nuisance)</span></div>`;
  frpDrawAnim(document.getElementById('frpBudgetLine'));
}

// 5. Cumulative "small floods vs big storms" chart, Arm B only. Caller
// (showResults in js/app.js) is responsible for only invoking this when
// classroomArm === 'B'; this file doesn't read or change arm logic itself.
// x-axis is fixed to the game's 4-round structure (matches the reference),
// not scaled to however many rounds have completed so far.
function frpRenderCumulative(container, d) {
  if (!container) return;
  const history = d.history || [];
  if (!history.length) { container.innerHTML = ''; return; }
  const W = 380, H = 170, pad = 22;
  const last = history[history.length - 1];
  const nfArr = history.map(h => h.cNf), exArr = history.map(h => h.cExtreme);
  const maxV = Math.max(last.cExtreme, last.cNf, 10);
  const xs = i => pad + i / 3 * (W - 2 * pad);
  const ys = v => H - 24 - (v / maxV) * (H - 44);
  const mk = arr => arr.map((v, i) => (i ? 'L' : 'M') + xs(i).toFixed(1) + ',' + ys(v).toFixed(1)).join(' ');
  const dots = (arr, c) => arr.map((v, i) => `<circle cx="${xs(i).toFixed(1)}" cy="${ys(v).toFixed(1)}" r="3.6" fill="${c}"/>`).join('');
  container.innerHTML = `
    <svg class="frp-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <text x="${pad}" y="12" font-family="Nunito" font-weight="800" font-size="11" fill="#C2455E">&#9679; Big storms  $${last.cExtreme}</text>
      <text x="${pad + 150}" y="12" font-family="Nunito" font-weight="800" font-size="11" fill="#4A7BC8">&#9679; Small floods  $${last.cNf}</text>
      <path id="frpExLine" d="${mk(exArr)}" fill="none" stroke="#C2455E" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <path id="frpNfLine" d="${mk(nfArr)}" fill="none" stroke="#4A7BC8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots(exArr, '#C2455E')}${dots(nfArr, '#4A7BC8')}
      ${history.map((h, i) => `<text x="${xs(i)}" y="${H - 6}" text-anchor="middle" font-family="Nunito" font-size="10" fill="#7FA3B8">R${h.round}</text>`).join('')}
    </svg>`;
  frpDrawAnim(document.getElementById('frpExLine'));
  frpDrawAnim(document.getElementById('frpNfLine'));
}
