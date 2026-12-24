import type { UnitPrefs } from './units.ts';

/**
 * Entry   what you register at an event: one robot, or several for a multibot
 * Robot   subsystems, parts and builds
 * Build   a named loadout. The baseline is everything that is in every build
 * Scope   the one rule that puts a part or a subsystem in a build
 */
export interface Scope {
  /** True for baseline items: in every build except those listed. False: only in those listed. */
  base: boolean;
  builds: string[];
}
export type Inputs = Record<string, number | string>;
export interface Build { id: string; name: string; /** Calculator inputs that differ in this build only, by calculator id. */ inputs: Record<string, Inputs> }

export type SubsystemType = 'drive' | 'spinner' | 'flywheel' | 'lifter' | 'flipper' | 'hammer' | 'crusher' | 'other';
export interface Subsystem { id: string; name: string; type: SubsystemType; scope: Scope; inputs: Inputs }

export type MassSource = 'estimate' | 'cad' | 'weighed';
/** Where a number came from. It decides how far results are varied. */
export type Basis = 'datasheet' | 'estimate' | 'measured';
type Sourced = { basis?: Record<string, Basis> };
/** A motor's own properties. Current is motor (phase) current and resistance is between two leads. */
export type MotorSpec = Sourced & { type: 'motor'; kv?: number; resistance?: number; noLoadCurrent?: number; maxCurrent?: number };
/** What the controller adds: its own current limit and resistance. Kept apart so a motor can be paired with any ESC. */
export type EscSpec = Sourced & { type: 'esc'; maxCurrent?: number; resistance?: number };
export type BatterySpec = Sourced & { type: 'battery'; cells?: number; chemistry?: string; capacity?: number; cRating?: number; resistance?: number };
/** A kV printed on a motor is the maker's figure unless someone says otherwise. Anything else counts as an estimate until its source is given. */
export const basisOf = (spec: Spec, field: string): Basis => spec.basis?.[field] ?? (field === 'kv' ? 'datasheet' : 'estimate');
export type Spec = MotorSpec | EscSpec | BatterySpec;
/** What a part is, wherever it is used. */
export interface PartInfo {
  name: string; mass: number; massSource: MassSource;
  material?: string; source?: string; link?: string; notes?: string; spec?: Spec;
}
type FactName = keyof PartInfo;
export interface LibraryPart extends PartInfo {
  id: string; revision: number; created: string;
  /** Every later edit: what it was and what it became. */
  history: { revision: number; date: string; changes: Partial<Record<FactName, { from: unknown; to: unknown }>> }[];
}
/** A robot's link to a library part. Only what this robot does differently is stored, beside the library value it replaced. */
export interface LibraryLink { id: string; changes: Partial<Record<FactName, { to: unknown; from: unknown; date: string }>>; reason?: string }
export interface Part extends PartInfo {
  id: string;
  /** structure, armor, electronics or a subsystem id. Each part has one home, so totals add up. */
  category: string;
  qty: number; enabled: boolean; scope: Scope;
  /** Turns with the weapon or flywheel, so it counts toward spinning mass. */
  spins?: boolean;
  have?: number;
  library?: LibraryLink;
}
export type Locomotion = 'wheeled' | 'shuffler' | 'nontraditional' | 'walker';
export interface Robot {
  id: string; name: string; locomotion: Locomotion;
  subsystems: Subsystem[]; parts: Part[]; builds: Build[];
  /** Inputs of the calculators every robot has: battery and gyro. */
  inputs: Record<string, Inputs>;
}
export interface Entry {
  id: string; name: string; ruleset: string; classId: string; robots: Robot[];
  /** Which build each robot runs, by robot id. */
  lineup: Record<string, string>;
  multibotBonus: boolean;
  /** Limits an event sets itself. */
  limitOverride?: number; tipSpeedLimit?: number;
  copies: number;
}
/** How far a value may be off, as a fraction. `assumed` is for BRAWL's own starting values. */
export type Tolerances = Record<Basis | 'assumed', number>;
export const TOLERANCES: Tolerances = { measured: 0.03, datasheet: 0.1, estimate: 0.25, assumed: 0.25 };
export interface Workspace { app: 'brawl'; version: 1; entries: Entry[]; library: LibraryPart[]; units: UnitPrefs; tolerances?: Tolerances }

export const FIXED_CATEGORIES = [['structure', 'Structure'], ['armor', 'Armor'], ['electronics', 'Electronics']] as const;
export const WEAPONS: SubsystemType[] = ['spinner', 'lifter', 'flipper', 'hammer', 'crusher'];

