import { inScope, partsIn, partMass, buildWeight, basisOf, TOLERANCES, type Basis, type Tolerances, type Robot, type Build, type Subsystem, type SubsystemType, type Part } from './model.ts';
import type { Kind } from './units.ts';
import { TYPES, type CalcType } from './subsystems.ts';

export interface InputDef {
  key: string; label: string; kind: Kind | 'choice' | 'part';
  /** For kind `part`: which spec the chosen part must have. */
  pick?: 'motor' | 'esc';
  hint?: string;
  /** A starting assumption. The page marks it until someone enters a value. */
  assumed?: number | string;
  options?: [string, string][];
  /** Takes its value from the spec of a part in this build, so it is entered once. */
  from?: { part: 'motor' | 'esc' | 'battery'; field: string };
  /** The assumed value is a guess at something physical, so results are varied by it. */
  guess?: boolean;
  /** Only asked for when it matters. */
  when?: (g: Getter) => boolean;
  optional?: boolean;
  min?: number;
}
export interface MetricDef { key: string; label: string; kind: Kind; formula: string; compute: (g: Getter) => number; /** What stops this result from being better, in words. */ limitedBy?: (g: Getter) => string | undefined; when?: (g: Getter) => boolean }
export interface Issue { level: 'fail' | 'warn' | 'note'; text: string }
/** A reusable piece of a calculator. A subsystem type is a list of these. */
export interface Trait { inputs?: InputDef[]; metrics?: MetricDef[]; check?: (g: Getter) => (Issue | false | undefined)[] }

/** A label inside a sentence: keeps kV, MOI and ESC as written. */
export const inWords = (label: string): string => (/^[A-Z][a-z]/.test(label) || /^[A-Z] /.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label);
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
/** One input moved off its value, to see how much a result depends on it. */
interface Shift { id: string; by: number }
export interface Range { low: number; high: number; /** The worst case has no answer, such as a motor that cannot start the load. */ open: boolean; most?: string }

