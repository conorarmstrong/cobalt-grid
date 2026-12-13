export function roundFloat(n: number): number {
  return Number.isInteger(n) ? n : Number(n.toPrecision(12));
}

function shiftExp(n: number, e: number): number {
  const s = String(n);
  if (s.includes('e')) return n * Math.pow(10, e);
  return Number(`${s}e${e}`);
}

/** Excel style rounding: half away from zero, computed on the 15 significant digit value. */
export function roundTo(x: number, digitsIn: number, mode: 'half' | 'up' | 'down'): number {
  if (!Number.isFinite(x)) return x;
  const digits = Math.trunc(digitsIn);
  const neg = x < 0;
  const a = Number(Math.abs(x).toPrecision(15));
  const scaled = shiftExp(a, digits);
  const r = mode === 'half' ? Math.round(scaled) : mode === 'up' ? Math.ceil(scaled) : Math.floor(scaled);
  const back = shiftExp(r, -digits);
  return neg ? -back : back;
}
