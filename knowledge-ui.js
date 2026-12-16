/* The Knowledge planner tab. Maths lives in knowledge.js; saved state, input binding and
 * tab switching live in app.js, which calls init/sync/action on the page below. */
(() => {
  'use strict';

  const K = window.TKoCKnowledge;
  const $ = (sel) => document.querySelector(sel);
  const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
  const trim = (n, dp = 2) => String(Number(Number(n).toFixed(dp)));
  /** 10M, 2.5M, 750k: short enough for a chip. The research order has the full figures. */
  const short = (n) => (n >= 1e6 ? `${trim(n / 1e6)}M` : n >= 1e3 ? `${trim(n / 1e3)}k` : String(n));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // The Giant twins take the place of these two on a Giant's board.
  const GIANT_TWIN = { theology: 'giant-s-theology', 'city-planning': 'giant-s-city-planning' };
  // Unit unlocks are named after the race's own units once a race is picked.
  const UNIT_NAME = { Attack: 'Off', Thieves: 'Thieves', Magicians: 'Wizards', Elite: 'Elites' };

  // Rungs are shown as I to V. The game prints them as the bit values 1, 2, 4, 8 and 16.
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
  const rungName = (lane, rung) => `${K.CATS[lane].short} ${ROMAN[rung]}`;

  let drawn = '';

  /** "Mil II + Infra III" for a requirement or a set of rungs, leaving out the category `skip`. */
  function rungs(mask, skip = -1) {
    const out = [];
    mask.forEach((m, i) => {
      if (i === skip) return;
      for (let bit = 1; bit <= 16; bit *= 2) if (m & bit) out.push(rungName(i, K.rungOf(bit)));
    });
    return out;
  }

  const unitsOf = (race) => (window.CoolCalc && window.CoolCalc.UNITS[race]) || null;

  function unlockName(u, race) {
    if (u.kind !== 'unit') return u.name;
    const unit = (unitsOf(race) || []).find((x) => x.type === u.name);
    return unit ? unit.name : UNIT_NAME[u.name];
  }

  /** The unlocks this race can ever use: its own buildings and the spells it can cast. */
  function unlocksFor(race) {
    const spells = (window.TKoCOdds && window.TKoCOdds.SPELL_BY_ID) || {};
    return K.UNLOCKS.filter((u) => {
      if (!race) return true;
      if (u.races && !u.races.includes(race)) return false;
      const spell = u.kind === 'spell' ? spells[u.id.split(':')[1]] : null;
      return !(spell && spell.races && !spell.races.includes(race));
    });
  }

  /** Everything the board and the research order are drawn from. */
  function read(k) {
    const race = k.race || '';
    const pool = K.available(race);
    const inPool = new Set(pool.map((s) => s.id));
    const start = K.startKnown(race);
    const known = new Set([...Object.keys(k.known || {}).filter((id) => k.known[id] && inPool.has(id)), ...start]);
    const have = K.levels(known);
    const unlocks = unlocksFor(race);
    const open = new Set(unlocks.filter((u) => K.canReach(u.req, race)).map((u) => u.id));
    const goals = Object.keys(k.goals || {}).filter((id) => k.goals[id] && (
      K.SCIENCE_BY_ID[id] ? inPool.has(id) && !known.has(id) : open.has(id) && !K.reqOk(K.UNLOCK_BY_ID[id].req, have)));
    const plan = K.plan({ race, docks: k.docks, known: [...known], goals, by: k.by });
    return { race, pool, inPool, start, known, have, unlocks, open, goals: new Set(goals), plan, steps: new Set(plan.steps.map((s) => s.id)) };
  }

  /* ------------------------------------------------------------------ *
   * Board
   * ------------------------------------------------------------------ */

  function scienceChip(s, r) {
    const off = !r.inPool.has(s.id);
    const known = r.known.has(s.id);
    const state = off ? 'is-off' : known ? 'is-known' : r.goals.has(s.id) ? 'is-goal' : r.steps.has(s.id) ? 'is-need' : '';
    const tag = off ? `not for ${r.race}` : r.start.includes(s.id) ? 'from the start' : known ? 'known' : r.goals.has(s.id) ? 'goal' : '';
    const cost = [`${K.ticksFor(s, r.plan.factor)} ticks`, `${short(s.gold)} gold`, s.metal ? `${short(s.metal)} metal` : ''].filter(Boolean).join(' · ');
    const needs = rungs(s.req);
    // Rungs it lights outside its own lane, when it does not need them itself and something asks for them.
    const also = rungs(s.gives.map((g, i) => (i === s.lane ? 0 : g & ~s.req[i] & ASKED[i])));
    return `<button type="button" class="k-sci ${state}" data-action="knPick" data-id="${s.id}"${off ? ' disabled' : ''} aria-pressed="${known || r.goals.has(s.id)}">
        <b>${esc(s.name)}${tag ? `<i>${tag}</i>` : ''}</b>
        <small>${cost}</small>
        ${s.effect ? `<small>${esc(s.effect)}</small>` : ''}
        ${needs.length ? `<small>Needs ${needs.join(' + ')}</small>` : ''}
        ${also.length ? `<small>Also lights ${also.join(' + ')}</small>` : ''}
      </button>`;
  }

  function unlockChip(u, r) {
    const off = !r.open.has(u.id);
    const have = K.reqOk(u.req, r.have);
    const state = off ? 'is-off' : have ? 'is-have' : r.goals.has(u.id) ? 'is-goal' : K.reqOk(u.req, r.plan.after) ? 'is-need' : '';
    const extra = u.rung ? rungs(u.req.map((m, i) => (i === u.lane ? 0 : m))) : [];
    return `<button type="button" class="k-un ${state}" data-action="knPick" data-id="${u.id}"${off || have ? ' disabled' : ''} aria-pressed="${r.goals.has(u.id)}">${have ? '✓ ' : ''}${esc(unlockName(u, r.race))}${extra.length ? ` <small>+ ${extra.join(' + ')}</small>` : ''}</button>`;
  }

  // The rungs some science or unlock asks for, by category.
  const ASKED = [...K.SCIENCES, ...K.UNLOCKS].reduce((all, x) => all.map((m, i) => m | x.req[i]), [0, 0, 0, 0]);

  function boardHtml(r) {
    const shown = K.SCIENCES.filter((s) => (r.race === 'Giant' ? !GIANT_TWIN[s.id] : !s.giantOnly));
    const cell = (lane, rung) => {
      const bit = 2 ** (rung - 1);
      const sciences = shown.filter((s) => s.lane === lane && s.rung === rung);
      const unlocks = r.unlocks.filter((u) => u.lane === lane && u.rung === rung);
      const lit = r.have[lane] & bit ? 'is-lit' : r.plan.after[lane] & bit ? 'will-lit' : '';
      if (!sciences.length && !unlocks.length) return `<div class="k-cell is-empty" style="--c:${lane + 1};--r:${rung + 1}"></div>`;
      return `<div class="k-cell ${lit}" style="--c:${lane + 1};--r:${rung + 1}">
          <span class="k-rung" title="${rungName(lane, rung)}">${ROMAN[rung]}</span>
          <div class="k-items">
            ${sciences.map((s) => scienceChip(s, r)).join('')}
            ${unlocks.length ? `<div class="k-unlocks">${unlocks.map((u) => unlockChip(u, r)).join('')}</div>` : ''}
          </div>
        </div>`;
    };
    const lanes = K.CATS.map((c, lane) => `<div class="k-head" style="--c:${lane + 1};--r:1">${c.name}</div>`
      + Array.from({ length: K.RUNGS }, (_, i) => cell(lane, i + 1)).join('')).join('');
    const top = `<div class="k-cell k-top" style="--c:1 / -1;--r:${K.RUNGS + 2}"><div class="k-items">
        ${shown.filter((s) => !s.rung).map((s) => scienceChip(s, r)).join('')}
        <div class="k-unlocks">${r.unlocks.filter((u) => !u.rung).map((u) => unlockChip(u, r)).join('')}</div>
      </div></div>`;
    return lanes + top;
  }

  /* ------------------------------------------------------------------ *
   * Research order
   * ------------------------------------------------------------------ */

  function orderHtml(r) {
    const p = r.plan;
    if (!p.steps.length) return '';
    let at = 0;
    const rows = p.steps.map((s, i) => {
      at += s.ticks;
      return `<tr><td>${i + 1}. ${esc(s.name)}</td><td class="num">${s.ticks}</td><td class="num">${at}</td><td class="num">${fmtInt(s.gold)}</td><td class="num">${fmtInt(s.metal)}</td>
        <td class="num"><button type="button" class="ghost small" data-action="knDone" data-id="${s.id}">Known</button></td></tr>`;
    }).join('');
    return `<thead><tr><th>Science</th><th class="num">Ticks</th><th class="num">Done at</th><th class="num">Gold</th><th class="num">Metal</th><th></th></tr></thead>
      <tbody>${rows}<tr class="k-sum"><td>Total</td><td class="num">${p.ticks}</td><td></td><td class="num">${fmtInt(p.gold)}</td><td class="num">${fmtInt(p.metal)}</td><td></td></tr></tbody>`;
  }

  /** Rungs still dark below one the route lights, which is easy to miss on the way up a lane. */
  function skipped(r) {
    const out = [];
    K.CATS.forEach((_, i) => {
      const after = r.plan.after[i] & 31;
      const fresh = after & ~r.have[i];
      for (let bit = 1; bit * 2 <= fresh; bit *= 2) if (!(after & bit) && (ASKED[i] & bit)) out.push(rungName(i, K.rungOf(bit)));
    });
    return out;
  }

  const RACE_NOTE = {
    Dwarf: 'Dwarves are never offered a science that lights a Magic rung, Apocalypse included, so every spell that needs one stays out of reach.',
    Giant: 'Giants are never offered a science that lights a Thievery rung, Apocalypse included, so Pillage and every op that needs one stay out of reach. Their own Theology and City planning light none.',
  };

  function timeNote(r, k) {
    if (r.plan.factor === 1) return '';
    const raceTime = (K.RACE[r.race] || {}).time || 0;
    const docks = Math.min(Math.max(Number(k.docks) || 0, 0), K.DOCK_CAP);
    const parts = [raceTime && `${r.race} ${raceTime > 0 ? '+' : '−'}${Math.abs(raceTime)}%`, docks && `docks −${trim(docks * -K.DOCK_TIME, 1)}%`].filter(Boolean);
    return `Research time ×${trim(r.plan.factor, 3)}: ${parts.join(', ')}. Each science rounds to a whole tick when it starts.`;
  }

  const knowledgePage = {
    id: 'knowledge',
    defaults: () => ({ race: '', docks: 0, by: 'time', mode: 'goal', known: {}, goals: {} }),

    init() {},

    sync(state) {
      const k = state.knowledge;
      if (k.by !== 'gold') k.by = 'time';
      if (k.mode !== 'known') k.mode = 'goal';
      // Every tab syncs on every keystroke anywhere, so only redraw when this tab's inputs changed.
      const key = JSON.stringify(k);
      if (key === drawn) return;
      drawn = key;

      const r = read(k);
      const p = r.plan;
      const n = p.steps.length;

      $('#knTicks').textContent = `${fmtInt(p.ticks)} ticks`;
      $('#knCount').textContent = n ? `${n} science${n > 1 ? 's' : ''} to research` : r.goals.size ? 'nothing left to research' : 'no goal picked';
      $('#knGold').textContent = fmtInt(p.gold);
      $('#knMetal').textContent = fmtInt(p.metal);

      $('#knTime').textContent = timeNote(r, k);
      $('#knRaceNote').textContent = RACE_NOTE[r.race] || '';

      // Redrawing replaces the button that was clicked, so put the focus back on its replacement.
      const board = $('#knBoard');
      const focused = board.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      board.innerHTML = boardHtml(r);
      board.classList.toggle('is-marking', k.mode === 'known');
      if (focused) { const again = board.querySelector(`[data-id="${focused}"]`); if (again && !again.disabled) again.focus(); }

      $('#knOrder').innerHTML = orderHtml(r);
      $('#knOrderEmpty').hidden = n > 0;
      $('#knOrderEmpty').textContent = r.goals.size ? 'Every goal is already unlocked.' : 'Click anything on the board to make it a goal.';
      const dark = n ? skipped(r) : [];
      $('#knSkipped').textContent = dark.length ? `Left dark on this route: ${dark.join(', ')}.` : '';
      $('#knClear').hidden = !Object.values(k.goals).some(Boolean);
    },

    action(action, btn, state) {
      const k = state.knowledge;
      const id = btn.dataset.id;
      if (action === 'knClear') { k.goals = {}; return true; }
      if (action === 'knDone') { k.known[id] = true; delete k.goals[id]; return true; }
      if (action !== 'knPick') return false;
      const r = read(k);
      if (!K.SCIENCE_BY_ID[id] || (k.mode === 'goal' && !r.known.has(id))) {
        if (k.goals[id]) delete k.goals[id]; else k.goals[id] = true;
      } else if (k.mode === 'known' && !r.start.includes(id)) {
        if (r.known.has(id)) delete k.known[id];
        else {
          // Marking a science also marks the route to it, so a lane takes one click.
          const route = K.plan({ race: r.race, docks: k.docks, known: [...r.known], goals: [id], by: k.by });
          for (const s of route.steps) { k.known[s.id] = true; delete k.goals[s.id]; }
        }
      }
      return true;
    },
  };

  (window.TKoCPages ||= []).push(knowledgePage);
})();
