import { TYPES, baseline, crusherStroke, fromSI, inScope, libraryOf, newId, only, round, unitFor, type CalcNode, type Evaluation, type InputDef, type Kind, type Range, type SubsystemType } from '@brawl/engine';
import { h, svg, type Child } from './dom.ts';
import { build, change, evaluation, robot, show, ui, ws } from './state.ts';
import { button, choiceField, numberField } from './fields.ts';
import { addSubsystem, val } from './weight.ts';

export function calcsView(): Child[] {
  const ev = evaluation(), r = robot(), b = build(), away = r.subsystems.filter((s) => !inScope(s.scope, b.id)), others = r.subsystems.filter((s) => s.type === 'other' && inScope(s.scope, b.id));
  return [
    h('div', { class: 'calc-bar', 'data-key': 'bar' }, r.builds.length > 1 && h('fieldset', { class: 'segmented' }, h('legend', {}, 'Changes apply to'), ([[false, 'All builds'], [true, `Only ${b.name}`]] as [boolean, string][]).map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(ui.thisBuildOnly === v), onclick: () => show(() => { ui.thisBuildOnly = v; }) }, t))),
      h('div', { class: 'field' }, h('label', { for: 'add-sub' }, 'Add a subsystem'), h('div', { class: 'control' }, h('select', { id: 'add-sub', onchange: (e: Event) => { const s = e.target as HTMLSelectElement, v = s.value; s.value = ''; if (v) addSubsystem(v as SubsystemType); } }, h('option', { value: '' }, 'Choose a type'), (Object.keys(TYPES) as (keyof typeof TYPES)[]).filter((t) => t !== 'battery' && t !== 'gyro').map((t) => h('option', { value: t }, TYPES[t].label)))))),
    ...ev.nodes.map((n) => section(ev, n)),
    ...(away.length + others.length ? [h('section', { class: 'block', 'data-key': 'away' }, h('h2', {}, 'Other subsystems'), h('ul', { class: 'parts' }, [...others, ...away].map((s) => h('li', { 'data-key': s.id }, h('button', { type: 'button', class: 'part', onclick: () => show(() => { ui.dialog = { kind: 'subsystem', id: s.id }; }) }, h('span', { class: 'part-name' }, s.name, h('small', {}, away.includes(s) ? 'Not in this build' : 'Tracks weight only')), h('span'), h('span', { class: 'quiet' }, 'Edit'))))))] : []),
  ];
}
function section(ev: Evaluation, n: CalcNode): HTMLElement {
  const type = ev.type(n), metrics = ev.metrics(n), issues = ev.issues(n), heads = type.headline.map((k) => metrics.find((m) => m.def.key === k)).filter((m) => !!m), needs = [...new Set(heads.map((m) => m.needs).filter((x): x is string => !!x))];
  const ranges = new Map(metrics.map((m) => [m.def.key, m.value === undefined ? undefined : ev.range(n, m.def.key)])), all = ev.inputs(n), hasMotor = !!all.find((d) => d.pick === 'motor') && !!ev.chosen(n, 'motor');
  // The result with the widest range, for its size, says which value is most worth measuring.
  const loose = heads.map((m) => ({ m, r: ranges.get(m.def.key) })).filter((x) => x.r?.most && x.m.value).sort((a, b) => (b.r!.high - b.r!.low) / Math.abs(b.m.value!) - (a.r!.high - a.r!.low) / Math.abs(a.m.value!))[0];
  // Values that come from the chosen parts, and optional ones, sit in their own section.
  const detail = (d: InputDef) => !!d.from && ['motor', 'esc'].includes(d.from.part) && (ev.resolve(n, d).origin === 'part' || (!!d.optional && ev.resolve(n, d).origin === 'blank'));
  const main = all.filter((d) => !detail(d)), tucked = all.filter(detail);
  return h('section', { class: 'block calc', 'data-key': `calc-${n.id}`, id: `calc-${n.type}` },
    h('div', { class: 'head' }, h('div', {}, h('h2', {}, n.name), h('p', { class: 'quiet' }, type.about)), n.subsystem && button('Edit', () => show(() => { ui.dialog = { kind: 'subsystem', id: n.id }; }), '', { 'aria-label': `Edit ${n.name}` })),
    h('dl', { class: 'results' }, heads.map((m) => h('div', { 'data-key': m.def.key }, h('dt', {}, m.def.label), h('dd', { class: m.value === undefined ? 'blank' : '' }, m.value === undefined ? '–' : val(m.value, m.def.kind, 3)), rangeText(ranges.get(m.def.key), m.def.kind), ev.limitedBy(n, m.def) && m.value !== undefined ? h('dd', { class: 'why' }, `Limited by ${ev.limitedBy(n, m.def)}`) : null))),
    loose && h('p', { class: 'quiet', 'data-key': 'loose' }, `The widest range here comes from ${loose.r!.most}.`),
    needs.length > 0 && h('p', { class: 'needs', 'data-key': 'needs' }, `To finish this, enter: ${needs.slice(0, 4).join(', ')}${needs.length > 4 ? ` and ${needs.length - 4} more` : ''}.`),
    ...issues.map((i, k) => h('p', { class: `issue ${i.level}`, 'data-key': `i${k}` }, h('b', {}, i.level === 'fail' ? 'Problem: ' : i.level === 'warn' ? 'Watch: ' : 'Note: '), i.text)),
    n.type === 'gyro' && gyroChart(ev, n), n.type === 'crusher' && crusherChart(ev, n),
    h('div', { class: 'fields inputs', 'data-key': 'in' }, main.map((d) => input(ev, n, d))),
    tucked.length > 0 && h('details', { class: 'more', 'data-key': 'motor' }, h('summary', {}, hasMotor ? 'Motor and ESC values' : 'More motor and ESC values'), h('div', { class: 'fields inputs' }, tucked.map((d) => input(ev, n, d)))),
    h('details', { class: 'more', 'data-key': 'all' }, h('summary', {}, 'All results and formulas'), h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, metrics.map((m) => h('tr', { 'data-key': m.def.key }, h('th', { scope: 'row' }, m.def.label, h('small', {}, m.def.formula), ranges.get(m.def.key)?.most && h('small', {}, `Most affected by ${ranges.get(m.def.key)!.most}`)), h('td', { class: 'num' }, m.value === undefined ? h('span', { class: 'quiet' }, `needs ${m.needs}`) : val(m.value, m.def.kind), rangeText(ranges.get(m.def.key), m.def.kind, 'small')))))))));
}
function rangeText(r: Range | undefined, kind: Kind, tag = 'dd'): HTMLElement | null {
  return r ? h(tag, { class: 'range' }, r.open ? `${val(r.low, kind, 3)} or more, or not at all` : `${val(r.low, kind, 3)} to ${val(r.high, kind, 3)}`) : null;
}
/** Ties a motor or ESC to the subsystem. Choosing one from the library adds it to the robot as a linked part. */
function partPicker(ev: Evaluation, n: CalcNode, d: InputDef, id: string, set: (v: string | undefined) => void): HTMLElement {
  const type = d.pick!, r = robot(), b = build(), list = ev.candidates(n, type), chosen = ev.chosen(n, type), lib = ws.library.filter((l) => l.spec?.type === type && !list.some((p) => libraryOf(ws, p) === l));
  const pick = (v: string) => change(() => {
    if (!v.startsWith('lib:')) { set(v || undefined); return; }
    const l = ws.library.find((x) => x.id === v.slice(4))!, here = ui.thisBuildOnly && r.builds.length > 1, p = { ...structuredClone(l), id: newId(), category: type === 'motor' ? n.id : 'electronics', qty: type === 'motor' || n.type !== 'drive' ? (n.type === 'drive' ? 2 : 1) : 2, enabled: true, scope: here ? only(b.id) : baseline(), library: { id: l.id, changes: {} } };
    const { revision: _r, history: _h, created: _c, ...part } = p; void _r; void _h; void _c;
    r.parts.push(part); set(part.id);
  });
  const label = (p: { name: string; qty: number }) => (p.qty === 1 ? p.name : `${p.name} (${round(p.qty)})`);
  return h('div', { class: 'field', 'data-key': id }, h('div', { class: 'label-row' }, h('label', { for: id }, d.label), chosen ? h('button', { type: 'button', class: 'tag reset', onclick: () => show(() => { ui.dialog = { kind: 'part', id: chosen.id }; }) }, 'open part') : null),
    h('div', { class: 'control' }, h('select', { id, onchange: (e: Event) => pick((e.target as HTMLSelectElement).value) },
      h('option', { value: '', selected: !chosen }, type === 'motor' ? 'None: type values below' : 'None'), list.map((p) => h('option', { value: p.id, selected: p === chosen }, label(p))),
      lib.length > 0 && h('optgroup', { label: 'Add from your library' }, lib.map((l) => h('option', { value: `lib:${l.id}` }, l.name))))),
    !chosen && !list.length && !lib.length ? h('p', { class: 'hint' }, `To list one here, give a part the electrical spec “${type === 'motor' ? 'Motor' : 'ESC'}”.`) : null);
}
function input(ev: Evaluation, n: CalcNode, d: InputDef): HTMLElement {
  const got = ev.resolve(n, d), r = robot(), b = build(), id = `in-${n.id}-${d.key}`;
  const store = () => { if (ui.thisBuildOnly && r.builds.length > 1) return (b.inputs[n.id] ??= {}); return n.subsystem ? r.subsystems.find((s) => s.id === n.id)!.inputs : (r.inputs[n.id] ??= {}); };
  const set = (v: number | string | undefined) => { const s = store(); if (v === undefined) delete s[d.key]; else s[d.key] = v; if (!ui.thisBuildOnly && b.inputs[n.id]) delete b.inputs[n.id]![d.key]; };
  const tag = got.origin === 'assumed' && d.kind !== 'choice' ? h('span', { class: 'tag', title: 'A starting value. Replace it with yours.' }, 'assumed')
    : got.origin === 'part' ? h('span', { class: 'tag part-tag' }, `from ${got.part!.name}${ev.doubt(n, d) ? `, ${ev.doubt(n, d)!.basis}` : ''}`)
    : got.origin === 'build' ? h('button', { type: 'button', class: 'tag reset', onclick: () => change(() => { delete b.inputs[n.id]![d.key]; }) }, `only ${b.name} · reset`) : d.optional ? h('span', { class: 'tag' }, 'optional') : null;
  if (d.kind === 'part') return partPicker(ev, n, d, id, set);
  if (d.kind === 'choice') return choiceField({ id, label: d.label, hint: d.hint, tag, value: String(got.value ?? ''), options: d.options!, set });
  return numberField({ id, label: d.label, hint: d.hint, tag, kind: d.kind, value: typeof got.value === 'number' ? got.value : undefined, min: d.min, set });
}

