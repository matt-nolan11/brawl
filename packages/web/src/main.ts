import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-500.css';
import '@fontsource/ibm-plex-sans-condensed/latin-700.css';
import './style.css';
import { buildWeight, classOf, cloneEntry, exampleMultibot, exampleVert, lineupBuild, newEntry, partsCsv, readFile, readLibrary, adoptEntry, mergeLibrary, robotLimit, round, rulesetOf, writeEntry, writeLibrary } from '@brawl/engine';
import { h, morph, type Child } from './dom.ts';
import { addEntry, build, canRedo, canUndo, change, distinct, entry, onRender, redo, robot, select, show, start, storageProblem, ui, undo, ws, type Tab } from './state.ts';
import { button } from './fields.ts';
import { buildsDialog, marginText, massText, meter, partDialog, pickDialog, subsystemDialog, weightView } from './weight.ts';
import { calcsView } from './calcs.ts';
import { guideView, libraryDialog, libraryView, rulesView } from './pages.ts';

const app = document.getElementById('app')!, dialog = document.getElementById('dialog') as HTMLDialogElement, file = document.getElementById('file') as HTMLInputElement;
const TABS: [Tab, string][] = [['weight', 'Weight'], ['calcs', 'Calculators'], ['rules', 'Rules'], ['library', 'Library'], ['guide', 'Guide']];
let message = '', timer = 0;
const say = (text: string) => { message = text; clearTimeout(timer); timer = window.setTimeout(() => { message = ''; render(); }, 6000); render(); };
function download(name: string, text: string, type: string): void {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const slug = (s: string) => s.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'robot';
file.addEventListener('change', async () => {
  const f = file.files?.[0]; file.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text()) as { library?: unknown; entry?: unknown };
    if (data && Array.isArray(data.library) && !data.entry) {
      const parts = readLibrary(data); let n = { added: 0, updated: 0 };
      change(() => { n = mergeLibrary(ws, parts); ui.tab = 'library'; });
      say(`Library: ${n.added} added, ${n.updated} updated. Linked robots follow.`);
    } else {
      const { entry: opened, library } = readFile(data), e = distinct(opened); let n = { added: 0, differing: 0 };
      change(() => { n = adoptEntry(ws, e, library); select(e); });
      say(`Opened ${e.name}.${n.added ? ` ${n.added} library ${n.added === 1 ? 'part' : 'parts'} added.` : ''}${n.differing ? ` ${n.differing} ${n.differing === 1 ? 'part differs' : 'parts differ'} from your library and ${n.differing === 1 ? 'is' : 'are'} flagged.` : ''}`);
    }
  } catch (e) { say(e instanceof SyntaxError ? 'That file is not a BRAWL file.' : (e as Error).message); }
});

