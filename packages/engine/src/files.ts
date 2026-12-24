import { FIXED_CATEGORIES, partInBuild, partMass, toGet, type Entry, type LibraryPart, type Part, type PartInfo, type Workspace } from './model.ts';
import { TYPES } from './subsystems.ts';
import { CLASSES, RULESETS } from './rules.ts';

/** Checks a file before it is used, so a damaged one is refused with a reason instead of half loading. */
export function readEntry(data: unknown): Entry {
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
      const p = obj(p0, 'a part'); text(p.id, 'a part id'); text(p.name, 'a part name'); scope(p.scope);
      if (typeof p.mass !== 'number' || typeof p.qty !== 'number') fail(`${String(p.name)} has no weight or quantity`);
      if (!homes.has(p.category as string)) fail(`${String(p.name)} belongs to a category that does not exist`);
    }
    obj(r.inputs, `${name}'s inputs`);
  }
  obj(e.lineup, 'the lineup');
  return structuredClone(e) as unknown as Entry;
}
export const writeEntry = (entry: Entry): string => JSON.stringify({ app: 'brawl', version: 1, entry }, null, 2);

export function readLibrary(data: unknown): LibraryPart[] {
  const d = data as { app?: string; library?: unknown };
  if (d?.app !== 'brawl' || !Array.isArray(d.library)) throw new Error('This is not a BRAWL library file.');
  for (const p of d.library as Partial<LibraryPart>[]) if (!p || typeof p.name !== 'string' || !p.name || typeof p.mass !== 'number' || typeof p.id !== 'string') throw new Error('This library file has a part without a name, id or weight.');
  return structuredClone(d.library) as LibraryPart[];
}
export const writeLibrary = (library: LibraryPart[]): string => JSON.stringify({ app: 'brawl', version: 1, library }, null, 2);

const info = (p: PartInfo): PartInfo => JSON.parse(JSON.stringify({ name: p.name, mass: p.mass, massSource: p.massSource, material: p.material, source: p.source, link: p.link, notes: p.notes, spec: p.spec })) as PartInfo;
/** Saves a part as standard. Saving a part that came from the library makes a new revision of it. */
export function saveToLibrary(ws: Workspace, part: Part, newId: () => string): LibraryPart {
  const known = ws.library.find((l) => l.id === part.library?.id) ?? ws.library.find((l) => l.name.toLowerCase() === part.name.toLowerCase());
  if (known) {
    const same = JSON.stringify(info(known)) === JSON.stringify(info(part));
    if (!same) { for (const k of Object.keys(known)) if (k !== 'id' && k !== 'revision') delete (known as unknown as Record<string, unknown>)[k]; Object.assign(known, info(part), { revision: known.revision + 1 }); }
    part.library = { id: known.id, revision: known.revision };
    return known;
  }
  const saved: LibraryPart = { ...info(part), id: newId(), revision: 1 };
  ws.library.push(saved); part.library = { id: saved.id, revision: 1 };
  return saved;
}
/** Copies a library part's facts onto a part. The robot keeps its copy until this is called again. */
export function applyLibrary(part: Part, lib: LibraryPart): void {
  for (const k of ['material', 'source', 'link', 'notes', 'spec'] as const) delete part[k];
  Object.assign(part, info(lib), { library: { id: lib.id, revision: lib.revision } });
}
export const libraryUpdate = (ws: Workspace, part: Part): LibraryPart | undefined => { const l = ws.library.find((x) => x.id === part.library?.id); return l && l.revision > (part.library?.revision ?? 0) ? l : undefined; };

/** Parts list for a spreadsheet: one row per part, one column per build. */
export function partsCsv(entry: Entry): string {
  // A leading = + - or @ would run as a formula in a spreadsheet.
  const cell = (v: string | number | undefined) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const rows: (string | number | undefined)[][] = [];
  for (const r of entry.robots) {
    rows.push(['Robot', 'Part', 'Category', 'Quantity', 'Weight each (g)', 'Weight total (g)', 'Weight from', 'Material', 'Source', 'Link', 'Have', 'To get', 'Notes', ...r.builds.map((b) => b.name)]);
    const home = (id: string) => FIXED_CATEGORIES.find((c) => c[0] === id)?.[1] ?? r.subsystems.find((s) => s.id === id)?.name ?? '';
    const g = (kg: number) => Number((kg * 1000).toFixed(3));
    for (const p of r.parts) rows.push([r.name, p.name, home(p.category), p.qty, g(p.mass), g(partMass(p)), p.massSource, p.material, p.source, p.link, p.have ?? 0, p.enabled ? toGet(entry, r, p) : 0, p.notes, ...r.builds.map((b) => (partInBuild(r, p, b.id) ? 'x' : ''))]);
    rows.push([r.name, 'Total (g)', '', '', '', '', '', '', '', '', '', '', '', ...r.builds.map((b) => g(r.parts.filter((p) => partInBuild(r, p, b.id)).reduce((t, p) => t + partMass(p), 0)))], []);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