/** Evaluates every calculator of one robot in one build. Values are worked out on demand and kept. */
export class Evaluation {
  readonly robot: Robot; readonly build: Build; readonly parts: Part[]; readonly mass: number; readonly nodes: CalcNode[]; readonly limit: number; readonly tolerances: Tolerances;
  private getters = new Map<string, Getter>();
  private shift: Shift | undefined;
  private shifted = new Map<string, Evaluation>();
  /** Inputs read while working out each metric, by node and metric. */
  private reads = new Map<string, Set<string>>();
  private tracing: Set<string>[] = [];
  constructor(robot: Robot, build: Build, limit: number, tolerances: Tolerances = TOLERANCES, shift?: Shift) {
    this.tolerances = tolerances; this.shift = shift;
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
      const { part: type, field } = def.from, parts = type === 'battery' ? this.parts.filter((p) => p.spec?.type === 'battery') : [this.chosen(node, type)];
      for (const part of parts) {
        const value = field === 'qty' ? part?.qty : (part?.spec as unknown as Record<string, number | string | undefined> | undefined)?.[field];
        if (part && value !== undefined && value !== '') return { value, origin: 'part', part };
      }
    }
    return def.assumed !== undefined ? { value: def.assumed, origin: 'assumed' } : { value: undefined, origin: 'blank' };
  }
  /** Parts in this build that could be this subsystem's motor or ESC, its own first. */
  candidates(node: CalcNode, type: 'motor' | 'esc'): Part[] { return this.parts.filter((p) => p.spec?.type === type).sort((a, b) => Number(b.category === node.id) - Number(a.category === node.id)); }
  /** The motor or ESC tied to a subsystem: the one picked, or for motors the first one in the subsystem. */
  chosen(node: CalcNode, type: 'motor' | 'esc'): Part | undefined {
    const def = this.type(node).inputs.find((i) => i.pick === type), id = def && this.resolve(node, def).value, list = this.candidates(node, type);
    return list.find((p) => p.id === id) ?? (type === 'motor' ? list.find((p) => p.category === node.id) : undefined);
  }
  /** How far an input may be off. Values typed into a calculator are taken as given. */
  doubt(node: CalcNode, def: InputDef): { basis: Basis | 'assumed'; by: number } | undefined {
    const r = this.resolve(node, def);
    if (typeof r.value !== 'number' || r.value === 0) return undefined;
    if (r.origin === 'assumed') return def.guess ? { basis: 'assumed', by: this.tolerances.assumed } : undefined;
    if (r.origin !== 'part' || !def.from || !['kv', 'resistance', 'noLoadCurrent', 'maxCurrent'].includes(def.from.field)) return undefined;
    const basis = basisOf(r.part!.spec!, def.from.field);
    return { basis, by: this.tolerances[basis] };
  }
  /** Moves each uncertain input up and down on its own, and combines the effects as independent errors. */
  range(node: CalcNode, key: string): Range | undefined {
    const value = this.getter(node).opt(key);
    if (value === undefined) return undefined;
    let up = 0, down = 0, open = false, most: string | undefined, worst = 0;
    for (const id of this.reads.get(`${node.id}|${key}`) ?? []) {
      const [nodeId, k] = id.split('|') as [string, string], n = this.nodes.find((x) => x.id === nodeId)!, def = this.type(n).inputs.find((i) => i.key === k)!, doubt = this.doubt(n, def);
      if (!doubt) continue;
      const moved = [doubt.by, -doubt.by].map((by) => {
        const name = `${id}|${by}`;
        let ev = this.shifted.get(name);
        if (!ev) this.shifted.set(name, ev = new Evaluation(this.robot, this.build, this.limit, this.tolerances, { id, by }));
        const v = ev.getter(ev.nodes.find((x) => x.id === node.id)!).opt(key);
        if (v === undefined) { open = true; return 0; }
        return v - value;
      });
      const hi = Math.max(0, ...moved), lo = Math.min(0, ...moved);
      up += hi * hi; down += lo * lo;
      if (hi - lo > worst) { worst = hi - lo; most = `${inWords(def.label)}${nodeId === node.id ? '' : ` (${n.name})`}`; }
    }
    const high = value + Math.sqrt(up), low = value - Math.sqrt(down);
    return !open && (high - low) < 0.02 * Math.abs(value) ? undefined : { low: value >= 0 ? Math.max(0, low) : low, high, open, ...(most ? { most } : {}) };
  }
  getter(node: CalcNode): Getter {
    const kept = this.getters.get(node.id);
    if (kept) return kept;
    const type = this.type(node), memo = new Map<string, number | Missing>(), self = this;
    const input = (key: string) => type.inputs.find((i) => i.key === key);
    const read = (key: string): number => {
      const def = input(key);
      if (def) {
        const { value } = self.resolve(node, def), id = `${node.id}|${key}`;
        self.tracing.at(-1)?.add(id);
        if (typeof value === 'number' && Number.isFinite(value)) {
          if (self.shift?.id !== id) return value;
          const moved = value * (1 + self.shift.by);
          return def.kind === 'percent' ? Math.min(1, moved) : moved;
        }
        throw new Missing(node.subsystem ? `${inWords(def.label)} (${node.name})` : inWords(def.label));
      }
      const metric = type.metrics.find((m) => m.key === key);
      if (!metric) throw new Error(`${node.type} has no ${key}`);
      let kept = memo.get(key);
      if (kept === undefined) {
        const seen = new Set<string>();
        self.tracing.push(seen); self.reads.set(`${node.id}|${key}`, seen);
        try { kept = metric.compute(g); if (!Number.isFinite(kept)) kept = new Missing('a value that is not zero'); }
        catch (e) { if (!(e instanceof Missing)) throw e; kept = e; }
        finally { self.tracing.pop(); }
        memo.set(key, kept);
      }
      const above = self.tracing.at(-1);
      if (above) for (const id of self.reads.get(`${node.id}|${key}`) ?? []) above.add(id);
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
  limitedBy(node: CalcNode, def: MetricDef): string | undefined { try { return def.limitedBy?.(this.getter(node)); } catch (e) { if (e instanceof Missing) return undefined; throw e; } }
  issues(node: CalcNode): Issue[] {
    const g = this.getter(node);
    return this.type(node).checks.flatMap((c) => { try { return c(g); } catch (e) { if (e instanceof Missing) return []; throw e; } }).filter((x): x is Issue => !!x).sort((a, b) => ['fail', 'warn', 'note'].indexOf(a.level) - ['fail', 'warn', 'note'].indexOf(b.level));
  }
  node(idOrType: string): CalcNode | undefined { return this.nodes.find((n) => n.id === idOrType || n.type === idOrType); }
}
const SPIN_AXIS: InputDef = { key: 'axis', label: 'Spin axis', kind: 'choice', assumed: 'vertical-up' };
