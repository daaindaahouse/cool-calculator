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
  // unitGold + cap: percent off the gold cost of military units per 1% of land, up to cap% of
  // land (BarrackBuilding addMilitaryGoldCost(), applied through Buildings::checkMaxBuildings()).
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
    { id: 'barracks', name: 'Barracks', unitGold: 2, cap: 25 },
    { id: 'other', name: 'Blacksmiths, stables', nameFor: { Orc: 'Blacksmiths, beast dens' } },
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

  // tkoc.net_server/Server.class.inc.php doTick(): the king's own province, by kingdom size.
  // The top figure is only for a kingdom of exactly Config.maxProvinceInKD provinces.
  const KING_MIN = 2;
  const KING_MAX = 15;

  const RESOURCES = ['gold', 'food', 'metal'];

  /* ------------------------------------------------------------------ *
   * Calculation
   * ------------------------------------------------------------------ */

  const num = (v) => Number(v) || 0;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const whole = (v) => Math.max(0, Math.floor(num(v)));

  const isLocked = (e, b) => !!b.needs && !e.sci?.[b.needs];
  const buildingName = (b, race) => b.nameFor?.[race] || b.name;

  /**
   * King bonus in percent. One province gets the low figure and a full kingdom the top one.
   * In between it climbs by a whole-number step, (top - low) / max rounded down, per extra
   * province. A kingdom over the max gets nothing: the loop in doTick() stops at the max.
   */
  function kingBonus(provinces, max) {
    const n = whole(provinces);
    const m = whole(max);
    if (n < 1 || n > m) return 0;
    if (n === 1) return KING_MIN;
    if (n === m) return KING_MAX;
    return KING_MIN + Math.floor((KING_MAX - KING_MIN) / m) * (n - 1);
  }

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
    const planning = sci.planning ? 1 + PLANNING_HOUSING / 100 : 1;
    const raceHousing = 1 + (race.housing || 0) / 100;
    housing = Math.round(Math.round(housing * planning) * raceHousing);

    const room = Math.max(0, housing - military);
    const peasants = e.peasants?.manual ? Math.max(0, num(e.peasants.n)) : room;

    const cur = { gold: Math.round(peasants * PEASANT_GOLD), food: 0, metal: 0 };
    const rows = [{ id: 'peasants', label: 'Peasants', ...cur }, { id: 'flat', label: 'Buildings', ...flat }];
    for (const res of RESOURCES) cur[res] += flat[res];

    // Each bonus multiplies what the ones before it left, in tick order. `rows` has what it
    // added in whole units, `bonuses` the multiplier itself (1 = no change).
    const bonuses = [];
    const bonus = (id, label, mult, housingMult = 1) => {
      const row = { id, label };
      const b = { id, label, housing: housingMult };
      for (const res of RESOURCES) {
        b[res] = mult(res);
        const v = Math.round(cur[res] * b[res]);
        row[res] = v - cur[res];
        cur[res] = v;
      }
      rows.push(row);
      bonuses.push(b);
    };

    for (const b of BUILDINGS) {
      if (!b.pct) continue;
      const share = acres ? Math.min(n[b.id] / acres, b.cap / 100) : 0;
      bonus(b.id, buildingName(b, e.race), () => 1 + share * b.pct);
    }
    bonus('agriculture', SCIENCES.agriculture, (res) => (res === 'food' && sci.agriculture ? 1 + AGRICULTURE_FOOD / 100 : 1));
    bonus('planning', SCIENCES.planning, () => 1, planning);
    bonus('spells', 'Spells', (res) => {
      let m = 1;
      for (const id in SPELLS) {
        const s = e[id];
        if (!s?.on) continue;
        m *= (1 + (SPELLS[id][res] || 0) / 100 * clamp(num(s.str) / 100, SPELL_MIN, 1)) ** clamp(whole(s.n), 0, 99);
      }
      return clamp(m, SPELL_MIN, SPELL_MAX);
    });
    bonus('race', e.race || 'Race', (res) => 1 + (race[res] || 0) / 100, raceHousing);
    const king = e.king?.on ? kingBonus(e.king.n, e.king.max) : 0;
    bonus('king', 'King', () => 1 + king / 100);

    // Percent off unit gold cost from barracks. Seasons and sciences that also change it are not counted.
    const unitDiscount = BUILDINGS.reduce((sum, b) => sum + (b.unitGold && acres ? Math.min(n[b.id] / acres * 100, b.cap) * b.unitGold : 0), 0);

    const income = { ...cur };
    const upkeep = { gold: military * MILITARY_PAY, food: (peasants + military) * FOOD_PER_HEAD, metal: 0 };
    const net = {};
    for (const res of RESOURCES) net[res] = income[res] - upkeep[res];
    return { acres, military, n, built, unused: acres - built, housing, room, peasants, rows, bonuses, unitDiscount, income, upkeep, net };
  }

  const api = {
    BUILDINGS, BUILDING_BY_ID, SCIENCES, RACE, SPELLS, RESOURCES,
    economy, counts, kingBonus, isLocked, buildingName,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKoCEconomy = api;
})(typeof window !== 'undefined' ? window : globalThis);
