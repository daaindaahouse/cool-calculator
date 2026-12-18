/* Magic and thievery success maths for TKoC. No DOM in here, so it also runs in Node.
 *
 * Every formula and number is re-derived from the game source. The file and
 * function each one comes from is named beside it so it can be re-checked.
 * Paths are relative to www/scripts/ in the source tree. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Game data. Edit here if the game ever changes.
   * ------------------------------------------------------------------ */

  const LIGHT_RACES = ['Dwarf', 'Human', 'Elf'];
  const DARK_RACES = ['Orc', 'Undead', 'Giant'];

  // Effect.class.inc.php getEffect(): science, spells, buildings, race and council are
  // each clamped to this range on their own, then multiplied together.
  const FACTOR_MIN = 0.0001;
  const FACTOR_MAX = 2;

  // Percent bonuses. race/*Race.class.inc.php, council/*Advisor.class.inc.php,
  // buildings/WizardtowerBuilding and InnBuilding (1% per 1% of land, no cap of their own).
  const RACE_MAGIC_CHANCE = { Elf: 20, Undead: 20 };
  const RACE_MAGIC_PROTECTION = { Dwarf: 70, Elf: 20 };
  const RACE_THIEVERY_OFF = { Human: 25 };
  const RACE_THIEVERY_DEF = { Human: 45, Giant: 80 };
  const COUNCILORS = {
    alustriel: { name: 'Lady Alustriel', races: LIGHT_RACES, magicChance: 10, magicProtection: 10 },
    raistlin: { name: 'Raistlin Jamere', races: DARK_RACES, magicChance: 10 },
    shadow: { name: 'Melangult the Shadow', races: LIGHT_RACES, thieveryOff: 25, thieveryLoss: -30 },
    goliath: { name: 'Goliath', races: DARK_RACES, thieveryDef: 10 },
  };
  const ESPIONAGE_OFF = 25; // sciences/EspionageScience
  // Thieves lost on a failed op. thievery/ThieveryBase.class.inc.php thieveryFailure():
  // floor(lossMod * min(1, their thieves / yours) * 5% * thieves) + 1, where thieves is the
  // op's Smart Thieves count instead of all yours when you have the science and more than it.
  const FAIL_LOSS_SHARE = 0.05;
  const FAIL_LOSS_FLAT = 1;
  const RACE_THIEVERY_LOSS = { Human: -25 }; // race/HumanRace addThieveryLoss()
  const COVERT_OPS_LOSS = -30; // sciences/CovertOperationsScience
  // Lasting spells, percent per stack at full strength. magic/*Spell.class.inc.php
  const SPELL_PCT = { magicShield: 25, arcaneMagic: 15, reduceMagic: -25, silence: 20, alarm: 20, arcaneThievery: 15 };

  // Magic.class.inc.php managedSpellCasting() and getSubMana()
  const MANA_ROLL_MAX = 100;
  const MANA_ROLL_PASS = 95;
  const DAYS_ROLL_MIN = 2;
  const DAYS_ROLL_MAX = 72;
  const CASTER_WPA_WEIGHT = 3;
  const WPA_SCALE = 1000;
  const MIN_MANA_COST = 5;
  const MAX_TICKS = 24;

  // Name | cast on | type | mana % | races that can cast (* = any). Part 5 spell table of CODE_INDEX.md.
  const SPELL_TABLE = `
    Earthquake|hostile|instant|40|Human,Elf,Orc,Giant
    Bug infestation|hostile|instant|25|*
    Rain|hostile|instant|15|Human,Elf,Orc,Giant
    Holy|hostile|instant|20|Human,Elf
    Fear|hostile|instant|15|Undead
    Soul harvest|hostile|instant|40|Undead
    Apocalypse|hostile|instant|100|*
    Rotten land|hostile|lasting|10|*
    Reduce magic protection|hostile|lasting|10|*
    Slow|hostile|lasting|20|*
    Vermin plague|hostile|lasting|5|Undead
    Drain|hostile|lasting|5|Undead
    Doom|hostile|lasting|30|Undead
    Dispel|friendly|dispel|2.5|*
    Cleanse|friendly|instant|13|Elf
    Fireworks|friendly|instant|10|Human,Elf,Orc,Giant
    Mana transfer|friendly|instant|2.5|Elf
    Magic shield|friendly|lasting|5|*
    Physical shield|friendly|lasting|10|*
    Arcane Shield|friendly|lasting|15|Elf
    Enchanted Land|friendly|lasting|8|Human,Elf,Dwarf,Orc,Giant
    Alarm|friendly|lasting|10|Human,Elf,Dwarf,Orc
    Silence|friendly|lasting|15|Human,Elf,Dwarf,Orc,Giant
    Haste|friendly|lasting|15|*
    Battle frenzy|friendly|lasting|15|Orc,Dwarf
    Enrage|friendly|lasting|20|Human,Elf,Undead,Giant
    Resource Teleportation|friendly|lasting|20|Elf
    Growth|self|instant|25|*
    Resurrect|self|lasting|20|Undead
    Rufunka|self|lasting|40|Elf
    Battle Fury|self|lasting|25|Human
  `;
  const UNDEAD_IMMUNE = ['fear', 'doom', 'soul-harvest']; // spellEffect() returns early for Undead targets
  const UNDEAD_ONLY = ['holy'];

  const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-');
  const SPELLS = SPELL_TABLE.trim().split('\n').map((row) => {
    const [name, kind, type, mana, races] = row.trim().split('|');
    return { id: slug(name), name, kind, type, mana: +mana, races: races === '*' ? null : races.split(',') };
  });
  const SPELL_BY_ID = Object.fromEntries(SPELLS.map((s) => [s.id, s]));

  // Name | difficulty | influence. thievery/<Op>.class.inc.php ($difficulity, $costInfluence).
  const OP_TABLE = `
    Spy on Province|20|3
    Spy on Military|15|3
    Spy on Buildings|10|3
    Spy on Sciences|10|3
    Investigate|5|2
    Spy on Kingdom|0|3
    Rob Supplies|-5|4
    Infiltrate|-10|5
    Screen|-15|5
    Poison Water|-15|4
    Sabotage Army|-15|3
    Riots|-15|3
    Assassinate Military|-20|5
    Assassinate Council|-25|30
  `;
  const OPS = OP_TABLE.trim().split('\n').map((row) => {
    const [name, difficulty, influence] = row.trim().split('|');
    return { id: slug(name), name, difficulty: +difficulty, influence: +influence };
  });
  const OP_BY_ID = Object.fromEntries(OPS.map((o) => [o.id, o]));
  const ROLL_SIDES = 1000; // Thievery.class.inc.php thieveryEffect()

  // Province.class.inc.php sizeModifier(): smaller acres / larger acres. Above the
  // threshold there is no penalty, otherwise the ratio plus a flat bonus.
  const SIZE_MOD_FULL_ABOVE = 0.75;
  const SIZE_MOD_ADD = 0.15;
  // thievery/AssasinateMilitary.class.inc.php ($killRate): share of soldiers, off and def
  // killed. thieveryEffect() multiplies it by the acres ratio and then by sizeModifier().
  const ASSASSINATE_RATE = 0.008;

  /* What each op and spell does when it works, in the words shown on the Thievery and Magic tabs.
   * Sources: thieveryEffect() in thievery/<Op>.class.inc.php, spellEffect() and the add...()
   * getters in magic/<Spell>Spell.class.inc.php, and the Part 5 tables of CODE_INDEX.md. */

  // Name | Smart Thieves count ($optimalThieves, blank = none) | effect | scales with
  const OP_DETAIL_TABLE = `
    Spy on Province|2000|Province sheet, unit counts ±5%. Wizards and thieves hidden|
    Spy on Military|1000|Units out, ±5%|
    Spy on Buildings|1000|Buildings. The top 49 thief ranks also see buildings in progress|
    Spy on Sciences|1000|Science list|
    Investigate|1000|Mana, influence and morale, each ±5%|
    Spy on Kingdom|1000|Target kingdom's news|
    Rob Supplies||1.5% gold, 2% food, 2% metal, each capped at your thieves × 17 × size|Size, on the cap only
    Infiltrate|4000|−22% of current mana and influence|Size
    Screen|4000|Wizards + thieves, and all other units, each ±10%|
    Poison Water||Kills 4% of peasants|
    Sabotage Army||Military gold upkeep ×3 for 1–7 ticks. One at a time per target|
    Riots||Nothing: the income cut never applies. Lasts 1–7 ticks|
    Assassinate Military||Kills 0.8% of soldiers, off and def, 0.4% of elites, 1.6% of thieves and wizards, each ±10%|Acres ratio × size
    Assassinate Council||Removes the target's councilor. The target is told who did it|
  `;
  for (const row of OP_DETAIL_TABLE.trim().split('\n')) {
    const [name, smart, effect, scales] = row.trim().split('|');
    Object.assign(OP_BY_ID[slug(name)], { smart: +smart || null, effect, scales });
  }

  // Name | wizards per target acre | max stack (blank = no limit) | effect | scales with
  const SPELL_DETAIL_TABLE = `
    Earthquake|3||Destroys 5–8% of acres with their buildings. Kills 3–10% of peasants and 1–3% of each unit at home|Str. Size on acres and units
    Bug infestation|2||5–20% of each building type back to in progress for 10–20 ticks|Str
    Rain|1.75||−5 to −15 morale|Str
    Holy|0.75||Undead targets only. Destroys Crypts on 1–5% of acres. Kills 0.5–1% of peasants and of each unit at home|Str. Size on units
    Fear|1||−8 to −15 morale, and the caster gains the same|Str
    Soul harvest|3||Kills 1.5–3% of peasants and of each unit at home (elites half). The caster gets 90% of them|Str. Size on units
    Apocalypse|10||1–3 of: 7.5–15% of acres; 7.5–15% of peasants and units; −90% gold and −25% food. 1 in 5 casts backfire on the caster and their kingdom|Str, except the gold and food loss
    Rotten land|0.75||−7.5% gold and metal, −10% food and peasant growth|Str
    Reduce magic protection|1.75||−25% magic protection|Str
    Slow|2||+10% attack time|Str
    Vermin plague|0.2||−15% food|Str
    Drain|0.75||Moves 1–7% of the target's mana to the caster each tick|Str
    Doom|3||Each tick kills 0.5–1.5% of peasants and of each unit at home|Str. Size on units
    Dispel|1||Removes a spell|
    Cleanse|1||A chance to remove each spell on the target, friendly ones included|
    Fireworks|1||+5 to +15 morale|Str
    Mana transfer|2||Takes 50 mana from the caster, 70–99% of it arrives|
    Magic shield|1.5||+25% magic protection|Str
    Physical shield|1.5|10|+10% def|Str
    Arcane Shield|2.5|10|+8% def, +15% magic protection, +15% thievery def|Str
    Enchanted Land|0.44||+5% gold, +9% metal, +7% food, +6% peasant growth|Str
    Alarm|1||+20% thievery def|Str
    Silence|1||+20% thievery off|Str
    Haste|2||−15% attack time|Str
    Battle frenzy|2|2|+5% attack|Str
    Enrage|2|10|+7.5% attack|Str
    Resource Teleportation|0.7|1|−70% aid loss|Str
    Growth|1||+5 to 10 acres, whatever the str|
    Resurrect|1.25||Each tick revives 2.5–20% of the dead pool, per unit type|Str
    Rufunka|3.5|1|+25% attack|Str
    Battle Fury|2|1|+12% attack|Str
  `;
  for (const row of SPELL_DETAIL_TABLE.trim().split('\n')) {
    const [name, wiz, stack, effect, scales] = row.trim().split('|');
    Object.assign(SPELL_BY_ID[slug(name)], { wiz: +wiz, stack: +stack || null, effect, scales });
  }

  // Effect.class.inc.php getStrength(): the result is held to this range.
  const STRENGTH_MIN = 0.0001;
  const STRENGTH_MAX = 1;
  // magic/DrainSpell.class.inc.php ($minMana, $maxMana): percent of the target's mana a tick.
  const DRAIN_MIN_PCT = 1;
  const DRAIN_MAX_PCT = 7;

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, num(v)));
  const clampFactor = (m) => Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, m));
  const round = Math.round; // matches PHP round() for the non-negative values used here
  // PHP round() first rounds to 15 significant digits, so 2.4999999999999996 goes up, not down.
  const phpRound = (v) => Math.round(Number(v.toPrecision(15)));
  const pct = (p) => 1 + p / 100;
  const product = (factors) => factors.reduce((m, f) => (f.active ? m * f.mult : m), 1);
  const stacks = (s) => (s && s.on ? clamp(s.n, 0, 99) : 0);

  /** The councilor a race can hire out of a pair. No race picked: either could apply. */
  function councilorFor(race, ids) {
    const id = ids.find((c) => COUNCILORS[c].races.includes(race));
    if (id) return { id, ...COUNCILORS[id] };
    if (race) return null;
    return { id: ids[0], ...COUNCILORS[ids[0]], name: ids.map((c) => COUNCILORS[c].name).join(' / ') };
  }

  function raceFactor(race, table) {
    const mult = pct(table[race] || 0);
    return { id: 'race', label: race || 'Race', mult, active: mult !== 1 };
  }
  function buildingFactor(label, landPct) {
    const p = clamp(landPct, 0, 100);
    return { id: 'building', label, mult: clampFactor(pct(p)), active: p > 0 };
  }
  /** Several lasting spells share one clamp (Magic.class.inc.php getSpellEffect()). */
  function spellFactors(rows) {
    const factors = rows.map((r) => ({ id: r.id, label: r.label, mult: pct(r.pct * r.strength) ** r.n, active: r.n > 0 }));
    const raw = product(factors);
    const capped = clampFactor(raw);
    if (capped !== raw) factors.push({ id: 'spellCap', label: 'Spell cap', mult: capped / raw, active: true });
    return factors;
  }

  /* ------------------------------------------------------------------ *
   * Magic
   * ------------------------------------------------------------------ */

  function magicChanceFactors(me) {
    const c = councilorFor(me.race, ['alustriel', 'raistlin']);
    return [
      raceFactor(me.race, RACE_MAGIC_CHANCE),
      buildingFactor('Wizard towers', me.towers),
      { id: 'councilor', label: c ? c.name : 'Councilor', mult: pct(c ? c.magicChance : 0), active: !!(c && me.councilor) },
    ];
  }

  function magicProtectionFactors(them) {
    const c = councilorFor(them.race, ['alustriel']);
    return [
      raceFactor(them.race, RACE_MAGIC_PROTECTION),
      buildingFactor('Wizard towers', them.towers),
      ...spellFactors([
        { id: 'shield', label: 'Magic shield', pct: SPELL_PCT.magicShield, strength: 1, n: stacks(them.shield) },
        { id: 'arcane', label: 'Arcane shield', pct: SPELL_PCT.arcaneMagic, strength: 1, n: stacks(them.arcane) },
        { id: 'reduce', label: 'Reduce magic protection', pct: SPELL_PCT.reduceMagic, strength: clamp(them.reduce && them.reduce.str, 0, 100) / 100, n: stacks(them.reduce) },
      ]),
      { id: 'councilor', label: c ? c.name : 'Councilor', mult: pct(c ? c.magicProtection : 0), active: !!(c && them.councilor) },
    ];
  }

  /** Chance that uniform 1..a is >= uniform 1..b. An empty range makes mt_rand() return false. */
  function rollAtLeast(a, b) {
    if (b < 1) return 1;
    if (a < 1) return 0;
    return a <= b ? (a + 1) / (2 * b) : 1 - (b - 1) / (2 * a);
  }

  /**
   * Chance a cast succeeds. Magic.class.inc.php managedSpellCasting(): every check must
   * pass, and the rolls are independent apart from the two mana tests sharing one roll.
   * The overpopulation gate (Province::OnMagicAction) is not modelled.
   */
  function magicOdds(m) {
    const spell = SPELL_BY_ID[m.spell] || SPELLS[0];
    const hostile = spell.kind === 'hostile';
    const lasting = spell.type === 'lasting';

    const chanceFactors = magicChanceFactors(m.me);
    const protectionFactors = magicProtectionFactors(m.them);
    const chance = product(chanceFactors);
    const protection = product(protectionFactors);
    const prot = hostile ? protection : 1; // addMagicProtection(): only for unfriendly casts on someone else

    const mana = Math.max(0, num(m.me.mana));
    const sent = Math.max(0, num(m.sentPct)) / 100; // wizards sent over the recommended number
    const ticks = clamp(round(num(m.ticks)), 1, MAX_TICKS);
    const wpa = Math.max(0, num(m.me.wpa));
    const twpa = Math.max(0, num(m.them.wpa));

    // getSubMana(): the spell's mana at the recommended wizards, more when fewer are sent.
    const cost = sent > 0 ? round(Math.max(MIN_MANA_COST, spell.mana, spell.mana / sent)) : Infinity;
    const canCast = mana >= cost; // hasMana()

    // round(rand(1..100) * prot / chance) must be <= 95 and <= current mana
    let pass = 0;
    for (let u = 1; u <= MANA_ROLL_MAX; u++) if (round(u * prot / chance) <= Math.min(MANA_ROLL_PASS, mana)) pass++;
    const pMana = pass / MANA_ROLL_MAX;

    // round(rand(2..72) * chance / prot) must be > ticks. Instant spells post no ticks,
    // so the test is "> false", which only fails when the roll rounds to 0.
    pass = 0;
    for (let v = DAYS_ROLL_MIN; v <= DAYS_ROLL_MAX; v++) {
      const r = round(v * chance / prot);
      if (lasting ? r > ticks : r !== 0) pass++;
    }
    const pDays = pass / (DAYS_ROLL_MAX - DAYS_ROLL_MIN + 1);

    // rand(1..wpa*1000*chance*3) >= rand(1..twpa*1000*prot), unfriendly spells only
    const a = round(wpa * WPA_SCALE * chance * CASTER_WPA_WEIGHT);
    const b = round(twpa * WPA_SCALE * prot);
    const pWpa = hostile ? rollAtLeast(a, b) : 1;

    // rand(1..recommended/chance) <= wizards sent
    const pWizards = Math.min(1, sent * chance);

    const cast = canCast ? pMana * pDays * pWpa * pWizards : 0;
    return {
      spell, hostile, lasting, chance, protection: prot, chanceFactors, protectionFactors,
      mana, cost, canCast, ticks, sent,
      myPower: wpa * chance * CASTER_WPA_WEIGHT, theirPower: twpa * prot,
      checks: {
        mana: { p: pMana, applies: true },
        days: { p: pDays, applies: lasting || pDays < 1 },
        wpa: { p: pWpa, applies: hostile },
        wizards: { p: pWizards, applies: true },
      },
      cast,
    };
  }

  /**
   * Chance a successful Dispel or Cleanse removes one spell (the strongest is tried first).
   * magic/DispelSpell.class.inc.php and CleanseSpell.class.inc.php spellEffect().
   */
  function removalOdds(spellId, d) {
    const sent = Math.max(0, num(d.sent));
    const rowWizards = Math.max(1, num(d.rowWiz));
    if (spellId === 'cleanse') {
      // Survives on rand(1..100) <= chance; chance falls from 100 at half the spell's wizards to 0 at double.
      const ratio = sent / rowWizards;
      const survive = ratio <= 0.5 ? 100 : ratio >= 1 ? 100 - ratio * 50 : 150 - ratio * 100;
      return { p: clamp(100 - Math.floor(Math.max(0, survive)), 0, 100) / 100, self: false };
    }
    // On yourself the roll's upper bound uses an undefined constant, so it is 0 and the
    // chosen spell is always removed once the cast itself succeeds.
    if (d.self) return { p: sent > 0 ? 1 : 0, self: true };
    // rand(1..wizards sent * your strength) must be > spell's wizards * its strength
    const top = round(sent * clamp(d.str, 0, 100) / 100);
    if (top < 1) return { p: 0, self: false };
    const need = Math.floor(rowWizards * clamp(d.rowStr, 0, 100) / 100);
    return { p: Math.max(0, top - need) / top, self: false };
  }

  const isRemovalSpell = (id) => id === 'dispel' || id === 'cleanse';

  /** Things about the chosen spell and races a caster would want flagged. */
  function magicWarnings(m) {
    const spell = SPELL_BY_ID[m.spell] || SPELLS[0];
    const out = [];
    if (spell.races && m.me.race && !spell.races.includes(m.me.race)) out.push(`${spell.name} is ${spell.races.join(', ')} only.`);
    if (UNDEAD_IMMUNE.includes(spell.id) && m.them.race === 'Undead') out.push(`Undead are immune to ${spell.name}.`);
    if (UNDEAD_ONLY.includes(spell.id) && m.them.race && m.them.race !== 'Undead') out.push(`${spell.name} only affects Undead.`);
    return out;
  }

  /**
   * Spell strength, fixed when the spell is cast. Effect.class.inc.php getStrength(), called
   * from Magic.class.inc.php getStrength() with each side's total wizards over its acres.
   * The size part is not clamped on its own, so a gap past 10:1 takes strength to the minimum.
   */
  function spellStrength(p) {
    const mine = Math.max(0, num(p.myAcres));
    const theirs = Math.max(0, num(p.theirAcres));
    const myWpa = Math.max(0, num(p.myWpa));
    const theirWpa = Math.max(0, num(p.theirWpa));
    const ratio = mine > 0 && theirs > 0 ? Math.min(mine, theirs) / Math.max(mine, theirs) : 0;
    const size = ratio > 0 ? 1 + Math.log10(ratio) : -Infinity;
    // Both sides have wizards: log of the ratio, held to 0.0001..1. Only the target has
    // wizards: 0. Otherwise (neither, or only you): 1.
    const wpa = myWpa && theirWpa ? clamp(1 + Math.log10(myWpa / theirWpa), STRENGTH_MIN, 1) : theirWpa ? 0 : 1;
    const raw = size * wpa * (p.friendly ? 2 : 1);
    return { size, sizeRatio: ratio, wpa, wpaRatio: theirWpa ? myWpa / theirWpa : Infinity, strength: clamp(Number.isNaN(raw) ? 0 : raw, STRENGTH_MIN, STRENGTH_MAX) };
  }

  /** Province.class.inc.php sizeModifier(). `ratio` is one side's acres over the other's, either way up. */
  function sizeModifier(ratio) {
    const r = Math.max(0, num(ratio));
    const mod = r > 1 ? 1 / r : r;
    return mod > SIZE_MOD_FULL_ABOVE ? 1 : mod + SIZE_MOD_ADD;
  }

  /** Assassinate Military's kill rate for soldiers, off and def, before its ±10% roll. */
  function assassinateRate(ratio) {
    const r = Math.max(0, num(ratio));
    return ASSASSINATE_RATE * (r > 1 ? 1 / r : r) * sizeModifier(r);
  }

  /**
   * Mana Drain moves each tick. magic/DrainSpell.class.inc.php spellEffect():
   * mt_rand(round(mana * s * 1%), round(mana * s * 7%)), every whole number equally likely.
   * The target loses the whole roll; the caster's gain is then capped at 100 mana.
   */
  function drainRange(mana, strength) {
    const m = Math.max(0, num(mana));
    const s = clamp(strength, 0, STRENGTH_MAX);
    const exactLo = m * (s * DRAIN_MIN_PCT / 100);
    const exactHi = m * (s * DRAIN_MAX_PCT / 100);
    const lo = phpRound(exactLo);
    const hi = phpRound(exactHi);
    return { lo, hi, avg: (lo + hi) / 2, exactLo, exactHi, exactAvg: (exactLo + exactHi) / 2 };
  }

  /* ------------------------------------------------------------------ *
   * Thievery
   * ------------------------------------------------------------------ */

  function thieveryOffFactors(me) {
    const c = councilorFor(me.race, ['shadow']);
    return [
      raceFactor(me.race, RACE_THIEVERY_OFF),
      buildingFactor('Inns', me.inns),
      { id: 'espionage', label: 'Espionage', mult: pct(ESPIONAGE_OFF), active: !!me.espionage },
      ...spellFactors([{ id: 'silence', label: 'Silence', pct: SPELL_PCT.silence, strength: 1, n: stacks(me.silence) }]),
      { id: 'councilor', label: c ? c.name : 'Councilor', mult: pct(c ? c.thieveryOff : 0), active: !!(c && me.councilor) },
    ];
  }

  function thieveryDefFactors(them) {
    const c = councilorFor(them.race, ['goliath']);
    return [
      raceFactor(them.race, RACE_THIEVERY_DEF),
      buildingFactor('Inns', them.inns),
      ...spellFactors([
        { id: 'alarm', label: 'Alarm', pct: SPELL_PCT.alarm, strength: 1, n: stacks(them.alarm) },
        { id: 'arcane', label: 'Arcane shield', pct: SPELL_PCT.arcaneThievery, strength: 1, n: stacks(them.arcane) },
      ]),
      { id: 'councilor', label: c ? c.name : 'Councilor', mult: pct(c ? c.thieveryDef : 0), active: !!(c && them.councilor) },
    ];
  }

  /**
   * Thievery.class.inc.php thieveryEffect(): succeeds when
   * rand(1..1000) < myTpa * (1 + difficulty/100) / (myTpa + targetTpa) * 1000,
   * each TPA already multiplied by its side's modifiers (Province::getTpa()).
   * Dividing through by targetTpa, only the ratio of the two modded TPAs matters.
   */
  function thieveryLossFactors(me) {
    const c = councilorFor(me.race, ['shadow']);
    return [
      raceFactor(me.race, RACE_THIEVERY_LOSS),
      { id: 'covert', label: 'Covert Operations', mult: pct(COVERT_OPS_LOSS), active: !!me.covert },
      { id: 'councilor', label: c ? c.name : 'Councilor', mult: pct(c ? c.thieveryLoss : 0), active: !!(c && me.councilor) },
    ];
  }

  /**
   * Thieves lost on a failure, from thieveryFailure(). The ratio uses raw thief counts, so it is
   * worked out from the unmodded TPAs and the acres ratio (you / target). Without Smart Thieves the
   * loss is `share` of all your thieves plus one; with it, ops that have a count lose at most
   * `count` thieves (that share of the count, plus one) once you have more thieves than the count.
   */
  function failLoss(t, lossMult) {
    const myTpa = num(t.me.tpa);
    const acres = num(t.acres);
    const ratio = myTpa > 0 && acres > 0 ? Math.min(1, num(t.them.tpa) / myTpa / acres) : 1;
    const share = lossMult * ratio * FAIL_LOSS_SHARE;
    return (op) => ({
      share,
      flat: FAIL_LOSS_FLAT,
      cap: t.me.smart && op.smart ? Math.floor(share * op.smart) + FAIL_LOSS_FLAT : null,
    });
  }

  /**
   * thieveryFailure() run backwards: which target thief counts give exactly `lost`.
   * The loss is floor(lossMult * (min(1, theirs / yours) * 5% * base)) + 1, with base your thieves,
   * or the op's Smart Thieves count when you have the science and more thieves than it. Counts are
   * whole, so the forward sum is bisected in the game's own order of operations rather than solved
   * by algebra. A target with no thieves at all also gives a loss of 1. At the largest possible
   * loss the ratio has hit its cap of 1, so there is only a floor: `hi` is Infinity.
   */
  function thievesFromLoss({ lost, thieves, lossMult, smartCount }) {
    const mine = Math.max(1, Math.floor(num(thieves)));
    const base = smartCount > 0 && smartCount < mine ? smartCount : mine;
    const lossAt = (theirs) => Math.floor(lossMult * (Math.min(1, theirs / mine) * FAIL_LOSS_SHARE * base)) + FAIL_LOSS_FLAT;
    const max = lossAt(mine);
    const want = Math.floor(num(lost));
    const out = { max, base, smart: base !== mine };
    if (want < FAIL_LOSS_FLAT || want > max) return { ...out, ok: false };
    // lossAt() never falls as their thieves rise, and rises by less than 1 a thief.
    const firstAt = (loss) => {
      let lo = 0;
      let hi = mine;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (lossAt(mid) >= loss) hi = mid; else lo = mid + 1;
      }
      return lo;
    };
    return { ...out, ok: true, lo: firstAt(want), hi: want === max ? Infinity : firstAt(want + 1) - 1 };
  }

  /**
   * Their TPA from one failed op: the thief range from thievesFromLoss() over their acres, raw
   * and then times their thievery defence, which is what Province::getTpa() feeds the success roll.
   * `ready` is false until a loss, your thieves and their acres are all filled in.
   */
  function tpaFromLoss(find, { lossMult, def, smartCount }) {
    const f = find || {};
    const acres = Math.max(0, num(f.acres));
    const ready = num(f.lost) >= FAIL_LOSS_FLAT && num(f.thieves) >= 1 && acres > 0;
    if (!ready) return { ready, ok: false };
    const thieves = thievesFromLoss({ lost: f.lost, thieves: f.thieves, lossMult, smartCount });
    if (!thieves.ok) return { ...thieves, ready };
    const raw = { lo: thieves.lo / acres, hi: thieves.hi / acres };
    return { ...thieves, ready, thieves: { lo: thieves.lo, hi: thieves.hi }, raw, modded: { lo: raw.lo * def, hi: raw.hi * def } };
  }

  function opChance(myTpa, theirTpa, difficulty) {
    if (!(myTpa + theirTpa > 0)) return 0;
    const target = myTpa * pct(difficulty) / (myTpa + theirTpa) * ROLL_SIDES;
    return clamp(Math.ceil(target) - 1, 0, ROLL_SIDES) / ROLL_SIDES;
  }

  function thieveryOdds(t) {
    const offFactors = thieveryOffFactors(t.me);
    const defFactors = thieveryDefFactors(t.them);
    const off = product(offFactors);
    const def = product(defFactors);
    const myTpa = Math.max(0, num(t.me.tpa)) * off;
    const theirTpa = Math.max(0, num(t.them.tpa)) * def;
    const lossFactors = thieveryLossFactors(t.me);
    const lossMult = clampFactor(product(lossFactors));
    const lossOf = failLoss(t, lossMult);
    const ops = OPS.map((op) => ({ ...op, p: opChance(myTpa, theirTpa, op.difficulty), loss: lossOf(op) }));
    const op = ops.find((o) => o.id === t.op) || ops[0];
    const found = tpaFromLoss(t.find, { lossMult, def, smartCount: t.me.smart ? op.smart : 0 });
    return { off, def, offFactors, defFactors, lossFactors, lossMult, myTpa, theirTpa, ops, op, found };
  }

  const api = {
    SPELLS, SPELL_BY_ID, OPS, OP_BY_ID, COUNCILORS, SPELL_PCT, MAX_TICKS, CASTER_WPA_WEIGHT,
    councilorFor, magicOdds, removalOdds, isRemovalSpell, magicWarnings, thieveryOdds, opChance, thievesFromLoss,
    spellStrength, drainRange, STRENGTH_MIN, DRAIN_MIN_PCT, DRAIN_MAX_PCT,
    sizeModifier, assassinateRate, MIN_MANA_COST, SIZE_MOD_FULL_ABOVE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKoCOdds = api;
})(typeof window !== 'undefined' ? window : globalThis);
