import type { SubsystemType } from './model.ts';
import type { Getter, InputDef, MetricDef, Trait } from './calc.ts';

export const G = 9.80665;
/** Full-charge and nominal volts per cell. */
export const CHEMISTRY: Record<string, { label: string; full: number; nominal: number }> = {
  lipo: { label: 'LiPo (4.2 V full)', full: 4.2, nominal: 3.7 },
  lihv: { label: 'LiHV (4.35 V full)', full: 4.35, nominal: 3.8 },
  life: { label: 'LiFePO4 (3.65 V full)', full: 3.65, nominal: 3.2 },
};
const pi2 = 2 * Math.PI;

/* ---------- Traits: each input and metric is written once here and shared by every calculator that needs it ---------- */

/** An electric motor and its ESC through a reduction. The motor's own properties and the ESC's limits are separate inputs, from separate parts. */
const motor = (opts: { when?: (g: Getter) => boolean; countAssumed?: number } = {}): Trait => {
  const when = opts.when ? { when: opts.when } : {};
  return {
    inputs: [
      { key: 'motorPart', label: 'Motor', kind: 'part', pick: 'motor', ...when },
      { key: 'escPart', label: 'ESC', kind: 'part', pick: 'esc', ...when },
      { key: 'kv', label: 'Motor kV', kind: 'kv', from: { part: 'motor', field: 'kv' }, ...when },
      { key: 'ratio', label: 'Gear ratio', kind: 'number', assumed: 1, hint: 'Motor turns per output turn. Use 1 for a hub motor, or arithmetic such as 30/25.', min: 0, ...when },
      { key: 'count', label: 'Motors', kind: 'number', assumed: opts.countAssumed ?? 1, from: { part: 'motor', field: 'qty' }, min: 0, ...when },
      { key: 'throttle', label: 'Throttle limit', kind: 'percent', assumed: 1, hint: 'Speed limit set in the ESC or transmitter.', min: 0, ...when },
      { key: 'efficiency', label: 'Gearing efficiency', kind: 'percent', assumed: 0.9, guess: true, hint: 'The whole gear train. More stages lose more.', min: 0, ...when },
      { key: 'currentLimit', label: 'Motor current limit', kind: 'current', from: { part: 'motor', field: 'maxCurrent' }, hint: 'Per motor. Sets the available torque.', min: 0, ...when },
      { key: 'escLimit', label: 'ESC current limit', kind: 'current', from: { part: 'esc', field: 'maxCurrent' }, optional: true, hint: 'Per motor. The lower of the two limits is used.', min: 0, ...when },
      { key: 'resistance', label: 'Motor resistance', kind: 'resistance', from: { part: 'motor', field: 'resistance' }, optional: true, hint: 'Between two motor leads (phase to phase).', min: 0, ...when },
      { key: 'escResistance', label: 'ESC resistance', kind: 'resistance', from: { part: 'esc', field: 'resistance' }, optional: true, min: 0, ...when },
      { key: 'noLoadCurrent', label: 'No-load current', kind: 'current', from: { part: 'motor', field: 'noLoadCurrent' }, optional: true, hint: 'Current that only overcomes the motor’s own losses.', min: 0, ...when },
      { key: 'averageCurrent', label: 'Average battery current', kind: 'current', optional: true, hint: 'Measured or guessed over a match, for all motors here. Used for battery life.', min: 0, ...when },
    ],
    metrics: [
      { key: 'motorSpeed', label: 'Motor speed, ideal', kind: 'spin', formula: 'kV × full-charge voltage', compute: (g) => (g('kv') * g.of('battery')('fullVoltage') * Math.PI) / 30, ...when },
      { key: 'outputSpeed', label: 'Output speed, no load', kind: 'spin', formula: 'kV × (voltage × throttle limit − no-load current × resistance) ÷ gear ratio', compute: (g) => motorModel(g).top, ...when },
      { key: 'torquePerAmp', label: 'Torque per amp', kind: 'torque', formula: '60 ÷ (2π × kV)', compute: (g) => 60 / (pi2 * g('kv')), ...when },
      { key: 'peakCurrent', label: 'Peak motor current, each', kind: 'current', formula: 'the lowest of the motor limit, the ESC limit, and voltage ÷ resistance', compute: (g) => motorModel(g).at(0).amps, limitedBy: (g) => motorModel(g).at(0).by, ...when },
      { key: 'outputTorque', label: 'Peak output torque', kind: 'torque', formula: 'torque per amp × (peak current − no-load current) × gear ratio × efficiency × motors', compute: (g) => motorModel(g).at(0).torque, limitedBy: (g) => motorModel(g).at(0).by, ...when },
      { key: 'peakBattery', label: 'Peak battery current', kind: 'current', formula: 'highest motor power ÷ battery voltage over the speed range, × motors. A drive stops at wheel slip', compute: (g) => { const m = motorModel(g), cap = g.type === 'drive' ? g.opt('slipCurrent') : undefined; let most = 0; for (let i = 0; i <= 200; i++) most = Math.max(most, m.at(m.top * Math.min(i / 200, 1 - 1e-6), cap).battery); return most; }, ...when },
    ],
    check: (g) => [(!opts.when || opts.when(g)) && g.opt('kv') !== undefined && g.opt('resistance') === undefined && (g.opt('currentLimit') ?? g.opt('escLimit')) !== undefined && { level: 'note', text: 'No motor resistance yet, so torque stays at its peak right up to top speed. Results that depend on torque at speed are optimistic.' }],
  };
};
export interface MotorPoint { /** Motor current, each. */ amps: number; /** At the output, all motors. */ torque: number; /** Drawn from the battery, all motors. */ battery: number; by: string }
export interface MotorModel { /** No-load output speed. */ top: number; at: (speed: number, cap?: number) => MotorPoint; /** Output speed while carrying a motor current. */ speedAt: (amps: number) => number; perAmp: number }
const VOLTAGE = 'voltage and motor resistance';
/**
 * Every motor-driven result comes from here, so a measured torque curve can later replace it in one place.
 * Motor: speed = kV × (motor voltage − current × resistance), torque = torque per amp × (current − no-load current).
 * ESC: an ideal step-down converter with a current limit and some resistance, so battery current = motor current × duty.
 * Battery: voltage drops by its resistance × battery current. Other subsystems' draw is not included.
 */
