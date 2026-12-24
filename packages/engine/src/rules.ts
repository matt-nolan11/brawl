import { WEAPONS, buildWeight, inScope, lineupBuild, partMass, partsIn, subsystemsIn, type Build, type Entry, type Locomotion, type Robot } from './model.ts';
import { Evaluation, type Issue } from './calc.ts';

const LB = 0.45359237;
export interface WeightClass { id: string; label: string; short: string; limit: number; plastic?: boolean }
export const CLASSES: WeightClass[] = [
  { id: '150g', label: '150 g fairyweight', short: '150 g', limit: 0.15 },
  { id: '1lb', label: '1 lb antweight', short: '1 lb', limit: LB },
  { id: '1lb-plastic', label: '1 lb plastic antweight', short: '1 lb plastic', limit: LB, plastic: true },
  { id: '3lb', label: '3 lb beetleweight', short: '3 lb', limit: 3 * LB },
  { id: '12lb', label: '12 lb hobbyweight', short: '12 lb', limit: 12 * LB },
  { id: '30lb', label: '30 lb featherweight', short: '30 lb', limit: 30 * LB },
  { id: '250lb', label: '250 lb heavyweight', short: '250 lb', limit: 250 * LB },
];
export const LOCOMOTION: [Locomotion, string][] = [['wheeled', 'Wheels or tracks'], ['shuffler', 'Shuffler'], ['nontraditional', 'Other non-traditional'], ['walker', 'True walker']];

export interface Ruleset {
  id: string; name: string; version: string; checked: string; classes: string[];
  links: { label: string; url: string }[];
  /** Weight limit for one robot with this locomotion. */
  limit: (base: number, loco: Locomotion) => number;
  /** Class limits per robot when a multibot takes the weight bonus, by number of robots. */
  segments?: Record<string, Record<number, number>>;
  maxRobots?: number;
  multibotNote: string; locomotionNote?: string;
  nominalVoltage: number; tipSpeed?: { limit: number; label: string; level: Issue['level'] };
  everyRobotArmed?: boolean; moduleShare?: number; walkerMultibot?: boolean;
  notes: string[];
}
const pounds = (...n: number[]): Record<number, number> => Object.fromEntries(n.map((v, i) => [i + 2, v * LB]));
export const RULESETS: Ruleset[] = [
  {
    id: 'sparc', name: 'SPARC', version: '1.6 (September 2025)', checked: 'December 2026', classes: ['150g', '1lb', '1lb-plastic', '3lb', '12lb', '30lb', '250lb'],
    links: [{ label: 'SPARC Robot Construction Specifications v1.6', url: 'https://sparc.tools/SPARC_Robot_Construction_Specifications_v1.6.pdf' }],
    limit: (base, loco) => base * { wheeled: 1, shuffler: 1.25, nontraditional: 1.5, walker: 2 }[loco],
    multibotNote: 'SPARC 1.6 has no multibot rules, so BRAWL holds all your robots to one shared class limit. Ask the organizer, and set an event limit if theirs differs.',
    nominalVoltage: 48,
    notes: ['Shufflers get 1.25×, other non-traditional locomotion 1.5× and walkers 2× the class limit.', 'Events often change SPARC rules. Check your event’s page.'],
  },
  {
    id: 'nhrl', name: 'NHRL', version: 'Open Rules 2026', checked: 'December 2026', classes: ['3lb', '12lb', '30lb'],
    links: [{ label: 'NHRL Open Rules', url: 'https://wiki.nhrl.io/wiki/NHRL_Rules' }],
    limit: (base, loco) => base * { wheeled: 1, shuffler: 1.5, nontraditional: 1.5, walker: 2 }[loco],
    segments: { '3lb': pounds(2, 1.33, 1), '12lb': pounds(8, 5.33, 4), '30lb': pounds(20, 13.33, 10) }, maxRobots: 4,
    multibotNote: 'With the multibot bonus, each robot has its own fixed limit and unused weight cannot move to another robot. Without it, split the class limit however you like.',
    locomotionNote: 'NHRL has one non-traditional bonus, so shufflers and other types get the same allowance. True walkers need approval before registration.',
    nominalVoltage: 75, tipSpeed: { limit: 300 * 0.44704, label: '300 mph', level: 'warn' }, everyRobotArmed: true, moduleShare: 0.5,
    notes: ['Take the locomotion bonus or the multibot bonus, not both.', 'A swappable weapon module can weigh at most half of the robot’s maximum weight.', 'Every robot in a multibot needs its own active weapon.', 'Declare bonuses before the event. They cannot change during it.'],
  },
  {
    id: 'battlebots', name: 'BattleBots', version: '2022.0', checked: 'December 2026', classes: ['250lb'],
    links: [{ label: 'BattleBots Design Rules 2022.0', url: 'https://battlebots.com/wp-content/uploads/2022/09/BattleBots-Design-Rules.2022.0.pdf' }],
    limit: (base, loco) => (loco === 'walker' ? base * 2 : base),
    multibotNote: 'All robots together share the 250 lb limit. A walker cannot be part of a multibot.',
    locomotionNote: 'Shufflers and other non-wheeled robots may get extra weight, up to 500 lb, only by agreement. Set an event limit if yours was approved.',
    nominalVoltage: 60, tipSpeed: { limit: 370 * 0.3048, label: '370 ft/s', level: 'fail' }, everyRobotArmed: true, walkerMultibot: false,
    notes: ['This is the newest edition found. Confirm the current one with BattleBots.', 'The limit applies in every weapon configuration.', 'One unarmed minibot is allowed per match.'],
  },
];
export const rulesetOf = (entry: Entry): Ruleset => RULESETS.find((r) => r.id === entry.ruleset) ?? RULESETS[0]!;
export const classOf = (entry: Entry): WeightClass => CLASSES.find((c) => c.id === entry.classId) ?? CLASSES[3]!;
export const rulesetsFor = (classId: string): Ruleset[] => RULESETS.filter((r) => r.classes.includes(classId));

