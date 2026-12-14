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
        : b.cap && share > b.cap ? `income bonus stops at ${b.cap}% of land` : '';
      for (const input of row.querySelectorAll('input')) {
        input.disabled = locked;
        input.max = r.acres;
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
   * Trade-off map: net income across every split of the land two buildings can share
   * ------------------------------------------------------------------ */

  const MAP = { left: 46, right: 14, top: 12, bottom: 40, cells: 36, max: 400, shades: 7 };

  function axisTicks(hi, want = 5) {
    const mag = 10 ** Math.floor(Math.log10(hi / want));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => hi / s <= want);
    const out = [];
    for (let v = 0; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
    return out;
  }

  /** The best whole-acre split near a starting point, and the best along "same total as now". */
  function findBest(e, focus, X, Y, avail, start, total) {
    const at = (x, y) => ({ x, y, v: net(e, focus, { [X.id]: x, [Y.id]: y }) });
    const better = (a, b) => (b.v > a.v ? b : a);
    const cell = avail / MAP.cells;
    const stride = Math.max(1, Math.floor(cell / 10));
    let best = start;
    for (let x = Math.max(0, Math.floor(start.x - cell)); x <= Math.min(avail, start.x + cell); x += stride) {
      for (let y = Math.max(0, Math.floor(start.y - cell)); y <= Math.min(avail - x, start.y + cell); y += stride) best = better(best, at(x, y));
    }
    let split = at(Math.min(total, avail), 0);
    const lineStride = Math.max(1, Math.floor(total / 2000));
    for (let x = 0; x <= total; x += lineStride) split = better(split, at(x, total - x));
    return { best: better(best, split), split };
  }

  function drawMap(e, r) {
    const box = $('#ecMap');
    const focus = e.focus;
    const X = E.BUILDING_BY_ID[e.mapX];
    const Y = E.BUILDING_BY_ID[e.mapY];
    const nameX = E.buildingName(X, e.race);
    const nameY = E.buildingName(Y, e.race);
    const cur = { x: r.n[X.id], y: r.n[Y.id], v: r.net[focus] };
    const total = cur.x + cur.y;
    // Land the pair can share: everything the other buildings are not using.
    const avail = r.acres - (r.built - total);

    $('#ecMapHint').textContent = `Net ${focus} a tick for every way ${nameX} and ${nameY} can share the ${fmtInt(Math.max(0, avail))} acres the other buildings leave. Click the map to use a split.`;
    if (!(avail > 0) || r.unused < 0) {
      box.innerHTML = '<p class="empty">No land to share between these two.</p>';
      $('#ecMapLegend').innerHTML = '';
      $('#ecMapBest').innerHTML = '';
      box._map = null;
      return;
    }

    const { left, right, top, bottom, cells: N } = MAP;
    const w = Math.max(280, Math.round(box.clientWidth) || 520);
    const size = Math.min(w - left - right, MAP.max);
    const h = top + size + bottom;
    const sx = (v) => left + v / avail * size;
    const sy = (v) => top + size - v / avail * size;
    const px = size / N;

    // One sample at the middle of each cell under the "all the land is used" diagonal.
    const grid = [];
    let lo = Infinity;
    let hi = -Infinity;
    let top1 = null;
    for (let i = 0; i < N; i++) {
      for (let j = 0; i + j < N; j++) {
        const c = { i, j, x: Math.round((i + 0.5) * avail / N), y: Math.round((j + 0.5) * avail / N) };
        c.v = net(e, focus, { [X.id]: c.x, [Y.id]: c.y });
        grid.push(c);
        lo = Math.min(lo, c.v);
        hi = Math.max(hi, c.v);
        if (!top1 || c.v > top1.v) top1 = c;
      }
    }
    const { best, split } = findBest(e, focus, X, Y, avail, top1, total);
    hi = Math.max(hi, best.v, cur.v);
    lo = Math.min(lo, cur.v);
    const shade = (v) => (hi > lo ? Math.min(MAP.shades - 1, Math.floor((v - lo) / (hi - lo) * MAP.shades)) : 0);

    let g = '<g shape-rendering="crispEdges">';
    for (const c of grid) g += `<rect class="cell s${shade(c.v)}" x="${(left + c.i * px).toFixed(2)}" y="${(top + size - (c.j + 1) * px).toFixed(2)}" width="${px.toFixed(2)}" height="${px.toFixed(2)}"/>`;
    g += '</g>';

    const pctMax = avail / r.acres * 100;
    for (const t of axisTicks(pctMax, w < 420 ? 4 : 6)) {
      const v = t / 100 * r.acres;
      g += `<line class="grid-line" x1="${sx(v)}" x2="${sx(v)}" y1="${sy(0)}" y2="${sy(0) + 4}"/>`;
      g += `<text class="axis-text" x="${sx(v)}" y="${sy(0) + 17}" text-anchor="middle">${trim(t)}%</text>`;
      g += `<line class="grid-line" x1="${left - 4}" x2="${left}" y1="${sy(v)}" y2="${sy(v)}"/>`;
      g += `<text class="axis-text" x="${left - 8}" y="${sy(v) + 4}" text-anchor="end">${trim(t)}%</text>`;
    }
    g += `<text class="axis-text axis-title" x="${left + size / 2}" y="${h - 4}" text-anchor="middle">${nameX}, % of land</text>`;
    g += `<text class="axis-text axis-title" transform="translate(12 ${top + size / 2}) rotate(-90)" text-anchor="middle">${nameY}, % of land</text>`;

    // Every split of the acres the pair has now lies on this line.
    if (total > 0 && total <= avail) g += `<line class="same-land" x1="${sx(total)}" y1="${sy(0)}" x2="${sx(0)}" y2="${sy(total)}"/>`;
    const label = (p, text, cls) => {
      const flip = sx(p.x) > left + size - 60;
      const low = sy(p.y) < top + 20;
      return `<text class="cur-label ${cls}" x="${sx(p.x) + (flip ? -10 : 10)}" y="${sy(p.y) + (low ? 16 : -8)}" text-anchor="${flip ? 'end' : 'start'}">${text}</text>`;
    };
    const splitGain = split.v - cur.v;
    const bestGain = best.v - cur.v;
    const showSplit = splitGain > 0 && (split.x !== best.x || split.y !== best.y);
    if (showSplit) g += `<rect class="mark-split" x="${sx(split.x) - 5}" y="${sy(split.y) - 5}" width="10" height="10" transform="rotate(45 ${sx(split.x)} ${sy(split.y)})"/>`;
    if (bestGain > 0) g += `<circle class="mark-best" cx="${sx(best.x)}" cy="${sy(best.y)}" r="7"/>` + label(best, 'best', '');
    g += `<circle class="dot" cx="${sx(cur.x)}" cy="${sy(cur.y)}" r="5"/>` + label(cur, 'now', '');
    g += '<rect class="cell-hover" visibility="hidden"/>';

    let svg = box.querySelector('svg');
    if (!svg) {
      box.innerHTML = '<svg role="img" class="can-pick"></svg><div class="chart-tip" hidden><b></b><span></span></div>';
      svg = box.querySelector('svg');
      wireMap(box);
    }
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.style.maxWidth = `${w}px`;
    svg.setAttribute('aria-label', `Net ${focus} a tick by ${nameX} and ${nameY}. Now ${fmtInt(cur.x)} and ${fmtInt(cur.y)} acres for ${signed(cur.v)}. Best is ${fmtInt(best.x)} and ${fmtInt(best.y)} acres for ${signed(best.v)}.`);
    svg.innerHTML = g;
    box._map = { e, focus, X, Y, nameX, nameY, avail, acres: r.acres, w, size, px, N };

    $('#ecMapLegend').innerHTML = `<span>${signed(lo)}</span><i>${Array.from({ length: MAP.shades }, (_, s) => `<b class="s${s}"></b>`).join('')}</i><span>${signed(hi)} ${focus}</span>`
      + '<span class="key"><i class="k-now"></i>now</span><span class="key"><i class="k-best"></i>best</span><span class="key"><i class="k-line"></i>same acres as now</span>';

    const line = (title, p, gain) => `<p><b>${title}</b> ${fmtInt(p.x)} ${nameX} + ${fmtInt(p.y)} ${nameY}: ${signed(p.v)} ${focus}, ${signed(gain)} on now
      <button type="button" class="ghost small" data-action="ecoUse" data-x="${p.x}" data-y="${p.y}">Use</button></p>`;
    $('#ecMapBest').innerHTML = (bestGain > 0 ? line('Best', best, bestGain) : '<p><b>Best</b> You are on the best split for these two.</p>')
      + (showSplit ? line(`Best with the same ${fmtInt(total)} acres`, split, splitGain) : '');
  }

  function wireMap(box) {
    const svg = box.querySelector('svg');
    const cellAt = (ev) => {
      const m = box._map;
      if (!m) return null;
      const rect = svg.getBoundingClientRect();
      const scale = m.w / rect.width;
      const i = Math.floor(((ev.clientX - rect.left) * scale - MAP.left) / m.px);
      const j = Math.floor((MAP.top + m.size - (ev.clientY - rect.top) * scale) / m.px);
      if (i < 0 || j < 0 || i + j >= m.N) return null;
      return { i, j, x: Math.round((i + 0.5) * m.avail / m.N), y: Math.round((j + 0.5) * m.avail / m.N), scale };
    };
    const hide = () => {
      box.querySelector('.cell-hover')?.setAttribute('visibility', 'hidden');
      box.querySelector('.chart-tip').hidden = true;
    };
    svg.addEventListener('pointermove', (ev) => {
      const c = cellAt(ev);
      if (!c) { hide(); return; }
      const m = box._map;
      const hover = box.querySelector('.cell-hover');
      const cx = MAP.left + c.i * m.px;
      for (const [k, v] of [['x', cx], ['y', MAP.top + m.size - (c.j + 1) * m.px], ['width', m.px], ['height', m.px], ['visibility', 'visible']]) hover.setAttribute(k, v);
      const tip = box.querySelector('.chart-tip');
      tip.hidden = false;
      tip.querySelector('b').textContent = `${signed(net(m.e, m.focus, { [m.X.id]: c.x, [m.Y.id]: c.y }))} ${m.focus}`;
      tip.querySelector('span').textContent = `${m.nameX} ${fmtInt(c.x)} (${trim(pctOf(c.x, m.acres))}%) · ${m.nameY} ${fmtInt(c.y)} (${trim(pctOf(c.y, m.acres))}%)`;
      const at = (cx + m.px) / c.scale;
      tip.style.left = `${at > box.clientWidth - tip.offsetWidth - 12 ? Math.max(0, cx / c.scale - tip.offsetWidth - 8) : at + 8}px`;
    });
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('click', (ev) => {
      const c = cellAt(ev);
      if (c) useSplit(c.x, c.y);
    });
  }

  function useSplit(x, y) {
    const e = app.state.economy;
    e.b[e.mapX] = x;
    e.b[e.mapY] = y;
    app.save();
    app.sync();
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
    barrack: 'other', blacksmith: 'other', stable: 'other', beastden: 'other',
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
      race: '', acres: 1000, military: 2000, focus: 'gold', mapX: 'market', mapY: 'temple',
      peasants: { manual: false, n: 15000 },
      sci: { mining: true, agriculture: false, trade: false, planning: false },
      enchanted: { on: false, n: 1, str: 100 }, rotten: { on: false, n: 1, str: 100 }, vermin: { on: false, n: 1, str: 100 },
      king: { on: false, pct: 15 }, withProgress: false,
      b: { home: 200, farm: 150, mine: 50, market: 200, temple: 100, docks: 0, inn: 50, tower: 50, wall: 50, other: 50 },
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
      if (action !== 'ecoUse') return false;
      useSplit(Number(btn.dataset.x), Number(btn.dataset.y));
      return true;
    },

    sync(state) {
      const e = state.economy;
      if (!E.RESOURCES.includes(e.focus)) e.focus = 'gold';

      // The two buildings on the map: unlocked, and not the same one twice.
      const open = unlocked(e);
      const usable = (id) => open.some((b) => b.id === id);
      if (!usable(e.mapX)) e.mapX = open[0].id;
      if (!usable(e.mapY) || e.mapY === e.mapX) e.mapY = open.find((b) => b.id !== e.mapX).id;
      for (const [sel, other] of [['#ecMapX', e.mapY], ['#ecMapY', e.mapX]]) {
        const el = $(sel);
        if (!el.options.length) for (const b of E.BUILDINGS) el.add(new Option(b.name, b.id));
        for (const opt of el.options) {
          opt.textContent = E.buildingName(E.BUILDING_BY_ID[opt.value], e.race);
          opt.disabled = !usable(opt.value) || opt.value === other;
        }
        el.value = sel === '#ecMapX' ? e.mapX : e.mapY;
      }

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

      drawMap(e, r);
    },
  };

  (window.TKoCPages ||= []).push(economyPage);
})();