export function motorModel(g: Getter): MotorModel {
  const b = g.of('battery'), v = b('fullVoltage'), rb = b.opt('resistance') ?? 0, known = g.opt('resistance') !== undefined, r = (g.opt('resistance') ?? 0) + (g.opt('escResistance') ?? 0);
  const kv = (g('kv') * Math.PI) / 30, idle = g.opt('noLoadCurrent') ?? 0, duty = g('throttle'), n = g('count'), ratio = g('ratio'), perAmp = (g('efficiency') * ratio * n) / kv;
  const own = g.opt('currentLimit'), esc = g.opt('escLimit'), limit = Math.min(own ?? Infinity, esc ?? Infinity), name = (esc ?? Infinity) < (own ?? Infinity) ? 'ESC current limit' : 'motor current limit';
  // At full duty the battery's resistance is seen through the ESC, by every motor at once.
  const total = r + n * rb * duty * duty, speedAt = (amps: number) => ((v * duty - amps * total) * kv) / ratio;
  return {
    top: speedAt(idle), speedAt, perAmp,
    at: (speed, cap = Infinity) => {
      // Without a limit or a resistance there is no way to know the torque, so ask for the limit.
      if (limit === Infinity && !known) g('currentLimit');
      const emf = (speed * ratio) / kv, room = v * duty - emf, free = room <= 0 ? 0 : total > 0 ? room / total : Infinity, amps = Math.min(free, limit, cap), volts = emf + amps * r, sag = n * rb * amps;
      const d = sag > 0 ? (v - Math.sqrt(Math.max(0, v * v - 4 * sag * volts))) / (2 * sag) : volts / v;
      return { amps, torque: perAmp * Math.max(0, amps - idle), battery: d * amps * n, by: amps === cap ? 'tire grip' : amps === limit ? name : VOLTAGE };
    },
  };
}
/** Adds up time by what was limiting, and names the longest. */
const tally = () => { const time = new Map<string, number>(); return { add: (by: string, t: number) => time.set(by, (time.get(by) ?? 0) + t), most: () => [...time].sort((a, b) => b[1] - a[1])[0]?.[0] }; };
/** Brings an inertia from rest to a share of top speed, with drag that grows with speed squared. */
function spinUp(g: Getter, inertia: number, share: number, dragAtTop = 0): { time: number; by?: string | undefined } {
  const m = motorModel(g), n = 400, step = (m.top * share) / n, by = tally();
  let time = 0;
  for (let i = 0; i < n; i++) {
    const w = (i + 0.5) * step, p = m.at(w), torque = p.torque - dragAtTop * (w / m.top) ** 2;
    if (torque <= 0) return { time: Infinity };
    const dt = (inertia * step) / torque;
    time += dt; by.add(p.by, dt);
  }
  return { time, by: by.most() };
}

const SHAPES: [string, string][] = [['cad', 'Enter it from CAD'], ['disk', 'Estimate: solid disk or drum'], ['ring', 'Estimate: ring or shell'], ['bar', 'Estimate: bar']];
/** Something that spins and stores energy. Mass comes from the parts marked as spinning. */
const rotor: Trait = {
  inputs: [
    { key: 'radius', label: 'Radius to tip', kind: 'length', min: 0 },
    { key: 'shape', label: 'Moment of inertia', kind: 'choice', options: SHAPES, assumed: 'cad' },
    { key: 'inertiaIn', label: 'MOI about the spin axis', kind: 'inertia', when: (g) => g.text('shape') === 'cad', min: 0 },
    { key: 'innerRadius', label: 'Inner radius', kind: 'length', when: (g) => g.text('shape') === 'ring', min: 0 },
    { key: 'width', label: 'Bar width', kind: 'length', when: (g) => g.text('shape') === 'bar', min: 0 },
  ],
  metrics: [
    { key: 'spinMass', label: 'Spinning mass', kind: 'mass', formula: 'sum of the parts here marked as spinning', compute: (g) => g.spinningMass() },
    { key: 'inertia', label: 'Moment of inertia', kind: 'inertia', formula: 'from CAD, or disk ½mr², ring ½m(r² + r₁²), bar m((2r)² + w²)/12',
      compute: (g) => {
        const shape = g.text('shape');
        if (shape === 'cad') return g('inertiaIn');
        const m = g.spinningMass(), r = g('radius');
        return shape === 'disk' ? 0.5 * m * r * r : shape === 'ring' ? 0.5 * m * (r * r + g('innerRadius') ** 2) : (m * ((2 * r) ** 2 + g('width') ** 2)) / 12;
      } },
    { key: 'energy', label: 'Stored energy', kind: 'energy', formula: '½ × MOI × speed²', compute: (g) => 0.5 * g('inertia') * g('outputSpeed') ** 2 },
    { key: 'momentum', label: 'Angular momentum', kind: 'momentum', formula: 'MOI × speed', compute: (g) => g('inertia') * g('outputSpeed') },
    { key: 'tipSpeed', label: 'Tip speed', kind: 'speed', formula: 'speed × radius', compute: (g) => g('outputSpeed') * g('radius') },
  ],
  check: (g) => {
    const m = g.opt('radius') === undefined ? undefined : spin(g), moi = g.opt('inertia');
    // A mass entirely at radius r has MOI mr². Nothing inside that radius can have more.
    return [m !== undefined && moi !== undefined && moi > m * g('radius') ** 2 * 1.0001 && { level: 'fail', text: `The MOI is higher than ${g.name}'s spinning parts could have at this radius. Check the MOI, the radius and which parts are marked as spinning.` }];
  },
};
const spin = (g: Getter): number | undefined => g.opt('spinMass');

