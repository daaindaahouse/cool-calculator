(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Game data. Edit here if the game ever changes.
   * ------------------------------------------------------------------ */

  // Unit | Race | Type | Attack | Defence
  const UNIT_TABLE = `
    Recruits|Human|Recruits|1|1
    Legions|Human|Attack|3|1
    Pikemen|Human|Defence|1|3
    Paladins|Human|Elite|5|5
    Thieves|Human|Thieves|1|2
    Wizards|Human|Magicians|1|1
    Goblins|Orc|Recruits|1|2
    Wolf Riders|Orc|Attack|3|1
    Black Orcs|Orc|Defence|1|3
    Trolls|Orc|Elite|6|4
    Bandits|Orc|Thieves|1|1
    Shamans|Orc|Magicians|1|1
    Recruits|Elf|Recruits|1|1
    Rangers|Elf|Attack|4|1
    Archers|Elf|Defence|1|3
    Pegasus Riders|Elf|Elite|2|6
    Thieves|Elf|Thieves|1|1
    Magicians|Elf|Magicians|1|1
    Warriors|Dwarf|Recruits|1|2
    Axe Men|Dwarf|Attack|3|2
    Dwarven Defender|Dwarf|Defence|1|4
    Iron Breakers|Dwarf|Elite|5|3
    Bandits|Dwarf|Thieves|1|1
    Magicians|Dwarf|Magicians|1|1
    Slaves|Undead|Recruits|1|1
    Skeletons|Undead|Attack|4|1
    Zombies|Undead|Defence|1|3
    Vampires|Undead|Elite|4|5
    Ghosts|Undead|Thieves|1|1
    Liches|Undead|Magicians|1|1
    Recruits|Giant|Recruits|2|2
    Fire Giants|Giant|Attack|4|2
    Frost Giants|Giant|Defence|2|4
    Earth Giants|Giant|Elite|6|6
    Thieves|Giant|Thieves|1|1
    Wizards|Giant|Magicians|1|1
  `;

  const TYPES = ['Recruits', 'Attack', 'Defence', 'Elite', 'Thieves', 'Magicians'];
  const NON_ATTACKING = new Set(['Thieves', 'Magicians']);

  const UNITS = {}; // race -> [{name, type, atk, def}] in TYPES order
  for (const row of UNIT_TABLE.trim().split('\n')) {
    const [name, race, type, atk, def] = row.trim().split('|');
    (UNITS[race] ||= []).push({ name, type, atk: +atk, def: +def });
  }
  for (const race in UNITS) UNITS[race].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
  const RACES = Object.keys(UNITS);

  const RACE_BONUS = {
    Orc: { atk: 1.09, def: 1.06 },
    Dwarf: { atk: 1, def: 1.05 },
    Giant: { atk: 1.15, def: 1.15 },
  };
  const BASE_MAX_MORALE = { Orc: 115 }; // everyone else 100
  const SPRING_MAX_MORALE = 10;

  const LIGHT_RACES = ['Dwarf', 'Human', 'Elf'];
  const DARK_RACES = ['Orc', 'Undead', 'Giant'];
  const COUNCILORS = {
    ungrim: { name: 'Ungrim Ironfist', races: LIGHT_RACES, maxMorale: 10 },
    goliath: { name: 'Goliath', races: DARK_RACES, maxMorale: 5 },
    arrk: { name: 'Arrk Maneater', races: DARK_RACES, mult: 1.08 },
    raistlin: { name: 'Raistlin Jamere', races: DARK_RACES, mult: 1.05 },
  };

  const KNOWLEDGE = { leather: 1.05, metal: 1.10, theo: 1.05 }; // theo is attack only
  const CAPS = { blacksmiths: 40, docks: 10, walls: 20 };
  const PER_STACK = { enrage: 1.075, rufunka: 1.25, shield: 1.10 };
  const WINTER_DEF = 1.05;
  // SoP rolls each unit count by a whole percent from -5 to +5 (randomNess in
  // thievery/SpyOnProvince.class.inc.php, randomPercent in ThieveryBase.class.inc.php).
  // Worst case the sheet shows 95% of the real count, so the real one is 1/0.95 of it.
  const SOP_VARIANCE = 1 / 0.95;

  /* ------------------------------------------------------------------ *
   * Parsing
   * ------------------------------------------------------------------ */

  const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');

  function parseNum(v) {
    const m = String(v).match(/-?\d[\d,]*(?:\.\d+)?/);
    return m ? Number(m[0].replace(/,/g, '')) : null;
  }

  /** Reads a "Spy on Province" paste, or your own province page. */
  function parseProvince(text) {
    const out = { name: '', number: null, ruler: '', race: '', morale: null, acres: null, hidden: 0, units: {} };
    const fields = {};
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const kv = line.match(/^([^:]+?)\s*:\s*(.*)$/);
      if (!kv) {
        const head = line.match(/^(.*?)\s*\(\s*#\s*(\d+)\s*\)$/);
        if (head && !out.name) { out.name = head[1]; out.number = +head[2]; }
        continue;
      }
      const key = norm(kv[1]);
      if (key === 'trainedunit') { out.hidden++; continue; }
      if (!(key in fields)) fields[key] = kv[2].trim();
    }
    out.ruler = fields.ruler || '';
    out.race = RACES.find((r) => r.toLowerCase() === (fields.race || '').toLowerCase()) || '';
    out.morale = 'morale' in fields ? parseNum(fields.morale) : null;
    out.acres = 'acre' in fields ? parseNum(fields.acre) : null;
    for (const u of UNITS[out.race] || []) {
      const v = fields[norm(u.name)];
      out.units[u.type] = v === undefined ? null : parseNum(v); // null = not listed / unknown
    }
    return out;
  }

  /** Reads your own Buildings page: one "Name  Built: n  In progress: n" line per building. */
  function parseBuildings(text) {
    const out = {};
    for (const raw of String(text || '').split(/\r?\n/)) {
      const m = raw.match(/^\s*(.+?)\s+Built:\s*([\d,]+)\s+In progress:\s*([\d,]+)/i);
      if (m) out[norm(m[1])] = { name: m[1].trim(), built: parseNum(m[2]) || 0, progress: parseNum(m[3]) || 0 };
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Calculation (pure: state in, numbers out)
   * ------------------------------------------------------------------ */

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
  const eligible = (who, race) => COUNCILORS[who].races.includes(race);
  const moraleCouncilorFor = (race) => (eligible('ungrim', race) ? 'ungrim' : eligible('goliath', race) ? 'goliath' : null);

  function knowledgeMult(level, forAttack) {
    let m = 1;
    if (level >= 1) m *= KNOWLEDGE.leather;
    if (level >= 2) m *= KNOWLEDGE.metal;
    if (level >= 3 && forAttack) m *= KNOWLEDGE.theo;
    return m;
  }

  // Building bonuses add to each other before multiplying with the rest
  // (Buildings::getEffect in Buildings.class.inc.php, Effect::getEffect in Effect.class.inc.php).
  function attackBuildings(s) {
    const parts = [['blacksmiths', 'Blacksmiths'], ['docks', 'Docks']]
      .map(([id, label]) => ({ id, label, pct: clamp(s[id].pct, 0, CAPS[id]), active: s[id].on }));
    const on = parts.filter((p) => p.active);
    return {
      id: 'buildings',
      label: on.map((p) => p.label).join(' + '),
      mult: 1 + on.reduce((sum, p) => sum + p.pct, 0) / 100,
      active: on.length > 0,
      parts,
    };
  }

  function attackFactors(s) {
    const race = RACE_BONUS[s.race]?.atk ?? 1;
    const know = knowledgeMult(s.knowledge, true);
    return [
      { id: 'race', label: s.race || 'Race', mult: race, active: race !== 1 },
      { id: 'knowledge', label: 'Knowledge', mult: know, active: know !== 1 },
      attackBuildings(s),
      { id: 'enrage', label: 'Enrage', mult: PER_STACK.enrage ** clamp(s.enrage.n, 0, 99), active: s.enrage.on },
      { id: 'rufunka', label: 'Rufunka', mult: PER_STACK.rufunka ** clamp(s.rufunka.n, 0, 99), active: s.rufunka.on },
      { id: 'arrk', label: COUNCILORS.arrk.name, mult: COUNCILORS.arrk.mult, active: s.arrk && eligible('arrk', s.race) },
    ];
  }

  function defenceFactors(s) {
    const race = RACE_BONUS[s.race]?.def ?? 1;
    const know = knowledgeMult(s.knowledge, false);
    return [
      { id: 'race', label: s.race || 'Race', mult: race, active: race !== 1 },
      { id: 'knowledge', label: 'Knowledge', mult: know, active: know !== 1 },
      { id: 'winter', label: 'Winter', mult: WINTER_DEF, active: s.winter },
      { id: 'walls', label: 'Walls', mult: 1 + clamp(s.walls.pct, 0, CAPS.walls) / 100, active: s.walls.on },
      { id: 'shield', label: 'Physical shield', mult: PER_STACK.shield ** clamp(s.shield.n, 0, 99), active: s.shield.on },
      { id: 'raistlin', label: COUNCILORS.raistlin.name, mult: COUNCILORS.raistlin.mult, active: s.raistlin && eligible('raistlin', s.race) },
      { id: 'sopVar', label: 'SOP uncertainty', mult: SOP_VARIANCE, active: s.sopVar },
    ];
  }

  function computeSide(st, side) {
    const s = st[side];
    const isAtk = side === 'atk';
    const rows = {};
    let raw = 0;
    for (const u of UNITS[s.race] || []) {
      const us = s.units[u.type] || { on: true, count: 0 };
      const usable = !(isAtk && NON_ATTACKING.has(u.type));
      const stat = isAtk ? u.atk : u.def;
      const value = usable && us.on ? (Number(us.count) || 0) * stat : 0;
      rows[u.type] = { usable, value };
      raw += value;
    }
    const factors = isAtk ? attackFactors(s) : defenceFactors(s);
    const bonus = factors.reduce((m, f) => (f.active ? m * f.mult : m), 1);

    const mc = moraleCouncilorFor(s.race);
    const maxMorale = (BASE_MAX_MORALE[s.race] ?? 100)
      + (st.spring ? SPRING_MAX_MORALE : 0)
      + (mc && s.moraleCouncilor ? COUNCILORS[mc].maxMorale : 0);
    const morale = Number(s.morale) || 0;
    // Attack always scales with morale. Defence gets morale/100 only above 100% and loses
    // nothing below it (MainAttack::calculate() in attack/MainAttack.class.inc.php).
    const moraleMult = isAtk ? morale / 100 : Math.max(1, morale / 100);

    const rawUsed = s.ov.raw ?? raw;
    const bonusUsed = s.ov.bonus != null ? 1 + s.ov.bonus / 100 : bonus;
    const final = s.ov.final ?? rawUsed * bonusUsed * moraleMult;
    return { rows, raw, factors, bonus, maxMorale, moraleCouncilor: mc, moraleMult, rawUsed, bonusUsed, final };
  }

  const compute = (st) => ({ atk: computeSide(st, 'atk'), def: computeSide(st, 'def') });

  /* ------------------------------------------------------------------ *
   * State + persistence
   * ------------------------------------------------------------------ */

  const STORE_KEY = 'cool-calculator:v1';

  // Other tabs (see odds-ui.js) register themselves here before this file runs.
  // Each one keeps its saved state under state[page.id].
  const PAGES = (typeof window !== 'undefined' && window.TKoCPages) || [];
  const PAGE_IDS = ['attack', ...PAGES.map((p) => p.id)];

  function sideDefaults() {
    return { paste: '', race: '', info: null, units: {}, morale: 100, moraleCouncilor: false, knowledge: 0, ov: { raw: null, bonus: null, final: null } };
  }
  function defaults() {
    return {
      page: 'attack',
      ...Object.fromEntries(PAGES.map((p) => [p.id, p.defaults()])),
      spring: false,
      defTab: 'sop',
      atkTab: 'paste',
      summaryFmt: 'table',
      atk: { ...sideDefaults(), bld: '', blacksmiths: { on: false, pct: CAPS.blacksmiths }, docks: { on: false, pct: CAPS.docks }, enrage: { on: false, n: 1 }, rufunka: { on: false, n: 1 }, arrk: false },
      def: { ...sideDefaults(), shared: null, sob: '', som: '', winter: false, walls: { on: false, pct: CAPS.walls }, shield: { on: false, n: 1 }, raistlin: false, sopVar: false },
    };
  }

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  function merge(base, extra) {
    if (!isObj(extra)) return base;
    for (const k of Object.keys(extra)) {
      base[k] = isObj(base[k]) && isObj(extra[k]) ? merge(base[k], extra[k]) : extra[k];
    }
    return base;
  }

  function load() {
    try { return merge(defaults(), JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); }
    catch { return defaults(); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
  }

  let state = load();

  const getPath = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), state);
  function setPath(path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    let o = state;
    for (const k of keys) o = (o[k] ??= {});
    o[last] = value;
  }

  /** Apply a pasted province to one side. Returns false if nothing usable was found. */
  function applyPaste(side) {
    const s = state[side];
    if (!s.paste.trim()) { s.info = null; return; }
    const p = parseProvince(s.paste);
    s.info = { name: p.name, number: p.number, ruler: p.ruler, race: p.race, acres: p.acres, hidden: p.hidden };
    if (!p.race) return;
    // Re-pasting your own province keeps which units you had ticked; a new target starts fresh.
    const keepTicks = side === 'atk' && s.race === p.race;
    const units = {};
    for (const type of TYPES) {
      const n = p.units[type];
      units[type] = { on: keepTicks && s.units[type] ? s.units[type].on : true, count: n ?? 0, full: n };
    }
    s.race = p.race;
    s.units = units;
    if (p.morale != null) s.morale = p.morale;
    s.ov.raw = null;
    s.ov.final = null;
  }

  /** What the attacker's pastes say about your province, for other tabs to pull. Nulls are unknowns. */
  function attackerProvince() {
    const s = state.atk;
    const military = Object.values(s.units || {}).reduce((n, u) => n + (Number(u.full ?? u.count) || 0), 0);
    return { name: s.info?.name || '', race: s.race || '', acres: s.info?.acres ?? null, military: military || null, buildings: parseBuildings(s.bld) };
  }

  function blankUnits(side) {
    const units = {};
    for (const type of TYPES) units[type] = { on: true, count: 0, full: null };
    state[side].units = units;
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
  const fmtMult = (m, dp = 3) => '×' + m.toFixed(dp);
  const fmtPct = (m) => { const p = (m - 1) * 100; return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%'; };

  function renderUnits(side) {
    const s = state[side];
    const isAtk = side === 'atk';
    const box = $(`#${side}Units`);
    const units = UNITS[s.race];
    if (!units) {
      box.innerHTML = `<p class="empty">${isAtk ? 'Paste your province above' : 'Paste a Spy on Province above'}, or pick a race to enter units by hand.</p>`;
      return;
    }
    const head = `<div class="unit unit-head"><span>Unit</span><span title="Attack / Defence per unit">A / D</span><span>${isAtk ? 'Sending' : 'Home'}</span><span>${isAtk ? 'Attack' : 'Defence'}</span></div>`;
    box.innerHTML = head + units.map((u) => {
      const usable = !(isAtk && NON_ATTACKING.has(u.type));
      const us = s.units[u.type] || {};
      const tag = !usable ? '<small class="tag">can’t attack</small>'
        : (!isAtk && us.full == null && s.paste.trim()) ? '<small class="tag">not in SOP</small>'
        : (u.type !== u.name ? `<small class="type">${u.type}</small>` : '');
      const stats = isAtk ? `<b>${u.atk}</b> / ${u.def}` : `${u.atk} / <b>${u.def}</b>`;
      return `<div class="unit${usable ? '' : ' is-na'}">
        <label class="u-name"><input type="checkbox" data-k="${side}.units.${u.type}.on"${usable ? '' : ' disabled'}><span>${u.name}</span>${tag}</label>
        <span class="u-stat">${stats}</span>
        <span class="u-count"><input class="num" type="text" inputmode="numeric" data-num data-k="${side}.units.${u.type}.count" data-autocheck="${side}.units.${u.type}.on" aria-label="${u.name} count"${usable ? '' : ' disabled'}><small data-full="${side}.${u.type}"></small></span>
        <output class="u-val" data-uv="${side}.${u.type}"></output>
      </div>`;
    }).join('');
  }

  function renderInfo(side) {
    const s = state[side];
    const el = $(`#${side}Info`);
    const info = s.info;
    el.classList.remove('warn');
    if (!info) { el.textContent = ''; return; }
    if (!info.race) {
      el.textContent = 'Couldn’t find a “Race:” line in that paste. Pick the race below and enter units by hand.';
      el.classList.add('warn');
      return;
    }
    const bits = [];
    if (info.name) bits.push(info.name + (info.number != null ? ` (#${info.number})` : ''));
    if (info.ruler) bits.push(info.ruler);
    bits.push(info.race);
    if (info.acres != null) bits.push(`${fmtInt(info.acres)} acres`);
    if (info.hidden) bits.push(`${info.hidden} unit type${info.hidden > 1 ? 's' : ''} hidden`);
    if (s.shared?.savedAt) bits.push(`shared ${sharedNote(s.shared)}`);
    el.textContent = bits.join(' · ');
  }

  function fillFactors(side, r) {
    // Parts of an additive factor show as percentages, since they are not multipliers of their own.
    for (const f of r.factors.flatMap((x) => x.parts || [x])) {
      const el = $(`[data-f="${side}.${f.id}"]`);
      if (!el) continue;
      el.textContent = !f.active ? '—' : f.pct != null ? fmtPct(1 + f.pct / 100) : fmtMult(f.mult);
      el.classList.toggle('on', f.active);
    }
    const active = r.factors.filter((f) => f.active);
    $(`#${side}BonusTotal`).textContent = `${fmtPct(r.bonus)}  (${fmtMult(r.bonus)})`;
    $(`#${side}BonusList`).textContent = active.length ? active.map((f) => `${f.label} ${fmtMult(f.mult)}`).join(' · ') : 'No bonuses active';
  }

  function sync() {
    const res = compute(state);
    const active = document.activeElement;

    // Page tabs
    if (!PAGE_IDS.includes(state.page)) state.page = 'attack';
    for (const btn of $$('[data-page]')) btn.setAttribute('aria-selected', btn.dataset.page === state.page);
    for (const panel of $$('[data-page-panel]')) panel.hidden = panel.dataset.pagePanel !== state.page;

    // Race-dependent rows
    for (const side of ['atk', 'def']) {
      const s = state[side];
      const r = res[side];
      const raceBonus = RACE_BONUS[s.race]?.[side] ?? 1;
      $(`#${side}RaceLabel`).textContent = !s.race ? 'No race selected' : raceBonus === 1 ? `${s.race}: no race bonus` : `${s.race} race bonus`;
      const mc = r.moraleCouncilor;
      const mcRow = $(`#${side}MoraleCouncilorRow`);
      mcRow.hidden = !mc;
      if (mc) $(`#${side}MoraleCouncilorName`).textContent = `${COUNCILORS[mc].name} (+${COUNCILORS[mc].maxMorale} max)`;
      $(`#${side}MaxMorale`).textContent = `${r.maxMorale}%`;
      $(`#${side}MoraleOver`).hidden = !((Number(s.morale) || 0) > r.maxMorale);
      $(`#${side}MoraleMult`).textContent = fmtMult(r.moraleMult, 4);
      $(`#${side}EqMorale`).textContent = r.moraleMult.toFixed(4);
      renderInfo(side);
      fillFactors(side, r);
    }
    $('#atkCouncilorGroup').hidden = !eligible('arrk', state.atk.race);
    $('#defCouncilorGroup').hidden = !eligible('raistlin', state.def.race);

    // Bound inputs
    for (const el of $$('[data-k]')) {
      const v = getPath(el.dataset.k);
      if (el.type === 'checkbox') el.checked = el.disabled ? false : !!v;
      else if (el.type === 'radio') el.checked = String(v) === el.value;
      else if (el === active) continue;
      else if ('num' in el.dataset) el.value = fmtInt(v);
      else el.value = v ?? '';
    }

    // Unit rows
    for (const side of ['atk', 'def']) {
      for (const type of TYPES) {
        const out = $(`[data-uv="${side}.${type}"]`);
        if (!out) continue;
        const row = res[side].rows[type];
        const us = state[side].units[type] || {};
        out.textContent = row.usable ? fmtInt(row.value) : '';
        out.closest('.unit').classList.toggle('is-off', row.usable && !us.on);
        const full = $(`[data-full="${side}.${type}"]`);
        full.textContent = us.full != null && us.count !== us.full ? `of ${fmtInt(us.full)}` : '';
      }
    }

    // Overridable totals
    for (const el of $$('[data-ov]')) {
      const [side, key] = el.dataset.ov.split('.');
      const ov = state[side].ov[key];
      const r = res[side];
      el.closest('.ov').classList.toggle('is-ov', ov != null);
      if (el === active) continue;
      if (key === 'bonus') el.value = (ov ?? (r.bonus - 1) * 100).toFixed(2);
      else el.value = fmtInt(ov ?? (key === 'raw' ? r.raw : r.rawUsed * r.bonusUsed * r.moraleMult));
    }

    // Defender intel tabs
    for (const btn of $$('[data-tab]')) {
      const on = btn.dataset.tab === state.defTab;
      btn.setAttribute('aria-selected', on);
      btn.classList.toggle('has-text', !!(state.def[btn.dataset.tab === 'sop' ? 'paste' : btn.dataset.tab] || '').trim());
    }
    for (const panel of $$('[data-panel]')) panel.hidden = panel.dataset.panel !== state.defTab;

    // Attacker page tabs
    for (const btn of $$('[data-atk-tab]')) {
      btn.setAttribute('aria-selected', btn.dataset.atkTab === state.atkTab);
      btn.classList.toggle('has-text', !!(state.atk[btn.dataset.atkTab] || '').trim());
    }
    for (const panel of $$('[data-atk-panel]')) panel.hidden = panel.dataset.atkPanel !== state.atkTab;
    const bld = Object.values(parseBuildings(state.atk.bld));
    const bldInfo = $('#atkBldInfo');
    bldInfo.classList.toggle('warn', !bld.length && !!state.atk.bld.trim());
    bldInfo.textContent = bld.length
      ? `${bld.length} buildings · ${fmtInt(bld.reduce((n, b) => n + b.built, 0))} built · ${fmtInt(bld.reduce((n, b) => n + b.progress, 0))} in progress. The Economy simulator can pull these.`
      : state.atk.bld.trim() ? 'Couldn’t find any “Built:” lines in that paste.' : '';

    // Verdict
    const a = Math.round(res.atk.final);
    const d = Math.round(res.def.final);
    $('#vAtk').textContent = fmtInt(a);
    $('#vDef').textContent = fmtInt(d);
    const v = $('#verdict');
    const ready = a > 0 && d > 0;
    v.classList.toggle('win', ready && a > d);
    v.classList.toggle('lose', ready && a <= d);
    $('#vHead').textContent = !ready ? 'Waiting for both sides' : (a > d ? '+' : a < d ? '−' : '') + fmtInt(Math.abs(a - d));
    $('#vSub').textContent = ready ? '' : 'Paste your province and a Spy on Province to compare.';

    $('#summaryText').textContent = buildSummary(state, res);
    renderShareState();
    for (const p of PAGES) p.sync(state);
  }

  /* ------------------------------------------------------------------ *
   * Discord summary
   * ------------------------------------------------------------------ */

  const trimNum = (n, dp = 3) => String(Number(Number(n).toFixed(dp)));
  const mdEscape = (s) => String(s).replace(/([\\*_~`|>])/g, '\\$1');

  function sideName(st, side) {
    const info = st[side].info;
    if (info?.name) return info.name + (info.number != null ? ` (#${info.number})` : '');
    return side === 'atk' ? 'Attacker' : 'Defender';
  }

  function factorNote(s, f, isAtk) {
    switch (f.id) {
      case 'knowledge': return ['', 'LA', 'LA+MW', 'LA+MW+Theo'][Math.min(s.knowledge, isAtk ? 3 : 2)];
      case 'buildings': return f.parts.filter((p) => p.active).map((p) => `${p.label} ${trimNum(p.pct, 1)}%`).join(' + ');
      case 'walls': return `${f.label} ${trimNum((f.mult - 1) * 100, 1)}%`;
      case 'enrage': case 'rufunka': case 'shield': return `${f.label} ×${clamp(s[f.id].n, 0, 99)}`;
      case 'sopVar': return 'SOP ±5%';
      default: return f.label;
    }
  }

  /** Everything one side's summary needs: unit terms, multipliers and totals. */
  function summarySide(st, res, side) {
    const s = st[side];
    const r = res[side];
    const isAtk = side === 'atk';
    const terms = [];
    for (const u of UNITS[s.race] || []) {
      const us = s.units[u.type] || {};
      const count = Number(us.count) || 0;
      if (r.rows[u.type].usable && us.on && count > 0) terms.push({ name: u.name, count, stat: isAtk ? u.atk : u.def });
    }
    const mults = [];
    if (s.ov.bonus != null) mults.push({ note: 'manual bonus', mult: r.bonusUsed, dp: 4 });
    else for (const f of r.factors) if (f.active) mults.push({ note: factorNote(s, f, isAtk), mult: f.mult, dp: 3 });
    if (r.moraleMult !== 1) mults.push({ note: `Morale ${trimNum(s.morale, 1)}%`, mult: r.moraleMult, dp: 4 });
    return { s, r, isAtk, terms, mults, word: isAtk ? 'Attack' : 'Defence', rawManual: s.ov.raw != null, finalManual: s.ov.final != null };
  }

  function summaryResult(res) {
    const a = Math.round(res.atk.final);
    const d = Math.round(res.def.final);
    if (!(a > 0 && d > 0)) return null;
    return (a > d ? '+' : a < d ? '−' : '') + fmtInt(Math.abs(a - d));
  }

  function summaryCompact(st, res) {
    const lines = [`**${mdEscape(sideName(st, 'atk'))} → ${mdEscape(sideName(st, 'def'))}**`];
    for (const side of ['atk', 'def']) {
      const x = summarySide(st, res, side);
      const units = x.terms.map((t) => `${fmtInt(t.count)} ${t.name}${t.stat !== 1 ? ` ×${t.stat}` : ''}`).join(' + ');
      const lhs = x.rawManual ? `${fmtInt(x.r.rawUsed)} raw (manual)`
        : !x.terms.length ? '0 raw'
        : x.mults.length || x.finalManual ? `(${units}) = ${fmtInt(x.r.raw)} raw` : units;
      const chain = x.mults.map((m) => ` × ${trimNum(m.mult, m.dp)} (${m.note})`).join('');
      lines.push(`**${x.word}:** ${lhs}${chain} = **${fmtInt(x.r.final)}**${x.finalManual ? ' (manual)' : ''}`);
    }
    const result = summaryResult(res);
    if (result) lines.push(`**Result: ${result}**`);
    return lines.join('\n');
  }

  function summaryTable(st, res) {
    const blocks = ['atk', 'def'].map((side) => {
      const x = summarySide(st, res, side);
      const rows = []; // [label, middle, right]
      if (x.rawManual) rows.push(['Raw (manual)', '', fmtInt(x.r.rawUsed)]);
      else {
        for (const t of x.terms) rows.push([t.name, `${fmtInt(t.count)} ×${t.stat}`, fmtInt(t.count * t.stat)]);
        rows.push(['Raw', '', fmtInt(x.r.raw)]);
      }
      for (const m of x.mults) rows.push([m.note, '', '×' + (m.dp > 3 && trimNum(m.mult, 4).length > m.mult.toFixed(3).length ? m.mult.toFixed(4) : m.mult.toFixed(3))]);
      rows.push([`${x.word.toUpperCase()} TOTAL${x.finalManual ? ' (manual)' : ''}`, '', fmtInt(x.r.final)]);
      return { title: `${x.word.toUpperCase()} · ${sideName(st, side)}${x.s.race ? ` · ${x.s.race}` : ''}`, rows };
    });
    const result = summaryResult(res);
    const all = blocks.flatMap((b) => b.rows);
    const withMid = all.filter((r) => r[1]);
    const L = Math.max(8, ...withMid.map((r) => r[0].length)) + 1;
    const M = Math.max(0, ...withMid.map((r) => r[1].length)) + 1;
    const wide = Math.max(L + M, ...all.filter((r) => !r[1]).map((r) => r[0].length + 1));
    const R = Math.max(...all.map((r) => r[2].length), (result || '').length) + 1;
    const line = (r) => (r[1] ? r[0].padEnd(L) + r[1].padStart(M) + ' '.repeat(wide - L - M) : r[0].padEnd(wide)) + r[2].padStart(R);
    const out = [];
    for (const b of blocks) out.push(b.title.replace(/`/g, "'"), ...b.rows.map(line), '');
    if (result) out.push(line(['RESULT', '', result]));
    else out.pop();
    return '```\n' + out.join('\n') + '\n```';
  }

  const buildSummary = (st, res) => (st.summaryFmt === 'table' ? summaryTable : summaryCompact)(st, res);

  function copyText(text) {
    // Older, selection-based copy: works where the async clipboard API is blocked.
    const legacy = () => new Promise((resolve, reject) => {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      ok ? resolve() : reject(new Error('copy failed'));
    });
    return navigator.clipboard?.writeText ? navigator.clipboard.writeText(text).catch(legacy) : legacy();
  }

  /* ------------------------------------------------------------------ *
   * Shared reports (talks to the Worker in /worker)
   * ------------------------------------------------------------------ */

  const SHARE_URL = 'https://tkoc-sync.daaindaahouse.workers.dev'; // address of the deployed Worker; the Sync box can override it
  const SHARE_KEY = 'cool-calculator:share'; // kept apart from STORE_KEY so "Reset all" leaves it alone

  const share = { name: '', pass: '', url: '' };
  try { Object.assign(share, JSON.parse(localStorage.getItem(SHARE_KEY) || '{}')); } catch { /* ignore */ }
  const shared = { list: [], status: '', error: false, connected: false, fetchedAt: 0 };

  const shareUrl = () => (share.url || SHARE_URL).trim().replace(/\/+$/, '');
  const shareReady = () => !!(shareUrl() && share.pass);
  const sameProvince = (a, b) => a.kingdom === b.kingdom && a.name.toLowerCase() === b.name.toLowerCase();

  async function sha256Hex(text) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function shareApi(path, options = {}) {
    let res;
    try {
      res = await fetch(shareUrl() + path, {
        ...options,
        headers: { Authorization: `Bearer ${await sha256Hex(share.pass)}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch {
      throw new Error('Can’t reach the sync server.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ? `${data.error}.` : `Sync server error (${res.status}).`);
    return data;
  }

  function ago(iso) {
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    if (mins < 60 * 48) return `${Math.round(mins / 60)}h ago`;
    return `${Math.round(mins / 1440)}d ago`;
  }
  const sharedNote = (m) => `${ago(m.savedAt)}${m.savedBy ? ` by ${m.savedBy}` : ''}`;

  function setShareStatus(msg, error = false) {
    shared.status = msg;
    shared.error = error;
    renderShareState();
  }

  /** Rebuild the "load a shared SOP" menu. Shared names are other people's text, so no innerHTML here. */
  function renderShareList() {
    const sel = $('#sharedSelect');
    const n = shared.list.length;
    sel.replaceChildren(new Option(!shareReady() ? 'Sharing is off' : n ? `Load a shared SOP (${n})…` : 'Nothing shared yet', ''));
    const kingdoms = [...new Set(shared.list.map((m) => m.kingdom))].sort((a, b) => a - b);
    for (const k of kingdoms) {
      const group = document.createElement('optgroup');
      group.label = `Kingdom #${k}`;
      const rows = shared.list.filter((m) => m.kingdom === k).sort((a, b) => a.name.localeCompare(b.name));
      for (const m of rows) group.append(new Option([m.name, m.race, sharedNote(m)].filter(Boolean).join(' · '), `${m.kingdom}/${encodeURIComponent(m.name)}`));
      sel.append(group);
    }
    renderShareState();
  }

  function renderShareState() {
    const ready = shareReady();
    const info = state.def.info;
    $('#sharedSelect').disabled = !ready || !shared.list.length;
    $('#refreshBtn').disabled = !ready;
    $('#shareBtn').disabled = !ready || !(info?.name && info.number != null && state.def.paste.trim());
    const msg = shared.status || (ready ? '' : 'Sharing is off. Open Sync at the top and enter the passphrase.');
    for (const id of ['#shareStatus', '#syncStatus']) {
      $(id).textContent = id === '#syncStatus' && !shared.status ? (ready ? (shared.connected ? `Connected. ${shared.list.length} shared report${shared.list.length === 1 ? '' : 's'}.` : '') : 'Enter the passphrase to turn sharing on.') : msg;
      $(id).classList.toggle('warn', shared.error);
    }
    $('#syncState').textContent = !ready ? 'off' : shared.connected ? 'on' : shared.error ? 'problem' : '…';
  }

  async function refreshShared() {
    shared.connected = false;
    if (!shareReady()) { shared.list = []; shared.status = ''; shared.error = false; renderShareList(); return; }
    setShareStatus('Loading shared reports…');
    try {
      shared.list = (await shareApi('/sops')).sops || [];
      shared.connected = true;
      shared.fetchedAt = Date.now();
      shared.status = '';
      shared.error = false;
    } catch (err) {
      shared.list = [];
      shared.status = err.message;
      shared.error = true;
    }
    renderShareList();
  }

  async function shareSop() {
    const d = state.def;
    const info = d.info;
    if (!info?.name || info.number == null) return;
    setShareStatus('Sharing…');
    try {
      const meta = await shareApi('/sops', {
        method: 'PUT',
        body: JSON.stringify({ name: info.name, kingdom: info.number, race: info.race, text: d.paste, savedBy: share.name || state.atk.info?.ruler || '' }),
      });
      d.shared = { savedAt: meta.savedAt, savedBy: meta.savedBy };
      shared.list = [...shared.list.filter((m) => !sameProvince(m, meta)), meta];
      shared.connected = true;
      shared.status = `Shared ${meta.name} (#${meta.kingdom}).`;
      shared.error = false;
      save();
      renderShareList();
      sync();
    } catch (err) {
      setShareStatus(err.message, true);
    }
  }

  async function loadShared(id) {
    setShareStatus('Loading…');
    try {
      const rec = await shareApi(`/sops/${id}`);
      const d = state.def;
      d.paste = rec.text;
      applyPaste('def');
      d.shared = { savedAt: rec.savedAt, savedBy: rec.savedBy };
      state.defTab = 'sop';
      renderUnits('def');
      save();
      shared.status = '';
      shared.error = false;
      sync();
    } catch (err) {
      setShareStatus(err.message, true);
    }
  }

  function initShare() {
    for (const el of $$('[data-share]')) {
      const key = el.dataset.share;
      el.value = share[key] || '';
      if (key === 'url' && SHARE_URL) el.placeholder = SHARE_URL;
      el.addEventListener('input', () => {
        share[key] = el.value.trim();
        try { localStorage.setItem(SHARE_KEY, JSON.stringify(share)); } catch { /* storage blocked */ }
      });
      el.addEventListener('change', refreshShared);
    }
    $('#sharedSelect').addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id) loadShared(id);
    });
    // Coming back to the tab after a while: pick up anything others have shared since.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && shareReady() && Date.now() - shared.fetchedAt > 120000) refreshShared();
    });
    refreshShared();
  }

  /* ------------------------------------------------------------------ *
   * Events
   * ------------------------------------------------------------------ */

  function readEl(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'radio') return Number.isNaN(Number(el.value)) ? el.value : Number(el.value);
    if ('num' in el.dataset) return parseNum(el.value.replace(/[^\d,]/g, '')) ?? 0;
    if (el.type === 'number' || el.type === 'range') return el.value === '' ? 0 : Number(el.value);
    return el.value;
  }

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.ov) {
      const [side, key] = el.dataset.ov.split('.');
      const txt = el.value.trim();
      state[side].ov[key] = txt === '' ? null : (parseNum(txt.replace(/−/g, '-')) ?? null);
    } else if (el.dataset.k) {
      const k = el.dataset.k;
      setPath(k, readEl(el));
      if (el.dataset.autocheck) setPath(el.dataset.autocheck, true);
      const [side, field] = k.split('.');
      if (side !== 'atk' && side !== 'def') { /* another tab's field: nothing extra to do */ }
      else if (field === 'paste') { if (side === 'def') state.def.shared = null; applyPaste(side); renderUnits(side); }
      else if (field === 'race') { blankUnits(side); renderUnits(side); }
      // Any morale tick box moves morale straight to the new max. Spring is shared, so it moves both sides.
      else if (k === 'spring') { const r = compute(state); state.atk.morale = r.atk.maxMorale; state.def.morale = r.def.maxMorale; }
      else if (field === 'moraleCouncilor') state[side].morale = compute(state)[side].maxMorale;
    } else return;
    save();
    sync();
  });

  // Tidy number formatting once a field loses focus.
  document.addEventListener('focusout', () => setTimeout(sync, 0));

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, side } = btn.dataset;
    if (action === 'copySummary') {
      const done = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); };
      copyText($('#summaryText').textContent).then(() => done('Copied ✓'), () => done('Couldn’t copy'));
      return;
    }
    if (action === 'refreshShared') { refreshShared(); return; }
    if (action === 'shareSop') { shareSop(); return; }
    if (action === 'tab') state.defTab = btn.dataset.tab;
    else if (action === 'atkTab') state.atkTab = btn.dataset.atkTab;
    else if (action === 'page') { state.page = btn.dataset.page; history.replaceState(null, '', '#' + state.page); }
    else if (action === 'resetPage') state[btn.dataset.page] = defaults()[btn.dataset.page];
    else if (action === 'resetOv') { const [s, key] = btn.dataset.target.split('.'); state[s].ov[key] = null; }
    else if (action === 'maxMorale') state[side].morale = compute(state)[side].maxMorale;
    else if (action === 'clearSide') { state[side] = defaults()[side]; renderUnits(side); }
    else if (action === 'resetAll') {
      if (!confirm('Clear everything on every tab, including both pastes and all saved settings?')) return;
      state = { ...defaults(), page: state.page };
      renderUnits('atk');
      renderUnits('def');
    } else if (!PAGES.some((p) => p.action?.(action, btn, state))) return;
    save();
    sync();
  });

  function init() {
    for (const sel of $$('select[data-races]')) {
      sel.innerHTML = '<option value="">Race…</option>' + RACES.map((r) => `<option>${r}</option>`).join('');
    }
    const fromHash = () => { const h = location.hash.slice(1); if (PAGE_IDS.includes(h)) state.page = h; };
    fromHash();
    window.addEventListener('hashchange', () => { fromHash(); save(); sync(); });
    const api = { get state() { return state; }, getPath, setPath, save, sync, attackerProvince };
    for (const p of PAGES) p.init(api);
    renderUnits('atk');
    renderUnits('def');
    sync();
    initShare();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  // Handy for poking at from the console.
  window.CoolCalc = { parseProvince, parseBuildings, compute, buildSummary, UNITS, get state() { return state; } };
})();
