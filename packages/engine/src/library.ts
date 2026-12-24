import { basisOf, newId, type Entry, type LibraryPart, type Part, type PartInfo, type Robot, type Spec, type Workspace } from './model.ts';

/**
 * A robot part is either its own, or a link to a library part.
 * A linked part stores the link and any changes made for that robot, never a copy of the library's values.
 * In memory the values are filled in from the library (`syncLibrary`). They are left out again when saving (`packPart`).
 */
export const FACTS = ['name', 'mass', 'massSource', 'material', 'source', 'link', 'notes', 'spec'] as const;
export type Fact = (typeof FACTS)[number];
type Facts = Partial<Record<Fact, unknown>>;
export const FACT_LABELS: Record<Fact, string> = { name: 'Name', mass: 'Weight', massSource: 'Weight comes from', material: 'Material', source: 'Source', link: 'Link', notes: 'Notes', spec: 'Electrical spec' };

const plain = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);
/** Key order must not make two equal specs look different. */
const stable = (v: unknown): string => (v && typeof v === 'object' ? JSON.stringify(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : JSON.stringify(v ?? null));
export const sameFact = (a: unknown, b: unknown): boolean => stable(a) === stable(b);
const put = (p: PartInfo, k: Fact, v: unknown): void => { if (v === undefined || v === null) delete (p as unknown as Facts)[k]; else (p as unknown as Facts)[k] = plain(v); };
const get = (p: PartInfo, k: Fact): unknown => (p as unknown as Facts)[k] ?? null;
export const factsOf = (p: PartInfo): PartInfo => Object.fromEntries(FACTS.filter((k) => get(p, k) !== null).map((k) => [k, plain(get(p, k))])) as unknown as PartInfo;
export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const libraryOf = (ws: Workspace, part: Part): LibraryPart | undefined => (part.library ? ws.library.find((l) => l.id === part.library!.id) : undefined);
export const changedFacts = (part: Part): Fact[] => FACTS.filter((k) => part.library?.changes[k]);

function fill(part: Part, lib: LibraryPart): void { for (const k of FACTS) { const c = part.library!.changes[k]; put(part, k, c ? c.to : get(lib, k)); } }
/** Brings every linked part up to date with the library. Runs after every edit. */
export function syncLibrary(ws: Workspace): void {
  for (const e of ws.entries) for (const r of e.robots) for (const p of r.parts) {
    if (!p.library) continue;
    const lib = libraryOf(ws, p);
    // Nothing may lose its values: a link to a missing part becomes the robot's own part.
    if (lib) fill(p, lib); else delete p.library;
  }
}
/** After editing a linked part on a robot, stores what now differs from the library, with the value it replaced. */
export function recordChanges(part: Part, lib: LibraryPart, date = today()): void {
  const link = part.library!;
  for (const k of FACTS) {
    const now = get(part, k), base = get(lib, k), old = link.changes[k];
    if (sameFact(now, base)) delete link.changes[k];
    else if (!old || !sameFact(old.to, now)) link.changes[k] = { to: plain(now), from: plain(base), date };
  }
  if (!changedFacts(part).length) delete link.reason;
}
export function resetFact(part: Part, k: Fact): void { delete part.library?.changes[k]; if (part.library && !changedFacts(part).length) delete part.library.reason; }
/** True when the library value has moved on since this robot's change was made, so the change deserves another look. */
export const outdatedChange = (part: Part, lib: LibraryPart, k: Fact): boolean => { const c = part.library?.changes[k]; return !!c && !sameFact(c.from, get(lib, k)); };

/** Writes new facts to a library part as one revision and records what changed. */
export function reviseLibraryPart(lib: LibraryPart, before: PartInfo, base: { revision: number; history: LibraryPart['history'] }, date = today()): void {
  const changes = Object.fromEntries(FACTS.filter((k) => !sameFact(get(before, k), get(lib, k))).map((k) => [k, { from: plain(get(before, k)), to: plain(get(lib, k)) }]));
  const any = Object.keys(changes).length > 0;
  lib.revision = base.revision + (any ? 1 : 0);
  lib.history = any ? [...base.history, { revision: lib.revision, date, changes }] : [...base.history];
}
export const newLibraryPart = (info: PartInfo): LibraryPart => ({ ...factsOf(info), id: newId(), revision: 1, created: today(), history: [] });
/** Saves a robot's own part as standard and links the robot to it. */
export function saveAsStandard(ws: Workspace, part: Part): LibraryPart { const lib = newLibraryPart(part); ws.library.push(lib); part.library = { id: lib.id, changes: {} }; return lib; }
/** Links an own part to an existing library part. It takes the library's name and anything it had left blank. Other values that differ stay, as flagged changes. */
export function linkPart(part: Part, lib: LibraryPart): void {
  for (const k of FACTS) if (k === 'name' || get(part, k) === null || (k === 'mass' && !(part.mass > 0))) put(part, k, get(lib, k));
  // Specs fill in value by value, so a part that only had its kV picks up the resistance and limits too.
  if (part.spec && lib.spec && part.spec.type === lib.spec.type) {
    const own = part.spec as unknown as Record<string, unknown>, theirs = lib.spec as unknown as Record<string, unknown>, basis = { ...lib.spec.basis }, merged: Record<string, unknown> = { ...plain(theirs) };
    for (const [k, v] of Object.entries(own)) if (k !== 'basis' && k !== 'type' && v !== undefined && !sameFact(v, theirs[k])) { merged[k] = v; basis[k] = basisOf(part.spec, k); }
    if (Object.keys(basis).length) merged.basis = basis;
    part.spec = merged as unknown as Spec;
  }
  part.library = { id: lib.id, changes: {} };
  recordChanges(part, lib);
}
/** Moves this robot's changes into the library, for every robot that uses the part. */
export function pushChanges(ws: Workspace, part: Part): void {
  const lib = libraryOf(ws, part);
  if (!lib || !changedFacts(part).length) return;
  const before = factsOf(lib), base = { revision: lib.revision, history: lib.history };
  for (const k of changedFacts(part)) put(lib, k, part.library!.changes[k]!.to);
  part.library = { id: lib.id, changes: {} };
  reviseLibraryPart(lib, before, base);
}
export const unlinkPart = (part: Part): void => { delete part.library; };
export function deleteLibraryPart(ws: Workspace, id: string): void { ws.library = ws.library.filter((l) => l.id !== id); for (const e of ws.entries) for (const r of e.robots) for (const p of r.parts) if (p.library?.id === id) unlinkPart(p); }
export interface Use { entry: Entry; robot: Robot; part: Part }
export const usesOf = (ws: Workspace, id: string): Use[] => ws.entries.flatMap((entry) => entry.robots.flatMap((robot) => robot.parts.filter((p) => p.library?.id === id).map((part) => ({ entry, robot, part }))));

/** The saved form of a part: a linked part keeps its link and changes, and drops the library's values. */
export function packPart(part: Part): Part { if (!part.library) return part; const p = { ...part } as Part & Facts; for (const k of FACTS) delete p[k]; return p; }
export const packEntry = (e: Entry): Entry => ({ ...e, robots: e.robots.map((r) => ({ ...r, parts: r.parts.map(packPart) })) });

/** Adds an opened robot. If your library differs from the one in the file, yours is kept and the robot's differences become flagged changes. */
export function adoptEntry(ws: Workspace, entry: Entry, fileLibrary: LibraryPart[]): { added: number; differing: number } {
  let added = 0, differing = 0;
  const seen = new Map<string, LibraryPart>();
  for (const theirs of fileLibrary) {
    const mine = ws.library.find((l) => l.id === theirs.id);
    if (!mine) { ws.library.push(theirs); added++; } else if (!sameFact(factsOf(mine), factsOf(theirs))) seen.set(theirs.id, theirs);
  }
  for (const r of entry.robots) for (const p of r.parts) {
    const theirs = p.library && seen.get(p.library.id);
    if (!theirs) continue;
    const mine = libraryOf(ws, p)!;
    fill(p, theirs); recordChanges(p, mine); p.library!.reason ??= 'Kept from the opened file';
    if (changedFacts(p).length) differing++;
  }
  ws.entries.push(entry);
  syncLibrary(ws);
  return { added, differing };
}
/** Merges a library file. A higher revision of the same part replaces yours, and robots linked to it follow. */
export function mergeLibrary(ws: Workspace, parts: LibraryPart[]): { added: number; updated: number } {
  let added = 0, updated = 0;
  for (const p of parts) { const i = ws.library.findIndex((l) => l.id === p.id); if (i < 0) { ws.library.push(p); added++; } else if (p.revision > ws.library[i]!.revision) { ws.library[i] = p; updated++; } }
  syncLibrary(ws);
  return { added, updated };
}