/* ---------- Geometry and actuators ---------- */

export interface StrokePoint { travel: number; angle: number; force: number }
/** Tip force of a jaw through the stroke. The actuator, its anchor and the jaw pivot form a triangle. */
export function crusherStroke(g: Getter, steps = 40): StrokePoint[] {
  const a = g('rodRadius'), c = g('anchorDistance'), jaw = g('jawLength'), l0 = g('startLength'), l1 = g('endLength'), f = g('actuatorForce');
  const out: StrokePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const l = l0 + ((l1 - l0) * i) / steps, cos = (a * a + c * c - l * l) / (2 * a * c);
    if (Math.abs(cos) > 1) continue;
    const gamma = Math.acos(cos);
    out.push({ travel: Math.abs(l - l0), angle: gamma, force: (f * a * c * Math.sin(gamma)) / l / jaw });
  }
  return out;
}
const isTank = (g: Getter) => g.text('layout') !== 'x45';
const pneumatic = (g: Getter) => g.text('source') !== 'spring';
const ATM = 101325;

export interface SwingResult { time: number; speed: number; by?: string | undefined; end?: string | undefined }
/** Swings a hammer from rest through its angle, ignoring gravity. */
export function swing(g: Getter): SwingResult {
  const m = motorModel(g), total = g('swingAngle'), j = g('armInertia'), n = 1500, da = total / n, by = tally();
  // Equal steps in angle, working in speed squared, keep the start accurate while the arm is slow.
  let w2 = 0, time = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.sqrt(w2), p = m.at(w), next = Math.min(m.top * m.top, w2 + (2 * p.torque * da) / j), mean = (w + Math.sqrt(next)) / 2;
    if (mean <= 0) return { time: Infinity, speed: 0 };
    time += da / mean; by.add(p.by, da / mean); w2 = next;
  }
  // An arm that reached top speed gains nothing more from torque.
  const full = w2 >= m.top * m.top * 0.9999;
  return { time, speed: Math.sqrt(w2), by: by.most(), end: full ? 'motor speed and gearing' : by.most() };
}
/** Straight-line launch from rest, limited by grip and by the motors. */
export function sprint(g: Getter): { time: number; speed: number; by?: string | undefined } {
  const m = motorModel(g), mass = g.mass(), grip = g('tractionForce'), r = g('wheelDiameter') / 2, distance = g('distance'), dt = 0.001, layout = isTank(g) ? 1 : Math.SQRT2, top = m.top * r * layout, by = tally();
  let v = 0, x = 0, t = 0;
  while (x < distance && t < 60) {
    const p = m.at(v / layout / r), drive = p.torque / r / layout;
    v = Math.min(top, v + (Math.min(grip, drive) / mass) * dt); x += v * dt; t += dt;
    by.add(drive > grip ? 'tire grip' : p.by, dt);
    if (v === 0) return { time: Infinity, speed: 0 };
  }
  return { time: t, speed: v, by: by.most() };
}

/* ---------- Gyro ---------- */

/** Signed spin axis: + for an upward-spinning vertical weapon, whose outside wheel lifts in a turn. */
const verticalMomentum = (g: Getter): number => (g.text('axis') === 'horizontal' ? 0 : (g.text('axis') === 'vertical-down' ? -1 : 1) * g('momentum'));
const weaponMomentum = (g: Getter): number => {
  const verts = g.all('spinner').filter((s) => s.text('axis') !== 'horizontal');
  return verts.reduce((t, s) => t + verticalMomentum(s), 0);
};

/* ---------- Calculator types ---------- */

export interface CalcType { label: string; about: string; inputs: InputDef[]; metrics: MetricDef[]; checks: NonNullable<Trait['check']>[]; headline: string[] }
const compose = (label: string, about: string, headline: string[], ...traits: Trait[]): CalcType => ({
  label, about, headline, inputs: traits.flatMap((t) => t.inputs ?? []), metrics: traits.flatMap((t) => t.metrics ?? []), checks: traits.flatMap((t) => (t.check ? [t.check] : [])),
});

const AXES: [string, string][] = [['vertical-up', 'Vertical, front edge moves up'], ['vertical-down', 'Vertical, front edge moves down'], ['horizontal', 'Horizontal']];

