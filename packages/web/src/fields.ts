import { fromSI, parseNumber, round, toSI, unitFor, unitsOf, type Kind } from '@brawl/engine';
import { h, type Child } from './dom.ts';
import { change, show, ui, ws } from './state.ts';

interface Common { id: string; label: string; disabled?: boolean | undefined; hint?: string | undefined; tag?: Child; wide?: boolean }
const shell = (o: Common, control: Child[], error?: string) => h('div', { class: `field${o.wide ? ' wide' : ''}`, 'data-key': o.id },
  h('div', { class: 'label-row' }, h('label', { for: o.id }, o.label), o.tag),
  h('div', { class: 'control' }, control), error ? h('p', { class: 'error', id: `${o.id}-e` }, error) : null, o.hint ? h('p', { class: 'hint', id: `${o.id}-h` }, o.hint) : null);

/** A number in the unit shown beside it. Accepts arithmetic. Blank means not set. */
export function numberField(o: Common & { kind: Kind; value: number | undefined; placeholder?: string; min?: number | undefined; set: (v: number | undefined) => void }): HTMLElement {
  const unit = unitFor(o.kind, ws.units), units = unitsOf(o.kind), bad = ui.errors[o.id];
  const text = bad ?? (o.value === undefined ? '' : round(fromSI(o.value, o.kind, unit), 6).replaceAll(',', ''));
  const read = (e: Event) => {
    const raw = (e.target as HTMLInputElement).value;
    const v = parseNumber(raw);
    if (raw.trim() && (v === undefined || (o.min !== undefined && v < o.min))) { show(() => { ui.errors[o.id] = raw; }); return; }
    delete ui.errors[o.id];
    // Leaving a field untouched must not round the stored value to what is displayed.
    if (raw === text && bad === undefined) return;
    change(() => o.set(v === undefined ? undefined : toSI(v, o.kind, unit)), o.id);
  };
  const said = [bad !== undefined && `${o.id}-e`, o.hint && `${o.id}-h`].filter(Boolean).join(' ');
  return shell(o, [
    h('input', { id: o.id, disabled: o.disabled, class: 'number', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: text, placeholder: o.placeholder, 'aria-invalid': bad !== undefined && 'true', 'aria-describedby': said || undefined, oninput: read, onchange: read, onblur: () => show(() => {}) }),
    units.length > 1 ? h('select', { class: 'unit', 'aria-label': `${o.label} unit`, onchange: (e: Event) => change(() => { delete ui.errors[o.id]; ws.units[o.kind] = (e.target as HTMLSelectElement).value; }) }, units.map((u) => h('option', { value: u, selected: u === unit }, u)))
      : units[0] ? h('span', { class: 'unit' }, units[0]) : null,
  ], bad !== undefined ? (o.min !== undefined && parseNumber(bad) !== undefined ? `Must be at least ${o.min}` : 'Enter a number, or arithmetic such as 30/25') : undefined);
}
export function textField(o: Common & { value: string | undefined; set: (v: string) => void; required?: boolean; type?: string; list?: string }): HTMLElement {
  const bad = ui.errors[o.id];
  const read = (e: Event) => { const v = (e.target as HTMLInputElement).value; if (o.required && !v.trim()) { show(() => { ui.errors[o.id] = v; }); return; } delete ui.errors[o.id]; change(() => o.set(v), o.id); };
  return shell(o, [h('input', { id: o.id, disabled: o.disabled, type: o.type ?? 'text', autocomplete: 'off', value: bad ?? o.value ?? '', list: o.list, 'aria-invalid': bad !== undefined && 'true', oninput: read, onblur: () => show(() => { }) })], bad !== undefined ? 'Give it a name' : undefined);
}
export function choiceField(o: Common & { value: string; options: [string, string][]; set: (v: string) => void }): HTMLElement {
  return shell(o, [h('select', { id: o.id, disabled: o.disabled, onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; change(() => o.set(v)); } }, o.options.map(([v, t]) => h('option', { value: v, selected: v === o.value }, t)))]);
}
export const tick = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).checked; change(() => set(v)); } }), h('span', {}, label, hint ? h('small', {}, hint) : null));
export const button = (text: string, onclick: () => void, cls = '', more: Record<string, unknown> = {}) => h('button', { type: 'button', class: cls, onclick, ...more }, text);
/** Asks on the button itself before anything is removed. */
export const removeButton = (id: string, text: string, go: () => void) => ui.confirm === id
  ? h('span', { class: 'actions', 'data-key': id }, button(`Yes, ${text.toLowerCase()}`, () => { ui.confirm = ''; change(go); }, 'danger'), button('Cancel', () => show(() => { ui.confirm = ''; })))
  : button(text, () => show(() => { ui.confirm = id; }), 'plain', { 'data-key': `${id}-ask` });
