/** Rupee amounts are kept to 2 decimals everywhere (₹12.345 → ₹12.35). */
export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