let counter = 0;
export const newId = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const baseline = (): Scope => ({ base: true, builds: [] });
export const only = (...builds: string[]): Scope => ({ base: false, builds });

export const inScope = (scope: Scope, buildId: string): boolean => scope.base !== scope.builds.includes(buildId);
export const subsystemsIn = (robot: Robot, buildId: string): Subsystem[] => robot.subsystems.filter((s) => inScope(s.scope, buildId));
/** A part is in a build when its own scope says so and, for a subsystem part, that subsystem is in the build too. */
export function partInBuild(robot: Robot, part: Part, buildId: string): boolean {
  if (!part.enabled || !inScope(part.scope, buildId)) return false;
  const home = robot.subsystems.find((s) => s.id === part.category);
  return !home || inScope(home.scope, buildId);
}
export const partsIn = (robot: Robot, buildId: string): Part[] => robot.parts.filter((p) => partInBuild(robot, p, buildId));
export const partMass = (p: Part): number => p.mass * p.qty;

export interface WeightLine { id: string; name: string; mass: number }
export interface BuildWeight { total: number; categories: WeightLine[]; /** Mass that is only an estimate, or from CAD. */ estimated: number; cad: number; unknown: Part[] }
export function buildWeight(robot: Robot, buildId: string): BuildWeight {
  const parts = partsIn(robot, buildId), sum = (list: Part[]) => list.reduce((t, p) => t + partMass(p), 0);
  const homes: [string, string][] = [...FIXED_CATEGORIES.map(([id, name]): [string, string] => [id, name]), ...subsystemsIn(robot, buildId).map((s): [string, string] => [s.id, s.name])];
  return {
    total: sum(parts),
    categories: homes.map(([id, name]) => ({ id, name, mass: sum(parts.filter((p) => p.category === id)) })),
    estimated: sum(parts.filter((p) => p.massSource === 'estimate')), cad: sum(parts.filter((p) => p.massSource === 'cad')),
    unknown: parts.filter((p) => !(p.mass > 0)),
  };
}
export const lineupBuild = (entry: Entry, robot: Robot): Build => robot.builds.find((b) => b.id === entry.lineup[robot.id]) ?? robot.builds[0]!;

/** Rows for the same thing share one stock: the same library part, or the same name and weight. */
export const samePart = (a: Part, b: Part): boolean => (a.library || b.library ? a.library?.id === b.library?.id : a.name === b.name && a.mass === b.mass);
/** How many to buy. */
export function toGet(entry: Entry, robot: Robot, part: Part): number {
  const same = robot.parts.filter((p) => p.enabled && samePart(p, part));
  const need = same.reduce((t, p) => t + p.qty, 0) * entry.copies, have = Math.max(0, ...same.map((p) => p.have ?? 0));
  return Math.max(0, need - have);
}

export const newBuild = (name: string): Build => ({ id: newId(), name, inputs: {} });
export function newRobot(name: string): Robot {
  return { id: newId(), name, locomotion: 'wheeled', subsystems: [{ id: newId(), name: 'Drive', type: 'drive', scope: baseline(), inputs: {} }], parts: [], builds: [newBuild('Standard')], inputs: {} };
}
export function newEntry(name: string, classId = '3lb', ruleset = 'sparc'): Entry {
  return { id: newId(), name, ruleset, classId, robots: [newRobot(name)], lineup: {}, multibotBonus: false, copies: 1 };
}
/** Fresh ids throughout, so a copy never shares state with its original. */
export function cloneEntry(entry: Entry, name: string): Entry {
  let text = JSON.stringify(entry);
  const ids = [entry.id, ...entry.robots.flatMap((r) => [r.id, ...r.builds.map((b) => b.id), ...r.subsystems.map((s) => s.id), ...r.parts.map((p) => p.id)])];
  for (const id of ids) text = text.replaceAll(JSON.stringify(id), JSON.stringify(newId()));
  return { ...JSON.parse(text) as Entry, name };
}
export function removeBuild(robot: Robot, buildId: string): void {
  robot.builds = robot.builds.filter((b) => b.id !== buildId);
  for (const x of [...robot.parts, ...robot.subsystems]) x.scope.builds = x.scope.builds.filter((b) => b !== buildId);
}
/** Copies a build by giving it the same scope everywhere the original has one. */
export function duplicateBuild(robot: Robot, buildId: string, name: string): Build {
  const from = robot.builds.find((b) => b.id === buildId)!, copy: Build = { ...structuredClone(from), id: newId(), name };
  robot.builds.push(copy);
  for (const x of [...robot.parts, ...robot.subsystems]) if (x.scope.builds.includes(buildId)) x.scope.builds.push(copy.id);
  return copy;
}
