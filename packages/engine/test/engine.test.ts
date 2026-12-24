import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, motorModel, newLibraryPart, adoptEntry, changedFacts, deleteLibraryPart, factsOf, linkPart, mergeLibrary, outdatedChange, pushChanges, readFile, readWorkspace, recordChanges, resetFact, reviseLibraryPart, saveAsStandard, syncLibrary, writeWorkspace, Evaluation, G, baseline, buildWeight, cloneEntry, crusherStroke, duplicateBuild, entryLimit, exampleMultibot, exampleVert, fromSI, newBuild, newEntry, newId, only, parseNumber, partsCsv, readEntry, robotLimit, show, toGet, toSI, weighIn, writeEntry, type Entry, type Inputs, type Kind, type Part, type Subsystem, type SubsystemType, type Workspace, removeBuild } from '@brawl/engine';

const near = (a: number, b: number, rel = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${a} is not close to ${b}`);
const part = (category: string, name: string, qty: number, grams: number, more: Partial<Part> = {}): Part => ({ id: newId(), name, category, qty, mass: grams / 1000, massSource: 'weighed', enabled: true, scope: baseline(), ...more });
function bot(type: SubsystemType, inputs: Inputs, opts: { drive?: Inputs; battery?: Inputs; grams?: number; spin?: number; cls?: string } = {}) {
  const e = newEntry('Test', opts.cls ?? '3lb'), r = e.robots[0]!, sub: Subsystem = { id: newId(), name: type, type, scope: baseline(), inputs };
  r.subsystems[0]!.inputs = opts.drive ?? {};
  if (type !== 'drive') r.subsystems.push(sub); else r.subsystems[0]!.inputs = inputs;
  r.inputs.battery = opts.battery ?? { cells: 4, chemistry: 'lipo' };
  r.parts.push(part('structure', 'Body', 1, (opts.grams ?? 1360.777) - (opts.spin ?? 0)));
  if (opts.spin) r.parts.push(part(sub.id, 'Rotor', 1, opts.spin, { spins: true }));
  const ev = () => new Evaluation(r, r.builds[0]!, robotLimit(e, r));
  return { e, r, sub, ev, g: (id: string = type) => { const x = ev(); return x.getter(x.node(id)!); } };
}
const as = (v: number, kind: Kind, unit: string) => fromSI(v, kind, unit);

test('matches a 3 lb weapon and drive spreadsheet', () => {
  const { g } = bot('spinner', { kv: 1860, ratio: 30 / 25, radius: toSI(2.87 / 2, 'length', 'in'), inertiaIn: toSI(178.53, 'inertia', 'kg·mm²') }, { spin: 278.64, drive: { kv: 2300, ratio: 22, wheelDiameter: toSI(2.25, 'length', 'in'), track: 0.1524 } });
  const s = g(), d = g('drive');
  near(as(s('outputSpeed'), 'spin', 'rpm'), 26040); near(s('energy'), 663.774); near(s('momentum'), 0.486834); near(s('tipSpeed'), 99.3929);
  near(as(s('bite'), 'length', 'in'), 0.476767); near(as(d('groundSpeed'), 'speed', 'ft/s'), 17.24306);
});
test('matches a 45-degree drive spreadsheet with LiHV cells', () => {
  const { g } = bot('spinner', { kv: 3200, ratio: 32 / 15, radius: 0.0508, inertiaIn: 282.41711e-6 }, { spin: 263, battery: { cells: 4, chemistry: 'lihv' }, drive: { kv: 3500, ratio: (28.5 * 15) / 8, wheelDiameter: 0.0508, layout: 'x45', track: 0.15 } });
  near(g()('energy'), 1054.8708); near(g()('tipSpeed'), 138.84583); near(as(g()('bite'), 'length', 'in'), 0.3879945); near(as(g('drive')('groundSpeed'), 'speed', 'ft/s'), 14.0648);
});
test('refuses an MOI that the spinning parts cannot have', () => {
  const bad = bot('spinner', { kv: 1480, radius: 0.036449, inertiaIn: 178.53e-6 }, { spin: 103.74 });
  assert.match(bad.ev().issues(bad.ev().node('spinner')!)[0]!.text, /MOI is higher/);
  const good = bot('spinner', { kv: 1480, radius: 0.036449, shape: 'disk' }, { spin: 103.74 });
  assert.equal(good.ev().issues(good.ev().node('spinner')!).length, 0);
  near(good.g()('inertia'), 0.5 * 0.10374 * 0.036449 ** 2);
});
test('gyro lift: wheel load reaches zero at the lift rate', () => {
  const { g, ev } = bot('spinner', { kv: 1860, ratio: 1.2, radius: 0.036449, inertiaIn: 178.53e-6 }, { spin: 278.64, drive: { kv: 2300, ratio: 22, wheelDiameter: 0.05715, track: 0.1524 } });
  const y = g('gyro');
  near(as(y('liftRate'), 'turn', '°/s'), 119.7);
  // Moments about the grounded wheel, written out again: lifted-side load × track = m g track/2 − L Ω
  near(1 + (1.360777 * G * 0.0762 - 0.486834 * y('liftRate')) / 0.1524, 1);
  assert.match(ev().issues(ev().node('gyro')!)[0]!.text, /outside wheel/);
});
test('a horizontal weapon has no gyro lift calculator', () => {
  const { ev } = bot('spinner', { axis: 'horizontal' }); assert.equal(ev().node('gyro'), undefined);
});
test('flywheel: half the momentum doubles the lift rate; same rotation makes it worse', () => {
  const t = bot('spinner', { kv: 1860, ratio: 1.2, radius: 0.036449, inertiaIn: 178.53e-6 }, { spin: 278.64, drive: { kv: 2300, ratio: 22, wheelDiameter: 0.05715, track: 0.1524 } });
  const before = t.g('gyro')('liftRate');
  const fly: Subsystem = { id: newId(), name: 'Fly', type: 'flywheel', scope: baseline(), inputs: { kv: 1860, ratio: 1.2, radius: 0.036449, inertiaIn: 178.53e-6 / 2 } };
  t.r.subsystems.push(fly);
  near(t.g('flywheel')('cancelled'), 0.5); near(t.g('gyro')('liftRate'), before * 2); near(t.g('flywheel')('afterHit'), 0, 1); assert.ok(Math.abs(t.g('flywheel')('afterHit')) < 1e-9);
  fly.inputs = { ...fly.inputs, drivenBy: 'weapon', weaponRatio: 1 };
  near(t.g('flywheel')('cancelled'), 0.5); near(t.g('flywheel')('afterHit'), 0.486834 / 4);
  fly.inputs.rotation = 'same'; near(t.g('gyro')('liftRate'), before / 1.5);
  t.sub.inputs.axis = 'vertical-down'; near(t.g('gyro')('liftRate'), before / 1.5); assert.ok(t.g('gyro')('netMomentum') < 0);
});
test('spin-up: constant torque matches T = Jω/t', () => {
  const { g } = bot('spinner', { kv: 1000, currentLimit: 20, efficiency: 1, radius: 0.05, inertiaIn: 2e-4 }, { spin: 300 });
  near(g()('spinUpTime'), (2e-4 * 0.9 * g()('outputSpeed')) / (20 * 60 / (2 * Math.PI * 1000)));
});
test('spin-up: with resistance only, matches the exponential motor curve', () => {
  const { g } = bot('spinner', { kv: 1000, resistance: 0.1, efficiency: 1, radius: 0.05, inertiaIn: 2e-4 }, { spin: 300 });
  const kt = 60 / (2 * Math.PI * 1000); near(g()('spinUpTime'), ((2e-4 * 0.1) / kt ** 2) * Math.log(10), 2e-3);
});
test('drive: grip-limited launch matches constant acceleration', () => {
  const { g } = bot('drive', { kv: 2500, ratio: 10, currentLimit: 200, wheelDiameter: 0.05, track: 0.15, friction: 0.5, distance: 1 });
  near(g()('sprintTime'), Math.sqrt(2 / (0.5 * G)), 0.01); near(g()('pushForce'), 0.5 * 1.360777 * G);
  near(g()('slipCurrent') * 2 * g()('torquePerAmp') * 10 * 0.9 / 0.025, g()('tractionForce'));
});
test('45-degree wheels keep power the same as tank wheels', () => {
  const base = { kv: 2500, ratio: 10, currentLimit: 20, wheelDiameter: 0.05, track: 0.15 };
  const a = bot('drive', base).g(), b = bot('drive', { ...base, layout: 'x45' }).g();
  near(a('motorForce') * a('groundSpeed'), b('motorForce') * b('groundSpeed'));
});
test('hammer: constant torque matches work = torque × angle', () => {
  const { g } = bot('hammer', { kv: 1000, ratio: 10, currentLimit: 30, efficiency: 1, headMass: 0.2, armMass: 0.1, armLength: 0.2, swingAngle: Math.PI / 2, supportDistance: 0.05 });
  const s = g(), work = s('outputTorque') * Math.PI / 2;
  assert.ok(work < 0.5 * s('armInertia') * s('outputSpeed') ** 2, 'must stay below top speed');
  near(s('impactEnergy'), work); near(s('swingTime'), Math.sqrt((2 * (Math.PI / 2) * s('armInertia')) / s('outputTorque')), 0.02);
});
test('hammer cannot pass motor top speed', () => {
  const s = bot('hammer', { kv: 1000, ratio: 40, currentLimit: 500, headMass: 0.05, armLength: 0.2, supportDistance: 0.05 }).g(); near(s('impactSpeed'), s('outputSpeed') * 0.2);
});
test('flipper: buffer energy matches a numerical expansion', () => {
  const { g } = bot('flipper', { pressure: toSI(150, 'pressure', 'psi'), bore: 0.03, stroke: 0.06, buffer: 1e-4 });
  const A = Math.PI * 0.03 ** 2 / 4, p0 = toSI(150, 'pressure', 'psi') + 101325; let w = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const x = ((i + 0.5) / n) * 0.06; w += (p0 * (1e-4 / (1e-4 + A * x)) ** 1.4 - 101325) * A * (0.06 / n); }
  near(g()('shotEnergy'), w); near(g()('height'), (w * 0.4) / (1.360777 * G));
});
test('flipper: spring energy', () => { near(bot('flipper', { source: 'spring', stiffness: 5000, compressed: 0.05, released: 0.01 }).g()('shotEnergy'), 0.5 * 5000 * (0.0025 - 0.0001)); });
test('lifter: load, current and tipping', () => {
  const { g, ev } = bot('lifter', { kv: 1000, ratio: 200, currentLimit: 20, efficiency: 1, armLength: 0.15, reach: 0.05, cgBehind: 0.02 }), s = g();
  near(s('tipForce'), (20 * 60 / (2 * Math.PI * 1000)) * 200 / 0.15); near(s('load'), 0.5 * 1.360777 * G); near(s('loadCurrent') / 20, s('load') / s('tipForce'));
  near(s('tipLoad'), 1.360777 * G * 0.4); assert.match(ev().issues(ev().node('lifter')!)[0]!.text, /tip forward/);
});
test('crusher: tip work equals actuator work', () => {
  const { g } = bot('crusher', { actuator: 'hydraulic', hydraulicPressure: 1e7, bore: 0.02, pumpFlow: 1e-5, rodRadius: 0.05, anchorDistance: 0.12, jawLength: 0.1, startLength: 0.09, endLength: 0.14 }), s = g();
  const pts = crusherStroke(s, 2000); let work = 0;
  for (let i = 1; i < pts.length; i++) work += ((pts[i]!.force + pts[i - 1]!.force) / 2) * 0.1 * Math.abs(pts[i]!.angle - pts[i - 1]!.angle);
  near(work, s('actuatorForce') * 0.05); near(s('closeTime'), 0.05 * Math.PI * 1e-4 / 1e-5);
});
test('battery adds up every subsystem', () => {
  const { g } = bot('spinner', { kv: 1000, averageCurrent: 12, currentLimit: 50 }, { battery: { cells: 4, capacity: toSI(850, 'charge', 'mAh'), cRating: 95 }, drive: { kv: 2000, averageCurrent: 5, currentLimit: 15 } }), b = g('battery');
  near(b('average'), 17); near(b('runtime'), (0.85 * 0.8 / 17) * 3600); near(b('used'), 1); near(b('peakTotal'), 80); near(b('ratedCurrent'), 80.75);
});
test('values come from build, then input, then part, then assumption', () => {
  const { r, sub } = bot('spinner', {}); r.parts.push(part(sub.id, 'Motor', 1, 90, { spec: { type: 'motor', kv: 1400 } }));
  const read = () => { const ev = new Evaluation(r, r.builds[0]!, 1), n = ev.node('spinner')!; return ev.resolve(n, ev.type(n).inputs.find((i) => i.key === 'kv')!); };
  assert.deepEqual([read().value, read().origin], [1400, 'part']); sub.inputs.kv = 1500; assert.equal(read().value, 1500); r.builds[0]!.inputs[sub.id] = { kv: 1600 }; assert.deepEqual([read().value, read().origin], [1600, 'build']);
});
test('says what is missing', () => { const { ev } = bot('spinner', {}); const m = ev().metrics(ev().node('spinner')!).find((x) => x.def.key === 'energy')!; assert.match(m.needs!, /MOI|motor kV/); });

test('builds add, remove and swap baseline parts', () => {
  const e = newEntry('B'), r = e.robots[0]!, a = r.builds[0]!, b = newBuild('Big wheel'); r.builds.push(b);
  r.parts.push(part('structure', 'Frame', 1, 1000), part(r.subsystems[0]!.id, 'Wheel', 2, 31, { scope: { base: true, builds: [b.id] } }), part(r.subsystems[0]!.id, 'Big wheel', 2, 60, { scope: only(b.id) }));
  near(buildWeight(r, a.id).total, 1.062); near(buildWeight(r, b.id).total, 1.12);
  const c = duplicateBuild(r, b.id, 'Copy'); near(buildWeight(r, c.id).total, 1.12); const d = newBuild('New'); r.builds.push(d); near(buildWeight(r, d.id).total, 1.062);
  removeBuild(r, b.id); near(buildWeight(r, c.id).total, 1.12);
  r.subsystems[0]!.scope = { base: true, builds: [c.id] }; near(buildWeight(r, c.id).total, 1);
});
test('shopping: rows for the same part share one stock', () => {
  const e = newEntry('S'), r = e.robots[0]!; e.copies = 2; const x = part('structure', 'M4 screw', 26, 0.96, { have: 52 }), y = part('structure', 'M4 screw', 4, 0.96, { have: 52 }); r.parts.push(x, y);
  assert.equal(toGet(e, r, x), 8); assert.equal(toGet(e, r, y), 8);
});
test('NHRL multibot bonus: fixed limit per robot, no locomotion stacking', () => {
  const e = exampleMultibot(), [a, b] = e.robots as [Entry['robots'][0], Entry['robots'][0]];
  near(robotLimit(e, a), toSI(8, 'mass', 'lb')); near(entryLimit(e), toSI(16, 'mass', 'lb')); a.locomotion = b.locomotion = 'walker'; near(robotLimit(e, a), toSI(8, 'mass', 'lb'));
  assert.ok(weighIn(e).some((c) => /cannot be combined/.test(c.text)));
  e.multibotBonus = false; near(entryLimit(e), toSI(24, 'mass', 'lb')); b.locomotion = 'wheeled'; near(entryLimit(e), toSI(12, 'mass', 'lb')); near(robotLimit(e, a), toSI(12, 'mass', 'lb') - buildWeight(b, b.builds[0]!.id).total);
});
test('locomotion bonuses by ruleset', () => {
  const lim = (rs: string, cls: string, loco: Entry['robots'][0]['locomotion']) => { const e = newEntry('L', cls, rs); e.robots[0]!.locomotion = loco; return as(entryLimit(e), 'mass', 'lb'); };
  near(lim('sparc', '3lb', 'shuffler'), 3.75); near(lim('sparc', '3lb', 'nontraditional'), 4.5); near(lim('nhrl', '3lb', 'shuffler'), 4.5); near(lim('nhrl', '30lb', 'walker'), 60); near(lim('battlebots', '250lb', 'walker'), 500); near(lim('battlebots', '250lb', 'shuffler'), 250);
  assert.equal(CLASSES.length, 7);
});
test('weigh-in flags', () => {
  const e = exampleVert(); assert.ok(weighIn(e).every((c) => c.level !== 'fail'), JSON.stringify(weighIn(e)));
  e.tipSpeedLimit = toSI(50, 'speed', 'mph'); assert.ok(weighIn(e).some((c) => c.level === 'fail' && /event limit/.test(c.text)));
  const p = newEntry('P', '1lb-plastic'); p.robots[0]!.parts.push(part('structure', 'Body', 1, 100, { material: 'TPU' }), part('structure', 'Lid', 1, 10, { material: 'Overture Super PLA+' }), part('armor', 'Wedge', 1, 10, { material: 'PLA-CF' }));
  const w = weighIn(p).find((c) => /material/.test(c.text))!; assert.match(w.detail!, /Body.*Wedge/); assert.doesNotMatch(w.detail!, /Lid \(/);
});
test('files round-trip, copies are independent, damage is refused', () => {
  const e = exampleVert(), back = readEntry(JSON.parse(writeEntry(e, []))); assert.deepEqual(back, e);
  const c = cloneEntry(e, 'Copy'); near(buildWeight(c.robots[0]!, c.robots[0]!.builds[1]!.id).total, buildWeight(e.robots[0]!, e.robots[0]!.builds[1]!.id).total); assert.notEqual(c.robots[0]!.parts[0]!.id, e.robots[0]!.parts[0]!.id); assert.ok(c.lineup[c.robots[0]!.id]);
  assert.throws(() => readEntry({ app: 'brawl', entry: { id: 'x', name: 'y' } }), /ruleset/); const bad = JSON.parse(writeEntry(e, [])); bad.entry.robots[0].parts[0].category = 'nope'; assert.throws(() => readEntry(bad), /category/);
  e.robots[0]!.parts[0]!.name = '=1+1'; assert.match(partsCsv(e), /'=1\+1/);
});
const space = (): Workspace => ({ app: 'brawl', version: 1, entries: [newEntry('A'), newEntry('B')], library: [], units: {} });
test('library edits reach every linked robot; changes on one robot are flagged and kept', () => {
  const ws = space(), [ra, rb] = ws.entries.map((e) => e.robots[0]!) as [Entry['robots'][0], Entry['robots'][0]], a = part('structure', 'Motor', 1, 60, { spec: { type: 'motor', kv: 2500 } }); ra.parts.push(a);
  const lib = saveAsStandard(ws, a), b = part('structure', 'x', 1, 1); linkPart(b, lib); resetFact(b, 'name'); resetFact(b, 'mass'); resetFact(b, 'spec'); rb.parts.push(b); syncLibrary(ws); assert.equal(b.name, 'Motor'); assert.equal(b.mass, 0.06);
  b.mass = 0.055; recordChanges(b, lib, '2026-12-01'); assert.deepEqual(b.library!.changes.mass, { to: 0.055, from: 0.06, date: '2026-12-01' });
  const before = factsOf(lib), base = { revision: lib.revision, history: lib.history }; lib.mass = 0.0595; lib.material = 'Steel'; reviseLibraryPart(lib, before, base, '2026-12-02'); syncLibrary(ws);
  assert.equal(a.mass, 0.0595); assert.equal(a.material, 'Steel'); assert.equal(b.mass, 0.055); assert.equal(b.material, 'Steel'); assert.ok(outdatedChange(b, lib, 'mass'));
  assert.deepEqual(lib.history, [{ revision: 2, date: '2026-12-02', changes: { mass: { from: 0.06, to: 0.0595 }, material: { from: null, to: 'Steel' } } }]);
  near(buildWeight(ra, ra.builds[0]!.id).total, 0.0595);
  delete b.material; recordChanges(b, lib); syncLibrary(ws); assert.equal(b.material, undefined); assert.deepEqual(changedFacts(b), ['mass', 'material']);
  resetFact(b, 'material'); pushChanges(ws, b); syncLibrary(ws); assert.equal(a.mass, 0.055); assert.equal(lib.revision, 3); assert.deepEqual(changedFacts(b), []);
  deleteLibraryPart(ws, lib.id); syncLibrary(ws); assert.equal(a.mass, 0.055); assert.equal(a.library, undefined);
});
test('saved data holds links and changes, not copied values', () => {
  const ws = space(), r = ws.entries[0]!.robots[0]!, a = part('structure', 'Motor', 2, 60); r.parts.push(a); const lib = saveAsStandard(ws, a); a.mass = 0.05; recordChanges(a, lib, '2026-12-01');
  const saved = JSON.parse(writeWorkspace(ws)).entries[0].robots[0].parts[0]; assert.equal('mass' in saved || 'name' in saved, false); assert.equal(saved.library.changes.mass.to, 0.05);
  assert.deepEqual(readWorkspace(JSON.parse(writeWorkspace(ws))), ws);
  const file = readFile(JSON.parse(writeEntry(ws.entries[0]!, ws.library))); assert.equal(file.entry.robots[0]!.parts[0]!.mass, 0.05); assert.equal(file.library.length, 1);
  assert.throws(() => readEntry(JSON.parse(writeEntry(ws.entries[0]!, []))), /not in the file/);
  assert.match(partsCsv(ws.entries[0]!, ws.library), /Motor \(rev 1\),Weight/);
});
test('opening a file never changes your library, and flags what differs', () => {
  const theirs = space(), a = part('structure', 'Motor', 1, 60); theirs.entries[0]!.robots[0]!.parts.push(a); saveAsStandard(theirs, a); const text = writeEntry(theirs.entries[0]!, theirs.library);
  const empty = space(); let f = readFile(JSON.parse(text)); assert.deepEqual(adoptEntry(empty, f.entry, f.library), { added: 1, differing: 0 });
  empty.library[0]!.mass = 0.07; f = readFile(JSON.parse(text)); const copy = cloneEntry(f.entry, 'C'); assert.deepEqual(adoptEntry(empty, copy, f.library), { added: 0, differing: 1 });
  const p = empty.entries.at(-1)!.robots[0]!.parts[0]!; assert.equal(p.mass, 0.06); assert.equal(p.library!.changes.mass!.from, 0.07); assert.equal(empty.library[0]!.mass, 0.07);
  assert.deepEqual(mergeLibrary(empty, [{ ...theirs.library[0]!, revision: 5, mass: 0.08 }]), { added: 0, updated: 1 }); assert.equal(empty.entries[2]!.robots[0]!.parts[0]!.mass, 0.08); assert.equal(p.mass, 0.06);
});
test('numbers accept arithmetic', () => {
  assert.equal(parseNumber('2.87/2'), 1.435); near(parseNumber('28.5*15/8')!, 53.4375); assert.equal(parseNumber('=(1+2)*3'), 9); assert.equal(parseNumber('-4'), -4); assert.equal(parseNumber('1,360.8'), 1360.8);
  for (const bad of ['', 'abc', '2+', '1/0', '(2', '2 kg']) assert.equal(parseNumber(bad), undefined);
  assert.equal(show(0.0595, 'mass'), '59.5 g'); assert.equal(show(0.5, 'percent'), '50%');
});

const M = { kv: 1000, resistance: 0.05, noLoadCurrent: 1.5, currentLimit: 40, efficiency: 1, radius: 0.05, inertiaIn: 2e-4 }, KV = (1000 * Math.PI) / 30;
test('motor model: no-load speed, corner and stall match hand equations', () => {
  const m = motorModel(bot('spinner', M, { spin: 300 }).g()), V = 16.8;
  near(m.top, KV * (V - 1.5 * 0.05)); near(m.at(0).amps, 40); near(m.at(0).torque, (40 - 1.5) / KV); assert.match(m.at(0).by, /motor current/);
  const corner = KV * (V - 40 * 0.05); near(m.at(corner * 0.999).amps, 40); const p = m.at(corner * 1.05); near(p.amps, (V - (corner * 1.05) / KV) / 0.05); assert.match(p.by, /voltage/); assert.ok(Math.abs(m.at(m.top).torque) < 1e-9);
});
test('motor model: battery power equals motor power, with sag', () => {
  const { g } = bot('spinner', { ...M, count: 2 }, { spin: 300, battery: { cells: 4, chemistry: 'lipo', resistance: 0.02 } }), m = motorModel(g());
  for (const f of [0, 0.3, 0.7, 0.9]) { const w = m.top * f, p = m.at(w), bus = 16.8 - 0.02 * p.battery; near(p.battery * bus, 2 * p.amps * (w / KV + p.amps * 0.05)); assert.ok(p.battery <= 2 * p.amps + 1e-9); }
  near(m.top, KV * (16.8 - 1.5 * (0.05 + 2 * 0.02)));
});
test('the lower of motor and ESC limits applies, and is named', () => {
  const p = (escLimit: number) => motorModel(bot('spinner', { ...M, escLimit }, { spin: 300 }).g()).at(0);
  near(p(25).amps, 25); assert.match(p(25).by, /ESC/); near(p(60).amps, 40); assert.match(p(60).by, /motor/);
});
test('motor and ESC parts are tied to subsystems; quantity is the motor count', () => {
  const { r, sub, g, ev } = bot('spinner', { radius: 0.05, inertiaIn: 2e-4 }, { spin: 300 });
  const a = part(sub.id, 'Motor A', 2, 90, { spec: { type: 'motor', kv: 1000, maxCurrent: 40, basis: { kv: 'measured' } } }), b = part('structure', 'Motor B', 1, 90, { spec: { type: 'motor', kv: 2000, maxCurrent: 30 } }), c = part('electronics', 'ESC', 1, 9, { spec: { type: 'esc', maxCurrent: 20 } });
  r.parts.push(a, b, c); assert.equal(g()('kv'), 1000); assert.equal(g()('count'), 2); assert.equal(g().opt('escLimit'), undefined);
  sub.inputs.motorPart = b.id; sub.inputs.escPart = c.id; assert.equal(g()('kv'), 2000); assert.equal(g()('count'), 1); assert.equal(g()('peakCurrent'), 20);
  b.enabled = false; assert.equal(g()('kv'), 1000); const n = ev().node('spinner')!, kv = ev().type(n).inputs.find((i) => i.key === 'kv')!; assert.deepEqual(ev().doubt(n, kv), { basis: 'measured', by: 0.03 });
});
test('ranges: independent errors combine, and the biggest cause is named', () => {
  const { r, sub, ev } = bot('spinner', { radius: 0.05, inertiaIn: 2e-4 }, { spin: 300 }), motorPart = part(sub.id, 'Motor', 1, 90, { spec: { type: 'motor', kv: 1000, maxCurrent: 40, basis: { kv: 'datasheet', maxCurrent: 'estimate' } } }); r.parts.push(motorPart);
  const e = ev(), n = e.node('spinner')!, v = e.getter(n), t = e.range(n, 'outputTorque')!, en = e.range(n, 'energy')!;
  // Torque is current × 0.9 ÷ kV, with current ±25%, efficiency 0.9 to 1.0 or 0.675, and kV ±10%.
  const up = Math.hypot(0.25, 1 / 0.9 - 1, 1 / 0.9 - 1), down = Math.hypot(0.25, 0.25, 1 - 1 / 1.1);
  near(t.high, v('outputTorque') * (1 + up)); near(t.low, v('outputTorque') * (1 - down)); near(en.high, v('energy') * 1.21); assert.equal(en.most, 'motor kV');
  motorPart.spec!.basis = { kv: 'measured', maxCurrent: 'measured' }; sub.inputs.efficiency = 0.9; const x = ev(), k = x.node('spinner')!; near(x.range(k, 'outputTorque')!.high, v('outputTorque') * (1 + Math.hypot(0.03, 1 / 0.97 - 1)));
  sub.inputs.kv = 1000; assert.equal(ev().range(ev().node('spinner')!, 'energy'), undefined);
});
test('lifter speed under load follows the motor curve', () => {
  const { g } = bot('lifter', { kv: 1000, ratio: 200, currentLimit: 20, resistance: 0.1, noLoadCurrent: 1, efficiency: 1, armLength: 0.15 }), s = g();
  const amps = (s('load') * 0.15) / (200 / KV) + 1; near(s('loadCurrent'), amps); near(s('liftTime'), (Math.PI / 4) / ((KV * (16.8 - amps * 0.1)) / 200));
});
test('linking to a library part fills blanks and flags real differences', () => {
  const ws = space(), p = part('structure', 'Weapon Motor', 1, 92), lib = newLibraryPart({ name: 'BA 2320', mass: 0.0925, massSource: 'estimate', spec: { type: 'motor', kv: 1860 } }); ws.library.push(lib); linkPart(p, lib);
  assert.equal(p.name, 'BA 2320'); assert.deepEqual(p.spec, lib.spec); assert.deepEqual(changedFacts(p), ['mass', 'massSource']);
  const q = (kv: number) => { const x = part('structure', 'q', 1, 92.5, { massSource: 'estimate', spec: { type: 'motor', kv } }); linkPart(x, full); return x; }, full = newLibraryPart({ name: 'BA', mass: 0.0925, massSource: 'estimate', spec: { type: 'motor', kv: 1860, resistance: 0.02, basis: { kv: 'datasheet', resistance: 'datasheet' } } });
  assert.deepEqual(changedFacts(q(1860)), []); assert.deepEqual(q(1900).spec, { type: 'motor', kv: 1900, resistance: 0.02, basis: { kv: 'datasheet', resistance: 'datasheet' } }); assert.deepEqual(changedFacts(q(1900)), ['spec']);
});
