import { CLASSES, LOCOMOTION, RULESETS, buildWeight, classOf, entryLimit, lineupBuild, newId, newRobot, robotLimit, rulesetOf, rulesetsFor, usesSegments, weighIn, type Locomotion } from '@brawl/engine';
import { h, type Child } from './dom.ts';
import { change, entry, show, ui, ws } from './state.ts';
import { button, choiceField, numberField, removeButton, textField, tick } from './fields.ts';
import { infoFields, marginText, massText } from './weight.ts';

const MARK = { pass: 'Pass', fail: 'Fail', warn: 'Check' };
export function rulesView(): Child[] {
  const e = entry(), rules = rulesetOf(e), many = e.robots.length > 1, checks = weighIn(e);
  return [
    h('section', { class: 'block', 'data-key': 'setup' }, h('h2', {}, 'Event'), h('div', { class: 'fields' },
      textField({ id: 'e-name', label: many ? 'Entry name' : 'Robot name', value: e.name, required: true, set: (v) => { if (!many && e.robots[0]!.name === e.name) e.robots[0]!.name = v; e.name = v; } }),
      choiceField({ id: 'e-class', label: 'Weight class', value: e.classId, options: CLASSES.map((c) => [c.id, c.label]), set: (v) => { e.classId = v; if (!rulesetsFor(v).some((r) => r.id === e.ruleset)) e.ruleset = rulesetsFor(v)[0]!.id; } }),
      choiceField({ id: 'e-rules', label: 'Ruleset', value: e.ruleset, options: rulesetsFor(e.classId).map((r) => [r.id, `${r.name} ${r.version}`]), set: (v) => { e.ruleset = v; } }),
      numberField({ id: 'e-limit', label: 'Event weight limit', kind: 'mass', value: e.limitOverride, min: 0, hint: many ? 'Optional. Total for all robots, replacing the ruleset’s limit.' : 'Optional. Replaces the ruleset’s limit.', set: (v) => { if (v) e.limitOverride = v; else delete e.limitOverride; } }),
      numberField({ id: 'e-tip', label: 'Event tip speed limit', kind: 'speed', value: e.tipSpeedLimit, min: 0, hint: 'Optional.', set: (v) => { if (v) e.tipSpeedLimit = v; else delete e.tipSpeedLimit; } }))),
    h('section', { class: 'block', 'data-key': 'robots' }, h('div', { class: 'head' }, h('h2', {}, many ? 'Robots in this multibot' : 'Robot'), button(many ? 'Add a robot' : 'Make it a multibot', () => change(() => { const r = newRobot(`Robot ${e.robots.length + 1}`); r.id = newId(); e.robots.push(r); e.lineup[r.id] = r.builds[0]!.id; }))),
      e.robots.map((r) => { const total = buildWeight(r, lineupBuild(e, r).id).total; return h('div', { class: 'row-item', 'data-key': r.id }, h('div', { class: 'fields' }, many && textField({ id: `r-${r.id}`, label: 'Name', value: r.name, required: true, set: (v) => { r.name = v; } }),
        choiceField({ id: `loco-${r.id}`, label: 'Locomotion', value: r.locomotion, options: LOCOMOTION, set: (v) => { r.locomotion = v as Locomotion; } }), many && choiceField({ id: `lb-${r.id}`, label: 'Build in this lineup', value: lineupBuild(e, r).id, options: r.builds.map((b) => [b.id, b.name]), set: (v) => { e.lineup[r.id] = v; } })),
      many && h('div', { class: 'actions' }, h('span', { class: 'num' }, `${massText(total)}, `, h('span', { class: total > robotLimit(e, r) + 1e-9 ? 'fail' : 'pass' }, marginText(robotLimit(e, r), total))), removeButton(`rmr-${r.id}`, 'Remove robot', () => { e.robots = e.robots.filter((x) => x !== r); delete e.lineup[r.id]; if (e.robots.length === 1) e.multibotBonus = false; }))); }),
      many && rules.segments ? tick('Take the multibot weight bonus', e.multibotBonus, (v) => { e.multibotBonus = v; }, usesSegments(e) ? `${massText(robotLimit(e, e.robots[0]!))} for each of ${e.robots.length} robots.` : rules.segments[e.classId]?.[e.robots.length] ? 'Gives every robot its own limit.' : `No bonus for ${e.robots.length} robots.`) : null,
      many && h('p', { class: 'quiet' }, rules.multibotNote), e.robots.some((r) => r.locomotion !== 'wheeled') && rules.locomotionNote ? h('p', { class: 'quiet' }, rules.locomotionNote) : null),
    h('section', { class: 'block', 'data-key': 'checks' }, h('h2', {}, 'Weigh-in check'), h('p', { class: 'quiet' }, `${classOf(e).label}, limit ${massText(entryLimit(e))}. Covers the selected ${many ? 'lineup' : 'build'} and only the rules listed here.`),
      h('ul', { class: 'checks' }, checks.map((c, i) => h('li', { 'data-key': `c${i}`, class: c.level }, h('b', {}, MARK[c.level]), h('span', {}, c.text, c.detail && h('small', {}, c.detail)))))),
    h('section', { class: 'block', 'data-key': 'links' }, h('h2', {}, 'Rulebooks'), [rules, ...RULESETS.filter((r) => r !== rules)].map((r) => h('div', { class: 'source', 'data-key': r.id }, h('h3', {}, `${r.name} ${r.version}`), r.links.map((l) => h('p', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label))), h('ul', {}, r.notes.map((n) => h('li', {}, n))), h('p', { class: 'quiet' }, `Limits here were checked in ${r.checked}. The rulebook always wins.`)))),
  ];
}
export function libraryView(actions: { open: () => void; save: () => void }): Child[] {
  const q = ui.search.trim().toLowerCase(), list = ws.library.filter((l) => !q || `${l.name} ${l.material ?? ''} ${l.source ?? ''}`.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return [h('section', { class: 'block', 'data-key': 'lib' }, h('div', { class: 'head' }, h('h2', {}, 'Your standard parts'), h('div', { class: 'actions' }, button('Add part', () => change(() => { const id = newId(); ws.library.push({ id, revision: 1, name: 'New part', mass: 0, massSource: 'estimate' }); ui.dialog = { kind: 'library-part', id }; }), 'main'), button('Import', actions.open), ws.library.length > 0 && button('Export', actions.save))),
    h('p', { class: 'quiet' }, 'Reuse these on any robot. Each robot keeps its own copy, and tells you when the library has a newer version.'),
    ws.library.length > 5 && h('div', { class: 'field wide' }, h('label', { for: 'lib-q' }, 'Search'), h('div', { class: 'control' }, h('input', { id: 'lib-q', type: 'search', value: ui.search, oninput: (e: Event) => show(() => { ui.search = (e.target as HTMLInputElement).value; }) }))),
    list.length ? h('ul', { class: 'parts' }, list.map((l) => h('li', { 'data-key': l.id }, h('button', { type: 'button', class: 'part', onclick: () => show(() => { ui.dialog = { kind: 'library-part', id: l.id }; }) }, h('span', { class: 'part-name' }, l.name, h('small', {}, [l.spec?.type, l.material, l.source].filter(Boolean).join(' · '))), h('span'), h('span', { class: `num${l.mass > 0 ? '' : ' warn'}` }, l.mass > 0 ? massText(l.mass) : 'no weight'))))) : h('p', {}, ws.library.length ? 'No match.' : 'Nothing here yet. Open any part on the Weight page and choose “Save as standard”.'))];
}
export function libraryDialog(id: string): [string, Child[]] | null {
  const l = ws.library.find((x) => x.id === id);
  if (!l) return null;
  const used = ws.entries.flatMap((e) => e.robots.flatMap((r) => r.parts.filter((p) => p.library?.id === id).map(() => r.name)));
  return [l.name, [...infoFields(l, `l-${id}`), h('p', { class: 'quiet' }, used.length ? `Used on ${[...new Set(used)].join(', ')}.` : 'Not used on a robot yet.'), h('div', { class: 'actions foot' }, removeButton(`rml-${id}`, 'Delete from library', () => { ws.library = ws.library.filter((x) => x !== l); ui.dialog = null; }))]];
}
export function guideView(): Child[] {
  const s = (title: string, ...body: Child[]) => h('section', { class: 'block' }, h('h2', {}, title), body), p = (t: string) => h('p', {}, t), li = (...t: string[]) => h('ul', {}, t.map((x) => h('li', {}, x)));
  return [h('div', { class: 'guide', 'data-key': 'guide' },
    s('Start here', h('ol', {}, ['On Rules, choose the weight class and ruleset.', 'On Weight, add parts. Each part has one home: structure, armor, electronics or a subsystem.', 'On Calculators, add your weapon and fill in what it asks for.', 'Add builds for each way you run the robot.'].map((x) => h('li', {}, x)))),
    s('Parts feed the calculators', p('Enter a value once and it is used everywhere. Give a motor part its kV and the calculator picks it up. Mark the weapon’s parts as spinning and their weight becomes its spinning mass. The robot’s total weight goes into acceleration, grip and gyro.'), p('Motors belong to their subsystem. ESCs, batteries and receivers belong to electronics.')),
    s('Baseline and builds', p('Baseline parts are in every build. In a part’s “Used in” list, untick a build to leave the part out of it. To swap wheels for one build, untick that build on the normal wheels, then add the big wheels and tick only that build.'), p('Whole subsystems work the same way, so one build can drop its lifter for a heavier wedge. On Calculators, “Only this build” lets a number, such as wheel diameter, differ in one build.')),
    s('Multibots', p('On Rules, choose “Make it a multibot”. Each robot has its own parts and builds. The lineup is the build each robot is running, and it decides the total. If your ruleset has a multibot bonus, each robot gets its own fixed limit instead of a share of one.')),
    s('Gyro lift', p('A vertical weapon resists being turned, and pushes one side of the robot down and the other up. A wheel lifts when weapon momentum × turn rate is more than weight × half the track width can hold down.'), li('It covers a steady turn with both sides still on the floor. It does not predict what happens after a wheel lifts.', 'Track width is between wheel centers. Using the overall width makes the result too optimistic.', 'A flywheel turning the other way subtracts its momentum. After a hit the weapon slows but a separately driven flywheel does not, so check the leftover too.')),
    s('What the numbers leave out', li('Weapon energy and tip speed use full-charge voltage with no load, so real figures are lower.', '“Assumed” marks a typical starting value, not a measured one. Replace those that matter.', 'Spin-up uses a constant current limit unless you enter motor resistance.', 'Flipper height depends mostly on how much energy reaches the opponent. Tune that to a real test.')),
    s('Your data', p('Robots stay in this browser. Clearing its data deletes them, so save a file for anything you care about. The File menu also exports a parts list for spreadsheets.')))];
}
