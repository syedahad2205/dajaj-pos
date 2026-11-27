/**
 * Lets Save & Close push any stock edits still waiting on the 5 s autosave
 * timer before the day is locked (same idea as salesPendingSave.ts).
 * StockSection registers its flush function while mounted.
 */
let flushFn: (() => Promise<void>) | null = null;

export function registerStockFlush(fn: (() => Promise<void>) | null): void {
  flushFn = fn;
}

export async function flushStockSave(): Promise<void> {
  if (flushFn) await flushFn();
}
