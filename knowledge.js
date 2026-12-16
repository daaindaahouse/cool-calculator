/* Knowledge for TKoC: what each science needs and gives, what the rungs unlock, and the
 * shortest research order to reach a target. No DOM in here, so it also runs in Node.
 *
 * Every formula and number is re-derived from the game source. The file and function each
 * one comes from is named beside it so it can be re-checked. Paths are relative to
 * www/scripts/ in the source tree. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Game data. Edit here if the game ever changes.
   * ------------------------------------------------------------------ */

  // The four categories, in the order every [m, i, g, t] array below uses.
  const CATS = [
    { id: 'military', name: 'Military', short: 'Mil' },
    { id: 'infrastructure', name: 'Infrastructure', short: 'Infra' },
    { id: 'magic', name: 'Magic', short: 'Magic' },
    { id: 'thievery', name: 'Thievery', short: 'Thief' },
  ];
  // A level is a bit: 1, 2, 4, 8, 16 are rungs 1 to 5. Only Apocalypse gives 128.
  const RUNGS = 5;
  const TOP = 128;

  // sciences/<Class>.class.inc.php constructors: category, name, ticks, gold, metal, then the
  // "requires" and "gives" arrays. Effects are the add...() methods, in percent.
  // Name | category | ticks | gold | metal | requires m/i/g/t | gives m/i/g/t | effect
  // Not listed: Time Stop (EndGameScience), which the tick inserts and nobody researches.
  const SCIENCE_TABLE = `
    Basic Attacking|military|12|50000|0|0/0/0/0|1/0/0/0|
    Leather Armour|military|28|500000|5000|1/0/0/0|2/0/0/0|Attack +5%, defence +5%
    Military Training|military|40|2000000|100000|2/0/0/0|4/0/0/0|
    Metal Weapons|military|35|2000000|50000|2/4/0/0|8/0/0/0|Attack +10%, defence +10%
    Strategic War|military|12|2500000|1500000|8/0/0/0|16/0/0/0|
    Mining|infrastructure|12|100000|0|0/0/0/0|0/1/0/0|
    Agriculture|infrastructure|24|750000|0|0/1/0/0|0/2/0/0|Food +30%
    Metal Working|infrastructure|36|150000|50000|0/2/0/0|0/4/0/0|
    Theology|infrastructure|48|5000000|1500000|8/4/0/0|8/4/0/16|Attack +5%, mana and influence +1 a tick
    Giant's Theology|infrastructure|48|5000000|1500000|8/4/0/0|8/4/0/0|Attack +5%, mana and influence +1 a tick
    Trade|infrastructure|35|1500000|100000|0/2/0/0|0/8/0/0|Spell gold −50%, spell metal −25%, unit metal −25%
    Architecture|infrastructure|36|3000000|200000|8/4/0/0|0/8/0/0|Build time −30%
    City planning|infrastructure|48|5000000|1500000|8/8/0/0|8/8/0/2|Housing +10%
    Giant's City Planning|infrastructure|48|5000000|1500000|8/8/0/0|8/8/0/0|Housing +10%
    Mage circle|magic|18|250000|0|0/0/0/0|0/0/1/0|Wizards needed −25%
    Attack Magic|magic|28|1500000|500000|0/0/1/0|0/0/2/0|
    Bug infestation|magic|40|5000000|750000|0/0/2/0|0/0/4/0|
    Devastating Spells|magic|36|10000000|4000000|0/0/2/0|0/0/8/0|
    Espionage|thievery|20|500000|0|0/0/0/0|0/0/0/1|Thievery offence +25%
    Covert Operations|thievery|40|2500000|0|0/0/0/1|0/0/0/2|Thief losses −30%
    Smart thieves|thievery|36|250000|0|0/0/0/2|0/0/0/4|
    Dark Operations|thievery|46|2500000|0|4/4/0/4|0/0/0/8|
    Apocalypse|magic|240|10000001|5000000|16/8/8/8|128/128/128/128|
  `;
  // Science::showAviableSciences() lists these two for Giants only.
  const GIANT_ONLY = ['giant-s-theology', 'giant-s-city-planning'];

  // race/<Race>Race.class.inc.php. max: the RaceBase constructor's maxScience, where
  // Science::canResearch() refuses any science that gives more than it in a category.
  // start: getStartScience(), used by Science::setStartScience(). time: addResearchTime(), percent.
  const RACE = {
    Human: { time: -30 },
    Orc: { time: 10 },
    Undead: { time: 30 },
    Dwarf: { max: { magic: 0 }, start: [0, 1, 0, 0] },
    Giant: { max: { thievery: 0 } },
  };
  // buildings/DocksBuilding.class.inc.php: addResearchTime() for each 1% of land, up to maxBuildings.
  const DOCK_TIME = -1;
  const DOCK_CAP = 20;

  // What a rung unlocks. The arrays are the science requirement each thing declares:
  // attack/<Type>Attack scienceRequirements(), military/<Race><Type>Military, the
  // buildings' scienceRequirements(), magic/<Spell>Spell $sciReq and the thievery ops'
  // constructors. Things with no requirement are not listed.
  // kind | name | requires m/i/g/t | races (* = any)
  // Spell names match odds.js, which holds the races that can cast each one.
  const UNLOCK_TABLE = `
    attack|Pillage|1/0/0/1|*
    attack|Massacre|16/0/0/0|*
    unit|Attack|1/0/0/0|*
    unit|Thieves|1/0/0/0|*
    unit|Magicians|1/0/0/0|*
    unit|Elite|4/0/0/0|*
    building|Mine|0/1/0/0|*
    building|Blacksmith|0/4/0/0|*
    building|Stable|4/4/0/0|Human,Elf,Dwarf,Undead,Giant
    building|Beast den|4/4/0/0|Orc
    building|Dock|0/8/0/0|*
    spell|Battle Fury|4/0/0/0|*
    spell|Rufunka|4/0/0/0|*
    spell|Fireworks|0/0/2/0|*
    spell|Rain|0/0/2/0|*
    spell|Holy|0/0/2/0|*
    spell|Fear|0/0/2/0|*
    spell|Drain|0/0/2/0|*
    spell|Slow|0/0/2/0|*
    spell|Haste|0/0/2/0|*
    spell|Enrage|0/0/2/0|*
    spell|Cleanse|0/0/2/0|*
    spell|Mana transfer|0/0/2/0|*
    spell|Arcane Shield|0/0/2/0|*
    spell|Resource Teleportation|0/0/2/0|*
    spell|Bug infestation|0/0/4/0|*
    spell|Earthquake|0/0/8/0|*
    spell|Doom|0/0/8/0|*
    spell|Soul harvest|0/0/8/0|*
    spell|Resurrect|0/0/8/0|*
    spell|Apocalypse|128/128/128/128|*
    spell|Alarm|0/0/0/1|*
    spell|Silence|0/0/0/1|*
    op|Investigate|0/0/0/1|*
    op|Spy on Kingdom|0/0/0/1|*
    op|Sabotage Army|0/0/0/1|*
    op|Riots|0/0/0/1|*
    op|Infiltrate|0/0/0/2|*
    op|Screen|0/0/0/2|*
    op|Poison Water|0/0/0/2|*
    op|Assassinate Council|0/0/0/4|*
    op|Assassinate Military|0/0/0/8|*
  `;
  // Where a thing with more than one requirement sits on the board. The rest sit in the
  // lane of their only requirement.
  const UNLOCK_LANE = { 'attack:pillage': 0, 'building:stable': 0, 'building:beast-den': 0 };

  /* ------------------------------------------------------------------ *
   * Tables
   * ------------------------------------------------------------------ */

  const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-');
  const bits = (s) => s.split('/').map(Number);
  const catIndex = (id) => CATS.findIndex((c) => c.id === id);
  /** 1 to 5 for the bits 1 to 16, and 0 for anything else. */
  const rungOf = (bit) => { const r = Math.log2(bit) + 1; return Number.isInteger(r) && r >= 1 && r <= RUNGS ? r : 0; };
  const highBit = (mask) => (mask ? 2 ** Math.floor(Math.log2(mask)) : 0);

  const SCIENCES = SCIENCE_TABLE.trim().split('\n').map((row) => {
    const [name, cat, ticks, gold, metal, req, gives, effect] = row.trim().split('|');
    const lane = catIndex(cat);
    const g = bits(gives);
    const id = slug(name);
    return {
      id, name, lane, ticks: +ticks, gold: +gold, metal: +metal, req: bits(req), gives: g, effect: effect || '',
      rung: rungOf(highBit(g[lane])), giantOnly: GIANT_ONLY.includes(id),
    };
  });
  const SCIENCE_BY_ID = Object.fromEntries(SCIENCES.map((s) => [s.id, s]));

  const UNLOCKS = UNLOCK_TABLE.trim().split('\n').map((row) => {
    const [kind, name, req, races] = row.trim().split('|');
    const r = bits(req);
    const id = `${kind}:${slug(name)}`;
    const lane = id in UNLOCK_LANE ? UNLOCK_LANE[id] : r.findIndex((b) => b > 0);
    return { id, kind, name, req: r, races: races === '*' ? null : races.split(','), lane, rung: rungOf(r[lane]) };
  });
  const UNLOCK_BY_ID = Object.fromEntries(UNLOCKS.map((u) => [u.id, u]));

  /* ------------------------------------------------------------------ *
   * Levels and requirements
   * ------------------------------------------------------------------ */

  const NONE = [0, 0, 0, 0];
  const or = (a, b) => a.map((v, i) => v | b[i]);

  /** The rungs a set of sciences lights: each category's "gives" OR-ed together (Science::setScienceLevel()). */
  function levels(ids) {
    let lv = NONE;
    for (const id of ids) if (SCIENCE_BY_ID[id]) lv = or(lv, SCIENCE_BY_ID[id].gives);
    return lv;
  }

  /** Science::scienceReqOk(): each category that asks for something must share a bit with what you
   * hold. So a requirement names one rung, and holding a higher rung does not meet it. */
  const reqOk = (req, lv) => req.every((r, i) => !r || (r & lv[i]) !== 0);
  const firstUnmet = (req, lv) => { const i = req.findIndex((r, k) => r && !(r & lv[k])); return i < 0 ? null : { cat: i, mask: req[i] }; };

  /** The sciences a race is offered: none that gives more than its cap, and the Giant twins for Giants only. */
  function available(race) {
    const max = (RACE[race] && RACE[race].max) || {};
    return SCIENCES.filter((s) => (race === 'Giant' || !s.giantOnly)
      && CATS.every((c, i) => !(c.id in max) || s.gives[i] <= max[c.id]));
  }

  /** What a new province of this race already knows (Science::setStartScience()): every science
   * whose "gives" all fall inside the race's start levels. Only Dwarves start with any. */
  function startKnown(race) {
    const start = RACE[race] && RACE[race].start;
    if (!start) return [];
    return available(race).filter((s) => s.gives.every((g, i) => !g || (g & start[i]) !== 0)).map((s) => s.id);
  }

  /** Science::canResearch(): what the research page offers now. Not yet known, offered to the race,
   * and every requirement met by the rungs the known sciences light. */
  function researchable(race, known) {
    const pool = available(race);
    const inPool = new Set(pool.map((s) => s.id));
    const held = new Set([...known, ...startKnown(race)].filter((id) => inPool.has(id)));
    const lv = levels(held);
    return pool.filter((s) => !held.has(s.id) && reqOk(s.req, lv));
  }

  /* ------------------------------------------------------------------ *
   * Research time
   * ------------------------------------------------------------------ */

  // PHP's round() first rounds to 15 significant digits, so 35 × 0.7 = 24.499999999999996 goes up to 25.
  const phpRound = (v) => Math.round(Number(v.toPrecision(15)));

  /** Effect::getEffect(ADD_RESEARCH_TIME): the buildings' factor times the race's. Nothing else in the
   * game changes research time. docksPct is docks as a percent of your acres. */
  function timeFactor(race, docksPct) {
    const docks = Math.min(Math.max(Number(docksPct) || 0, 0), DOCK_CAP);
    const building = 1 + docks / 100 * DOCK_TIME;
    const raceFactor = 1 + ((RACE[race] && RACE[race].time) || 0) / 100;
    return building * raceFactor;
  }

  /** Science::research(): the ticks are fixed when the research starts, rounded for each science. */
  const ticksFor = (science, factor) => phpRound(science.ticks * factor);

  /* ------------------------------------------------------------------ *
   * Route planner
   * ------------------------------------------------------------------ */

  /**
   * The set of sciences that takes the fewest ticks to research, and an order to research them
   * in, so that every goal is met. Gold and metal break ties. Costs are flat and only one science is researched at a time
   * (Science::research()), so a route costs the sum of its sciences whatever the order.
   *
   *   race, docks  as for timeFactor()
   *   known        ids of sciences already researched
   *   goals        ids of sciences and unlocks to reach
   *
   * Returns { steps, ticks, gold, metal, blocked, have, after }: steps in research order,
   * blocked the goals this race can never reach, have and after the rungs held now and at the end.
   */
  function plan({ race = '', docks = 0, known = [], goals = [] } = {}) {
    const pool = available(race);
    const inPool = new Set(pool.map((s) => s.id));
    const factor = timeFactor(race, docks);
    const start = new Set([...known, ...startKnown(race)].filter((id) => inPool.has(id)));
    const have = levels(start);

    // Split the goals into sciences to know and requirements to hold.
    const wantIds = [];
    const wantReqs = [];
    const blocked = [];
    for (const goal of goals) {
      const sci = SCIENCE_BY_ID[goal];
      const unlock = UNLOCK_BY_ID[goal];
      if (sci) { if (!inPool.has(goal)) blocked.push(goal); else if (!start.has(goal)) wantIds.push(goal); }
      else if (unlock) { if ((unlock.races && race && !unlock.races.includes(race)) || !reachable(unlock.req, pool)) blocked.push(goal); else wantReqs.push(unlock.req); }
    }

    // One number to compare routes by: ticks, with gold and metal as the tie-break.
    const weigh = (s) => ticksFor(s, factor) * 1e9 + s.gold + s.metal;

    let best = null;
    const seen = new Set();

    /** Research everything in `picked` that can be researched, in table order. */
    function settle(picked) {
      const order = [];
      let lv = have;
      let waiting = pool.filter((s) => picked.has(s.id));
      for (let moved = true; moved;) {
        moved = false;
        for (const s of waiting) {
          if (!reqOk(s.req, lv)) continue;
          order.push(s); lv = or(lv, s.gives);
          waiting = waiting.filter((w) => w !== s);
          moved = true;
          break;
        }
      }
      return { order, lv, waiting };
    }

    function search(picked, cost) {
      if (best && cost >= best.cost) return;
      const key = [...picked].sort().join(',');
      if (seen.has(key)) return;
      seen.add(key);

      const { order, lv, waiting } = settle(picked);
      const add = (need) => {
        for (const s of pool) {
          if (start.has(s.id) || picked.has(s.id) || !(s.gives[need.cat] & need.mask)) continue;
          search(new Set(picked).add(s.id), cost + weigh(s));
        }
      };
      if (waiting.length) {
        // Whichever stuck science goes first in a finished route has its need met by a science that is
        // not picked yet, so trying every such science for every stuck one covers all routes.
        for (const s of waiting) add(firstUnmet(s.req, lv));
        return;
      }
      const need = wantReqs.map((r) => firstUnmet(r, lv)).find(Boolean);
      if (need) { add(need); return; }
      best = { cost, order, lv };
    }

    search(new Set(wantIds), wantIds.reduce((sum, id) => sum + weigh(SCIENCE_BY_ID[id]), 0));

    const steps = (best ? best.order : []).map((s) => ({ id: s.id, name: s.name, ticks: ticksFor(s, factor), gold: s.gold, metal: s.metal }));
    const total = (k) => steps.reduce((sum, s) => sum + s[k], 0);
    return { steps, ticks: total('ticks'), gold: total('gold'), metal: total('metal'), blocked, have, after: best ? best.lv : have, factor };
  }

  /** Whether a requirement can ever be met from the sciences a race is offered. */
  function reachable(req, pool) {
    return reqOk(req, levels(pool.map((s) => s.id)));
  }
  const canReach = (req, race) => reachable(req, available(race));

  const api = {
    CATS, RUNGS, TOP, SCIENCES, SCIENCE_BY_ID, UNLOCKS, UNLOCK_BY_ID, RACE, DOCK_TIME, DOCK_CAP,
    rungOf, levels, reqOk, available, startKnown, researchable, canReach, timeFactor, ticksFor, plan,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKoCKnowledge = api;
})(typeof window !== 'undefined' ? window : globalThis);
