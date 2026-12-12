export function roundFloat(n: number): number {
  return Number.isInteger(n) ? n : Number(n.toPrecision(12));
}
