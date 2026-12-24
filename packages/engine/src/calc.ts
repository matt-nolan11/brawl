import { inScope, partsIn, partMass, buildWeight, type Robot, type Build, type Subsystem, type SubsystemType, type Part } from './model.ts';
import type { Kind } from './units.ts';
import { TYPES, type CalcType } from './subsystems.ts';

export interface InputDef {
  key: string; label: string; kind: Kind | 'choice';
  hint?: string;
  /** A starting assumption. The page marks it until someone enters a value. */
  assumed?: number | string;
  options?: [string, string][];
  /** Takes its value from the spec of a part in this build, so it is entered once. */
  from?: { part: 'motor' | 'battery'; field: string };
  /** Only asked for when it matters. */
  when?: (g: Getter) => boolean;
  optional?: boolean;
  min?: number;
}
export interface MetricDef { key: string; label: string; kind: Kind; formula: string; compute: (g: Getter) => number; when?: (g: Getter) => boolean }
export interface Issue { level: 'fail' | 'warn'; text: string }
/** A reusable piece of a calculator. A subsystem type is a list of these. */
export interface Trait { inputs?: InputDef[]; metrics?: MetricDef[]; check?: (g: Getter) => (Issue | false | undefined)[] }

/** Thrown while computing when an input is blank. The page turns it into "needs motor kV". */
export class Missing extends Error { label: string; constructor(label: string) { super(`Needs ${label}`); this.label = label; } }

export interface Getter {
  (key: string): number;
  text(key: string): string;
  /** The value, or undefined when something it needs is blank. */
  opt(key: string): number | undefined;
  /** A calculator of this type in the same build. */
  of(type: SubsystemType | 'battery' | 'gyro'): Getter;
  all(type?: SubsystemType): Getter[];
  /** Mass of the robot in this build. */
  mass(): number;
  spinningMass(): number;
  classLimit(): number;
  readonly name: string; readonly type: string;
}
export interface CalcNode { id: string; name: string; type: SubsystemType | 'battery' | 'gyro'; subsystem?: Subsystem }
export type Origin = 'entered' | 'build' | 'part' | 'assumed' | 'blank';
export interface ResolvedInput { value: number | string | undefined; origin: Origin; part?: Part }

/** Evaluates every calculator of one robot in one build. Values are worked out on demand and kept. */
export class Evaluation {
  readonly robot: Robot; readonly build: Build; readonly parts: Part[]; readonly mass: number; readonly nodes: CalcNode[]; readonly limit: number;
  private getters = new Map<string, Getter>();
  constructor(robot: Robot, build: Build, limit: number) {
    this.robot = robot; this.build = build; this.limit = limit;
    this.parts = partsIn(robot, build.id);
    this.mass = buildWeight(robot, build.id).total;
    const subs = robot.subsystems.filter((s) => inScope(s.scope, build.id));
    this.nodes = subs.filter((s) => s.type !== 'other').map((s) => ({ id: s.id, name: s.name, type: s.type, subsystem: s }));
    if (subs.some((s) => s.type === 'flywheel' || (s.type === 'spinner' && this.resolve({ id: s.id, name: s.name, type: 'spinner', subsystem: s }, SPIN_AXIS).value !== 'horizontal'))) this.nodes.push({ id: 'gyro', name: 'Gyro lift', type: 'gyro' });
    this.nodes.push({ id: 'battery', name: 'Battery', type: 'battery' });
  }
  type(node: CalcNode): CalcType { return TYPES[node.type]!; }
  resolve(node: CalcNode, def: InputDef): ResolvedInput {
    const own = this.build.inputs[node.id]?.[def.key];
    if (own !== undefined && own !== '') return { value: own, origin: 'build' };
    const shared = (node.subsystem ? node.subsystem.inputs : this.robot.inputs[node.id])?.[def.key];
    if (shared !== undefined && shared !== '') return { value: shared, origin: 'entered' };
    if (def.from) {
      const { part: type, field } = def.from;
      for (const part of this.parts) {
        if (part.spec?.type !== type || (type !== 'battery' && node.subsystem && part.category !== node.subsystem.id)) continue;
        const value = (part.spec as unknown as Record<string, number | string | undefined>)[field];
        if (value !== undefined && value !== '') return { value, origin: 'part', part };
      }
    }
    return def.assumed !== undefined ? { value: def.assumed, origin: 'assumed' } : { value: undefined, origin: 'blank' };
  }
  getter(node: CalcNode): Getter {
    const kept = this.getters.get(node.id);
    if (kept) return kept;
    const type = this.type(node), memo = new Map<string, number | Missing>(), self = this;
    const input = (key: string) => type.inputs.find((i) => i.key === key);
    const read = (key: string): number => {
      const def = input(key);
      if (def) {
        const { value } = self.resolve(node, def);
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        throw new Missing(node.subsystem ? `${def.label.toLowerCase()} (${node.name})` : def.label.toLowerCase());
      }
      const metric = type.metrics.find((m) => m.key === key);
      if (!metric) throw new Error(`${node.type} has no ${key}`);
      let kept = memo.get(key);
      if (kept === undefined) {
        try { kept = metric.compute(g); if (!Number.isFinite(kept)) kept = new Missing('a value that is not zero'); }
        catch (e) { if (!(e instanceof Missing)) throw e; kept = e; }
        memo.set(key, kept);
      }
      if (kept instanceof Missing) throw kept;
      return kept;
    };
    const g = Object.assign(read, {
      text: (key: string) => String(self.resolve(node, input(key)!).value ?? ''),
      opt: (key: string) => { try { return read(key); } catch (e) { if (e instanceof Missing) return undefined; throw e; } },
      of: (t: CalcNode['type']) => { const n = self.nodes.find((x) => x.type === t); if (!n) throw new Missing(`a ${t} subsystem`); return self.getter(n); },
      all: (t?: SubsystemType) => self.nodes.filter((x) => x.subsystem && (!t || x.type === t)).map((x) => self.getter(x)),
      mass: () => { if (!(self.mass > 0)) throw new Missing('part weights'); return self.mass; },
      spinningMass: () => {
        const m = self.parts.filter((p) => p.spins && p.category === node.id).reduce((t, p) => t + partMass(p), 0);
        if (!(m > 0)) throw new Missing(`a part marked as spinning (${node.name})`);
        return m;
      },
      classLimit: () => self.limit,
      type: node.type,
    }) as unknown as Getter;
    Object.defineProperty(g, 'name', { value: node.name });
    this.getters.set(node.id, g);
    return g;
  }
  inputs(node: CalcNode): InputDef[] { const g = this.getter(node); return this.type(node).inputs.filter((i) => !i.when || i.when(g)); }
  metrics(node: CalcNode): { def: MetricDef; value?: number; needs?: string }[] {
    const g = this.getter(node);
    return this.type(node).metrics.filter((m) => !m.when || m.when(g)).map((def) => {
      try { return { def, value: g(def.key) }; } catch (e) { if (e instanceof Missing) return { def, needs: e.label }; throw e; }
    });
  }
  issues(node: CalcNode): Issue[] {
    const g = this.getter(node);
    return this.type(node).checks.flatMap((c) => { try { return c(g); } catch (e) { if (e instanceof Missing) return []; throw e; } }).filter((x): x is Issue => !!x);
  }
  node(idOrType: string): CalcNode | undefined { return this.nodes.find((n) => n.id === idOrType || n.type === idOrType); }
}
const SPIN_AXIS: InputDef = { key: 'axis', label: 'Spin axis', kind: 'choice', assumed: 'vertical-up' };