export const TYPES: Record<SubsystemType | 'battery' | 'gyro', CalcType> = {
  drive: compose('Drive', 'Speed, acceleration, pushing force and turn rate.', ['groundSpeed', 'sprintTime', 'pushForce', 'turnRate'], {
    inputs: [
      { key: 'layout', label: 'Wheel layout', kind: 'choice', options: [['tank', 'Tank'], ['x45', 'Wheels at 45° (omni X or diamond)']], assumed: 'tank' },
      { key: 'wheelDiameter', label: 'Wheel diameter', kind: 'length', min: 0 },
      { key: 'track', label: 'Track width', kind: 'length', hint: 'Between the centers of the left and right wheels, not the overall width.', min: 0 },
    ],
  }, motor({ countAssumed: 2 }), {
    inputs: [
      { key: 'friction', label: 'Tire grip (friction)', kind: 'number', assumed: 0.8, guess: true, min: 0 },
      { key: 'drivenShare', label: 'Weight on driven wheels', kind: 'percent', assumed: 1, min: 0 },
      { key: 'downforce', label: 'Magnet downforce', kind: 'force', assumed: 0, min: 0 },
      { key: 'distance', label: 'Sprint distance', kind: 'length', assumed: 8 * 0.3048, min: 0 },
    ],
    metrics: [
      { key: 'groundSpeed', label: 'Top speed', kind: 'speed', formula: 'wheel speed × wheel radius, × √2 for wheels at 45°', compute: (g) => (g('outputSpeed') * g('wheelDiameter')) / 2 * (isTank(g) ? 1 : Math.SQRT2) },
      { key: 'turnRate', label: 'Top turn rate', kind: 'turn', formula: '2 × wheel surface speed ÷ track, spinning in place. × √2 for a square 45° layout', compute: (g) => (g('outputSpeed') * g('wheelDiameter')) / g('track') * (isTank(g) ? 1 : Math.SQRT2) },
      { key: 'tractionForce', label: 'Grip limit', kind: 'force', formula: 'friction × (weight on driven wheels + magnet downforce), ÷ √2 for wheels at 45°', compute: (g) => (g('friction') * (g.mass() * G * g('drivenShare') + g('downforce'))) / (isTank(g) ? 1 : Math.SQRT2) },
      { key: 'motorForce', label: 'Motor push limit', kind: 'force', formula: 'peak wheel torque ÷ wheel radius', compute: (g) => g('outputTorque') / (g('wheelDiameter') / 2) / (isTank(g) ? 1 : Math.SQRT2) },
      { key: 'pushForce', label: 'Pushing force', kind: 'force', formula: 'the lower of grip limit and motor push limit', compute: (g) => Math.min(g('tractionForce'), g('motorForce')), limitedBy: (g) => (g('tractionForce') < g('motorForce') ? 'tire grip' : motorModel(g).at(0).by) },
      { key: 'slipCurrent', label: 'Current at wheel slip, per motor', kind: 'current', formula: 'grip limit × wheel radius ÷ (torque per amp × ratio × efficiency × motors) + no-load current', compute: (g) => (g('tractionForce') * g('wheelDiameter')) / 2 * (isTank(g) ? 1 : Math.SQRT2) / motorModel(g).perAmp + (g.opt('noLoadCurrent') ?? 0) },
      { key: 'sprintTime', label: 'Sprint time', kind: 'time', formula: 'stepped launch from rest, limited by grip and torque', compute: (g) => sprint(g).time, limitedBy: (g) => sprint(g).by },
      { key: 'sprintSpeed', label: 'Speed at the end of the sprint', kind: 'speed', formula: 'same launch', compute: (g) => sprint(g).speed },
    ],
    check: (g) => [(g.opt('motorForce') ?? Infinity) < (g.opt('tractionForce') ?? 0) && { level: 'warn', text: 'The motors reach their current limit before the wheels slip, so a pushing match can stall them.' }],
  }),

  spinner: compose('Spinner', 'Drums, disks, bars and hub motors.', ['energy', 'tipSpeed', 'spinUpTime', 'bite'], {
    inputs: [{ key: 'axis', label: 'Spin axis', kind: 'choice', options: AXES, assumed: 'vertical-up' }],
  }, rotor, motor(), {
    inputs: [
      { key: 'teeth', label: 'Teeth', kind: 'number', assumed: 1, hint: 'Evenly spaced impact edges.', min: 1 },
      { key: 'dragPower', label: 'Power to hold full speed', kind: 'power', optional: true, hint: 'Optional, from a wattmeter. Adds air drag to spin-up time.', min: 0 },
    ],
    metrics: [
      { key: 'spinUpTime', label: 'Spin-up time to 90%', kind: 'time', formula: 'MOI × speed step ÷ (motor torque − drag), added up', compute: (g) => spinUp(g, g('inertia'), 0.9, (g.opt('dragPower') ?? 0) / g('outputSpeed')).time, limitedBy: (g) => spinUp(g, g('inertia'), 0.9, (g.opt('dragPower') ?? 0) / g('outputSpeed')).by },
      { key: 'bite', label: 'Maximum bite', kind: 'length', formula: 'drive top speed × time between teeth', compute: (g) => (g.of('drive')('groundSpeed') * pi2) / g('outputSpeed') / g('teeth') },
    ],
  }),

  flywheel: compose('Flywheel', 'A counter-spinning mass that cancels some of a vertical weapon’s gyro effect.', ['cancelled', 'afterHit', 'momentum', 'energy'], {
    inputs: [
      { key: 'rotation', label: 'Rotation', kind: 'choice', options: [['opposite', 'Opposite to the weapon'], ['same', 'Same way as the weapon']], assumed: 'opposite' },
      { key: 'drivenBy', label: 'Driven by', kind: 'choice', options: [['own', 'Its own motor'], ['weapon', 'Geared to the weapon']], assumed: 'own' },
      { key: 'weaponRatio', label: 'Flywheel turns per weapon turn', kind: 'number', when: (g) => g.text('drivenBy') === 'weapon', min: 0 },
    ],
  }, { ...rotor, metrics: rotor.metrics!.map((m) => ({ ...m })) }, motor({ when: (g) => g.text('drivenBy') !== 'weapon' }), {
    inputs: [{ key: 'hitLoss', label: 'Weapon speed lost in a hit', kind: 'percent', assumed: 0.5, min: 0 }],
    metrics: [
      { key: 'cancelled', label: 'Gyro effect cancelled', kind: 'percent', formula: 'flywheel momentum ÷ weapon momentum', compute: (g) => flySign(g) * g('momentum') / Math.abs(weaponMomentum(g)) },
      { key: 'afterHit', label: 'Net momentum right after a hit', kind: 'momentum', formula: 'weapon momentum after the loss − flywheel momentum. A geared flywheel slows with the weapon',
        compute: (g) => { const w = Math.abs(weaponMomentum(g)), keep = 1 - g('hitLoss'); return w * keep - flySign(g) * g('momentum') * (g.text('drivenBy') === 'weapon' ? keep : 1); } },
      { key: 'neededInertia', label: 'MOI for full cancellation', kind: 'inertia', formula: 'weapon momentum ÷ flywheel speed', compute: (g) => Math.abs(weaponMomentum(g)) / g('outputSpeed') },
    ],
    check: (g) => [g('cancelled') < 0 && { level: 'fail', text: 'This flywheel turns the same way as the weapon, so it adds to the gyro effect.' }, g('cancelled') > 1.02 && { level: 'warn', text: 'The flywheel has more momentum than the weapon, so the other wheel will lift instead.' },
      Math.abs(g('afterHit')) > 1.02 * Math.abs(weaponMomentum(g)) * (1 - g('hitLoss')) && { level: 'warn', text: 'Right after a hit, the leftover gyro effect is stronger than it would be without the flywheel.' }],
  }),

  gyro: compose('Gyro lift', 'How fast you can turn at full weapon speed before a wheel leaves the floor.', ['liftRate', 'maxWeapon', 'gyroMoment', 'holdMoment'], {
    inputs: [{ key: 'turnRate', label: 'Turn rate you want', kind: 'turn', assumed: 2 * Math.PI, hint: 'How fast you turn in a fight, usually well below what the motors could do.', min: 0 }, { key: 'offset', label: 'CG offset from the centerline', kind: 'length', assumed: 0, hint: 'Sideways. The lighter side is checked.', min: 0 }],
    metrics: [
      { key: 'netMomentum', label: 'Net angular momentum', kind: 'momentum', formula: 'vertical weapons − flywheels. Plus means the front edge moves up', compute: (g) => {
        const w = weaponMomentum(g);
        return g.all('flywheel').reduce((t, f) => t - flySign(f) * f('momentum') * (w < 0 ? -1 : 1), w);
      } },
      { key: 'holdMoment', label: 'Moment holding the wheels down', kind: 'torque', formula: 'weight × (½ track − CG offset) + magnet downforce × ½ track', compute: (g) => { const d = g.of('drive'), half = d('track') / 2; return g.mass() * G * Math.max(0, half - g('offset')) + d('downforce') * half; } },
      { key: 'liftRate', label: 'Turn rate that lifts a wheel', kind: 'turn', formula: 'holding moment ÷ net angular momentum', compute: (g) => { const l = Math.abs(g('netMomentum')); return l < 1e-9 ? NaN : g('holdMoment') / l; } },
      { key: 'maxWeapon', label: 'Weapon speed that allows your turn rate', kind: 'percent', formula: 'lift turn rate ÷ turn rate you want, up to 100%. Weapon and flywheel slow down together', compute: (g) => Math.min(1, g('liftRate') / g('turnRate')) },
      { key: 'gyroMoment', label: 'Lifting moment at your turn rate', kind: 'torque', formula: 'net angular momentum × turn rate you want', compute: (g) => Math.abs(g('netMomentum')) * g('turnRate') },
      { key: 'driveTurn', label: 'Fastest the drive could turn', kind: 'turn', formula: 'from the drive calculator', compute: (g) => g.of('drive')('turnRate') },
    ],
    check: (g) => [g('liftRate') < g('turnRate') && { level: 'warn', text: `At full weapon speed, the ${g('netMomentum') > 0 ? 'outside' : 'inside'} wheel lifts before you reach that turn rate.` }],
  }),

  lifter: compose('Lifter', 'Lifting force, speed and whether you tip first.', ['tipForce', 'liftTime', 'loadCurrent', 'tipLoad'], motor(), {
    inputs: [
      { key: 'armLength', label: 'Arm length, pivot to tip', kind: 'length', hint: 'For a four-bar, use the length that gives the same torque at the tip.', min: 0 },
      { key: 'liftAngle', label: 'Lift angle', kind: 'angle', assumed: Math.PI / 4, min: 0 },
      { key: 'loadShare', label: 'Share of opponent weight carried', kind: 'percent', assumed: 0.5, hint: 'About half when lifting one edge.', min: 0 },
      { key: 'opponent', label: 'Opponent weight', kind: 'mass', optional: true, hint: 'Blank uses your class limit.', min: 0 },
      { key: 'reach', label: 'Tip ahead of your front support', kind: 'length', min: 0 },
      { key: 'cgBehind', label: 'Your CG behind your front support', kind: 'length', min: 0 },
    ],
    metrics: [
      { key: 'tipForce', label: 'Maximum tip force', kind: 'force', formula: 'peak output torque ÷ arm length', compute: (g) => g('outputTorque') / g('armLength'), limitedBy: (g) => motorModel(g).at(0).by },
      { key: 'load', label: 'Load on the tip', kind: 'force', formula: 'opponent weight × share carried', compute: (g) => (g.opt('opponent') ?? g.classLimit()) * G * g('loadShare') },
      { key: 'margin', label: 'Force margin', kind: 'number', formula: 'maximum tip force ÷ load', compute: (g) => g('tipForce') / g('load') },
      { key: 'loadCurrent', label: 'Current per motor under load', kind: 'current', formula: 'load torque ÷ (torque per amp × ratio × efficiency × motors) + no-load current', compute: (g) => (g('load') * g('armLength')) / motorModel(g).perAmp + (g.opt('noLoadCurrent') ?? 0) },
      { key: 'liftTime', label: 'Lift time under load', kind: 'time', formula: 'lift angle ÷ output speed at the load current. Leaves out the moment it takes to get moving', compute: (g) => (g('margin') < 1 ? NaN : g('liftAngle') / motorModel(g).speedAt(g('loadCurrent'))), limitedBy: () => 'motor speed and gearing' },
      { key: 'tipLoad', label: 'Load that tips you forward', kind: 'force', formula: 'your weight × CG distance ÷ tip distance', compute: (g) => (g.mass() * G * g('cgBehind')) / g('reach') },
    ],
    check: (g) => [(g.opt('margin') ?? 9) < 1 && { level: 'fail', text: 'Not enough torque to lift this load.' }, (g.opt('tipLoad') ?? Infinity) < (g.opt('load') ?? 0) && { level: 'fail', text: 'You tip forward before the opponent lifts.' }],
  }),

  flipper: compose('Flipper', 'Pneumatic and spring launchers.', ['height', 'shotEnergy', 'force', 'shots'], {
    inputs: [
      { key: 'source', label: 'Energy source', kind: 'choice', options: [['regulated', 'Pneumatic, pressure held through the stroke'], ['buffer', 'Pneumatic, sealed buffer tank'], ['spring', 'Spring']], assumed: 'buffer' },
      { key: 'pressure', label: 'Working pressure (gauge)', kind: 'pressure', when: pneumatic, min: 0 },
      { key: 'bore', label: 'Cylinder bore', kind: 'length', when: pneumatic, min: 0 },
      { key: 'stroke', label: 'Stroke', kind: 'length', when: pneumatic, min: 0 },
      { key: 'cylinders', label: 'Cylinders', kind: 'number', assumed: 1, when: pneumatic, min: 1 },
      { key: 'buffer', label: 'Buffer volume', kind: 'volume', when: (g) => g.text('source') === 'buffer', min: 0 },
      { key: 'tankVolume', label: 'Air tank volume', kind: 'volume', when: pneumatic, optional: true, min: 0 },
      { key: 'tankPressure', label: 'Air tank pressure (gauge)', kind: 'pressure', when: pneumatic, optional: true, min: 0 },
      { key: 'stiffness', label: 'Spring rate', kind: 'stiffness', when: (g) => !pneumatic(g), min: 0 },
      { key: 'compressed', label: 'Compression when cocked', kind: 'length', when: (g) => !pneumatic(g), min: 0 },
      { key: 'released', label: 'Compression after firing', kind: 'length', assumed: 0, when: (g) => !pneumatic(g), min: 0 },
      { key: 'transfer', label: 'Energy that reaches the opponent', kind: 'percent', assumed: 0.4, guess: true, hint: 'Depends on valves, linkage and contact. Tune it to a test flip.', min: 0 },
      { key: 'opponent', label: 'Opponent weight', kind: 'mass', optional: true, hint: 'Blank uses your class limit.', min: 0 },
    ],
    metrics: [
      { key: 'force', label: 'Starting force', kind: 'force', formula: 'pressure × piston area × cylinders, or spring rate × compression', compute: (g) => pneumatic(g) ? g('pressure') * area(g) : g('stiffness') * g('compressed') },
      { key: 'shotEnergy', label: 'Energy per shot', kind: 'energy', formula: 'held pressure: force × stroke. Buffer: adiabatic expansion less atmosphere. Spring: ½k(x₁² − x₂²)', compute: (g) => {
        if (!pneumatic(g)) return 0.5 * g('stiffness') * (g('compressed') ** 2 - g('released') ** 2);
        const swept = area(g) * g('stroke');
        if (g.text('source') === 'regulated') return g('pressure') * swept;
        const p = g('pressure') + ATM, v = g('buffer');
        return (p * v * (1 - (v / (v + swept)) ** 0.4)) / 0.4 - ATM * swept;
      } },
      { key: 'height', label: 'Launch height', kind: 'length', formula: 'energy × share transferred ÷ opponent weight', compute: (g) => (g('shotEnergy') * g('transfer')) / ((g.opt('opponent') ?? g.classLimit()) * G) },
      { key: 'shots', label: 'Shots per tank', kind: 'number', when: pneumatic, formula: 'gas above working pressure ÷ gas used per shot, at constant temperature. For compressed air, not liquid CO₂', compute: (g) => {
        const used = (g('pressure') + ATM) * (g.text('source') === 'buffer' ? g('buffer') : area(g) * g('stroke'));
        return Math.max(0, Math.floor(((g('tankPressure') - g('pressure')) * g('tankVolume')) / used));
      } },
    ],
    check: (g) => [g('shotEnergy') <= 0 && { level: 'fail', text: 'The stroke is too long for this buffer, so the piston does no net work.' }],
  }),

  hammer: compose('Hammer', 'Swing time, impact energy and kickback.', ['impactEnergy', 'swingTime', 'impactSpeed', 'kickback'], motor(), {
    inputs: [
      { key: 'headMass', label: 'Head mass', kind: 'mass', min: 0 },
      { key: 'armMass', label: 'Arm mass', kind: 'mass', assumed: 0, min: 0 },
      { key: 'armLength', label: 'Arm length, pivot to head', kind: 'length', min: 0 },
      { key: 'swingAngle', label: 'Swing angle', kind: 'angle', assumed: Math.PI, min: 0 },
      { key: 'supportDistance', label: 'Your CG to the support behind it', kind: 'length', hint: 'The wheel or edge the robot would rock back onto.', min: 0 },
    ],
    metrics: [
      { key: 'armInertia', label: 'Swinging MOI', kind: 'inertia', formula: 'head mass × length² + arm mass × length² ÷ 3', compute: (g) => (g('headMass') + g('armMass') / 3) * g('armLength') ** 2 },
      { key: 'swingTime', label: 'Swing time', kind: 'time', formula: 'stepped swing from rest, gravity ignored', compute: (g) => swing(g).time, limitedBy: (g) => swing(g).by },
      { key: 'impactSpeed', label: 'Head speed at impact', kind: 'speed', formula: 'arm speed × length', compute: (g) => swing(g).speed * g('armLength') },
      { key: 'impactEnergy', label: 'Impact energy', kind: 'energy', formula: '½ × swinging MOI × arm speed²', compute: (g) => 0.5 * g('armInertia') * swing(g).speed ** 2, limitedBy: (g) => swing(g).end },
      { key: 'kickback', label: 'Kickback vs. your weight', kind: 'percent', formula: 'peak torque ÷ (your weight × support distance). Over 100% rocks the body', compute: (g) => g('outputTorque') / (g.mass() * G * g('supportDistance')) },
    ],
    check: (g) => [(g.opt('kickback') ?? 0) > 1 && { level: 'warn', text: 'The swing torque is enough to rock your robot instead of only swinging the arm.' }],
  }),

  crusher: compose('Crusher', 'Jaw force through the stroke and closing time.', ['bestForce', 'worstForce', 'closeTime', 'tipPressure'], {
    inputs: [{ key: 'actuator', label: 'Actuator', kind: 'choice', options: [['screw', 'Motor and lead screw'], ['hydraulic', 'Hydraulic cylinder']], assumed: 'screw' }],
  }, motor({ when: (g) => g.text('actuator') === 'screw' }), {
    inputs: [
      { key: 'lead', label: 'Screw lead per turn', kind: 'length', when: (g) => g.text('actuator') === 'screw', min: 0 },
      { key: 'screwEfficiency', label: 'Screw efficiency', kind: 'percent', assumed: 0.3, guess: true, hint: 'Low for sliding-thread screws, high for ball screws.', when: (g) => g.text('actuator') === 'screw', min: 0 },
      { key: 'hydraulicPressure', label: 'Hydraulic pressure', kind: 'pressure', when: (g) => g.text('actuator') !== 'screw', min: 0 },
      { key: 'bore', label: 'Cylinder bore', kind: 'length', when: (g) => g.text('actuator') !== 'screw', min: 0 },
      { key: 'pumpFlow', label: 'Pump flow', kind: 'flow', when: (g) => g.text('actuator') !== 'screw', min: 0 },
      { key: 'rodRadius', label: 'Jaw pivot to actuator pin', kind: 'length', min: 0 },
      { key: 'anchorDistance', label: 'Jaw pivot to actuator anchor', kind: 'length', min: 0 },
      { key: 'jawLength', label: 'Jaw pivot to tip', kind: 'length', min: 0 },
      { key: 'endLength', label: 'Actuator length, jaw closed', kind: 'length', min: 0 },
      { key: 'startLength', label: 'Actuator length, jaw open', kind: 'length', min: 0 },
      { key: 'tipDiameter', label: 'Tip contact diameter', kind: 'length', assumed: 0.002, min: 0 },
    ],
    metrics: [
      { key: 'actuatorForce', label: 'Actuator force', kind: 'force', formula: 'screw: 2π × torque × efficiency ÷ lead. Hydraulic: pressure × piston area', compute: (g) => g.text('actuator') === 'screw' ? (pi2 * g('outputTorque') * g('screwEfficiency')) / g('lead') : (g('hydraulicPressure') * Math.PI * g('bore') ** 2) / 4 },
      { key: 'bestForce', label: 'Highest tip force', kind: 'force', formula: 'actuator force × moment arm ÷ jaw length, best point in the stroke', compute: (g) => peak(g, Math.max), limitedBy: (g) => (g.text('actuator') === 'screw' ? motorModel(g).at(0).by : undefined) },
      { key: 'worstForce', label: 'Lowest tip force', kind: 'force', formula: 'same, worst point in the stroke', compute: (g) => peak(g, Math.min) },
      { key: 'closeTime', label: 'Closing time, no load', kind: 'time', formula: 'stroke ÷ actuator speed', compute: (g) => Math.abs(g('endLength') - g('startLength')) / (g.text('actuator') === 'screw' ? (g('outputSpeed') / pi2) * g('lead') : g('pumpFlow') / ((Math.PI * g('bore') ** 2) / 4)) },
      { key: 'tipPressure', label: 'Pressure under the tip', kind: 'pressure', formula: 'highest tip force ÷ contact area', compute: (g) => g('bestForce') / ((Math.PI * g('tipDiameter') ** 2) / 4) },
    ],
    check: (g) => [g.opt('actuatorForce') !== undefined && crusherStroke(g).length < 41 && { level: 'fail', text: 'These lengths cannot form a triangle through the whole stroke. Check the pivot and actuator distances.' }],
  }),

  battery: compose('Battery', 'Pack voltage, match life and peak current for everything on the robot.', ['fullVoltage', 'runtime', 'used', 'peakTotal'], {
    inputs: [
      { key: 'cells', label: 'Cells in series', kind: 'number', from: { part: 'battery', field: 'cells' }, min: 1 },
      { key: 'chemistry', label: 'Chemistry', kind: 'choice', options: Object.entries(CHEMISTRY).map(([k, c]): [string, string] => [k, c.label]), from: { part: 'battery', field: 'chemistry' }, assumed: 'lipo' },
      { key: 'capacity', label: 'Capacity', kind: 'charge', from: { part: 'battery', field: 'capacity' }, hint: 'Total, if packs are in parallel.', min: 0 },
      { key: 'cRating', label: 'Continuous C rating', kind: 'number', from: { part: 'battery', field: 'cRating' }, optional: true, min: 0 },
      { key: 'resistance', label: 'Pack resistance', kind: 'resistance', from: { part: 'battery', field: 'resistance' }, optional: true, hint: 'The whole pack, with its wiring. Many chargers show it. Makes voltage sag under load.', min: 0 },
      { key: 'usable', label: 'Usable capacity', kind: 'percent', assumed: 0.8, min: 0 },
      { key: 'match', label: 'Match length', kind: 'time', assumed: 180, min: 0 },
    ],
    metrics: [
      { key: 'fullVoltage', label: 'Full-charge voltage', kind: 'voltage', formula: 'cells × full volts per cell', compute: (g) => g('cells') * chemistry(g).full },
      { key: 'nominalVoltage', label: 'Nominal voltage', kind: 'voltage', formula: 'cells × nominal volts per cell', compute: (g) => g('cells') * chemistry(g).nominal },
      { key: 'packEnergy', label: 'Pack energy', kind: 'energy', formula: 'nominal voltage × capacity', compute: (g) => g('nominalVoltage') * g('capacity') },
      { key: 'average', label: 'Average current', kind: 'current', formula: 'sum of the averages entered in each subsystem', compute: (g) => { const t = electric(g).reduce((s, x) => s + (x.opt('averageCurrent') ?? 0), 0); if (!t) return g.all()[0] ? electric(g)[0]!('averageCurrent') : NaN; return t; } },
      { key: 'runtime', label: 'Run time', kind: 'time', formula: 'usable capacity ÷ average current', compute: (g) => (g('capacity') * g('usable')) / g('average') },
      { key: 'used', label: 'Pack used in a match', kind: 'percent', formula: 'average current × match length ÷ capacity', compute: (g) => (g('average') * g('match')) / g('capacity') },
      { key: 'peakTotal', label: 'Peak battery current, all at once', kind: 'current', formula: 'sum of each subsystem’s peak battery current', compute: (g) => { const list = electric(g); if (!list.length) return NaN; return list.reduce((s, x) => s + x('peakBattery'), 0); } },
      { key: 'ratedCurrent', label: 'Pack continuous rating', kind: 'current', formula: 'C rating × capacity in amp-hours', compute: (g) => (g('cRating') * g('capacity')) / 3600 },
    ],
    check: (g) => [(g.opt('used') ?? 0) > g('usable') && { level: 'fail', text: 'The pack runs out before the match ends.' }, (g.opt('peakTotal') ?? 0) > (g.opt('ratedCurrent') ?? Infinity) && { level: 'warn', text: 'Everything peaking at once would exceed the pack’s continuous rating.' }],
  }),
  other: compose('Other', 'Tracks weight only.', []),
};
function area(g: Getter): number { return ((Math.PI * g('bore') ** 2) / 4) * g('cylinders'); }
function peak(g: Getter, pick: (...n: number[]) => number): number { const f = crusherStroke(g).map((p) => p.force); return f.length ? pick(...f) : NaN; }
function flySign(g: Getter): number { return g.text('rotation') === 'same' ? -1 : 1; }
function chemistry(g: Getter) { return CHEMISTRY[g.text('chemistry')] ?? CHEMISTRY.lipo!; }
/** Subsystems that draw from the battery: not geared flywheels, pneumatics or hydraulics. */
function electric(g: Getter): Getter[] {
  return g.all().filter((x) => x.type !== 'flipper' && !(x.type === 'flywheel' && x.text('drivenBy') === 'weapon') && !(x.type === 'crusher' && x.text('actuator') === 'hydraulic'));
}
// A geared flywheel takes its speed from the weapon.
for (const m of TYPES.flywheel.metrics) if (m.key === 'outputSpeed') {
  const own = m.compute;
  delete m.when;
  m.compute = (g) => g.text('drivenBy') === 'weapon' ? g.of('spinner')('outputSpeed') * g('weaponRatio') : own(g);
  m.formula = 'motor speed ÷ gear ratio × throttle limit, or weapon speed × flywheel ratio';
}
