import { FIXED_CATEGORIES, TYPES, FACT_LABELS, baseline, basisOf, buildMargins, buildWeight, duplicateBuild, changedFacts, fromSI, inScope, libraryOf, linkPart, outdatedChange, pushChanges, recordChanges, resetFact, samePart, saveAsStandard, unlinkPart, usesOf, newBuild, newId, partInBuild, partMass, removeBuild, round, show as showValue, toGet, unitFor, type Basis, type Fact, type Kind, type LibraryPart, type Part, type PartInfo, type Scope, type Spec, type SubsystemType } from '@brawl/engine';
import { h, svg, type Child } from './dom.ts';
import { build, change, entry, robot, show, ui, ws } from './state.ts';
import { button, choiceField, numberField, removeButton, textField, tick } from './fields.ts';

export const val = (v: number, kind: Kind, digits?: number) => showValue(v, kind, ws.units, digits);
const fixed = (kg: number) => { const u = unitFor('mass', ws.units), v = fromSI(kg, 'mass', u); return `${v.toLocaleString('en-US', { minimumFractionDigits: u === 'g' ? 1 : 3, maximumFractionDigits: u === 'g' ? 1 : 3 })} ${u}`; };
export const massText = fixed;
export const marginText = (limit: number, total: number) => (total > limit + 1e-9 ? `${fixed(total - limit)} over` : `${fixed(limit - total)} left`);
const homes = () => [...FIXED_CATEGORIES.map(([id, name]) => ({ id: id as string, name: name as string })), ...robot().subsystems.map((s) => ({ id: s.id, name: s.name }))];
const color = (id: string) => `c${homes().findIndex((x) => x.id === id) % 8}`;

