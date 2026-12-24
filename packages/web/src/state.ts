import { Evaluation, cloneEntry, exampleVert, lineupBuild, readEntry, readLibrary, robotLimit, type Build, type Entry, type Robot, type Workspace } from '@brawl/engine';

export type Tab = 'weight' | 'calcs' | 'rules' | 'library' | 'guide';
export type Dialog = { kind: 'part'; id: string } | { kind: 'builds' } | { kind: 'subsystem'; id: string } | { kind: 'library-part'; id: string } | { kind: 'pick'; category: string };
const KEY = 'brawl.workspace';
export const ui: { tab: Tab; entry: string; robot: string; thisBuildOnly: boolean; dialog: Dialog | null; errors: Record<string, string>; search: string; confirm: string } =
  { tab: 'weight', entry: '', robot: '', thisBuildOnly: false, dialog: null, errors: {}, search: '', confirm: '' };

const fresh = (): Workspace => ({ app: 'brawl', version: 1, entries: [exampleVert()], library: [], units: {} });
export function loadWorkspace(text: string | null): Workspace {
  if (!text) return fresh();
  const d = JSON.parse(text) as Workspace;
  const entries = d.entries.map((e) => readEntry(e));
  return { app: 'brawl', version: 1, entries: entries.length ? entries : fresh().entries, library: readLibrary({ app: 'brawl', library: d.library ?? [] }), units: d.units ?? {} };
}
export let ws: Workspace;
export let storageProblem = '';
export function start(): void {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); ws = loadWorkspace(saved); }
  catch { ws = fresh(); if (saved) { try { localStorage.setItem(`${KEY}.damaged`, saved); } catch { /* full */ } storageProblem = 'Your saved robots could not be read, so an example is shown. The old data was kept aside.'; } }
}
export const entry = (): Entry => ws.entries.find((e) => e.id === ui.entry) ?? ws.entries[0]!;
export const robot = (): Robot => { const e = entry(); return e.robots.find((r) => r.id === ui.robot) ?? e.robots[0]!; };
export const build = (): Build => lineupBuild(entry(), robot());
export const evaluation = (): Evaluation => new Evaluation(robot(), build(), robotLimit(entry(), robot()));

let render = () => {};
export const onRender = (fn: () => void) => { render = fn; };
const past: string[] = [], future: string[] = [];
let lastTag = '', lastTime = 0;
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ws)); storageProblem = ''; } catch { storageProblem = 'This browser is not keeping your work. Save a file before you leave.'; } };
/** An edit made on the Library page is one new revision, so robots can tell their copy is older. */
let opened: { id: string; facts: string; revision: number } | null = null;
const facts = (l: object) => JSON.stringify({ ...l, revision: 0 });
function reviseLibrary(): void {
  const d = ui.dialog, l = d?.kind === 'library-part' ? ws.library.find((x) => x.id === d.id) : undefined;
  if (!l) { opened = null; return; }
  if (opened?.id !== l.id) { opened = { id: l.id, facts: facts(l), revision: l.revision }; return; }
  l.revision = opened.revision + (facts(l) === opened.facts ? 0 : 1);
}
/** Changes the workspace, saves it and redraws. Quick edits with the same tag undo as one. */
export function change(fn: () => void, tag = ''): void {
  reviseLibrary();
  const before = JSON.stringify(ws), now = Date.now();
  fn(); reviseLibrary();
  if (JSON.stringify(ws) !== before) {
    if (!tag || tag !== lastTag || now - lastTime > 1500) { past.push(before); if (past.length > 80) past.shift(); }
    future.length = 0; lastTag = tag; lastTime = now; save();
  }
  render();
}
/** Changes only what is on screen. */
export const show = (fn: () => void) => { fn(); render(); };
const step = (from: string[], to: string[]) => { const s = from.pop(); if (s === undefined) return; to.push(JSON.stringify(ws)); ws = JSON.parse(s) as Workspace; ui.dialog = null; ui.errors = {}; lastTag = ''; save(); render(); };
export const undo = () => step(past, future), redo = () => step(future, past);

export function select(e: Entry): void { ui.entry = e.id; ui.robot = e.robots[0]!.id; ui.dialog = null; ui.errors = {}; ui.thisBuildOnly = false; }
export function addEntry(e: Entry): void { const taken = ws.entries.some((x) => x.id === e.id); const mine = taken ? cloneEntry(e, `${e.name} copy`) : e; ws.entries.push(mine); select(mine); }
