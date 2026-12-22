# TKoC Calculator

Static site of calculators for The Kingdoms of Chaos (TKoC). No build step:
`index.html`, `style.css` and the `.js` files are served as they are.

## Audience

The people using this site are experienced players. Do not explain what a game
term means in the UI: no glossaries, no "what is WPA" hints, no tooltips that
define a spell, op, unit or building. Labels can be short and use the
abbreviations below. Hints are for how the *page* behaves (for example "type
over a boxed number to use your own figure"), or for a place where the game's
code does something a player would not expect.

## Abbreviations

Add to this table whenever the user introduces a new one.

| Abbreviation | Meaning |
|---|---|
| TKoC | The Kingdoms of Chaos |
| SoP | Spy on Province |
| SoB | Spy on Buildings |
| SoM | Spy on Military |
| WPA | Wizards per acre |
| TPA | Thieves per acre |

## Game source

`game_source_code/` (git-ignored) holds the game's PHP source and
`CODE_INDEX.md`, a map of where each mechanic lives. The source is AGPL-3:
re-derive formulas and numbers from it, never paste or translate its code into
this repo. When a formula in the site comes from the source, say which file and
function in a comment so it can be re-checked.

The live game has moved on from this source in places. `LIVE_DEVIATIONS.md` lists
the known differences: check it before relying on the source, follow live where
they differ, and add to it whenever the user reports a new one. `CODE_INDEX.md`
describes the source only.

## Layout

- `app.js`: page shell (tabs, saved state, input binding) and the Attack calculator.
- `odds.js`: magic and thievery success maths, thief losses and their TPA worked back from a loss, spell strength and Drain, no DOM. Runs in Node for checks.
- `odds-ui.js`: the Magic, Thievery and Drain tabs, their charts and the op and spell reference tables.
- `economy.js`: income maths (gold, food, metal a tick from land use), no DOM. Runs in Node for checks.
- `economy-ui.js`: the Economy simulator tab: building sliders and the income breakdowns.
- `attack-sim.js`: what each attack type (normal, Massacre, Pillage) gives and costs from ratios, no DOM. Runs in Node for checks.
- `attack-sim-ui.js`: the Attack simulator tab: ratio sliders, gains, morale, losses and its two charts (drawn by `odds-ui.js`).
- `knowledge.js`: what each science needs and gives, what the rungs unlock, what can be researched now, research time and the shortest research order to a target, no DOM. Runs in Node for checks.
- `knowledge-ui.js`: the Knowledge planner tab: the four-lane board of known sciences, the can-research-now list and the route to a target.
- `worker/`: Cloudflare Worker that stores shared SoPs.

Game numbers live in constants at the top of `app.js`, `odds.js`, `economy.js`, `attack-sim.js` and `knowledge.js`.
