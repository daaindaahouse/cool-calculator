/* The Magic and Thievery tabs. Maths lives in odds.js; saved state, input binding and
 * tab switching live in app.js, which calls init/sync/action on each page below. */
(() => {
  'use strict';

  const O = window.TKoCOdds;
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const fmtChance = (p) => (p * 100).toFixed(1) + '%';
  const fmtMult = (m) => '×' + m.toFixed(3);
  const fmtBonus = (m) => { const p = (m - 1) * 100; return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%'; };
  const trim = (n, dp = 2) => String(Number(Number(n).toFixed(dp)));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const getIn = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
  function setIn(o, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((v, k) => v[k], o)[last] = value;
  }

  let app = null;

  /* ------------------------------------------------------------------ *
   * Shared rendering
   * ------------------------------------------------------------------ */

  /** One side's modifier rows and its total. `prefix` is the state path, e.g. "magic.me". */
  function fillFactors(prefix, factors, totalSel, listSel) {
    let total = 1;
    for (const f of factors) {
      if (f.active) total *= f.mult;
      const el = $(`[data-of="${prefix}.${f.id}"]`);
      if (!el) continue;
      el.textContent = f.active ? fmtMult(f.mult) : '—';
      el.classList.toggle('on', f.active);
    }
    const active = factors.filter((f) => f.active);
    $(totalSel).textContent = `${fmtBonus(total)}  (${fmtMult(total)})`;
    $(listSel).textContent = active.length ? active.map((f) => `${f.label} ${fmtMult(f.mult)}`).join(' · ') : 'No modifiers active';
  }

  function raceLabel(sel, race, factors) {
    const f = factors.find((x) => x.id === 'race');
    $(sel).textContent = !race ? 'No race selected' : f.active ? `${race} race bonus` : `${race}: no race bonus`;
  }

  function councilorRow(rowSel, nameSel, councilor) {
    $(rowSel).hidden = !councilor;
    if (councilor) $(nameSel).textContent = councilor.name;
  }

  function fillCheck(sel, p, applies, detail) {
    const cell = $(sel);
    cell.classList.toggle('is-skip', !applies);
    cell.querySelector('output').textContent = applies ? fmtChance(p) : '—';
    cell.querySelector('small').textContent = detail;
  }

  /* ------------------------------------------------------------------ *
   * Chart: one line, chance (0-100%) against one input
   * ------------------------------------------------------------------ */

  const CHART = { height: 240, left: 44, right: 18, top: 16, bottom: 40, samples: 161 };

  function niceTicks(lo, hi, want = 6) {
    const span = hi - lo;
    const mag = 10 ** Math.floor(Math.log10(span / want));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= want);
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
    return out;
  }

  /** Sample the chance across a variable's range, holding everything else as it is now. */
  function curve(pageState, variable, evaluate) {
    const [lo, hi] = variable.range(pageState);
    const n = variable.step ? Math.round((hi - lo) / variable.step) + 1 : CHART.samples;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const x = variable.step ? lo + i * variable.step : lo + (hi - lo) * i / (n - 1);
      const copy = clone(pageState);
      setIn(copy, variable.key, x);
      pts.push({ x, y: evaluate(copy) });
    }
    return { lo, hi, pts };
  }

  function drawChart(box, cfg) {
    const { height: h, left, right, top, bottom } = CHART;
    const w = Math.max(320, Math.round(box.clientWidth) || 720);
    const { lo, hi, pts } = cfg;
    const sx = (x) => left + (x - lo) / (hi - lo) * (w - left - right);
    const sy = (p) => top + (1 - p) * (h - top - bottom);
    const xy = (p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`;

    let g = '';
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      g += `<line class="grid-line" x1="${left}" x2="${w - right}" y1="${sy(p)}" y2="${sy(p)}"/>`;
      g += `<text class="axis-text" x="${left - 8}" y="${sy(p) + 4}" text-anchor="end">${p * 100}%</text>`;
    }
    for (const t of niceTicks(lo, hi, w < 520 ? 4 : 8)) {
      g += `<line class="grid-line" x1="${sx(t)}" x2="${sx(t)}" y1="${sy(0)}" y2="${sy(0) + 4}"/>`;
      g += `<text class="axis-text" x="${sx(t)}" y="${sy(0) + 17}" text-anchor="middle">${trim(t)}</text>`;
    }
    g += `<text class="axis-text axis-title" x="${(left + w - right) / 2}" y="${h - 4}" text-anchor="middle">${cfg.label}</text>`;

    const line = pts.map(xy).join(' L');
    g += `<path class="wash" d="M${sx(lo)},${sy(0)} L${line} L${sx(hi)},${sy(0)} Z"/>`;
    g += `<path class="series" d="M${line}"/>`;

    // Where the inputs are now
    const cur = cfg.current;
    if (cur.x >= lo && cur.x <= hi) {
      const cx = sx(cur.x);
      const cy = sy(cur.y);
      const flip = cx > w - right - 70;
      g += `<circle class="dot" cx="${cx}" cy="${cy}" r="5"/>`;
      g += `<text class="cur-label" x="${cx + (flip ? -10 : 10)}" y="${cy < top + 22 ? cy + 18 : cy - 9}" text-anchor="${flip ? 'end' : 'start'}">${fmtChance(cur.y)}</text>`;
    }
    g += `<g class="hover" visibility="hidden"><line class="cross" y1="${top}" y2="${sy(0)}"/><circle class="dot" r="5"/></g>`;

    let svg = box.querySelector('svg');
    if (!svg) {
      box.innerHTML = '<svg role="img" tabindex="0"></svg><div class="chart-tip" hidden><b></b><span></span></div>';
      svg = box.querySelector('svg');
      wireChart(box);
    }
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('aria-label', `${cfg.title} against ${cfg.label}. Now ${fmtChance(cur.y)} at ${trim(cur.x)}. Arrow keys read other values${cfg.pick ? ', Enter uses one' : ''}.`);
    svg.classList.toggle('can-pick', !!cfg.pick);
    svg.innerHTML = g;
    box._chart = { ...cfg, sx, sy, w };
    if (box._index != null) showHover(box, Math.min(box._index, pts.length - 1));
  }

  function showHover(box, index) {
    const c = box._chart;
    const p = c.pts[index];
    box._index = index;
    const hover = box.querySelector('.hover');
    hover.setAttribute('visibility', 'visible');
    const cx = c.sx(p.x);
    hover.querySelector('line').setAttribute('x1', cx);
    hover.querySelector('line').setAttribute('x2', cx);
    hover.querySelector('circle').setAttribute('cx', cx);
    hover.querySelector('circle').setAttribute('cy', c.sy(p.y));
    const tip = box.querySelector('.chart-tip');
    tip.hidden = false;
    tip.querySelector('b').textContent = fmtChance(p.y);
    tip.querySelector('span').textContent = `${c.tipLabel || c.label} ${trim(p.x)}`;
    const scale = box.querySelector('svg').getBoundingClientRect().width / c.w;
    const px = cx * scale;
    const onLeft = px > box.clientWidth - tip.offsetWidth - 20;
    tip.style.left = `${onLeft ? px - tip.offsetWidth - 12 : px + 12}px`;
  }

  function hideHover(box) {
    box._index = null;
    box.querySelector('.hover')?.setAttribute('visibility', 'hidden');
    box.querySelector('.chart-tip').hidden = true;
  }

  function wireChart(box) {
    const svg = box.querySelector('svg');
    const indexAt = (e) => {
      const c = box._chart;
      const rect = svg.getBoundingClientRect();
      const x = (e.clientX - rect.left) * (c.w / rect.width);
      const frac = (x - CHART.left) / (c.w - CHART.left - CHART.right);
      return Math.min(c.pts.length - 1, Math.max(0, Math.round(frac * (c.pts.length - 1))));
    };
    svg.addEventListener('pointermove', (e) => showHover(box, indexAt(e)));
    svg.addEventListener('pointerleave', () => hideHover(box));
    svg.addEventListener('blur', () => hideHover(box));
    svg.addEventListener('click', (e) => box._chart.pick?.(box._chart.pts[indexAt(e)].x));
    svg.addEventListener('keydown', (e) => {
      const c = box._chart;
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) {
        const start = box._index ?? c.pts.reduce((best, p, i) => (Math.abs(p.x - c.current.x) < Math.abs(c.pts[best].x - c.current.x) ? i : best), 0);
        showHover(box, Math.min(c.pts.length - 1, Math.max(0, start + step * (e.shiftKey ? 10 : 1))));
        e.preventDefault();
      } else if (e.key === 'Enter' && box._index != null) c.pick?.(c.pts[box._index].x);
    });
  }

  /** Fill a page's "chance by ..." menu and draw its chart for whichever variable applies. */
  function syncChart(pageId, pageState, variables, usable, evaluate, title) {
    const select = $(`#${pageId}ChartVar`);
    if (!select.options.length) for (const v of variables) select.add(new Option(v.label, v.key));
    for (const opt of select.options) opt.disabled = !usable(variables.find((v) => v.key === opt.value));
    const variable = variables.find((v) => v.key === pageState.chartVar && usable(v)) || variables.find(usable);
    select.value = variable.key;
    $(`#${pageId}ChartTitle`).textContent = `${title(variable)} by`;
    drawChart($(`#${pageId}Chart`), {
      ...curve(pageState, variable, (s) => evaluate(s, variable)),
      label: variable.label,
      title: title(variable),
      current: { x: Number(getIn(pageState, variable.key)) || 0, y: evaluate(pageState, variable) },
      pick: (x) => {
        app.setPath(`${pageId}.${variable.key}`, Number(x.toFixed(variable.dp ?? 0)));
        app.save();
        app.sync();
      },
    });
  }

  const perAcreRange = (key) => (s) => [0, Math.max(4, Math.ceil(2 * (Number(getIn(s, key)) || 0)))];
  const landRange = (key) => (s) => [0, Math.max(50, Math.min(100, Math.ceil((Number(getIn(s, key)) || 0) / 10) * 10))];

  /* ------------------------------------------------------------------ *
   * Magic
   * ------------------------------------------------------------------ */

  const MAGIC_VARS = [
    { key: 'them.wpa', label: 'Their WPA', dp: 2, needs: 'hostile', range: perAcreRange('them.wpa') },
    { key: 'me.wpa', label: 'Your WPA', dp: 2, needs: 'hostile', range: perAcreRange('me.wpa') },
    { key: 'me.mana', label: 'Mana %', step: 1, range: (s) => [0, s.me.mana > 100 || s.me.race === 'Elf' ? 110 : 100] },
    { key: 'ticks', label: 'Duration in ticks', step: 1, needs: 'lasting', range: () => [1, O.MAX_TICKS] },
    { key: 'sentPct', label: 'Wizards sent, % of recommended', step: 1, range: (s) => [10, Math.max(200, s.sentPct)] },
    { key: 'me.towers', label: 'Your wizard towers %', dp: 1, range: landRange('me.towers') },
    { key: 'them.towers', label: 'Their wizard towers %', dp: 1, needs: 'hostile', range: landRange('them.towers') },
    { key: 'dispel.sent', label: 'Wizards sent', removal: true, needs: 'removal', range: (s) => [0, Math.max(10, Math.ceil(Math.max(3 * s.dispel.rowWiz, 1.5 * s.dispel.sent)))] },
  ];

  const magicPage = {
    id: 'magic',
    defaults: () => ({
      spell: 'earthquake', ticks: 12, sentPct: 100, chartVar: 'them.wpa',
      me: { race: '', wpa: 1, mana: 100, towers: 0, councilor: false },
      them: { race: '', wpa: 1, towers: 0, shield: { on: false, n: 1 }, arcane: { on: false, n: 1 }, reduce: { on: false, n: 1, str: 100 }, councilor: false },
      dispel: { self: false, sent: 100, str: 100, rowWiz: 100, rowStr: 100 },
    }),

    init() {
      const select = $('#mgSpell');
      for (const [kind, label] of [['hostile', 'Hostile'], ['friendly', 'Friendly'], ['self', 'Self only']]) {
        const group = document.createElement('optgroup');
        group.label = label;
        for (const s of O.SPELLS.filter((x) => x.kind === kind)) group.append(new Option(s.name, s.id));
        select.append(group);
      }
    },

    sync(state) {
      const m = state.magic;
      const r = O.magicOdds(m);
      const { spell, checks } = r;
      const removal = O.isRemovalSpell(spell.id);
      const selfDispel = spell.id === 'dispel' && m.dispel.self;

      $('#mgYou').textContent = trim(m.me.wpa * r.chance);
      $('#mgThem').textContent = r.hostile ? trim(m.them.wpa * r.protection) : '—';
      // Dispel and Cleanse only matter if they also remove something, so they headline the overall chance.
      const rem = removal ? O.removalOdds(spell.id, m.dispel) : null;
      $('#mgPct').textContent = fmtChance(rem ? r.cast * rem.p : r.cast);
      const kind = { hostile: 'hostile', friendly: 'friendly', self: 'self only' }[spell.kind];
      $('#mgSub').textContent = !r.canCast ? `${spell.name} needs ${r.cost}% mana`
        : rem ? `${spell.name} · cast ${fmtChance(r.cast)} × removal ${fmtChance(rem.p)}`
        : `${spell.name} · ${kind}${r.lasting ? ` · ${r.ticks} ticks` : ''}`;

      $('#mgTicksField').hidden = !r.lasting;
      $('#mgSpellInfo').textContent = [
        `${kind[0].toUpperCase()}${kind.slice(1)}, ${spell.type === 'lasting' ? 'lasting' : 'instant'}`,
        Number.isFinite(r.cost) ? `${r.cost}% mana` : 'no wizards sent',
        spell.races ? `${spell.races.join(', ')} only` : 'any race',
      ].join(' · ');
      $('#mgWarn').textContent = O.magicWarnings(m).join(' ');

      raceLabel('#mgMeRaceLabel', m.me.race, r.chanceFactors);
      raceLabel('#mgThemRaceLabel', m.them.race, r.protectionFactors);
      councilorRow('#mgMeCouncilorRow', '#mgMeCouncilorName', O.councilorFor(m.me.race, ['alustriel', 'raistlin']));
      councilorRow('#mgThemCouncilorRow', '#mgThemCouncilorName', O.councilorFor(m.them.race, ['alustriel']));
      fillFactors('magic.me', r.chanceFactors, '#mgMeTotal', '#mgMeList');
      fillFactors('magic.them', r.protectionFactors, '#mgThemTotal', '#mgThemList');
      $('#mgThemCard').classList.toggle('is-unused', !r.hostile);
      $('#mgThemNote').textContent = r.hostile ? '' : 'Not used: only hostile spells roll against the target’s WPA and protection.';

      fillCheck('#mgChkMana', checks.mana.p, true, r.canCast ? `${trim(r.mana)}% mana` : `needs ${r.cost}% to cast`);
      fillCheck('#mgChkDays', checks.days.p, checks.days.applies, r.lasting ? `${r.ticks} ticks` : 'instant');
      fillCheck('#mgChkWpa', checks.wpa.p, checks.wpa.applies, r.hostile ? `${trim(r.myPower)} v ${trim(r.theirPower)} (yours ×${O.CASTER_WPA_WEIGHT})` : 'not hostile');
      fillCheck('#mgChkWizards', checks.wizards.p, true, `${trim(r.sent * 100, 0)}% of recommended`);
      fillCheck('#mgChkCast', r.cast, true, r.canCast ? '' : 'not enough mana');
      $('#mgChkMana').classList.toggle('is-bad', !r.canCast);

      // Dispel / Cleanse: what the spell does once the cast is through
      $('#mgRemovalCard').hidden = !removal;
      if (removal) {
        $('#mgRemovalTitle').textContent = `${spell.name} removal`;
        $('#mgSelfRow').hidden = spell.id !== 'dispel';
        for (const el of $$('#mgRemovalCard .field')) {
          if (!('dispelOther' in el.dataset)) continue;
          el.hidden = spell.id === 'cleanse' ? !('cleanse' in el.dataset) : selfDispel;
        }
        $('#mgRemCast').textContent = fmtChance(r.cast);
        $('#mgRemP').textContent = fmtChance(rem.p);
        $('#mgRemTotal').textContent = fmtChance(r.cast * rem.p);
        $('#mgRemovalNote').textContent = selfDispel
          ? 'On yourself the chosen spell always goes once the cast succeeds: the roll against its wizards is broken in the game code.'
          : `For the strongest ${spell.id === 'dispel' ? 'friendly ' : ''}spell on the target, which is tried first. Each removal leaves fewer of your wizards for the next.`;
      }

      const usable = (v) => !v.needs
        || (v.needs === 'hostile' && r.hostile)
        || (v.needs === 'lasting' && r.lasting)
        || (v.needs === 'removal' && removal && !selfDispel);
      syncChart('magic', m, MAGIC_VARS, usable,
        (s, v) => (v.removal ? O.removalOdds(s.spell, s.dispel).p : O.magicOdds(s).cast),
        (v) => (v.removal ? 'Removal chance' : 'Success chance'));
    },
  };

  /* ------------------------------------------------------------------ *
   * Thievery
   * ------------------------------------------------------------------ */

  // The roll only depends on your modded TPA over theirs, so one curve covers every input.
  const RATIO_CHART = { min: 4, max: 20, label: 'Your TPA ÷ their TPA, both modded' };
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

  const thieveryPage = {
    id: 'thievery',
    defaults: () => ({
      op: 'spy-on-province',
      me: { race: '', tpa: 1, inns: 0, espionage: false, silence: { on: false, n: 1 }, councilor: false },
      them: { race: '', tpa: 1, inns: 0, alarm: { on: false, n: 1 }, arcane: { on: false, n: 1 }, councilor: false },
    }),

    init() {
      $('#thOps').innerHTML = '<div class="op-row op-head"><span>Operation</span><span>Difficulty</span><span>Influence</span><span></span><span>Chance</span></div>'
        + O.OPS.map((op) => `<button type="button" class="op-row" data-action="pickOp" data-op="${op.id}">
            <span class="op-name">${op.name}</span><span>${signed(op.difficulty)}</span><span>${op.influence}</span>
            <span class="meter"><i></i></span><output></output>
          </button>`).join('');
    },

    action(action, btn, state) {
      if (action !== 'pickOp') return false;
      state.thievery.op = btn.dataset.op;
      return true;
    },

    sync(state) {
      const t = state.thievery;
      const r = O.thieveryOdds(t);

      $('#thYou').textContent = trim(r.myTpa);
      $('#thThem').textContent = trim(r.theirTpa);
      $('#thPct').textContent = fmtChance(r.op.p);
      $('#thSub').textContent = `${r.op.name} · ${trim(r.myTpa)} × ${trim(1 + r.op.difficulty / 100)} ÷ (${trim(r.myTpa)} + ${trim(r.theirTpa)})`;

      raceLabel('#thMeRaceLabel', t.me.race, r.offFactors);
      raceLabel('#thThemRaceLabel', t.them.race, r.defFactors);
      councilorRow('#thMeCouncilorRow', '#thMeCouncilorName', O.councilorFor(t.me.race, ['shadow']));
      councilorRow('#thThemCouncilorRow', '#thThemCouncilorName', O.councilorFor(t.them.race, ['goliath']));
      fillFactors('thievery.me', r.offFactors, '#thMeTotal', '#thMeList');
      fillFactors('thievery.them', r.defFactors, '#thThemTotal', '#thThemList');

      for (const op of r.ops) {
        const row = $(`#thOps [data-op="${op.id}"]`);
        row.setAttribute('aria-pressed', op.id === r.op.id);
        row.querySelector('output').textContent = fmtChance(op.p);
        row.querySelector('.meter i').style.width = `${op.p * 100}%`;
      }

      const ratio = r.theirTpa > 0 ? r.myTpa / r.theirTpa : Infinity;
      const hi = Math.min(RATIO_CHART.max, Math.max(RATIO_CHART.min, Math.ceil(2 * ratio) || 0));
      const pts = Array.from({ length: CHART.samples }, (_, i) => {
        const x = hi * i / (CHART.samples - 1);
        return { x, y: O.opChance(x, 1, r.op.difficulty) };
      });
      const title = `${r.op.name} chance`;
      $('#thieveryChartTitle').textContent = `${title} by TPA ratio`;
      drawChart($('#thieveryChart'), { lo: 0, hi, pts, label: RATIO_CHART.label, tipLabel: 'Ratio', title, current: { x: ratio, y: r.op.p } });
    },
  };

  for (const page of [magicPage, thieveryPage]) {
    const init = page.init;
    page.init = (api) => { app = api; init.call(page); };
  }
  (window.TKoCPages ||= []).push(magicPage, thieveryPage);

  // The chart is drawn to the pixel width it has, so redraw when that changes.
  let resizeQueued = false;
  window.addEventListener('resize', () => {
    if (resizeQueued || !app) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; app.sync(); });
  });
})();
