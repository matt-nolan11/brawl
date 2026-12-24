import { FIXED_CATEGORIES, partInBuild, partMass, toGet, type Entry, type LibraryPart, type Workspace } from './model.ts';
import { FACT_LABELS, changedFacts, packEntry, syncLibrary } from './library.ts';
import { TYPES } from './subsystems.ts';
import { CLASSES, RULESETS } from './rules.ts';

/** Checks a file before it is used, so a damaged one is refused with a reason instead of half loading. */
export function readEntry(data: unknown, library: LibraryPart[] = []): Entry {
  const fail = (why: string): never => { throw new Error(`This is not a usable BRAWL file: ${why}.`); };
  const obj = (v: unknown, what: string): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail(`${what} is missing`));
  const list = (v: unknown, what: string): unknown[] => (Array.isArray(v) ? v : fail(`${what} is missing`));
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v ? v : fail(`${what} is missing`));
  const root = obj(data, 'the robot'), e = obj(root.app === 'brawl' && root.entry ? root.entry : root, 'the robot');
  text(e.id, 'its id'); text(e.name, 'its name');
  if (!RULESETS.some((r) => r.id === e.ruleset)) fail('the ruleset is not known');
  if (!CLASSES.some((c) => c.id === e.classId)) fail('the weight class is not known');
  const robots = list(e.robots, 'the robot list');
  if (!robots.length) fail('it has no robots');
  for (const r0 of robots) {
    const r = obj(r0, 'a robot'), name = text(r.name, 'a robot name'); text(r.id, 'a robot id');
    if (!['wheeled', 'shuffler', 'nontraditional', 'walker'].includes(r.locomotion as string)) fail(`${name} has unknown locomotion`);
    if (!list(r.builds, `${name}'s build list`).length) fail(`${name} has no builds`);
    for (const b of r.builds as unknown[]) { const x = obj(b, 'a build'); text(x.id, 'a build id'); text(x.name, 'a build name'); obj(x.inputs, 'build inputs'); }
    const scope = (v: unknown) => { const s = obj(v, 'a build choice'); if (typeof s.base !== 'boolean') fail('a build choice is damaged'); list(s.builds, 'a build choice'); };
    const homes = new Set<string>(FIXED_CATEGORIES.map(([id]) => id));
    for (const s0 of list(r.subsystems, `${name}'s subsystems`)) { const s = obj(s0, 'a subsystem'); homes.add(text(s.id, 'a subsystem id')); text(s.name, 'a subsystem name'); if (!(String(s.type) in TYPES)) fail(`${String(s.name)} has an unknown type`); scope(s.scope); obj(s.inputs, 'subsystem inputs'); }
    for (const p0 of list(r.parts, `${name}'s parts`)) {
      const p = obj(p0, 'a part'); text(p.id, 'a part id'); scope(p.scope);
      const link = p.library as { id?: unknown } | undefined, lib = link ? library.find((l) => l.id === link.id) : undefined, label = String(p.name ?? lib?.name ?? 'A part');
      if (link) { if (!lib) fail(`${label} links to a library part that is not in the file`); obj((link as Record<string, unknown>).changes, 'the list of part changes'); }
      else { text(p.name, 'a part name'); if (typeof p.mass !== 'number') fail(`${label} has no weight`); }
      if (typeof p.qty !== 'number') fail(`${label} has no quantity`);
      if (!homes.has(p.category as string)) fail(`${label} belongs to a category that does not exist`);
    }
    obj(r.inputs, `${name}'s inputs`);
  }
  obj(e.lineup, 'the lineup');
  return structuredClone(e) as unknown as Entry;
}
/** A saved robot carries the library parts it links to, so it opens anywhere. */
export function writeEntry(entry: Entry, library: LibraryPart[]): string {
  const used = new Set(entry.robots.flatMap((r) => r.parts.map((p) => p.library?.id)));
  return JSON.stringify({ app: 'brawl', version: 1, entry: packEntry(entry), library: library.filter((l) => used.has(l.id)) }, null, 2);
}
/** Reads a saved robot and fills in its linked parts from the library parts in the same file. */
export function readFile(data: unknown): { entry: Entry; library: LibraryPart[] } {
  const library = Array.isArray((data as { library?: unknown } | null)?.library) ? readLibrary(data) : [], entry = readEntry(data, library);
  syncLibrary({ app: 'brawl', version: 1, entries: [entry], library, units: {} });
  return { entry, library };
}
export const writeWorkspace = (ws: Workspace): string => JSON.stringify({ ...ws, entries: ws.entries.map(packEntry) });
export function readWorkspace(data: unknown): Workspace {
  const d = data as Partial<Workspace>;
  if (d?.app !== 'brawl' || !Array.isArray(d.entries)) throw new Error('This is not BRAWL data.');
  const library = readLibrary({ app: 'brawl', library: d.library ?? [] }), ws: Workspace = { app: 'brawl', version: 1, entries: d.entries.map((e) => readEntry(e, library)), library, units: d.units ?? {}, ...(d.tolerances ? { tolerances: d.tolerances } : {}) };
  syncLibrary(ws);
  return ws;
}

export function readLibrary(data: unknown): LibraryPart[] {
  const d = data as { app?: string; library?: unknown };
  if (d?.app !== 'brawl' || !Array.isArray(d.library)) throw new Error('This is not a BRAWL library file.');
  for (const p of d.library as Partial<LibraryPart>[]) if (!p || typeof p.name !== 'string' || !p.name || typeof p.mass !== 'number' || typeof p.id !== 'string' || typeof p.revision !== 'number' || !Array.isArray(p.history)) throw new Error('This library file has a part without a name, id, weight or history.');
  return structuredClone(d.library) as LibraryPart[];
}
export const writeLibrary = (library: LibraryPart[]): string => JSON.stringify({ app: 'brawl', version: 1, library }, null, 2);

/** Parts list for a spreadsheet: one row per part, one column per build. */
export function partsCsv(entry: Entry, library: LibraryPart[] = []): string {
  // A leading = + - or @ would run as a formula in a spreadsheet.
  const cell = (v: string | number | undefined) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const lib = (id?: string) => { const l = library.find((x) => x.id === id); return l ? `${l.name} (rev ${l.revision})` : ''; };
  const rows: (string | number | undefined)[][] = [];
  for (const r of entry.robots) {
    rows.push(['Robot', 'Part', 'Category', 'Quantity', 'Weight each (g)', 'Weight total (g)', 'Weight from', 'Material', 'Source', 'Link', 'Have', 'To get', 'Notes', 'Library part', 'Changed for this robot', ...r.builds.map((b) => b.name)]);
    const home = (id: string) => FIXED_CATEGORIES.find((c) => c[0] === id)?.[1] ?? r.subsystems.find((s) => s.id === id)?.name ?? '';
    const g = (kg: number) => Number((kg * 1000).toFixed(3));
    for (const p of r.parts) rows.push([r.name, p.name, home(p.category), p.qty, g(p.mass), g(partMass(p)), p.massSource, p.material, p.source, p.link, p.have ?? 0, p.enabled ? toGet(entry, r, p) : 0, p.notes, lib(p.library?.id), changedFacts(p).map((k) => FACT_LABELS[k]).join('; '), ...r.builds.map((b) => (partInBuild(r, p, b.id) ? 'x' : ''))]);
    rows.push([r.name, 'Total (g)', '', '', '', '', '', '', '', '', '', '', '', '', '', ...r.builds.map((b) => g(r.parts.filter((p) => partInBuild(r, p, b.id)).reduce((t, p) => t + partMass(p), 0)))], []);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
