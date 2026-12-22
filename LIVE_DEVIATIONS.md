# Live game versus the source

Where the live game is known to behave differently from the copy in
`game_source_code/`. The site follows live.

Add a row for each new difference. "Reported" is when and how we learned of it,
since live code cannot be read from here.

| Mechanic | Source | Live | Reported | Site |
|---|---|---|---|---|
| Massacre: attack bonus | Multiplier rounded to a whole number, so under +50% counts as nothing (`attack/MassacreAttack.class.inc.php`: `addBonus()`) | Applied in full, not rounded | 2026-12-23, by the user | Attack simulator note (`attack-sim-ui.js`: `ARMY_NOTE`) |
| Massacre: target's defence bonuses | Ignored (same function: the target's branch only touches its attack points) | Counted | 2026-12-23, by the user | Same note |

## What follows from these

- Massacre acres destroyed scale with attack over defence, bonuses included on
  both sides. Working back from acres destroyed therefore gives the target's
  defence with its bonuses, not its raw defence.
