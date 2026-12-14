/* The Economy simulator tab. Maths lives in economy.js; saved state, input binding and
 * tab switching live in app.js, which calls init/sync/action on the page below. */
(() => {
  'use strict';

  const E = window.TKoCEconomy;
  const $ = (sel) => document.querySelector(sel);
  const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
  const signed = (n) => { const r = Math.round(Number(n) || 0); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-US'); };
  const trim = (n, dp = 1) => String(Number(Number(n).toFixed(dp)));
  const pctOf = (n, acres) => (acres ? n / acres * 100 : 0);

  let app = null;

  const net = (e, focus, override) => E.economy(e, override).net[focus];
  const unlocked = (e) => E.BUILDINGS.filter((b) => !E.isLocked(e, b));

  /* ------------------------------------------------------------------ *
   * Building rows
   * ------------------------------------------------------------------ */

  function buildRows() {
    $('#ecBuildings').innerHTML = '<div class="b-row b-head"><span>Building</span><span></span><span>Acres</span><span>Land</span><span id="ecNextHead"></span></div>'
      + E.BUILDINGS.map((b) => `<div class="b-row" data-b="${b.id}">
          <span class="b-name"><b></b><small></small></span>
          <input type="range" data-k="economy.b.${b.id}" min="0" step="1">
          <span class="unit-input"><input type="number" data-k="economy.b.${b.id}" min="0" step="1"></span>
          <output class="b-pct"></output>
          <span class="b-next"><span class="meter"><i></i></span><output></output></span>
        </div>`).join('');
  }

  /** Keep the buildings inside the land: a slider or box stops at the acres the others leave free. */
  function clampToLand(ev) {
    const el = ev.target;
    const k = el.dataset?.k || '';
    if (!k.startsWith('economy.b.')) return;
    const e = app.state.economy;
    const n = E.counts(e);
    const id = k.slice('economy.b.'.length);
    const free = Math.max(0, Math.floor(Number(e.acres) || 0) - Object.keys(n).reduce((sum, key) => sum + (key === id ? 0 : n[key]), 0));
    if (Number(el.value) > free) el.value = free;
  }

  function syncRows(e, r) {
    const focus = e.focus;
    // What one more slice of land adds as each building, against leaving it bare.
    const slice = Math.max(1, Math.round(r.acres / 100));
    const next = {};
    for (const b of unlocked(e)) next[b.id] = net(e, focus, { [b.id]: r.n[b.id] + slice }) - r.net[focus];
    const best = Math.max(0, ...Object.values(next));

    $('#ecNextHead').textContent = `${focus} from +${fmtInt(slice)} acres`;
    for (const b of E.BUILDINGS) {
      const row = $(`#ecBuildings [data-b="${b.id}"]`);
      const locked = E.isLocked(e, b);
      const name = E.buildingName(b, e.race);
      row.classList.toggle('is-dim', locked);
      row.querySelector('.b-name b').textContent = name;
      const share = pctOf(r.n[b.id], r.acres);
      row.querySelector('.b-name small').textContent = locked ? `needs ${E.SCIENCES[b.needs]}`
        : [b.unitGold && `units −${trim(r.unitDiscount)}% gold`, b.cap && share > b.cap && `${b.unitGold ? 'discount' : 'income bonus'} stops at ${b.cap}% of land`].filter(Boolean).join(' · ');
      for (const input of row.querySelectorAll('input')) {
        input.disabled = locked;
        input.max = r.acres;
        // The box's arrows move by the same slice of land the last column is priced for.
        if (input.type === 'number') input.step = slice;
        // app.js filled the value in before max was raised, so a slider would stick at its old max.
        if (input !== document.activeElement) input.value = e.b[b.id];
        input.setAttribute('aria-label', `${name} acres`);
      }
      row.querySelector('.b-pct').textContent = locked ? '—' : `${trim(share)}%`;
      const v = next[b.id];
      row.querySelector('.b-next output').textContent = locked ? '—' : signed(v);
      row.querySelector('.meter i').style.width = locked || !(best > 0) ? '0' : `${Math.max(0, v) / best * 100}%`;
    }
    $('#ecNextHint').textContent = `The last column is the net ${focus} a tick you would gain by building ${fmtInt(slice)} more acres of that row on bare land. To improve a full province, take acres from a row with a low figure and give them to a row with a high one.`;
  }

  /* ------------------------------------------------------------------ *
   * Page
   * ------------------------------------------------------------------ */

  const raceText = (race) => {
    const r = E.RACE[race];
    if (!race) return 'No race selected';
    if (!r) return `${race}: no income or housing bonus`;
    return `${race}: ` + Object.entries(r).map(([k, v]) => `${k} ${v > 0 ? '+' : '−'}${Math.abs(v)}%`).join(' · ');
  };

  // Names on the game's Buildings page, as app.js keys them (lower case, letters only, no final s).
  const PASTE_NAMES = {
    farm: 'farm', wall: 'wall', home: 'home', marketplace: 'market', inn: 'inn', wizardtower: 'tower',
    temple: 'temple', crypt: 'temple', mine: 'mine', dock: 'docks',
    barrack: 'barracks', blacksmith: 'other', stable: 'other', beastden: 'other',
  };
  let pullNote = '';

  /** Copy what the Attack calculator's pastes know into the simulator. Returns a line saying what came across. */
  function pullProvince(e) {
    const p = app.attackerProvince();
    const got = [];
    if (p.race) { e.race = p.race; got.push(p.race); }
    if (p.acres) { e.acres = p.acres; got.push(`${fmtInt(p.acres)} acres`); }
    if (p.military) { e.military = p.military; got.push(`${fmtInt(p.military)} military`); }
    const rows = Object.entries(p.buildings);
    if (rows.length) {
      for (const b of E.BUILDINGS) e.b[b.id] = 0;
      const unknown = [];
      for (const [key, row] of rows) {
        const id = PASTE_NAMES[key];
        if (id) e.b[id] += row.built + (e.withProgress ? row.progress : 0);
        else unknown.push(row.name);
      }
      // Owning a building means its science is in.
      for (const b of E.BUILDINGS) if (b.needs && e.b[b.id] > 0) e.sci[b.needs] = true;
      got.push(`${rows.length - unknown.length} buildings` + (unknown.length ? ` (not used: ${unknown.join(', ')})` : ''));
    }
    if (!got.length) return 'Nothing to pull yet. Paste your province and Buildings pages on the Attack calculator tab.';
    e.peasants.manual = false;
    const missing = [!p.acres && 'acres', !p.military && 'military', !rows.length && 'buildings'].filter(Boolean);
    return `Pulled ${p.name ? `${p.name}: ` : ''}${got.join(' · ')}.` + (missing.length ? ` Not found: ${missing.join(', ')}.` : '') + ' Science and spells are not on those pages, so set them here.';
  }

  const economyPage = {
    id: 'economy',
    defaults: () => ({
      race: '', acres: 1000, military: 2000, focus: 'gold',
      peasants: { manual: false, n: 15000 },
      sci: { mining: true, agriculture: false, trade: false, planning: false },
      enchanted: { on: false, n: 1, str: 100 }, rotten: { on: false, n: 1, str: 100 }, vermin: { on: false, n: 1, str: 100 },
      king: { on: false, n: 3, max: 5 }, withProgress: false,
      b: { home: 200, farm: 150, mine: 50, market: 200, temple: 100, docks: 0, inn: 50, tower: 50, wall: 50, barracks: 50, other: 0 },
    }),

    init(api) {
      app = api;
      buildRows();
      // Capture, so the value is already inside the land when app.js reads it.
      document.addEventListener('input', clampToLand, true);
      // Registered after app.js's own listener, so the tick box is already saved: pull again with the new setting.
      document.addEventListener('input', (ev) => {
        if (ev.target.dataset?.k !== 'economy.withProgress') return;
        pullNote = pullProvince(app.state.economy);
        app.save();
        app.sync();
      });
    },

    action(action, btn, state) {
      if (action === 'ecoPull') { pullNote = pullProvince(state.economy); return true; }
      return false;
    },

    sync(state) {
      const e = state.economy;
      if (!E.RESOURCES.includes(e.focus)) e.focus = 'gold';

      const r = E.economy(e);
      for (const res of E.RESOURCES) {
        const id = res[0].toUpperCase() + res.slice(1);
        $(`#ec${id}In`).textContent = fmtInt(r.income[res]);
        $(`#ec${id}Up`).textContent = r.upkeep[res] ? signed(-r.upkeep[res]) : '—';
        $(`#ec${id}Net`).textContent = signed(r.net[res]);
        $(`#ec${id}Net`).classList.toggle('is-neg', r.net[res] < 0);
      }
      $('#ecPullInfo').textContent = pullNote;

      // Until it is set by hand, the peasants box shows the calculated figure and follows the buildings.
      if (!e.peasants.manual) {
        e.peasants.n = r.peasants;
        const box = $('[data-k="economy.peasants.n"]');
        if (box !== document.activeElement) box.value = r.peasants;
      }
      $('#ecPeasants').textContent = e.peasants.manual
        ? `Housing ${fmtInt(r.housing)}, room for ${fmtInt(r.room)} peasants. Homes change nothing while peasants are set by hand.`
        : `Peasants at full housing: ${fmtInt(r.housing)} housing less ${fmtInt(r.military)} military. Type over the number to use your own.`;
      $('#ecRaceLabel').textContent = raceText(e.race);

      const over = r.unused < 0;
      $('#ecLand i').style.width = `${Math.min(100, pctOf(r.built, r.acres))}%`;
      $('#ecLandInfo').textContent = over
        ? `${fmtInt(r.built)} acres of buildings on ${fmtInt(r.acres)} acres: ${fmtInt(-r.unused)} too many.`
        : `${fmtInt(r.built)} of ${fmtInt(r.acres)} acres built · ${fmtInt(r.unused)} bare (${trim(pctOf(r.unused, r.acres))}%)`;
      $('#ecLandInfo').classList.toggle('warn', over);

      syncRows(e, r);

      const cell = (v, plain) => `<output${v ? '' : ' class="zero"'}>${plain ? fmtInt(v) : v ? signed(v) : '—'}</output>`;
      const tr = (label, o, cls = '', plain = false) => `<div class="eco-row ${cls}"><span>${label}</span>${E.RESOURCES.map((res) => cell(o[res], plain)).join('')}</div>`;
      const neg = (o) => Object.fromEntries(E.RESOURCES.map((res) => [res, -o[res]]));
      $('#ecTable').innerHTML = '<div class="eco-row eco-head"><span></span><span>Gold</span><span>Food</span><span>Metal</span></div>'
        + r.rows.filter((row) => E.RESOURCES.some((res) => row[res])).map((row) => tr(row.label, row)).join('')
        + tr('Income', r.income, 'sum', true) + tr('Upkeep', neg(r.upkeep)) + tr('Net', r.net, 'sum final');

      const king = E.kingBonus(e.king.n, e.king.max);
      $('#ecKing').textContent = `+${king}%`;
      $('#ecKing').classList.toggle('on', !!e.king.on && king > 0);
      $('#ecKingNote').textContent = Number(e.king.n) > Number(e.king.max) ? 'No bonus for a kingdom over the max.' : '';

      const COLS = [...E.RESOURCES, 'housing'];
      const pct = (m) => (Math.abs(m - 1) < 1e-9 ? '<output class="zero">—</output>' : `<output>${m > 1 ? '+' : '−'}${trim(Math.abs(m - 1) * 100)}%</output>`);
      const total = Object.fromEntries(COLS.map((c) => [c, r.bonuses.reduce((m, b) => m * b[c], 1)]));
      const shown = r.bonuses.filter((b) => COLS.some((c) => Math.abs(b[c] - 1) > 1e-9));
      const bonusRow = (label, o, cls = '') => `<div class="eco-row c4 ${cls}"><span>${label}</span>${COLS.map((c) => pct(o[c])).join('')}</div>`;
      $('#ecBonuses').innerHTML = '<div class="eco-row c4 eco-head"><span></span><span>Gold</span><span>Food</span><span>Metal</span><span>Housing</span></div>'
        + (shown.length ? shown.map((b) => bonusRow(b.label, b)).join('') : '<div class="eco-row c4"><span>No bonuses active</span></div>')
        + bonusRow('Total', total, 'sum final');
    },
  };

  (window.TKoCPages ||= []).push(economyPage);
})();
