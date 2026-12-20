/* The Attack simulator tab. Maths lives in attack-sim.js; saved state, input binding and
 * tab switching live in app.js, which calls init/sync on the page below. The charts are
 * drawn by odds-ui.js. */
(() => {
  'use strict';

  const S = window.TKoCAttackSim;
  const $ = (sel) => document.querySelector(sel);
  const trim = (n, dp = 1) => String(Number(Number(n).toFixed(dp)));
  const pct = (share, dp = 1) => `${trim(share * 100, dp)}%`;
  const span = ([lo, hi], scale = 1, dp = 1) => {
    const a = trim(lo * scale, dp);
    const b = trim(hi * scale, dp);
    return a === b ? `${a}%` : `${a}–${b}%`;
  };
  const mult = (m) => `×${trim(m, 2)}`;

  let app = null;

  // Slider ranges, in percent.
  const RANGE = { size: [30, 250], army: [10, 300], guard: [0, 500], morale: [0, 100] };

  const read = (a) => ({ type: a.type, size: a.size / 100, army: a.army / 100, guard: a.guard / 100, morale: a.morale });

  /** Top of the attack slider and chart, in percent. A Massacre keeps growing past 300%, so it runs to a fifth past where the acres stop growing. */
  const armyTop = (r) => (r.type === 'massacre' ? Math.max(RANGE.army[1], Math.ceil(r.razed.capAt * 1.2) * 100) : RANGE.army[1]);

  /** The one figure the charts and the headline track for each attack type, as a share. */
  const GAIN = {
    main: { title: 'Acres gained', of: 'of your acres', value: (r) => (r.land.gainedOfOwn[0] + r.land.gainedOfOwn[1]) / 2 },
    massacre: { title: 'Acres destroyed', of: 'of their acres', value: (r) => r.razed.share },
    pillage: { title: 'Loot', of: 'of their gold, metal and food', value: (r) => r.loot.share },
  };

  const cell = (label, value, small = '', cls = '') => `<span class="eq-cell ${cls}">${label} <output>${value}</output><small>${small || '&nbsp;'}</small></span>`;
  const op = (s) => `<span class="op">${s}</span>`;

  function gainCells(r) {
    if (r.type === 'main') {
      if (!r.win) return cell('They lose', '—') + cell('You gain', '—', 'no land on a loss', 'final');
      return cell('They lose', span(r.land.taken, 100), 'of their acres')
        + op('×') + cell('Bonus', '1.2–1.3', 'acres for each taken')
        + op('=') + cell('You gain', span(r.land.gainedOfOwn, 100), 'of your acres', 'final');
    }
    if (r.type === 'massacre') {
      const stop = r.razed.limit === 'own' ? 'capped at a third of your acres' : 'all of their acres';
      return cell('Acres destroyed', pct(r.razed.share), r.razed.capped || r.razed.killed ? stop : 'of their acres', 'final')
        + (r.razed.killed ? cell('Buildings burned', '—', 'nothing left')
          : cell('Buildings burned', pct(r.razed.burn), `of what is left, rebuilding ${r.razed.burnTicks.join('–')} ticks`))
        + cell('You gain', '—', 'no land');
    }
    return cell('Base', pct(r.loot.max))
      + op('×') + cell('Size', mult(r.match), 'smaller ÷ larger acres')
      + op('×') + cell('Army', mult(r.loot.power), 'smaller ÷ larger of attack and defence')
      + op('=') + cell('Loot', pct(r.loot.share), 'of their gold, metal and food', 'final');
  }

  const GAIN_NOTE = {
    main: () => `Land does not grow with a bigger win. The formula switches outside ${trim(S.LAND_BAND[0] * 100, 0)}–${trim(S.LAND_BAND[1] * 100, 0)}% target size: a target just over ${trim(S.LAND_BAND[1] * 100, 0)}% gives more land for less morale than one at ${trim(S.LAND.best * 100, 0)}%.`,
    massacre: (r) => {
      const at = `${Math.ceil(r.razed.capAt * 100).toLocaleString('en')}%`;
      const stop = r.razed.limit === 'own'
        ? `It stops at a third of your acres, reached here at ${at} attack.`
        : `A target a third of your acres or smaller can lose every acre in one hit, here at ${at} attack.`;
      return `Grows with your attack over their defence, and a loss still destroys. ${stop} A province left on 0 acres is killed at the next tick.`;
    },
    pillage: () => 'Sending more than their defence lowers the loot. A loss still steals.',
  };
  const ARMY_NOTE = {
    main: '',
    massacre: 'Massacre adds your sent defence points to your attack, rounds your attack bonus to a whole multiple (under +50% counts as nothing, +50% or more doubles) and ignores their defence bonuses.',
    pillage: '',
  };

  function drawCharts(a, r) {
    const chart = window.TKoCChart;
    if (!chart) return;
    const gain = GAIN[r.type];
    // A normal attack that loses takes nothing at any size, so its size chart shows what a win would take.
    const ifWin = r.type === 'main' && !r.win;
    // Against your attack a normal attack is only a step at 100%, so that chart is left out.
    const stepOnly = r.type === 'main';
    $('#asArmyChartCard').hidden = stepOnly;
    $('#asSizeChartCard').classList.toggle('span2', stepOnly);
    for (const [key, label, most] of [['size', 'Target acres, % of yours', 220], ['army', 'Your attack, % of their defence', 145]]) {
      if (key === 'army' && stepOnly) continue;
      const lo = RANGE[key][0];
      const hi = key === 'army' ? armyTop(r) : RANGE[key][1];
      const n = Math.min(hi - lo, most); // whole-percent samples, evenly spread
      const base = key === 'size' && ifWin ? { ...a, army: 101 } : a;
      const at = (x) => gain.value(S.simulate(read({ ...base, [key]: x })));
      const now = at(Number(a[key]) || 0);
      const title = gain.title + (base === a ? '' : ' on a win');
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const x = Math.round(lo + (hi - lo) * i / n);
        pts.push({ x, y: at(x) });
      }
      const peak = Math.max(now, ...pts.map((p) => p.y));
      const yMax = Math.max(0.04, Math.ceil(peak * 100 / 4) * 4 / 100);
      $(`#as${key === 'size' ? 'Size' : 'Army'}ChartTitle`).textContent = `${title} by ${key === 'size' ? 'target acres' : 'your attack'}`;
      chart.drawChart($(`#as${key === 'size' ? 'Size' : 'Army'}Chart`), {
        lo, hi, pts, label, title,
        yMax, yTicks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax), yFmt: (p) => pct(p),
        current: { x: Number(a[key]) || 0, y: now, label: pct(now) },
        tip: (i) => ({ b: pct(pts[i].y), s: `${label.split(',')[0]} ${trim(pts[i].x)}%` }),
        pick: (x) => { app.setPath(`attacksim.${key}`, Math.round(x)); app.save(); app.sync(); },
      });
    }
  }

  const attackSimPage = {
    id: 'attacksim',
    defaults: () => ({ type: 'main', size: 100, army: 110, guard: 100, morale: 100 }),

    init(api) { app = api; },

    sync(state) {
      const a = state.attacksim;
      if (!S.TYPES[a.type]) a.type = 'main';
      const r = S.simulate(read(a));
      const gain = GAIN[r.type];

      // Headline
      const verdict = $('#asVerdict');
      verdict.classList.toggle('win', r.win);
      verdict.classList.toggle('lose', !r.win);
      $('#asResult').textContent = r.win ? 'Win' : 'Loss';
      const none = r.type === 'main' && !r.win;
      $('#asGain').textContent = none ? 'No land' : r.type === 'main' ? `+${span(r.land.gainedOfOwn, 100)}` : pct(gain.value(r));
      $('#asGainSub').textContent = none ? 'your attack must be over their defence'
        : r.type === 'massacre' && r.razed.killed ? 'every acre destroyed, province killed'
          : `${gain.title.toLowerCase()}, ${gain.of}`;
      $('#asMoraleAfter').textContent = `${trim(r.moraleAfter)}%`;

      // Inputs
      // The attack slider reaches further for a Massacre. app.js has already set its value
      // against the old top, so set it again.
      const armySlider = $('input[type="range"][data-k="attacksim.army"]');
      armySlider.max = armyTop(r);
      if (document.activeElement !== armySlider) armySlider.value = a.army;
      const guardRow = $('#asGuardRow');
      guardRow.classList.toggle('is-dim', r.type === 'massacre');
      for (const input of guardRow.querySelectorAll('input')) input.disabled = r.type === 'massacre';
      $('#asArmyNote').textContent = ARMY_NOTE[r.type];
      $('#asWarn').textContent = r.canAttack ? '' : `No attack can be launched under ${S.MIN_MORALE}% morale.`;

      // Gains
      $('#asGainCells').innerHTML = gainCells(r);
      $('#asGainNote').textContent = GAIN_NOTE[r.type](r);
      $('#asGold').textContent = `+${trim(r.goldPerPoint * 1000, 0)} gold a tick for each 1,000 attack points while the army is out (${r.back} ticks), before your income bonuses.`;

      // Morale
      $('#asMoraleCells').innerHTML = cell('Lost', `${r.moraleLost}`, r.moralePct == null ? 'flat points' : `${trim(r.moralePct)}% of current morale`)
        + cell('After', `${trim(r.moraleAfter)}%`, '', 'final')
        + cell('Attack again', r.ticksToAttack ? `${r.ticksToAttack} tick${r.ticksToAttack > 1 ? 's' : ''}` : 'now', `needs ${S.MIN_MORALE}%, +${S.MORALE_PER_TICK} a tick`)
        + cell('Army back', `${r.back} ticks`);

      // Losses
      const yours = Object.fromEntries(r.you.map((u) => [u.id, u]));
      $('#asLosses').innerHTML = '<thead><tr><th>Unit</th><th class="num">Yours sent</th><th class="num">Theirs at home</th></tr></thead><tbody>'
        + r.them.map((u) => `<tr><td>${u.name}</td><td class="num">${yours[u.id] ? span(yours[u.id].range) : '—'}</td><td class="num">${span(u.range)}</td></tr>`).join('')
        + '</tbody>';
      const notes = [];
      if (r.short > 1) notes.push(`Yours ${mult(r.short)} for falling short.`);
      if (!r.win) notes.push(`Theirs ${mult(r.beaten)} for holding.`);
      if (r.type === 'massacre') notes.push('Your sent defence gives no cover in a Massacre.');
      else if (r.guard > 1) notes.push(`Your defence at ${trim(r.guard * 100, 0)}% of their attack multiplies each unit’s own loss reduction by ${trim(r.guard, 2)}.`);
      if (r.type !== 'massacre') notes.push('Their wizards, thieves and peasants do not die.');
      $('#asLossNote').textContent = notes.join(' ');

      drawCharts(a, r);
    },
  };

  (window.TKoCPages ||= []).push(attackSimPage);
})();
