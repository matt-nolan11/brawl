import { baseline, newBuild, newEntry, newId, newRobot, only, type Entry, type Part, type Robot, type Scope, type Subsystem } from './model.ts';

const add = (robot: Robot, category: string, name: string, qty: number, grams: number, more: Partial<Part> = {}, scope: Scope = baseline()): Part => {
  const part: Part = { id: newId(), name, category, qty, mass: grams / 1000, massSource: 'estimate', enabled: true, scope, ...more };
  robot.parts.push(part);
  return part;
};
/** An invented 3 lb vertical spinner with a second build that swaps parts. */
export function exampleVert(): Entry {
  const e = newEntry('Example vert', '3lb', 'nhrl'), r = e.robots[0]!, drive = r.subsystems[0]!, std = r.builds[0]!, forks = newBuild('Forks');
  r.builds.push(forks); e.lineup = { [r.id]: std.id }; e.copies = 1;
  const weapon = { id: newId(), name: 'Vertical disk', type: 'spinner' as const, scope: baseline(), inputs: { axis: 'vertical-up', radius: 0.05, shape: 'disk', ratio: 1.5, teeth: 2, averageCurrent: 12 } };
  r.subsystems.push(weapon);
  drive.inputs = { wheelDiameter: 0.055, track: 0.15, ratio: 22, averageCurrent: 5 };
  add(r, 'structure', 'Side rail', 2, 85, { material: 'UHMW' }); add(r, 'structure', 'Top and bottom plate', 2, 55, { material: 'Carbon fiber' }); add(r, 'structure', 'M4 screw', 24, 1, { material: 'Alloy steel', have: 50 });
  add(r, 'armor', 'Rear armor', 1, 70, { material: 'TPU' }); add(r, 'armor', 'Front bumpers', 2, 30, { material: 'TPU' }, only(std.id)); add(r, 'armor', 'Steel fork', 2, 36, { material: 'AR500' }, only(forks.id));
  add(r, 'electronics', '4S 850 mAh pack', 1, 98, { spec: { type: 'battery', cells: 4, chemistry: 'lipo', capacity: 3060, cRating: 95 } }); add(r, 'electronics', 'Weapon ESC', 1, 9, { spec: { type: 'esc', maxCurrent: 45 } }); add(r, 'electronics', 'Drive ESC', 2, 7); add(r, 'electronics', 'Receiver, switch and wiring', 1, 25);
  add(r, drive.id, 'Drive gearmotor', 2, 60, { spec: { type: 'motor', kv: 2500, maxCurrent: 15, resistance: 0.12, noLoadCurrent: 0.8 } }); add(r, drive.id, 'Wheel', 2, 30, { material: 'TPU, foam rubber' });
  add(r, weapon.id, 'Weapon motor', 1, 92, { spec: { type: 'motor', kv: 1400, maxCurrent: 50, resistance: 0.035, noLoadCurrent: 2 } }); add(r, weapon.id, 'Disk', 1, 280, { material: 'S7 tool steel', spins: true }); add(r, weapon.id, 'Shaft, bearings and belt', 1, 95);
  weapon.inputs = { ...weapon.inputs, escPart: r.parts.find((p) => p.name === 'Weapon ESC')!.id } as typeof weapon.inputs;
  return e;
}
/** An invented 12 lb multibot that takes the NHRL bonus. */
export function exampleMultibot(): Entry {
  const e = newEntry('Example multibot', '12lb', 'nhrl');
  e.multibotBonus = true;
  const make = (name: string, scale: number, weaponType: 'spinner' | 'lifter'): Robot => {
    const r = newRobot(name), drive = r.subsystems[0]!;
    drive.inputs = { wheelDiameter: 0.075, track: 0.22, ratio: 16, averageCurrent: 8 };
    const weapon: Subsystem = weaponType === 'spinner'
      ? { id: newId(), name: 'Drum', type: weaponType, scope: baseline(), inputs: { axis: 'vertical-up', radius: 0.045, shape: 'disk', ratio: 1.4, teeth: 2, averageCurrent: 15 } }
      : { id: newId(), name: 'Lifter', type: weaponType, scope: baseline(), inputs: { ratio: 180, armLength: 0.16, reach: 0.06, cgBehind: 0.11, averageCurrent: 3 } };
    r.subsystems.push(weapon);
    add(r, 'structure', 'Frame', 1, 900 * scale, { material: '6061 aluminum' }); add(r, 'armor', 'Armor', 1, 620 * scale, { material: 'AR400' });
    add(r, 'electronics', '6S 1300 mAh pack', 1, 215, { spec: { type: 'battery', cells: 6, chemistry: 'lipo', capacity: 4680, cRating: 95 } }); add(r, 'electronics', 'ESCs, receiver and wiring', 1, 140);
    add(r, drive.id, 'Drive motor', 2, 160, { spec: { type: 'motor', kv: 900, maxCurrent: 30, resistance: 0.06, noLoadCurrent: 1 } }); add(r, drive.id, 'Wheel', 2, 70);
    add(r, weapon.id, `${weapon.name} motor`, 1, 230, { spec: { type: 'motor', kv: 900, maxCurrent: 60, resistance: 0.03, noLoadCurrent: 1.5 } }); add(r, weapon.id, weaponType === 'spinner' ? 'Drum' : 'Lifting arm', 1, 760 * scale, { material: 'S7 tool steel', spins: weaponType === 'spinner' });
    e.lineup[r.id] = r.builds[0]!.id;
    return r;
  };
  e.lineup = {}; e.robots = [make('Left', 1, 'spinner'), make('Right', 1, 'lifter')];
  return e;
}
