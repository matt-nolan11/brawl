import { Evaluation, cloneEntry, exampleVert, factsOf, lineupBuild, readWorkspace, reviseLibraryPart, robotLimit, syncLibrary, writeWorkspace, type LibraryPart, type PartInfo, type Build, type Entry, type Robot, type Workspace } from '@brawl/engine';

export type Tab = 'weight' | 'calcs' | 'rules' | 'library' | 'guide';
export type Dialog = { kind: 'part'; id: string } | { kind: 'builds' } | { kind: 'subsystem'; id: string } | { kind: 'library-part'; id: string } | { kind: 'pick'; category: string };
const KEY = 'brawl.workspace';
export const ui: { tab: Tab; entry: string; robot: string; thisBuildOnly: boolean; dialog: Dialog | null; errors: Record<string, string>; search: string; confirm: string; /** The linked part whose fields are open for changes on this robot. */ unlocked: string } =
  { tab: 'weight', entry: '', robot: '', thisBuildOnly: false, dialog: null, errors: {}, search: '', confirm: '', unlocked: '' };

const fresh = (): Workspace => ({ app: 'brawl', version: 1, entries: [exampleVert()], library: [], units: {} });
export function loadWorkspace(text: string | null): Workspace {
  if (!text) return fresh();
  const loaded = readWorkspace(JSON.parse(text));
  return loaded.entries.length ? loaded : { ...loaded, entries: fresh().entries };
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
export const evaluation = (): Evaluation => new Evaluation(robot(), build(), robotLimit(entry(), robot()), ws.tolerances);

let render = () => {};
export const onRender = (fn: () => void) => { render = fn; };
const past: string[] = [], future: string[] = [];
let lastTag = '', lastTime = 0;
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;
const save = () => { try { localStorage.setItem(KEY, writeWorkspace(ws)); storageProblem = ''; } catch { storageProblem = 'This browser is not keeping your work. Save a file before you leave.'; } };
/** Everything changed while a library part is open becomes one revision. */
let opened: { id: string; facts: PartInfo; base: { revision: number; history: LibraryPart['history'] } } | null = null;
function reviseLibrary(): void {
  const d = ui.dialog, l = d?.kind === 'library-part' ? ws.library.find((x) => x.id === d.id) : undefined;
  if (!l) { opened = null; return; }
  if (opened?.id !== l.id) { opened = { id: l.id, facts: factsOf(l), base: { revision: l.revision, history: l.history } }; return; }
  reviseLibraryPart(l, opened.facts, opened.base);
}
/** Changes the workspace, saves it and redraws. Quick edits with the same tag undo as one. */
export function change(fn: () => void, tag = ''): void {
  reviseLibrary();
  const before = JSON.stringify(ws), now = Date.now();
  fn(); reviseLibrary(); syncLibrary(ws);
  if (JSON.stringify(ws) !== before) {
    if (!tag || tag !== lastTag || now - lastTime > 1500) { past.push(before); if (past.length > 80) past.shift(); }
    future.length = 0; lastTag = tag; lastTime = now; save();
  }
  render();
}
/** Changes only what is on screen. */
export const show = (fn: () => void) => { fn(); render(); };
const step = (from: string[], to: string[]) => { const s = from.pop(); if (s === undefined) return; to.push(JSON.stringify(ws)); ws = JSON.parse(s) as Workspace; ui.dialog = null; ui.errors = {}; opened = null; lastTag = ''; save(); render(); };
export const undo = () => step(past, future), redo = () => step(future, past);

export function select(e: Entry): void { ui.entry = e.id; ui.robot = e.robots[0]!.id; ui.dialog = null; ui.errors = {}; ui.thisBuildOnly = false; }
export function addEntry(e: Entry): void { const mine = distinct(e); ws.entries.push(mine); select(mine); }
/** Opening the same file twice makes a copy, not a clash. */
export const distinct = (e: Entry): Entry => (ws.entries.some((x) => x.id === e.id) ? cloneEntry(e, `${e.name} copy`) : e);