/** The multibot bonus counts only where the ruleset has one for this many robots. */
export const usesSegments = (entry: Entry): boolean => entry.multibotBonus && entry.robots.length > 1 && !!rulesetOf(entry).segments?.[entry.classId]?.[entry.robots.length];
/** Limit for the whole entry in its current lineup. */
export function entryLimit(entry: Entry): number {
  if (entry.limitOverride) return entry.limitOverride;
  const rules = rulesetOf(entry), base = classOf(entry).limit;
  if (usesSegments(entry)) return rules.segments![entry.classId]![entry.robots.length]! * entry.robots.length;
  // Every robot must qualify, so the entry gets the smallest allowance among its robots.
  return Math.min(...entry.robots.map((r) => rules.limit(base, r.locomotion)));
}
/** What this robot may weigh: its own cap, or whatever the rest of the lineup leaves. */
export function robotLimit(entry: Entry, robot: Robot): number {
  if (usesSegments(entry) && !entry.limitOverride) return rulesetOf(entry).segments![entry.classId]![entry.robots.length]!;
  return entryLimit(entry) - entry.robots.filter((r) => r !== robot).reduce((t, r) => t + buildWeight(r, lineupBuild(entry, r).id).total, 0);
}

export interface Check { level: 'pass' | 'fail' | 'warn'; text: string; detail?: string }
const PLASTICS = /\b(pla|petg?|abs|asa)\b/i, FILLED = /carbon|glass|kevlar|flex|[-\s](cf|gf)\b/i;
const HARDWARE = /screw|bolt|nut|insert|standoff|washer|spacer|magnet|bearing|shaft|motor|wheel|tire|switch|connector/i;
/** `lb` or `g`, whichever suits the class. */
export const weightText = (kg: number): string => (Math.abs(kg) < 1.5 * LB ? `${(kg * 1000).toFixed(1)} g` : Math.abs(kg) < 5 ? `${(kg * 1000).toFixed(1)} g (${(kg / LB).toFixed(3)} lb)` : `${(kg / LB).toFixed(2)} lb`);