export function meter(limit: number, categories: { id: string; name: string; mass: number }[], tall = false): SVGElement {
  const total = categories.reduce((t, c) => t + c.mass, 0), scale = Math.max(limit, total, 1e-9) * (total > limit ? 1 : 1.0001), W = 1000, H = tall ? 34 : 18;
  let x = 0;
  const bars = categories.filter((c) => c.mass > 0).map((c) => { const w = (c.mass / scale) * W, el = svg('rect', { x, y: 0, width: Math.max(0, w - 2), height: H, class: color(c.id) }, svg('title', {}, `${c.name}: ${fixed(c.mass)}`)); x += w; return el; });
  const end = (Math.max(0, limit) / scale) * W;
  return svg('svg', { class: `meter${tall ? ' tall' : ''}`, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${fixed(total)} of ${fixed(limit)}` }, svg('rect', { x: 0, y: 0, width: W, height: H, class: 'room' }), bars, total > limit && svg('rect', { x: end, y: 0, width: W - end, height: H, class: 'over' }));
}

export function weightView(): Child[] {
  const e = entry(), r = robot(), b = build(), w = buildWeight(r, b.id), margins = buildMargins(e, r), limit = margins[0]!.limit;
  const compare = h('section', { class: 'block', 'data-key': 'compare' }, h('div', { class: 'head' }, h('h2', {}, 'Builds'), button('Edit builds', () => show(() => { ui.dialog = { kind: 'builds' }; }))),
    h('div', { class: 'compare' }, margins.map(({ build: x, total }) => h('button', { type: 'button', class: 'compare-row', 'data-key': x.id, 'aria-pressed': String(x.id === b.id), onclick: () => change(() => { e.lineup[r.id] = x.id; }) },
      h('span', { class: 'compare-name' }, x.name), h('span', { class: 'num' }, fixed(total)), h('span', { class: `num ${total > limit + 1e-9 ? 'fail' : 'pass'}` }, marginText(limit, total)), meter(limit, buildWeight(r, x.id).categories)))));

  const groups = homes().map((home) => {
    const sub = r.subsystems.find((s) => s.id === home.id), out = sub && !inScope(sub.scope, b.id), parts = r.parts.filter((p) => p.category === home.id), mass = w.categories.find((c) => c.id === home.id)?.mass ?? 0;
    return h('section', { class: 'group', 'data-key': `g-${home.id}` },
      h('div', { class: 'group-head' }, h('i', { class: `swatch ${color(home.id)}` }), h('h3', {}, home.name), out ? h('span', { class: 'quiet' }, 'not in this build') : h('span', { class: 'num strong' }, fixed(mass), w.total > 0 && h('small', {}, ` ${Math.round((mass / w.total) * 100)}%`)),
        button('Add part', () => show(() => { ui.search = ''; ui.dialog = { kind: 'pick', category: home.id }; }), 'plain', { 'aria-label': `Add a part to ${home.name}` })),
      parts.length > 0 && h('ul', { class: 'parts' }, parts.map(partRow)));
  });
  return [compare, h('section', { class: 'block', 'data-key': 'parts' }, h('div', { class: 'head' }, h('h2', {}, 'Parts')), groups, h('p', { class: 'quiet' }, 'Faded parts are not in the selected build. Tap a part to change it.')), shopping()];
}
function scopeText(s: Scope): string {
  const names = (ids: string[]) => ids.map((id) => robot().builds.find((b) => b.id === id)?.name).filter(Boolean).join(', ');
  return s.base ? (s.builds.length ? `Not in ${names(s.builds)}` : '') : s.builds.length ? `Only ${names(s.builds)}` : 'In no build';
}
function partRow(p: Part): HTMLElement {
  const r = robot(), inB = partInBuild(r, p, build().id), note = [p.spins && 'spins', scopeText(p.scope), !p.enabled && 'off', p.massSource === 'estimate' ? 'estimate' : p.massSource === 'cad' ? 'CAD' : '', p.library && 'library'].filter(Boolean).join(' · '), changed = changedFacts(p);
  return h('li', { 'data-key': p.id }, h('button', { type: 'button', class: `part${inB ? '' : ' out'}`, onclick: () => show(() => { ui.dialog = { kind: 'part', id: p.id }; }) },
    h('span', { class: 'part-name' }, p.name, note && h('small', {}, note), changed.length > 0 && h('small', { class: 'changed' }, `Changed here: ${changed.map((k) => FACT_LABELS[k].toLowerCase()).join(', ')}`)), h('span', { class: 'num each' }, p.qty === 1 ? '' : `${round(p.qty)} × ${val(p.mass, 'mass')}`), h('span', { class: `num${p.mass > 0 ? '' : ' warn'}` }, p.mass > 0 ? fixed(partMass(p)) : 'no weight')));
}
function shopping(): HTMLElement {
  const e = entry(), seen = new Set<string>(), rows = e.robots.flatMap((r) => r.parts.filter((p) => p.enabled).map((p) => ({ r, p, n: toGet(e, r, p) })).filter(({ p, n }) => { const k = `${r.id}|${p.library?.id ?? `${p.name}|${p.mass}`}`; if (n <= 0 || seen.has(k)) return false; seen.add(k); return true; }));
  return h('details', { class: 'block card', 'data-key': 'shopping' }, h('summary', {}, h('b', {}, 'Parts to get'), h('span', { class: 'quiet' }, rows.length ? `${rows.length} ${rows.length === 1 ? 'part' : 'different parts'}` : 'nothing')),
    h('div', { class: 'card-body' }, h('div', { class: 'fields' }, numberField({ id: 'copies', label: 'Robots to make', kind: 'number', value: e.copies, min: 0, set: (v) => { e.copies = v ?? 1; }, hint: 'Counts parts for every build, so you can bring them all.' })),
      rows.length > 0 && h('ul', { class: 'parts' }, rows.map(({ r, p, n }) => h('li', { 'data-key': p.id }, h('div', { class: 'part' }, h('span', { class: 'part-name' }, p.name, h('small', {}, [e.robots.length > 1 && r.name, p.material, p.source].filter(Boolean).join(' · '))), h('span'), h('span', { class: 'num strong' }, round(n))))))));
}

const BASES: [Basis, string][] = [['estimate', 'Estimate'], ['datasheet', 'Datasheet'], ['measured', 'Measured']];
const SPECS: [string, string][] = [['', 'None'], ['motor', 'Motor'], ['battery', 'Battery'], ['esc', 'ESC']];
/** The facts a robot part and a library part share. */
export function infoFields(p: PartInfo, id: string, o: { locked?: boolean; tag?: (k: Fact) => Child; after?: () => void } = {}): HTMLElement[] {
  const after = o.after ?? (() => {}), more = (k: Fact) => ({ disabled: o.locked, tag: o.tag?.(k) });
  const s = p.spec, set = (patch: Record<string, unknown>) => { p.spec = { ...p.spec, ...patch } as Spec; for (const k of Object.keys(p.spec)) if ((p.spec as unknown as Record<string, unknown>)[k] === undefined) delete (p.spec as unknown as Record<string, unknown>)[k]; after(); };
  /** A spec value with a note of where it came from, which sets how far results are varied. */
  const sourced = (k: 'kv' | 'maxCurrent' | 'resistance' | 'noLoadCurrent', label: string, kind: Kind, hint?: string) => {
    const v = (s as unknown as Record<string, number | undefined>)[k], basis = basisOf(s!, k);
    return numberField({ id: `${id}-${s!.type}-${k}`, disabled: o.locked, label, kind, value: v, min: 0, hint, set: (n) => set({ [k]: n }), tag: v === undefined ? null : h('select', { class: 'basis', disabled: o.locked, 'aria-label': `${label} comes from`, onchange: (e: Event) => { const to = (e.target as HTMLSelectElement).value as Basis; change(() => set({ basis: { ...s!.basis, [k]: to } })); } }, BASES.map(([b, t]) => h('option', { value: b, selected: b === basis }, t))) });
  };
  const opt = (k: 'material' | 'source' | 'link' | 'notes') => (v: string) => { if (v.trim()) p[k] = v; else delete p[k]; after(); };
  return [
    h('div', { class: 'fields', 'data-key': 'basics' }, textField({ id: `${id}-name`, label: 'Name', value: p.name, required: true, wide: true, ...more('name'), set: (v) => { p.name = v; after(); } }),
      numberField({ id: `${id}-mass`, label: 'Weight each', kind: 'mass', value: p.mass || undefined, min: 0, ...more('mass'), set: (v) => { p.mass = v ?? 0; after(); } }),
      choiceField({ id: `${id}-from`, label: 'Weight comes from', value: p.massSource, options: [['estimate', 'Estimate'], ['cad', 'CAD'], ['weighed', 'Scale']], ...more('massSource'), set: (v) => { p.massSource = v as PartInfo['massSource']; after(); } })),
    h('div', { class: 'fields', 'data-key': 'spec' }, choiceField({ id: `${id}-spec`, label: 'Electrical spec', value: s?.type ?? '', options: SPECS, hint: s ? 'Calculators use these values automatically.' : undefined, set: (v) => { if (v) p.spec = { type: v } as Spec; else delete p.spec; after(); }, ...more('spec') }),
      ...(s?.type === 'motor' ? [sourced('kv', 'kV', 'kv'), sourced('maxCurrent', 'Current limit', 'current', 'What the motor can take for a match.'), sourced('resistance', 'Resistance', 'resistance', 'Between two leads (phase to phase), not per phase.'), sourced('noLoadCurrent', 'No-load current', 'current', 'Often listed as Io.')] : []),
      ...(s?.type === 'esc' ? [sourced('maxCurrent', 'Current limit', 'current', 'Per motor.'), sourced('resistance', 'Resistance', 'resistance', 'Optional.')] : []),
      ...(s?.type === 'battery' ? [numberField({ id: `${id}-cells`, disabled: o.locked, label: 'Cells in series', kind: 'number', value: s.cells, min: 1, set: (v) => set({ cells: v }) }),
        choiceField({ id: `${id}-chem`, disabled: o.locked, label: 'Chemistry', value: s.chemistry ?? 'lipo', options: TYPES.battery.inputs.find((i) => i.key === 'chemistry')!.options!, set: (v) => set({ chemistry: v }) }),
        numberField({ id: `${id}-cap`, disabled: o.locked, label: 'Capacity', kind: 'charge', value: s.capacity, min: 0, set: (v) => set({ capacity: v }) }), numberField({ id: `${id}-c`, disabled: o.locked, label: 'Continuous C rating', kind: 'number', value: s.cRating, min: 0, set: (v) => set({ cRating: v }) }), sourced('resistance', 'Pack resistance', 'resistance', 'The whole pack. Many chargers show it.')] : [])),
    h('details', { class: 'more', 'data-key': 'more', open: !!(p.material || p.source || p.link || p.notes) }, h('summary', {}, 'Material, source and notes'), h('div', { class: 'fields' }, textField({ id: `${id}-mat`, ...more('material'), label: 'Material', value: p.material, set: opt('material') }), textField({ id: `${id}-src`, ...more('source'), label: 'Source', value: p.source, set: opt('source') }),
      textField({ id: `${id}-link`, ...more('link'), label: 'Link', value: p.link, type: 'url', wide: true, set: opt('link') }), textField({ id: `${id}-notes`, ...more('notes'), label: 'Notes', value: p.notes, wide: true, set: opt('notes') })), p.link && /^https?:\/\//i.test(p.link) ? h('p', {}, h('a', { href: p.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open link')) : null),
  ];
}
/** One control for the one rule about builds, used by parts and subsystems. */
export function scopeFields(x: { scope: Scope }, what: string): HTMLElement {
  const r = robot(), s = x.scope;
  return h('fieldset', { class: 'scope', 'data-key': 'scope' }, h('legend', {}, 'Used in'),
    tick('Baseline', s.base, (v) => { const now = r.builds.filter((b) => inScope(s, b.id)).map((b) => b.id); x.scope = v ? { base: true, builds: r.builds.filter((b) => !now.includes(b.id)).map((b) => b.id) } : { base: false, builds: now }; }, `New builds start with ${what}.`),
    h('div', { class: 'ticks' }, r.builds.map((b) => tick(b.name, inScope(s, b.id), () => { s.builds = s.builds.includes(b.id) ? s.builds.filter((i) => i !== b.id) : [...s.builds, b.id]; }))));
}
const factText = (k: Fact, v: unknown): string => (v === null || v === undefined || v === '' ? 'blank' : k === 'mass' ? val(v as number, 'mass') : k === 'massSource' ? ({ estimate: 'Estimate', cad: 'CAD', weighed: 'Scale' } as Record<string, string>)[v as string]! : k === 'spec' ? specText(v as Spec) : String(v));
const specText = (s: Spec): string => {
  const basis = (k: string) => (s.basis?.[k] ? ` ${s.basis[k]}` : ''), amps = 'maxCurrent' in s && s.maxCurrent ? `${round(s.maxCurrent)} A${basis('maxCurrent')}` : '', ohms = s.resistance ? `${val(s.resistance, 'resistance')}${basis('resistance')}` : '';
  return [s.type === 'esc' ? 'ESC' : s.type, ...(s.type === 'motor' ? [s.kv && `${round(s.kv)} kV${basis('kv')}`, amps, ohms, s.noLoadCurrent && `${round(s.noLoadCurrent)} A no load${basis('noLoadCurrent')}`] : s.type === 'esc' ? [amps, ohms] : [s.cells && `${s.cells}S`, s.capacity && val(s.capacity, 'charge'), s.cRating && `${s.cRating}C`, ohms])].filter(Boolean).join(', ');
};
export const changeText = (k: Fact, from: unknown, to: unknown) => `${FACT_LABELS[k]}: ${factText(k, from)} → ${factText(k, to)}`;
function linkPanel(p: Part, lib: LibraryPart): HTMLElement {
  const robots = new Set(usesOf(ws, lib.id).map((u) => u.robot.id)).size, changed = changedFacts(p), open = ui.unlocked === p.id;
  return h('div', { class: 'link-panel', 'data-key': 'link' }, h('p', {}, h('b', {}, 'Linked to your library'), ` ${lib.name}, revision ${lib.revision}. Used on ${robots} ${robots === 1 ? 'robot' : 'robots'}.`),
    changed.length > 0 && h('ul', { class: 'changes' }, changed.map((k) => { const c = p.library!.changes[k]!; return h('li', { 'data-key': k }, h('span', {}, changeText(k, c.from, c.to), h('small', {}, `Changed on this robot, ${c.date}`), outdatedChange(p, lib, k) && h('small', { class: 'changed' }, `The library has since changed to ${factText(k, (lib as unknown as Record<string, unknown>)[k])}`)), button('Reset', () => change(() => resetFact(p, k)), 'plain', { 'aria-label': `Reset ${FACT_LABELS[k].toLowerCase()} to the library value` })); })),
    changed.length > 0 && textField({ id: `p-${p.id}-why`, label: 'Why it differs', value: p.library!.reason, wide: true, set: (v) => { if (v.trim()) p.library!.reason = v; else delete p.library!.reason; } }),
    h('div', { class: 'actions' }, button('Edit library part', () => show(() => { ui.dialog = { kind: 'library-part', id: lib.id }; ui.unlocked = ''; }), 'main'), !open && button('Change on this robot only', () => show(() => { ui.unlocked = p.id; })), changed.length > 0 && button('Move changes to the library', () => change(() => { pushChanges(ws, p); ui.unlocked = ''; })), button('Unlink', () => change(() => { unlinkPart(p); }), 'plain')),
    h('p', { class: 'quiet' }, open ? 'What you change below is stored as a flagged change on this robot. Everything else still follows the library.' : 'Edit the library part to update every robot that uses it.'));
}
export function partDialog(id: string): [string, Child[]] | null {
  const e = entry(), r = robot(), p = r.parts.find((x) => x.id === id);
  if (!p) return null;
  const lib = libraryOf(ws, p), twin = lib ? undefined : ws.library.find((l) => l.name.trim().toLowerCase() === p.name.trim().toLowerCase()), home = r.subsystems.find((s) => s.id === p.category);
  return [p.name, [
    lib ? linkPanel(p, lib) : null,
    ...infoFields(p, `p-${p.id}`, lib ? { locked: ui.unlocked !== p.id, after: () => recordChanges(p, lib), tag: (k) => (p.library!.changes[k] ? h('span', { class: 'tag changed' }, 'changed here') : null) } : {}),
    h('div', { class: 'fields', 'data-key': 'use' }, numberField({ id: `p-${p.id}-qty`, label: 'Quantity', kind: 'number', value: p.qty, min: 0, set: (v) => { p.qty = v ?? 0; } }),
      choiceField({ id: `p-${p.id}-cat`, label: 'Counts toward', value: p.category, options: homes().map((x) => [x.id, x.name]), set: (v) => { p.category = v; if (!r.subsystems.some((s) => s.id === v && ['spinner', 'flywheel'].includes(s.type))) delete p.spins; } }),
      numberField({ id: `p-${p.id}-have`, label: 'In stock', kind: 'number', value: p.have, min: 0, set: (v) => { for (const q of r.parts) if (samePart(q, p)) { if (v === undefined) delete q.have; else q.have = v; } }, hint: toGet(e, r, p) ? `${round(toGet(e, r, p))} more to get` : 'Nothing to get' })),
    home && ['spinner', 'flywheel'].includes(home.type) ? tick(`Spins with the ${home.name.toLowerCase()}`, !!p.spins, (v) => { if (v) p.spins = true; else delete p.spins; }, 'Counts toward its spinning mass.') : null,
    scopeFields(p, 'this part'), tick('Count this part', p.enabled, (v) => { p.enabled = v; }, 'Turn off to keep a part on file without its weight.'),
    h('div', { class: 'actions foot' }, lib ? null : twin ? button(`Link to “${twin.name}” in your library`, () => change(() => linkPart(p, twin)), 'main') : button('Save as standard', () => change(() => { saveAsStandard(ws, p); }), 'main'),
      button('Duplicate', () => change(() => { const c = { ...structuredClone(p), id: newId() }; if (!c.library) c.name = `${p.name} copy`; r.parts.splice(r.parts.indexOf(p) + 1, 0, c); ui.dialog = { kind: 'part', id: c.id }; })), !lib && !twin && ws.library.length > 0 && h('select', { 'aria-label': 'Link to a library part', onchange: (ev: Event) => { const l = ws.library.find((x) => x.id === (ev.target as HTMLSelectElement).value); if (l) change(() => linkPart(p, l)); } }, h('option', { value: '' }, 'Link to a library part'), [...ws.library].sort((a, b) => a.name.localeCompare(b.name)).map((l) => h('option', { value: l.id }, l.name))), removeButton(`rm-${p.id}`, 'Delete part', () => { r.parts = r.parts.filter((x) => x !== p); ui.dialog = null; })),
  ]];
}
export function pickDialog(category: string): [string, Child[]] {
  const r = robot(), name = homes().find((x) => x.id === category)?.name ?? '', q = ui.search.trim().toLowerCase(), hits = ws.library.filter((l) => !q || `${l.name} ${l.material ?? ''} ${l.source ?? ''}`.toLowerCase().includes(q));
  const add = (lib?: LibraryPart) => change(() => { const p: Part = { id: newId(), name: ui.search.trim() || 'New part', mass: 0, massSource: 'estimate', category, qty: 1, enabled: true, scope: baseline() }; if (lib) p.library = { id: lib.id, changes: {} }; r.parts.push(p); ui.dialog = { kind: 'part', id: p.id }; });
  return [`Add to ${name}`, [h('div', { class: 'field wide' }, h('label', { for: 'pick' }, ws.library.length ? 'Part name, or search your library' : 'Part name'), h('div', { class: 'control' }, h('input', { id: 'pick', type: 'text', autocomplete: 'off', value: ui.search, autofocus: true, oninput: (e: Event) => show(() => { ui.search = (e.target as HTMLInputElement).value; }), onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); add(); } } }))),
    h('div', { class: 'actions' }, button(q ? `Add “${ui.search.trim()}”` : 'Add a blank part', () => add(), 'main')),
    ws.library.length > 0 ? h('div', { 'data-key': 'lib' }, h('h3', {}, 'From your library'), hits.length ? h('ul', { class: 'parts' }, hits.map((l) => h('li', { 'data-key': l.id }, h('button', { type: 'button', class: 'part', onclick: () => add(l) }, h('span', { class: 'part-name' }, l.name, h('small', {}, [l.material, l.source].filter(Boolean).join(' · '))), h('span'), h('span', { class: 'num' }, fixed(l.mass)))))) : h('p', { class: 'quiet' }, 'No match in your library.')) : null]];
}
export function buildsDialog(): [string, Child[]] {
  const e = entry(), r = robot();
  return ['Builds', [h('p', { class: 'quiet' }, 'A build is one way to run this robot. It starts from the baseline, then adds, removes or swaps parts and subsystems.'),
    ...r.builds.map((b) => h('div', { class: 'row-item', 'data-key': b.id }, textField({ id: `b-${b.id}`, label: 'Build name', value: b.name, required: true, set: (v) => { b.name = v; } }), h('div', { class: 'actions' }, button('Duplicate', () => change(() => { e.lineup[r.id] = duplicateBuild(r, b.id, `${b.name} copy`).id; })), r.builds.length > 1 && removeButton(`rmb-${b.id}`, 'Delete', () => { removeBuild(r, b.id); e.lineup[r.id] = r.builds[0]!.id; })))),
    h('div', { class: 'actions' }, button('Add a build from the baseline', () => change(() => { const b = newBuild(`Build ${r.builds.length + 1}`); r.builds.push(b); e.lineup[r.id] = b.id; }), 'main'))]];
}
export function addSubsystem(type: SubsystemType): void {
  change(() => { const r = robot(), same = r.subsystems.filter((s) => s.type === type).length, id = newId(); r.subsystems.push({ id, name: `${TYPES[type].label}${same ? ` ${same + 1}` : ''}`, type, scope: baseline(), inputs: {} }); ui.dialog = { kind: 'subsystem', id }; });
}
export function subsystemDialog(id: string): [string, Child[]] | null {
  const r = robot(), s = r.subsystems.find((x) => x.id === id);
  if (!s) return null;
  const parts = r.parts.filter((p) => p.category === id);
  return [s.name, [h('div', { class: 'fields', 'data-key': 'f' }, textField({ id: `s-${id}`, label: 'Name', value: s.name, required: true, set: (v) => { s.name = v; } })), scopeFields(s, 'this subsystem'),
    h('div', { class: 'actions foot' }, removeButton(`rms-${id}`, parts.length ? `Delete with its ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}` : 'Delete subsystem', () => { r.parts = r.parts.filter((p) => p.category !== id); r.subsystems = r.subsystems.filter((x) => x !== s); for (const b of r.builds) delete b.inputs[id]; ui.dialog = null; }))]];
}