function menu(): HTMLElement {
  const e = entry(), act = (text: string, fn: () => void, more = {}) => button(text, () => { document.querySelector<HTMLDetailsElement>('.menu')!.open = false; fn(); }, '', more);
  return h('details', { class: 'menu', 'data-key': 'menu' }, h('summary', {}, 'File'), h('div', { class: 'sheet' },
    act('New robot', () => change(() => { addEntry(newEntry('New robot')); ui.tab = 'rules'; })), act('Duplicate this robot', () => change(() => addEntry(cloneEntry(e, `${e.name} copy`)))), act('Open file', () => file.click()), act('Save file', () => download(`${slug(e.name)}.brawl.json`, writeEntry(e, ws.library), 'application/json')), act('Export parts list (CSV)', () => download(`${slug(e.name)}-parts.csv`, `\ufeff${partsCsv(e, ws.library)}`, 'text/csv')),
    act('Delete this robot', () => { if (ws.entries.length === 1) { change(() => { ws.entries = [newEntry('New robot')]; select(ws.entries[0]!); }); } else change(() => { ws.entries = ws.entries.filter((x) => x !== e); select(ws.entries[0]!); }); say(`Deleted ${e.name}. Undo brings it back.`); }),
    h('h2', {}, 'Examples'), act('Vertical spinner', () => change(() => addEntry(exampleVert()))), act('Multibot', () => change(() => addEntry(exampleMultibot())))));
}
function bench(): HTMLElement {
  const e = entry(), r = robot(), b = build(), w = buildWeight(r, b.id), limit = robotLimit(e, r), over = w.total > limit + 1e-9;
  return h('section', { class: 'bench', 'data-key': 'bench', 'aria-label': 'Selected build' },
    h('p', { class: 'quiet' }, `${classOf(e).label}, ${rulesetOf(e).name}`),
    e.robots.length > 1 && h('div', { class: 'chips', role: 'group', 'aria-label': 'Robot' }, e.robots.map((x) => h('button', { type: 'button', 'data-key': x.id, 'aria-pressed': String(x === r), onclick: () => show(() => { ui.robot = x.id; }) }, x.name, h('small', {}, massText(buildWeight(x, lineupBuild(e, x).id).total))))),
    h('div', { class: 'chips builds', role: 'group', 'aria-label': 'Build' }, r.builds.map((x) => h('button', { type: 'button', 'data-key': x.id, 'aria-pressed': String(x === b), onclick: () => change(() => { e.lineup[r.id] = x.id; }) }, x.name))),
    h('div', { class: 'reading' }, h('strong', {}, massText(w.total)), h('span', { class: over ? 'fail' : 'pass' }, marginText(limit, w.total)), h('span', { class: 'quiet' }, `limit ${massText(limit)}${(ws.units.mass ?? 'g') === 'g' ? `, ${round(limit / 0.45359237)} lb` : ''}`)), meter(limit, w.categories, true));
}
function dialogContent(): [string, Child[]] | null {
  const d = ui.dialog;
  return !d ? null : d.kind === 'part' ? partDialog(d.id) : d.kind === 'pick' ? pickDialog(d.category) : d.kind === 'builds' ? buildsDialog() : d.kind === 'subsystem' ? subsystemDialog(d.id) : libraryDialog(d.id);
}
let shownDialog = '';
// Removing a focused field fires its blur handler, which asks for another redraw. That one waits its turn.
let drawing = false, again = false;
function render(): void {
  if (drawing) { again = true; return; }
  drawing = true;
  try { draw(); } finally { drawing = false; }
  if (again) { again = false; queueMicrotask(render); }
}
function draw(): void {
  const e = entry(), body = ui.tab === 'weight' ? weightView() : ui.tab === 'calcs' ? calcsView() : ui.tab === 'rules' ? rulesView() : ui.tab === 'library' ? libraryView({ open: () => file.click(), save: () => download('brawl-library.json', writeLibrary(ws.library), 'application/json') }) : guideView();
  morph(app, h('div', { id: 'app' },
    h('header', { class: 'bar' }, h('span', { class: 'brand' }, 'BRAWL'),
      h('div', { class: 'tools' }, h('select', { class: 'which', 'aria-label': 'Robot or multibot', onchange: (ev: Event) => { const id = (ev.target as HTMLSelectElement).value; show(() => select(ws.entries.find((x) => x.id === id)!)); } }, ws.entries.map((x) => h('option', { value: x.id, selected: x === e }, x.name))),
        button('↶', undo, 'icon', { 'aria-label': 'Undo', disabled: !canUndo() }), button('↷', redo, 'icon', { 'aria-label': 'Redo', disabled: !canRedo() }), menu()),
      h('nav', { class: 'tabs', 'aria-label': 'Pages' }, TABS.map(([id, t]) => h('button', { type: 'button', 'aria-current': ui.tab === id && 'page', onclick: () => { show(() => { ui.tab = id; ui.search = ''; }); scrollTo(0, 0); } }, t)))),
    storageProblem ? h('p', { class: 'note banner', 'data-key': 'storage' }, storageProblem) : null,
    h('main', {}, ['weight', 'calcs'].includes(ui.tab) ? bench() : null, h('div', { class: 'page', 'data-key': `page-${ui.tab}` }, body)),
    h('footer', { 'data-key': 'foot' }, h('p', {}, 'Bot Rules, Analysis, Weights & Loadouts'), h('p', {}, 'Robots stay in this browser. Save a file to keep a copy. ', h('a', { href: 'https://github.com/matt-nolan11/brawl' }, 'Code on GitHub'))),
    h('p', { class: 'toast', role: 'status', 'data-key': 'toast', hidden: !message }, message)));
  const d = dialogContent(), id = ui.dialog ? JSON.stringify(ui.dialog) : '';
  if (!d) { if (dialog.open) dialog.close(); ui.dialog = null; shownDialog = ''; return; }
  const content = h('dialog', { id: 'dialog', 'aria-labelledby': 'dialog-title', open: dialog.open || undefined }, h('div', { class: 'dialog-head', 'data-key': `${id}-head` }, h('h2', { id: 'dialog-title' }, d[0]), button('Done', () => dialog.close(), '')), h('div', { class: 'dialog-body', 'data-key': id }, d[1]));
  morph(dialog, content);
  if (!dialog.open) dialog.showModal();
  if (id !== shownDialog) { shownDialog = id; const name = ui.dialog!.kind === 'part' || ui.dialog!.kind === 'library-part' ? dialog.querySelector<HTMLInputElement>('input') : dialog.querySelector<HTMLInputElement>('input[autofocus]'); if (name && (name.hasAttribute('autofocus') || name.value === 'New part')) { name.focus(); name.select(); } }
}
dialog.addEventListener('close', () => { if (ui.dialog) show(() => { ui.dialog = null; ui.confirm = ''; ui.unlocked = ''; }); });
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
document.addEventListener('click', (e) => { const m = document.querySelector<HTMLDetailsElement>('.menu'); if (m?.open && !m.contains(e.target as Node)) m.open = false; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { const m = document.querySelector<HTMLDetailsElement>('.menu'); if (m?.open) { m.open = false; m.querySelector('summary')!.focus(); } }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as Element).closest('input, textarea')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
});
start(); ui.entry = ws.entries[0]!.id; onRender(render); render();