/** Every rule BRAWL can check, for the lineup as chosen. */
export function weighIn(entry: Entry): Check[] {
  const rules = rulesetOf(entry), cls = classOf(entry), out: Check[] = [], many = entry.robots.length > 1;
  const add = (level: Check['level'], text: string, detail?: string) => out.push({ level, text, ...(detail ? { detail } : {}) });
  if (!rules.classes.includes(entry.classId)) add('fail', `${rules.name} does not run the ${cls.label} class.`);

  const running = entry.robots.map((robot) => ({ robot, build: lineupBuild(entry, robot) }));
  const weights = running.map((x) => buildWeight(x.robot, x.build.id)), total = weights.reduce((t, w) => t + w.total, 0), limit = entryLimit(entry);
  if (usesSegments(entry) && !entry.limitOverride) running.forEach(({ robot, build }, i) => {
    const cap = robotLimit(entry, robot), over = weights[i]!.total - cap;
    add(over > 1e-9 ? 'fail' : 'pass', `${robot.name}, ${build.name}: ${over > 1e-9 ? `${weightText(over)} over` : `${weightText(-over)} under`} its ${weightText(cap)} limit`);
  });
  else add(total > limit + 1e-9 ? 'fail' : 'pass', `${many ? 'All robots together' : `${running[0]!.build.name} build`}: ${total > limit + 1e-9 ? `${weightText(total - limit)} over` : `${weightText(limit - total)} under`} the ${weightText(limit)} limit`);
  const estimated = weights.reduce((t, w) => t + w.estimated, 0), unknown = weights.flatMap((w) => w.unknown);
  if (unknown.length) add('warn', `${unknown.length} ${unknown.length === 1 ? 'part has' : 'parts have'} no weight yet`, unknown.slice(0, 6).map((p) => p.name).join(', '));
  if (estimated > 0 && total <= limit && estimated * 0.1 > limit - total) add('warn', `${weightText(estimated)} is only estimated`, 'If those parts come out 10% heavy, you miss weight.');

  if (many) {
    if (rules.maxRobots && entry.robots.length > rules.maxRobots) add('fail', `${rules.name} allows at most ${rules.maxRobots} robots per entry.`);
    if (entry.multibotBonus && !rules.segments) add('warn', `${rules.name} publishes no multibot weight bonus, so none is applied.`);
    if (usesSegments(entry) && entry.robots.some((r) => r.locomotion !== 'wheeled')) add('warn', 'Your locomotion bonus is not applied, because it cannot be combined with the multibot bonus.');
    if (rules.walkerMultibot === false && entry.robots.some((r) => r.locomotion === 'walker')) add('fail', `${rules.name} does not allow a walker in a multibot.`);
  }
  const unarmed = running.filter(({ robot, build }) => !subsystemsIn(robot, build.id).some((s) => WEAPONS.includes(s.type)));
  if (rules.id === 'battlebots' && many ? unarmed.length > 1 : rules.everyRobotArmed && unarmed.length) add('fail', `No active weapon: ${unarmed.map((x) => x.robot.name).join(', ')}`);
  else if (rules.everyRobotArmed) add('pass', 'Active weapon requirement met');

  for (const { robot, build } of running) {
    const label = many ? `${robot.name}: ` : '', ev = new Evaluation(robot, build, robotLimit(entry, robot));
    const volts = ev.getter(ev.node('battery')!).opt('nominalVoltage');
    if (volts !== undefined) add(volts > rules.nominalVoltage ? 'warn' : 'pass', `${label}${volts.toFixed(1)} V nominal, ${volts > rules.nominalVoltage ? `needs approval above ${rules.nominalVoltage} V` : `within ${rules.nominalVoltage} V`}`);
    for (const node of ev.nodes.filter((n) => n.type === 'spinner')) {
      const tip = ev.getter(node).opt('tipSpeed');
      if (tip === undefined) continue;
      const mph = `${(tip / 0.44704).toFixed(0)} mph`;
      if (entry.tipSpeedLimit) add(tip > entry.tipSpeedLimit ? 'fail' : 'pass', `${label}${node.name} tip speed ${mph}, event limit ${(entry.tipSpeedLimit / 0.44704).toFixed(0)} mph`);
      else if (rules.tipSpeed) add(tip > rules.tipSpeed.limit ? rules.tipSpeed.level : 'pass', `${label}${node.name} tip speed ${mph}, ${tip > rules.tipSpeed.limit ? (rules.tipSpeed.level === 'warn' ? `needs approval above ${rules.tipSpeed.label}` : `over the ${rules.tipSpeed.label} limit`) : `under ${rules.tipSpeed.label}`}`);
    }
    if (rules.moduleShare && robot.builds.length > 1) for (const s of subsystemsIn(robot, build.id)) {
      if (!WEAPONS.includes(s.type) || robot.builds.every((b) => inScope(s.scope, b.id))) continue;
      const mass = partsIn(robot, build.id).filter((p) => p.category === s.id).reduce((t, p) => t + partMass(p), 0), cap = robotLimit(entry, robot) * rules.moduleShare;
      add(mass > cap ? 'fail' : 'pass', `${label}${s.name} module is ${weightText(mass)}, limit ${weightText(cap)}`);
    }
    if (cls.plastic) {
      const odd = partsIn(robot, build.id).filter((p) => p.material && ['structure', 'armor'].includes(p.category) && !HARDWARE.test(p.name) && !p.material.split(/,| and |\/|&/).every((m) => PLASTICS.test(m) && !FILLED.test(m)));
      if (odd.length) add('warn', 'Check these against the plastic class material list', `${odd.map((p) => `${p.name} (${p.material})`).join(', ')}. Allowed: PLA, PLA+, PET, PETG, ABS, ASA. Off-the-shelf parts may be other materials only for their usual job.`);
      const magnets = ev.node('drive') && (ev.getter(ev.node('drive')!).opt('downforce') ?? 0) > 0;
      if (magnets || partsIn(robot, build.id).some((p) => /magnet/i.test(p.name) && !/cover/i.test(p.name))) add('fail', `${label}Magnets for downforce are not allowed in the plastic class`);
    }
  }
  return out;
}
/** Weight and margin of every build, holding the rest of the lineup as chosen. */
export const buildMargins = (entry: Entry, robot: Robot): { build: Build; total: number; limit: number }[] => { const limit = robotLimit(entry, robot); return robot.builds.map((build) => ({ build, total: buildWeight(robot, build.id).total, limit })); };
