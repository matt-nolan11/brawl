# BRAWL

**Bot Rules, Analysis, Weights & Loadouts.** Calculators and weight tracking for combat robots, in one page.

**Use it at [matt-nolan11.github.io/brawl](https://matt-nolan11.github.io/brawl/).** Robots stay on your device: they are kept in the browser, and you can save them as files.

- **Weights** by structure, armor, electronics and subsystem, with the margin to your limit
- **Builds** that share a baseline, then add, remove or swap parts and whole subsystems
- **Calculators** for drive, spinners, gyro lift, flywheels, lifters, flippers, hammers, crushers and batteries
- **Rules** for SPARC, NHRL and BattleBots, from 150 g to 250 lb, with locomotion bonuses and multibots
- **A parts library** that robots link to: edit a part once and every robot follows, with flagged changes where one robot differs
- A list of parts to get, and CSV export

## Setup

Needs Node 22.18 or newer. TypeScript runs directly, so only the web page has a build step.

```sh
npm install
npm run check   # type check and tests
npm run dev     # work on the page
npm run build   # finished files in packages/web/dist
```

To publish, set Settings > Pages > Source to GitHub Actions. Every push to `main` then tests and deploys.

## How it fits together

| File in `packages/engine/src` | Holds |
|---|---|
| `model.ts` | Entry > robots > builds, subsystems and parts, and the one rule that decides what is in a build |
| `subsystems.ts` | Every input and formula, written once as reusable pieces (motor, rotor) and combined into calculators |
| `calc.ts` | Works out values on demand: this build's value, then the shared one, then a part's spec, then an assumption. Also works out result ranges |
| `rules.ts` | Weight classes, rulesets and the weigh-in check |
| `library.ts` | Links from robot parts to library parts, flagged changes and revision history |
| `files.ts` | Saved files and CSV |
| `units.ts` | Units and arithmetic in number fields. Everything is stored in SI |

`packages/web` is the page, with no framework.

**Motor model:** every motor-driven result goes through `motorModel` in `subsystems.ts`. The motor (kV, resistance, no-load current) and the ESC (current limit, resistance) are separate inputs. To use measured torque curves later, change that one function.

**Add a calculator:** add its type in `model.ts` and an entry in `TYPES` in `subsystems.ts`. The page builds its form, results and formula list from that entry.

**Update a ruleset:** edit its entry in `RULESETS` in `rules.ts`, including `version` and `checked`.

## Rule sources

| Ruleset | Edition | Checked |
|---|---|---|
| [SPARC](https://sparc.tools/SPARC_Robot_Construction_Specifications_v1.6.pdf) | 1.6, September 2025 | December 2026 |
| [NHRL](https://wiki.nhrl.io/wiki/NHRL_Rules) | Open Rules 2026 | December 2026 |
| [BattleBots](https://battlebots.com/wp-content/uploads/2022/09/BattleBots-Design-Rules.2022.0.pdf) | 2022.0, the newest found | December 2026 |

The rulebook always wins, and events often change it.

## Limits

- Weapon energy and tip speed are at full charge with no load, so real figures are lower.
- Gyro lift covers a steady turn with both sides on the floor, not what happens after a wheel lifts.
- Motor timing, startup and heating are not modeled.
- Values marked "assumed" are typical starting points, not measurements.
- Structural strength is not checked.

## Shared parts library (planned)

A library export is a JSON file of parts, each with an id, revision and history. The plan is to keep an approved set in this repository: people propose parts by pull request, tests check the format, and merging approves them.
