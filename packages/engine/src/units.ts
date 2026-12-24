/** Every quantity is stored in SI units. A kind lists the units it can be shown and typed in. */
export const UNITS = {
  mass: { g: 1e-3, lb: 0.45359237, oz: 0.028349523125, kg: 1 },
  length: { in: 0.0254, mm: 1e-3, ft: 0.3048, m: 1 },
  speed: { mph: 0.44704, 'ft/s': 0.3048, 'm/s': 1 },
  spin: { rpm: Math.PI / 30, 'rad/s': 1 },
  turn: { '°/s': Math.PI / 180, 'rad/s': 1, rpm: Math.PI / 30 },
  angle: { '°': Math.PI / 180, rad: 1 },
  inertia: { 'kg·mm²': 1e-6, 'lb·in²': 0.45359237 * 0.0254 ** 2, 'kg·m²': 1 },
  momentum: { 'kg·m²/s': 1 },
  energy: { J: 1, 'ft·lbf': 1.3558179483314 },
  force: { lbf: 4.4482216152605, N: 1 },
  torque: { 'N·m': 1, 'lbf·in': 0.1129848290276, 'ozf·in': 0.00706155181422 },
  pressure: { psi: 6894.757293168, bar: 1e5, MPa: 1e6 },
  volume: { mL: 1e-6, 'in³': 0.0254 ** 3, 'fl oz': 2.95735295625e-5 },
  flow: { 'L/min': 1e-3 / 60, 'in³/s': 0.0254 ** 3 },
  stiffness: { 'N/mm': 1e3, 'lbf/in': 4.4482216152605 / 0.0254 },
  time: { s: 1, min: 60 },
  voltage: { V: 1 },
  current: { A: 1 },
  power: { W: 1 },
  charge: { mAh: 3.6, Ah: 3600 },
  resistance: { mΩ: 1e-3, Ω: 1 },
  kv: { 'rpm/V': 1 },
  percent: { '%': 0.01 },
  number: { '': 1 },
} as const;
export type Kind = keyof typeof UNITS;
export type UnitPrefs = Partial<Record<Kind, string>>;

export const unitsOf = (kind: Kind): string[] => Object.keys(UNITS[kind]);
export const unitFor = (kind: Kind, prefs: UnitPrefs = {}): string => {
  const wanted = prefs[kind];
  return wanted !== undefined && wanted in UNITS[kind] ? wanted : unitsOf(kind)[0]!;
};
const factor = (kind: Kind, unit: string): number => (UNITS[kind] as Record<string, number>)[unit] ?? 1;
export const toSI = (value: number, kind: Kind, unit = unitsOf(kind)[0]!): number => value * factor(kind, unit);
export const fromSI = (value: number, kind: Kind, unit = unitsOf(kind)[0]!): number => value / factor(kind, unit);

/** Rounds to `digits` significant figures without exponents, for example 0.000178 or 26,040. */
export function round(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '–';
  if (value === 0) return '0';
  const places = Math.max(0, Math.min(8, digits - 1 - Math.floor(Math.log10(Math.abs(value)))));
  const text = value.toLocaleString('en-US', { maximumFractionDigits: places });
  return text === '-0' ? '0' : text;
}
export function show(value: number, kind: Kind, prefs: UnitPrefs = {}, digits = 4): string {
  const unit = unitFor(kind, prefs), text = round(fromSI(value, kind, unit), digits);
  return unit === '' ? text : unit === '%' || unit.startsWith('°') ? `${text}${unit}` : `${text} ${unit}`;
}

/** Reads a number or simple arithmetic such as `2.87/2` or `28.5*15/8`. Returns undefined when it is neither. */
export function parseNumber(text: string): number | undefined {
  const s = text.replace(/[\s,=]/g, '');
  if (!s) return undefined;
  let i = 0;
  const atom = (): number => {
    if (s[i] === '-') { i++; return -atom(); }
    if (s[i] === '+') { i++; return atom(); }
    if (s[i] === '(') { i++; const v = sum(); if (s[i++] !== ')') return NaN; return v; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) return NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number => { let v = atom(); while (s[i] === '*' || s[i] === '/') v = s[i++] === '*' ? v * atom() : v / atom(); return v; };
  const sum = (): number => { let v = product(); while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + product() : v - product(); return v; };
  const v = sum();
  return i === s.length && Number.isFinite(v) ? v : undefined;
}