/** Axes with a few round ticks. Text stays readable at phone width because the drawing is only 360 units wide. */
function plot(o: { label: string; x: { max: number; title: string; tick: (v: number) => string; ticks: number[] }; y: { max: number; title: string; kind: Kind }; draw: (x: (v: number) => number, y: (v: number) => number) => Child[] }): HTMLElement {
  const W = 360, H = 210, L = 46, R = 10, T = 22, B = 36, x = (v: number) => L + (v / o.x.max) * (W - L - R), y = (v: number) => H - B - (Math.min(v, o.y.max) / o.y.max) * (H - T - B);
  const unit = unitFor(o.y.kind, ws.units), top = fromSI(o.y.max, o.y.kind, unit), raw = top / 4, p = 10 ** Math.floor(Math.log10(raw)), gap = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw)!, marks = Array.from({ length: Math.floor(top / gap + 1e-9) + 1 }, (_, i) => i * gap);
  return h('figure', { class: 'plot', 'data-key': o.label }, svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label },
    marks.map((m) => svg('g', {}, svg('line', { x1: L, x2: W - R, y1: y((m / top) * o.y.max), y2: y((m / top) * o.y.max), class: 'grid' }), svg('text', { x: L - 6, y: y((m / top) * o.y.max) + 4, 'text-anchor': 'end' }, round(m, 3)))),
    o.draw(x, y), o.x.ticks.map((t) => svg('text', { x: x(t), y: H - B + 15, 'text-anchor': t === 0 ? 'start' : t >= o.x.max ? 'end' : 'middle' }, o.x.tick(t))),
    svg('text', { x: 4, y: 12 }, `${o.y.title} (${unit})`), svg('text', { x: (L + W - R) / 2, y: H - 4, 'text-anchor': 'middle' }, o.x.title)));
}
const path = (pts: [number, number][]) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
function gyroChart(ev: Evaluation, n: CalcNode): HTMLElement | null {
  const g = ev.getter(n), lift = g.opt('liftRate'), want = g('turnRate');
  if (lift === undefined) return null;
  const max = Math.max(want * 1.5, lift * 1.6), pts: [number, number][] = [];
  for (let s = 0.02; s <= 1.0001; s += 0.01) if (lift / s <= max) pts.push([s, lift / s]);
  return h('div', { class: 'chart', 'data-key': 'gyro-chart' }, plot({ label: 'Turn rate that lifts a wheel, against weapon speed', x: { max: 1, title: 'Weapon speed, % of full', ticks: [0, 0.25, 0.5, 0.75, 1], tick: (v) => `${v * 100}` }, y: { max, title: 'Turn rate', kind: 'turn' }, draw: (x, y) => {
    const curve = pts.map(([s, r]): [number, number] => [x(s), y(r)]), first = curve[0]!;
    return [svg('path', { class: 'safe', d: `${path([[x(0), y(0)], [x(0), y(max)], [first[0], y(max)], ...curve, [x(1), y(0)]])}Z` }), svg('path', { class: 'line', d: path(curve) }), svg('line', { x1: x(0), x2: x(1), y1: y(want), y2: y(want), class: 'top' }), svg('text', { x: x(1) - 4, y: y(want) - 5, 'text-anchor': 'end' }, 'Your turn rate'),
      svg('text', { x: x(0.04), y: y(0) - 8 }, 'Wheels stay down'), svg('text', { x: x(1) - 4, y: y(max) + 12, 'text-anchor': 'end' }, 'A wheel lifts')];
  } }), h('p', { class: 'quiet' }, 'For a steady turn on a flat floor with the wheels on both sides driving. Weapons and flywheels slow down together along the bottom axis.'));
}
function crusherChart(ev: Evaluation, n: CalcNode): HTMLElement | null {
  const g = ev.getter(n);
  if (g.opt('bestForce') === undefined) return null;
  const pts = crusherStroke(g), end = pts.at(-1)!.travel, max = Math.max(...pts.map((p) => p.force)) * 1.1;
  if (!(end > 0) || !(max > 0)) return null;
  return h('div', { class: 'chart', 'data-key': 'crusher-chart' }, plot({ label: 'Tip force through the stroke', x: { max: end, title: 'Stroke, open to closed', ticks: [0, end / 2, end], tick: (v) => `${Math.round((v / end) * 100)}%` }, y: { max, title: 'Tip force', kind: 'force' }, draw: (x, y) => [svg('path', { class: 'line', d: path(pts.map((p) => [x(p.travel), y(p.force)])) })] }));
}
