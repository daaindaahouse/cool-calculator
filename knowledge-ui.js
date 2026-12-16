/* The Knowledge planner tab. Maths lives in knowledge.js; saved state, input binding and
 * tab switching live in app.js, which calls init/sync/action on the page below.
 *
 * The board only records what you know: a click marks a science known or not, and the page
 * works out what can be researched now. The route to a target is a separate card that reads
 * the board and never changes it. */
(() => {
  'use strict';

  const K = window.TKoCKnowledge;
  const $ = (sel) => document.querySelector(sel);
  const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
  const trim = (n, dp = 2) => String(Number(Number(n).toFixed(dp)));
  /** 10M, 2.5M, 750k: short enough for a chip. The tables have the full figures. */
  const short = (n) => (n >= 1e6 ? `${trim(n / 1e6)}M` : n >= 1e3 ? `${trim(n / 1e3)}k` : String(n));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // The Giant twins take the place of these two on a Giant's board.
  const GIANT_TWIN = { theology: 'giant-s-theology', 'city-planning': 'giant-s-city-planning' };
  // Unit unlocks are named after the race's own units once a race is picked.
  const UNIT_NAME = { Attack: 'Off', Thieves: 'Thieves', Magicians: 'Wizards', Elite: 'Elites' };
  const KIND_NAME = { attack: 'Attacks', unit: 'Units', building: 'Buildings', spell: 'Spells', op: 'Ops' };

  // Rungs are shown as I to V. The game prints them as the bit values 1, 2, 4, 8 and 16.
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
  const rungName = (lane, rung) => `${K.CATS[lane].short} ${ROMAN[rung]}`;

  // The rungs some science or unlock asks for, by category.
  const ASKED = [...K.SCIENCES, ...K.UNLOCKS].reduce((all, x) => all.map((m, i) => m | x.req[i]), [0, 0, 0, 0]);

  let drawn = '';

  /** The rungs in a requirement or a "gives", as [{ label, met }]. met says whether `lv` holds the rung. */
  function rungs(mask, lv = null, skip = -1) {
    const out = [];
    mask.forEach((m, i) => {
      if (i === skip) return;
      for (let bit = 1; bit <= 16; bit *= 2) if (m & bit) out.push({ label: rungName(i, K.rungOf(bit)), met: !lv || (lv[i] & bit) !== 0 });
    });
    return out;
  }
  const labels = (list) => list.map((x) => x.label).join(' + ');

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

  /** Everything the page is drawn from. */
  function read(k) {
    const race = k.race || '';
    const pool = K.available(race);
    const inPool = new Set(pool.map((s) => s.id));
    const start = K.startKnown(race);
    const known = new Set([...Object.keys(k.known || {}).filter((id) => k.known[id] && inPool.has(id)), ...start]);
    const have = K.levels(known);
    const unlocks = unlocksFor(race);
    const open = new Set(unlocks.filter((u) => K.canReach(u.req, race)).map((u) => u.id));
    const now = K.researchable(race, [...known]);
    return { race, docks: k.docks, factor: K.timeFactor(race, k.docks), pool, inPool, start, known, have, unlocks, open, now, can: new Set(now.map((s) => s.id)) };
  }

  /* ------------------------------------------------------------------ *
   * Board
   * ------------------------------------------------------------------ */

  function scienceChip(s, r) {
    const off = !r.inPool.has(s.id);
    const known = r.known.has(s.id);
    const fixed = r.start.includes(s.id);
    const state = off ? 'is-off' : known ? 'is-known' : r.can.has(s.id) ? 'is-can' : 'is-locked';
    const tag = off ? `not for ${r.race}` : fixed ? 'from the start' : known ? 'known' : r.can.has(s.id) ? 'can research' : '';
    const cost = [`${K.ticksFor(s, r.factor)} ticks`, `${short(s.gold)} gold`, s.metal ? `${short(s.metal)} metal` : ''].filter(Boolean).join(' · ');
    const needs = rungs(s.req, known || off ? null : r.have);
    // Rungs it lights outside its own lane, when it does not need them itself and something asks for them.
    const also = rungs(s.gives.map((g, i) => (i === s.lane ? 0 : g & ~s.req[i] & ASKED[i])));
    return `<button type="button" class="k-sci ${state}" data-action="knToggle" data-id="${s.id}"${off || fixed ? ' disabled' : ''} aria-pressed="${known}">
        <b>${esc(s.name)}${tag ? `<i>${tag}</i>` : ''}</b>
        <small>${cost}</small>
        ${s.effect ? `<small>${esc(s.effect)}</small>` : ''}
        ${needs.length ? `<small>Needs ${needs.map((n) => (n.met ? n.label : `<strong>${n.label}</strong>`)).join(' + ')}</small>` : ''}
        ${also.length ? `<small>Also lights ${labels(also)}</small>` : ''}
      </button>`;
  }

  function unlockChip(u, r) {
    const have = K.reqOk(u.req, r.have);
    const state = !r.open.has(u.id) ? 'is-off' : have ? 'is-have' : '';
    const extra = u.rung ? rungs(u.req.map((m, i) => (i === u.lane ? 0 : m))) : [];
    return `<span class="k-un ${state}">${have ? '✓ ' : ''}${esc(unlockName(u, r.race))}${extra.length ? ` <small>+ ${labels(extra)}</small>` : ''}</span>`;
  }

  function boardHtml(r) {
    const shown = K.SCIENCES.filter((s) => (r.race === 'Giant' ? !GIANT_TWIN[s.id] : !s.giantOnly));
    const cell = (lane, rung) => {
      const sciences = shown.filter((s) => s.lane === lane && s.rung === rung);
      const unlocks = r.unlocks.filter((u) => u.lane === lane && u.rung === rung);
      if (!sciences.length && !unlocks.length) return `<div class="k-cell is-empty" style="--c:${lane + 1};--r:${rung + 1}"></div>`;
      return `<div class="k-cell" style="--c:${lane + 1};--r:${rung + 1}">
          <span class="k-rung ${r.have[lane] & (2 ** (rung - 1)) ? 'is-lit' : ''}" title="${rungName(lane, rung)}">${ROMAN[rung]}</span>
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

  /** The sticky bar: each lane's five rungs, lit or dark. */
  const lampsHtml = (r) => K.CATS.map((c, lane) => `<div class="v-side"><span class="v-label">${c.name}</span><span class="k-lamps">${
    Array.from({ length: K.RUNGS }, (_, i) => `<span class="k-rung ${r.have[lane] & (2 ** i) ? 'is-lit' : ''}">${ROMAN[i + 1]}</span>`).join('')}</span></div>`).join('');

  /* ------------------------------------------------------------------ *
   * Can research now
   * ------------------------------------------------------------------ */

  /** What researching one science would add to what you hold now. */
  function gain(s, r) {
    const after = K.levels([...r.known, s.id]);
    const fresh = (req) => !K.reqOk(req, r.have) && K.reqOk(req, after);
    return {
      lights: rungs(after.map((m, i) => m & ~r.have[i] & ASKED[i])),
      unlocks: r.unlocks.filter((u) => r.open.has(u.id) && fresh(u.req)).map((u) => unlockName(u, r.race)),
      opens: r.pool.filter((x) => x.id !== s.id && !r.known.has(x.id) && fresh(x.req)).map((x) => x.name),
    };
  }

  function nowHtml(r) {
    if (!r.now.length) return '';
    const rows = r.now.map((s) => {
      const g = gain(s, r);
      const lines = [
        s.effect && esc(s.effect),
        g.lights.length && `Lights ${labels(g.lights)}`,
        g.unlocks.length && `Unlocks ${esc(g.unlocks.join(', '))}`,
        g.opens.length && `Opens ${esc(g.opens.join(', '))}`,
      ].filter(Boolean);
      return `<tr><td>${esc(s.name)}</td><td class="num">${K.ticksFor(s, r.factor)}</td><td class="num">${fmtInt(s.gold)}</td><td class="num">${fmtInt(s.metal)}</td>
        <td class="k-gain">${lines.map((l) => `<span>${l}</span>`).join('') || '—'}</td>
        <td class="num"><button type="button" class="ghost small" data-action="knToggle" data-id="${s.id}">Known</button></td></tr>`;
    }).join('');
    return `<thead><tr><th>Science</th><th class="num">Ticks</th><th class="num">Gold</th><th class="num">Metal</th><th>Gives</th><th></th></tr></thead><tbody>${rows}</tbody>`;
  }

  /* ------------------------------------------------------------------ *
   * Route to a target
   * ------------------------------------------------------------------ */

  /** Everything not reached yet that this race can reach, as <select> options. */
  function targetOptions(r) {
    const group = (label, items) => (items.length ? `<optgroup label="${label}">${items.map(([id, name]) => `<option value="${id}">${esc(name)}</option>`).join('')}</optgroup>` : '');
    const sciences = r.pool.filter((s) => !r.known.has(s.id)).map((s) => [s.id, s.name]);
    const left = r.unlocks.filter((u) => r.open.has(u.id) && !K.reqOk(u.req, r.have));
    return '<option value="">Target…</option>' + group('Sciences', sciences)
      + Object.keys(KIND_NAME).map((kind) => group(KIND_NAME[kind], left.filter((u) => u.kind === kind).map((u) => [u.id, unlockName(u, r.race)]))).join('');
  }

  function routeHtml(p) {
    let at = 0;
    const rows = p.steps.map((s, i) => {
      at += s.ticks;
      return `<tr><td>${i + 1}. ${esc(s.name)}</td><td class="num">${s.ticks}</td><td class="num">${at}</td><td class="num">${fmtInt(s.gold)}</td><td class="num">${fmtInt(s.metal)}</td></tr>`;
    }).join('');
    return `<thead><tr><th>Science</th><th class="num">Ticks</th><th class="num">Done at</th><th class="num">Gold</th><th class="num">Metal</th></tr></thead>
      <tbody>${rows}<tr class="k-sum"><td>Total</td><td class="num">${p.ticks}</td><td></td><td class="num">${fmtInt(p.gold)}</td><td class="num">${fmtInt(p.metal)}</td></tr></tbody>`;
  }

  /** Rungs still dark below one the route lights, which is easy to miss on the way up a lane. */
  function skipped(p) {
    const out = [];
    K.CATS.forEach((_, i) => {
      const after = p.after[i] & 31;
      const fresh = after & ~p.have[i];
      for (let bit = 1; bit * 2 <= fresh; bit *= 2) if (!(after & bit) && (ASKED[i] & bit)) out.push(rungName(i, K.rungOf(bit)));
    });
    return out;
  }

  const RACE_NOTE = {
    Dwarf: 'Dwarves are never offered a science that lights a Magic rung, Apocalypse included, so every spell that needs one stays out of reach.',
    Giant: 'Giants are never offered a science that lights a Thievery rung, Apocalypse included, so Pillage and every op that needs one stay out of reach. Their own Theology and City planning light none.',
  };

  function timeNote(r) {
    if (r.factor === 1) return '';
    const raceTime = (K.RACE[r.race] || {}).time || 0;
    const docks = Math.min(Math.max(Number(r.docks) || 0, 0), K.DOCK_CAP);
    const parts = [raceTime && `${r.race} ${raceTime > 0 ? '+' : '−'}${Math.abs(raceTime)}%`, docks && `docks −${trim(docks * -K.DOCK_TIME, 1)}%`].filter(Boolean);
    return `Research time ×${trim(r.factor, 3)}: ${parts.join(', ')}. Each science rounds to a whole tick when it starts.`;
  }

  const knowledgePage = {
    id: 'knowledge',
    defaults: () => ({ race: '', docks: 0, known: {}, target: '' }),

    init() {},

    sync(state) {
      const k = state.knowledge;
      // Every tab syncs on every keystroke anywhere, so only redraw when this tab's inputs changed.
      if (JSON.stringify(k) === drawn) return;

      const r = read(k);
      $('#knLevels').innerHTML = lampsHtml(r);
      $('#knTime').textContent = timeNote(r);
      $('#knRaceNote').textContent = RACE_NOTE[r.race] || '';

      // Redrawing replaces the button that was clicked, so put the focus back on its replacement.
      const board = $('#knBoard');
      const focused = board.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      board.innerHTML = boardHtml(r);
      if (focused) { const again = board.querySelector(`[data-id="${focused}"]`); if (again && !again.disabled) again.focus(); }

      $('#knNow').innerHTML = nowHtml(r);
      $('#knNowEmpty').hidden = r.now.length > 0;

      // A target that has been reached, or that this race cannot reach, drops off the list.
      const select = $('#knTarget');
      select.innerHTML = targetOptions(r);
      if (![...select.options].some((o) => o.value === k.target)) k.target = '';
      select.value = k.target;
      const p = k.target ? K.plan({ race: r.race, docks: r.docks, known: [...r.known], goals: [k.target] }) : null;
      $('#knRoute').innerHTML = p ? routeHtml(p) : '';
      const dark = p ? skipped(p) : [];
      $('#knSkipped').textContent = dark.length ? `Left dark on this route: ${dark.join(', ')}.` : '';

      drawn = JSON.stringify(k);
    },

    action(action, btn, state) {
      if (action !== 'knToggle') return false;
      const k = state.knowledge;
      const id = btn.dataset.id;
      const r = read(k);
      if (r.known.has(id)) delete k.known[id];
      else {
        // Marking a science also marks the route to it, so a lane takes one click.
        for (const s of K.plan({ race: r.race, docks: r.docks, known: [...r.known], goals: [id] }).steps) k.known[s.id] = true;
      }
      return true;
    },
  };

  (window.TKoCPages ||= []).push(knowledgePage);
})();
