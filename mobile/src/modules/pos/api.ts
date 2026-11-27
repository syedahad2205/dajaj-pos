/** Thin wrappers over /api/mobile/v1/pos/* (see services/posMobileService.ts on the server). */
import { apiCall } from '@/core/api/apiClient';
import { getFirebaseAuth } from '@/core/firebase/firebaseClient';
import type { LocalBill, MenuTreeNode, ServerBill } from '@/modules/pos/types';

export async function posIdToken(): Promise<string> {
  const auth = getFirebaseAuth();
  let user = auth.currentUser;
  if (!user) {
    user = await new Promise((resolve) => {
      const unsub = auth.onAuthStateChanged((u) => {
        unsub();
        resolve(u);
      });
    });
  }
  const token = await user?.getIdToken();
  if (!token) throw new Error('Not signed in.');
  return token;
}

type Envelope<T> = ({ success: true } & T) | { success: false; message: string };

async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
  const res = (await apiCall({ method, path, body, idToken: await posIdToken() })) as unknown as Envelope<T>;
  if (!res.success) throw new Error(res.message);
  return res;
}

export async function fetchMenu(): Promise<MenuTreeNode[]> {
  return (await call<{ menu: MenuTreeNode[] }>('GET', '/pos/menu')).menu;
}

export async function fetchBills(date: string): Promise<ServerBill[]> {
  return (await call<{ bills: ServerBill[] }>('GET', `/pos/bills?date=${date}`)).bills;
}

/** Idempotent on clientBillId — safe to retry after a timeout or crash. */
export async function syncBill(bill: LocalBill): Promise<{ billNo: string; publicToken: string; status: 'issued' | 'void' }> {
  const res = await call<{ bill: { billNo: string; publicToken: string; status: 'issued' | 'void' } }>('POST', '/pos/bills', {
    clientBillId: bill.clientBillId,
    deviceId: 'app',
    deviceCreatedAt: bill.deviceCreatedAt,
    customer: { name: bill.customerName, ...(bill.customerMobile ? { mobile: bill.customerMobile } : {}) },
    items: bill.items,
    deliveryCharge: bill.deliveryCharge,
    discount: bill.discount,
    discountPercent: bill.discountPercent,
    paymentMode: bill.paymentMode,
    cashCollected: bill.cashCollected,
  });
  return res.bill;
}

export async function voidBillOnServer(billId: string, reason: string): Promise<void> {
  await call('POST', `/pos/bills/${billId}/void`, { reason });
}
