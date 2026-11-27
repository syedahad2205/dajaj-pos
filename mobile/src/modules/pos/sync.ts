/**
 * Pushes bills made on this device to the server, oldest first.
 *
 *   pending bill        → POST /pos/bills (idempotent on clientBillId) → synced + real number
 *   synced bill voided  → POST /pos/bills/{id}/void
 *   server refuses      → 'failed' with the reason (kept, shown, retried on "Sync now")
 *
 * Runs after every new bill (if online), when the connection comes back, when
 * the app returns to the foreground, and from the "Sync now" button. Only one
 * run at a time.
 */
import { useConnectivityStore } from '@/core/connectivity/useConnectivityStore';
import { syncBill, voidBillOnServer } from '@/modules/pos/api';
import { usePosStore } from '@/modules/pos/store';

let running: Promise<void> | null = null;

const isNetworkError = (e: unknown) => /network|timeout|fetch|offline|abort/i.test(e instanceof Error ? e.message : String(e));

async function runOnce(retryFailed: boolean): Promise<void> {
  const store = usePosStore.getState();
  const queue = [...store.bills]
    .filter((b) => b.status === 'pending' || (retryFailed && b.status === 'failed') || (b.status === 'void' && !b.voidSynced))
    .sort((a, b) => a.deviceCreatedAt.localeCompare(b.deviceCreatedAt));

  for (const bill of queue) {
    if (!useConnectivityStore.getState().isOnline) return;
    try {
      if (bill.status === 'void') {
        // Only bills that reached the server have a server-side record to void.
        await voidBillOnServer(bill.clientBillId, bill.voidReason || 'Reopened for edit');
        usePosStore.getState().updateBill(bill.clientBillId, { voidSynced: true });
        continue;
      }
      const result = await syncBill(bill);
      const now = usePosStore.getState().bills.find((b) => b.clientBillId === bill.clientBillId);
      if (now?.status === 'void') {
        // Reopened while this sync was in flight: it now exists on the server, so its void must be sent too.
        usePosStore.getState().updateBill(bill.clientBillId, { billNo: result.billNo, publicToken: result.publicToken, voidSynced: false, syncError: undefined });
      } else {
        usePosStore.getState().updateBill(bill.clientBillId, {
          status: 'synced',
          billNo: result.billNo,
          publicToken: result.publicToken,
          syncError: undefined,
        });
      }
    } catch (e) {
      if (isNetworkError(e)) return; // try again later, keep order
      usePosStore.getState().updateBill(bill.clientBillId, { status: bill.status === 'void' ? 'void' : 'failed', syncError: e instanceof Error ? e.message : String(e) });
    }
  }
}

export function syncPosBills(options: { retryFailed?: boolean } = {}): Promise<void> {
  if (running) return running;
  running = runOnce(options.retryFailed ?? false).finally(() => {
    running = null;
  });
  return running;
}

export function pendingBillCount(): number {
  return usePosStore.getState().bills.filter((b) => b.status === 'pending' || b.status === 'failed' || (b.status === 'void' && !b.voidSynced)).length;
}
