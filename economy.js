/* Province income maths for TKoC: gold, food and metal a tick from land use. No DOM in
 * here, so it also runs in Node.
 *
 * Every formula and number is re-derived from the game source. The file and function
 * each one comes from is named beside it so it can be re-checked. Paths are relative
 * to www/ in the source tree. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Game data. Edit here if the game ever changes.
   * ------------------------------------------------------------------ */

  // tkoc.net_server/Server.class.inc.php: PEASANT_EARNS, PEASANT_EATS, BASE_PAY_MILITARY
  const PEASANT_GOLD = 3;
  const FOOD_PER_HEAD = 0.35; // peasants and military both eat
  const MILITARY_PAY = 0.6;

  // scripts/buildings/BuildingConstants (PEASANTS_PR_ACRE) and BuildingBase::peasantHousing()
  const BARE_HOUSING = 15;
  const DEFAULT_HOUSING = 20;

  // scripts/buildings/*Building.class.inc.php.
  // gold / food / metal: flat income for each building, with no cap.
  // pct + cap: percent added to all three incomes per 1% of land, up to cap% of land.
  // Marketplace is the only building with a percentage income bonus. The caps on temples
  // and docks limit their other effects (peasant growth, attack), not their flat income.
  // needs: the science that unlocks it (MineBuilding, DocksBuilding scienceRequirements()).
  const BUILDINGS = [
    { id: 'home', name: 'Homes', housing: 40 },
    { id: 'farm', name: 'Farms', food: 65 },
    { id: 'mine', name: 'Mines', gold: 10, metal: 100, needs: 'mining' },
    { id: 'market', name: 'Marketplaces', pct: 3, cap: 40 },
    { id: 'temple', name: 'Temples', nameFor: { Undead: 'Crypts' }, gold: 100 },
    { id: 'docks', name: 'Docks', gold: 50, food: 15, metal: 15, housing: 25, needs: 'trade' },
    { id: 'inn', name: 'Inns' },
    { id: 'tower', name: 'Wizard towers' },
    { id: 'wall', name: 'Walls', housing: 10 },
    { id: 'other', name: 'Barracks, blacksmiths, stables', nameFor: { Orc: 'Barracks, blacksmiths, beast dens' } },
  ];
  const BUILDING_BY_ID = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));
  const SCIENCES = { mining: 'Mining', agriculture: 'Agriculture', trade: 'Trade', planning: 'City planning' };

  // scripts/sciences/AgricultureScience (food), CityPlanningScience and its Giant twin (housing)
  const AGRICULTURE_FOOD = 30;
  const PLANNING_HOUSING = 10;

  // scripts/race/*Race.class.inc.php, percent
  const RACE = {
    Dwarf: { gold: 5, metal: 10, housing: 20 },
    Elf: { food: 10 },
    Giant: { food: -20, housing: -14 },
    Human: { housing: 5 },
    Undead: { food: 50 },
  };

  // scripts/magic/*Spell.class.inc.php, percent per stack at full strength
  const SPELLS = {
    enchanted: { name: 'Enchanted land', gold: 5, metal: 9, food: 7 },
    rotten: { name: 'Rotten land', gold: -7.5, metal: -7.5, food: -10 },
    vermin: { name: 'Vermin plague', food: -15 },
  };
  // scripts/Magic.class.inc.php makeNumberBetween(): all spells together, per resource
  const SPELL_MIN = 0.0001;
  const SPELL_MAX = 2;

  const RESOURCES = ['gold', 'food', 'metal'];

  /* ------------------------------------------------------------------ *
   * Calculation
   * ------------------------------------------------------------------ */

  const num = (v) => Number(v) || 0;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const whole = (v) => Math.max(0, Math.floor(num(v)));

  const isLocked = (e, b) => !!b.needs && !e.sci?.[b.needs];
  const buildingName = (b, race) => b.nameFor?.[race] || b.name;

  /** Acres of each building that count: whole numbers, and none of a building that is still locked. */
  function counts(e, override) {
    const n = {};
    for (const b of BUILDINGS) n[b.id] = isLocked(e, b) ? 0 : whole(override && override[b.id] != null ? override[b.id] : e.b?.[b.id]);
    return n;
  }

  /**
   * One tick of income for a province. `override` swaps in other building counts, so charts
   * can try a different mix without copying the state.
   *
   * The order is the tick's (tkoc.net_server/tick.php): base, buildings, sciences, spells,
   * race, king. The income columns are whole numbers, so each step rounds.
   *   Server::growGold()                  gold = peasants * 3
   *   Buildings::updateResources()        + flat income of every building, then
   *                                       * (1 + least(num / acres, cap) * pct) per building
   *   AgricultureScience::doTick()        food * 1.3
   *   Magic::doTick()                     * product of (1 + pct * strength), kept in 0.0001-2
   *   Race::doTick()                      * (1 + race pct)
   *   Server::doTick()                    king's own province * king bonus
   *   Server::baseExpenses*()             food and gold upkeep
   * Housing: acres * 15 + num * (housing - 15) per building, then City planning, then race.
   * Peasants are taken as full housing less military, which is where growth stops
   * (Server::doTick() caps growth at the free room).
   */
  function economy(e, override) {
    const acres = whole(e.acres);
    const military = Math.max(0, num(e.military));
    const race = RACE[e.race] || {};
    const sci = e.sci || {};
    const n = counts(e, override);

    let built = 0;
    let housing = acres * BARE_HOUSING;
    const flat = { gold: 0, food: 0, metal: 0 };
    for (const b of BUILDINGS) {
      built += n[b.id];
      housing += n[b.id] * ((b.housing ?? DEFAULT_HOUSING) - BARE_HOUSING);
      for (const res of RESOURCES) flat[res] += n[b.id] * (b[res] || 0);
    }
    if (sci.planning) housing = Math.round(housing * (1 + PLANNING_HOUSING / 100));
    housing = Math.round(housing * (1 + (race.housing || 0) / 100));

    const room = Math.max(0, housing - military);
    const peasants = e.peasants?.manual ? Math.max(0, num(e.peasants.n)) : room;

    const cur = { gold: Math.round(peasants * PEASANT_GOLD), food: 0, metal: 0 };
    const rows = [{ id: 'peasants', label: 'Peasants', ...cur }];
    const step = (id, label, next) => {
      const row = { id, label };
      for (const res of RESOURCES) {
        const v = Math.round(next(cur[res], res));
        row[res] = v - cur[res];
        cur[res] = v;
      }
      rows.push(row);
    };

    step('flat', 'Buildings', (v, res) => v + flat[res]);
    for (const b of BUILDINGS) {
      if (!b.pct || !acres) continue;
      const share = Math.min(n[b.id] / acres, b.cap / 100);
      step(b.id, buildingName(b, e.race), (v) => v + share * b.pct * v);
    }
    step('science', 'Agriculture', (v, res) => (res === 'food' && sci.agriculture ? v * (1 + AGRICULTURE_FOOD / 100) : v));
    step('spells', 'Spells', (v, res) => {
      let m = 1;
      for (const id in SPELLS) {
        const s = e[id];
        if (!s?.on) continue;
        m *= (1 + (SPELLS[id][res] || 0) / 100 * clamp(num(s.str) / 100, SPELL_MIN, 1)) ** clamp(whole(s.n), 0, 99);
      }
      return v * clamp(m, SPELL_MIN, SPELL_MAX);
    });
    step('race', e.race || 'Race', (v, res) => v * (1 + (race[res] || 0) / 100));
    step('king', 'King', (v) => (e.king?.on ? v * (1 + num(e.king.pct) / 100) : v));

    const income = { ...cur };
    const upkeep = { gold: military * MILITARY_PAY, food: (peasants + military) * FOOD_PER_HEAD, metal: 0 };
    const net = {};
    for (const res of RESOURCES) net[res] = income[res] - upkeep[res];
    return { acres, military, n, built, unused: acres - built, housing, room, peasants, rows, income, upkeep, net };
  }

  const api = {
    BUILDINGS, BUILDING_BY_ID, SCIENCES, RACE, SPELLS, RESOURCES,
    economy, counts, isLocked, buildingName,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKoCEconomy = api;
})(typeof window !== 'undefined' ? window : globalThis);
