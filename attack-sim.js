/* What each attack type gives and costs in TKoC, from ratios alone. No DOM in here, so it
 * also runs in Node.
 *
 * Every formula and number is re-derived from the game source. The file and function each
 * one comes from is named beside it so it can be re-checked. Paths are relative to
 * www/scripts/ in the source tree. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Game data. Edit here if the game ever changes.
   * ------------------------------------------------------------------ */

  // Attack.class.inc.php: $MORALE, checked in handleAttack(); doTick() gives every province +3 a tick.
  const MIN_MORALE = 50;
  const MORALE_PER_TICK = 3;

  // military/MilitaryConstants.class.inc.php: MIL_LOSSES, percent fewer deaths for that unit.
  const UNITS = [
    { id: 'recruit', name: 'Recruits', cut: 5 },
    { id: 'off', name: 'Off', cut: 15 },
    { id: 'def', name: 'Def', cut: 20 },
    { id: 'elite', name: 'Elite', cut: 25 },
  ];
  // Only Massacre kills these on the target's side. Peasants use the recruit figure
  // (MassacreAttack::killUnits()).
  const MASSACRE_ONLY = [
    { id: 'wizard', name: 'Wizards', cut: 5 },
    { id: 'thief', name: 'Thieves', cut: 5 },
    { id: 'peasant', name: 'Peasants', cut: 5 },
  ];

  // attack/<Type>Attack.class.inc.php constructors: return ticks, and the percent of a
  // stack that dies as [low, high]. "you" is the attacker, "them" the target; win/lose is
  // the attacker's result.
  // Extra gold while the army is out is the same in all three (setExtraIncome()).
  const TYPES = {
    main: {
      name: 'Normal', back: 10,
      you: { win: [4, 9], lose: [5, 10] },
      them: { win: [3, 9], lose: [2, 8] },
    },
    massacre: {
      name: 'Massacre', back: 10,
      you: { win: [4, 10], lose: [8, 20] },
      them: { win: [4, 8], lose: [1, 5] },
      // MassacreAttack: $landGrabPR, calcRatio('land') maxLandGrab, $buildingLoss, $buildingLossAmount;
      // percent of current morale as [floor, top] from winMorale / loseMorale.
      landPct: 4, landCapOfOwn: 1 / 3, burnMax: 0.30, burnTimes: 4, burnTicks: [3, 10],
      morale: { win: [20, 40], lose: [25, 60] },
    },
    pillage: {
      name: 'Pillage', back: 6,
      you: { win: [0, 3], lose: [1, 5] },
      them: { win: [1, 2], lose: [0, 2] },
      // PillageAttack: $landGrabPR and the 1.3 in grabLand(); winMorale / loseMorale.
      lootPct: 13, lootTimes: 1.3,
      morale: { win: [5, 25], lose: [7, 30] },
    },
  };

  // MainAttack::grabLand() and gauss(): share of the target's acres taken on a win is
  // peak * exp(spread * (best - target/own)^2). One curve applies while own acres are between
  // 0.75x and 1.45x the target's, a taller and narrower one outside that.
  const LAND = {
    best: 1.1,
    near: { peak: 0.10225, spread: -2, ownMin: 0.75, ownMax: 1.45 },
    far: { peak: 0.15, spread: -5.2 },
    roll: [0.95, 1.05], // acres the target loses
    bonus: [1.20, 1.30], // acres you get for each acre they lose
  };
  // MainAttack::lowerMorale(): points lost on a win are 1.47 / land share, the share floored
  // so the loss tops out at 40; a loss is a flat 25 points.
  const MAIN_MORALE = { over: 1.47, floorShare: 0.03675, lose: 25 };

  // setExtraIncome(): gold a tick for each attack point, best against a target 1.1x your acres.
  const INCOME = { win: 1 / 8, lose: 1 / 14, best: 1.1, roll: [0.95, 1.05] };

  /* ------------------------------------------------------------------ *
   * Maths
   * ------------------------------------------------------------------ */

  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

  /** Share of the target's acres a winning normal attack takes, before the 95-105% roll. size = target acres / yours. */
  function landShare(size) {
    if (!(size > 0)) return { share: 0, near: false };
    const own = 1 / size; // own acres in units of the target's
    const near = own >= LAND.near.ownMin && own <= LAND.near.ownMax;
    const c = near ? LAND.near : LAND.far;
    return { share: c.peak * Math.exp(c.spread * (LAND.best - size) ** 2), near };
  }

  /** Target sizes (target / you) where the land curve switches. */
  const LAND_BAND = [1 / LAND.near.ownMax, 1 / LAND.near.ownMin];

  /**
   * in: { type, size, army, guard, morale }
   *   size   target acres / your acres
   *   army   your attack points / their defence points, as that attack type counts them,
   *          bonuses included on both sides. Live differs from the source here for Massacre:
   *          see LIVE_DEVIATIONS.md.
   *   guard  your sent army's defence points / their home army's attack points
   *   morale your morale before the attack
   */
  function simulate(input) {
    const type = TYPES[input.type] ? input.type : 'main';
    const t = TYPES[type];
    const size = Math.max(0.01, num(input.size, 1));
    const army = Math.max(0, num(input.army, 1));
    const morale = Math.max(0, num(input.morale, 100));
    const win = army > 1; // strictly more attack than defence, no roll
    const key = win ? 'win' : 'lose';
    // Pillage and Massacre use smaller / (larger + 1) acres; the +1 is left out here.
    const match = Math.min(size, 1 / size);

    const out = { type, name: t.name, size, army, morale, win, match, back: t.back, canAttack: morale >= MIN_MORALE };

    // Gains
    if (type === 'main') {
      const { share, near } = landShare(size);
      out.land = { share: win ? share : 0, near, taken: LAND.roll.map((r) => (win ? share * r : 0)) };
      out.land.gained = [out.land.taken[0] * LAND.bonus[0], out.land.taken[1] * LAND.bonus[1]];
      out.land.gainedOfOwn = out.land.gained.map((g) => g * size);
    } else if (type === 'massacre') {
      // MassacreAttack::grabLand(): no win check, and the army ratio is not capped. The acres
      // are: a third of your own at most, and never more than they have. A province left on
      // 0 acres is set to Killed by the next tick (tkoc.net_server/Server.class.inc.php: handleDead()).
      const perArmy = t.landPct / 100 * match;
      const raw = perArmy * army;
      const cap = t.landCapOfOwn / size;
      const limit = Math.min(cap, 1);
      const share = Math.min(raw, limit);
      out.razed = {
        share,
        capped: raw > limit,
        limit: cap < 1 ? 'own' : 'all', // which of the two stops it
        capAt: limit / perArmy, // army ratio where it stops growing
        killed: share >= 1,
        burn: Math.min(t.burnMax, share * t.burnTimes * Math.min(1, match)),
        burnTicks: t.burnTicks,
      };
    } else {
      // PillageAttack::grabLand(): no win check; calcRatio() takes smaller / larger army.
      const power = army > 0 ? Math.min(army, 1 / army) : 0;
      out.loot = { share: t.lootPct / 100 * t.lootTimes * match * power, power, max: t.lootPct / 100 * t.lootTimes };
    }

    // Losses: <Type>Attack::calcRatio('armypoints') and killUnits().
    const short = army >= 1 ? 1 : 2 - army; // attacker deaths scale up to x2 the further short
    const beaten = Math.min(1, 10 ** (2 * army) / 100); // defender deaths shrink fast below an even fight
    // Own defence over their attack, never below 1. Massacre folds defence into attack, leaving none.
    const guard = type === 'massacre' ? 1 : Math.max(1, num(input.guard, 1));
    out.guard = guard;
    out.short = short;
    out.beaten = beaten;
    out.you = UNITS.map((u) => {
      const keep = Math.max(0, 1 - guard * u.cut / 100);
      return { ...u, range: t.you[key].map((p) => p * short * keep) };
    });
    out.them = [...UNITS, ...(type === 'massacre' ? MASSACRE_ONLY : [])].map((u) => (
      { ...u, range: t.them[key].map((p) => p * beaten * (1 - u.cut / 100)) }
    ));

    // Morale: <Type>Attack::lowerMorale().
    let lost;
    if (type === 'main') {
      lost = win ? Math.round(MAIN_MORALE.over / Math.max(landShare(size).share, MAIN_MORALE.floorShare)) : MAIN_MORALE.lose;
      out.moralePct = null;
    } else {
      const [floor, top] = t.morale[key];
      out.moralePct = Math.max(floor, (1 - match * match) * top);
      lost = Math.floor(morale / 100 * out.moralePct);
    }
    out.moraleLost = lost;
    out.moraleAfter = morale - lost;
    out.ticksToAttack = Math.max(0, Math.ceil((MIN_MORALE - out.moraleAfter) / MORALE_PER_TICK));

    // Gold a tick for each attack point while the army is out, before your income bonuses.
    const fit = size <= INCOME.best ? size / INCOME.best : INCOME.best / size;
    out.goldPerPoint = (win ? INCOME.win : INCOME.lose) * fit;

    return out;
  }

  const api = { TYPES, UNITS, LAND, LAND_BAND, MIN_MORALE, MORALE_PER_TICK, landShare, simulate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKoCAttackSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
