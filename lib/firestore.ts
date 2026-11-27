import { 
  collection, 
  doc, 
  addDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  runTransaction,
  serverTimestamp,
  Timestamp,
  onSnapshot,
  updateDoc,
  deleteDoc,
  orderBy,
  setDoc,
} from 'firebase/firestore';
import { firestore } from './firebase';

// ─── POS Staff ──────────────────────────────────────────────────────────────

export type PosStaffStatus = 'pending' | 'active' | 'rejected';

export interface PosStaff {
  docId: string;     // Firestore doc ID = lowercase email
  uid?: string;      // Firebase Auth UID — set on first login after approval
  name: string;
  email: string;
  status: PosStaffStatus;
  canManageInventory?: boolean;
  createdAt: Timestamp;
  updatedAt?: Timestamp;
}

/** Submit a request without creating a Firebase Auth account. Doc keyed by email. */
export async function createPosStaffRequest(name: string, email: string): Promise<void> {
  const emailKey = email.toLowerCase().trim();
  const existing = await getDoc(doc(firestore, 'pos_staff', emailKey));
  if (existing.exists()) {
    const data = existing.data() as Omit<PosStaff, 'docId'>;
    if (data.status === 'pending') throw new Error('A request for this email is already pending.');
    if (data.status === 'active') throw new Error('This email is already registered as POS staff.');
    if (data.status === 'rejected') throw new Error('This request was previously rejected. Contact the admin.');
  }
  await setDoc(doc(firestore, 'pos_staff', emailKey), {
    name,
    email: emailKey,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

/** Look up a POS staff record directly by email (fast — email is the doc key). */
export async function getPosStaffProfileByEmail(email: string): Promise<PosStaff | null> {
  const emailKey = email.toLowerCase().trim();
  const snap = await getDoc(doc(firestore, 'pos_staff', emailKey));
  if (!snap.exists()) return null;
  return { docId: snap.id, ...snap.data() } as PosStaff;
}

/** Set the Firebase Auth UID on the staff doc after their first login. */
export async function setPosStaffUid(email: string, uid: string): Promise<void> {
  const emailKey = email.toLowerCase().trim();
  await updateDoc(doc(firestore, 'pos_staff', emailKey), { uid, updatedAt: serverTimestamp() });
}

/** @deprecated Prefer getPosStaffProfileByEmail. Queries by uid field. */
export async function getPosStaffProfile(uid: string): Promise<PosStaff | null> {
  const snap = await getDocs(query(collection(firestore, 'pos_staff'), where('uid', '==', uid)));
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { docId: d.id, ...d.data() } as PosStaff;
}

export async function getAllPosStaff(): Promise<PosStaff[]> {
  const snap = await getDocs(query(collection(firestore, 'pos_staff'), orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => ({ docId: d.id, ...d.data() }) as PosStaff);
}

export async function updatePosStaffStatus(docId: string, status: PosStaffStatus): Promise<void> {
  await updateDoc(doc(firestore, 'pos_staff', docId), { status, updatedAt: serverTimestamp() });
}

export async function updatePosStaffInventoryPermission(docId: string, canManageInventory: boolean): Promise<void> {
  await updateDoc(doc(firestore, 'pos_staff', docId), { canManageInventory, updatedAt: serverTimestamp() });
}

export function subscribeToPosStaff(callback: (staff: PosStaff[]) => void) {
  return onSnapshot(
    query(collection(firestore, 'pos_staff'), orderBy('createdAt', 'desc')),
    (snap) => callback(snap.docs.map((d) => ({ docId: d.id, ...d.data() }) as PosStaff)),
  );
}

// ─── POS Open Orders ──────────────────────────────────────────────────────────

export interface PosModifier {
  id: string;
  name: string;
  price: number;
  groupName: string;
}

export interface PosCartItem {
  id: string;
  sku: string;
  name: string;
  variantLabel: string;
  qty: number;
  basePrice: number;
  modifiers: PosModifier[];
  itemTotal: number;
  variantId: string;
}

export interface PosOpenOrder {
  id: string;
  label: string;
  items: PosCartItem[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
  billedAt?: Timestamp;
}

/**
 * Generates a daily sequential order label in the format DDMMYY####
 * e.g. 1104260001 = 1st order on 11 April 2026
 */
export async function getNextDailyOrderLabel(): Promise<string> {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(2);
  const dateKey = `${dd}${mm}${yy}`;

  const counterRef = doc(firestore, 'counters', `orders_${dateKey}`);
  return runTransaction(firestore, async (tx) => {
    const snap = await tx.get(counterRef);
    const current = snap.exists() ? (snap.data().current as number) : 0;
    const next = current + 1;
    tx.set(counterRef, { current: next }, { merge: true });
    return `${dateKey}${String(next).padStart(4, '0')}`;
  });
}

export async function createPosOpenOrder(label: string, createdBy?: string): Promise<string> {
  const ref = await addDoc(collection(firestore, 'pos_open_orders'), {
    label,
    items: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...(createdBy ? { createdBy } : {}),
  });
  return ref.id;
}

export function subscribeToPosOpenOrders(
  callback: (orders: PosOpenOrder[]) => void,
): () => void {
  const q = query(
    collection(firestore, 'pos_open_orders'),
    orderBy('createdAt', 'asc'),
  );
  return onSnapshot(q, (snapshot) => {
    const orders = snapshot.docs
      .map((d) => ({ id: d.id, ...d.data() } as PosOpenOrder))
      .filter((o) => !o.billedAt);
    callback(orders);
  });
}

/** Subscribe to today's bills in real-time */
export function subscribeToTodaysBills(
  callback: (bills: (Bill & { docId: string })[]) => void,
): () => void {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const startTs = Timestamp.fromDate(todayStart);

  const q = query(
    collection(firestore, 'bills'),
    where('createdAt', '>=', startTs),
    orderBy('createdAt', 'desc'),
  );

  return onSnapshot(q, (snapshot) => {
    const bills = snapshot.docs.map((d) => ({ docId: d.id, ...(d.data() as Bill) }));
    callback(bills);
  });
}

export async function updatePosOpenOrder(
  id: string,
  label: string,
  items: PosCartItem[],
): Promise<void> {
  await updateDoc(doc(firestore, 'pos_open_orders', id), {
    label,
    items,
    updatedAt: serverTimestamp(),
  });
}

export async function markPosOrderBilled(id: string): Promise<void> {
  await updateDoc(doc(firestore, 'pos_open_orders', id), { billedAt: serverTimestamp() });
}

export async function unmarkPosOrderBilled(id: string): Promise<void> {
  await updateDoc(doc(firestore, 'pos_open_orders', id), { billedAt: null });
}

/**
 * Reopen a billed order for editing. The original bill is NOT deleted: it is
 * marked void (who, when, why) so it stays in the record, drops out of sales
 * totals, and its customer link shows "cancelled". One transaction, so the
 * bill is never voided without the new open order existing (or vice versa).
 */
export async function reopenBillAsOrder(
  bill: Bill & { docId: string },
  reason: string,
  voidedBy: string,
): Promise<string> {
  const items: PosCartItem[] = bill.items.map((bi, idx) => ({
    id: `reopened-${idx}-${Date.now()}`,
    sku: bi.sku,
    name: bi.name,
    variantLabel: bi.variant,
    qty: bi.qty,
    basePrice: bi.basePrice,
    modifiers: bi.addons.map((a, ai) => {
      const parts = a.name.split(': ');
      return { id: `mod-${idx}-${ai}`, groupName: parts[0] || '', name: parts[1] || a.name, price: a.price };
    }),
    itemTotal: bi.itemTotal,
    variantId: '',
  }));

  const orderRef = doc(collection(firestore, 'pos_open_orders'));
  const billRef = doc(firestore, 'bills', bill.docId);
  const publicRef = bill.publicToken ? doc(firestore, 'public_bills', bill.publicToken) : null;

  await runTransaction(firestore, async (tx) => {
    const current = await tx.get(billRef);
    if (!current.exists()) throw new Error('Bill not found.');
    if ((current.data() as Bill).status === 'void') throw new Error('This bill was already reopened.');
    const publicSnap = publicRef ? await tx.get(publicRef) : null;

    tx.set(orderRef, {
      label: bill.customer.name || bill.billNo,
      items,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      reopenedFromBill: bill.billNo,
    });
    const voidFields = { status: 'void' as const, voidedAt: serverTimestamp(), voidedBy, voidReason: reason };
    tx.update(billRef, voidFields);
    if (publicRef && publicSnap?.exists()) tx.update(publicRef, { status: 'void' });
  });

  return orderRef.id;
}

/** True for bills that count as sales (not voided by a reopen). */
export const isActiveBill = (bill: Pick<Bill, 'status'>) => bill.status !== 'void';

export async function deletePosOpenOrder(id: string): Promise<void> {
  await deleteDoc(doc(firestore, 'pos_open_orders', id));
}

export interface BillItem {
  sku: string;
  name: string;
  variant: string;
  qty: number;
  basePrice: number;
  addons: { name: string; price: number }[];
  itemTotal: number;
}

export interface Bill {
  billNo: string;
  publicToken: string;
  createdAt: Timestamp;
  customer: {
    name: string;
    mobile?: string;
  };
  items: BillItem[];
  subtotal: number;
  cgst: number;
  sgst: number;
  deliveryCharge?: number;
  discount?: number;
  discountPercent?: number;
  grandTotal: number;
  paymentMode: string;
  cashCollected?: number;
  punchedBy?: string;
  /** Absent = issued (older bills). "void" = replaced via Reopen & Edit; kept for the record. */
  status?: 'issued' | 'void';
  /** India-time day the sale happened (YYYY-MM-DD). Set on bills since the app/POS update. */
  businessDate?: string;
  /** Staff app bills: when the bill was made on the device (may predate createdAt if made offline). */
  deviceCreatedAt?: Timestamp;
  clientBillId?: string;
  source?: 'app';
  voidedAt?: Timestamp;
  voidedBy?: string;
  voidReason?: string;
}

/**
 * What a customer's WhatsApp link can see: public_bills/{publicToken}. The
 * full bills collection is staff-only; this copy is fetched by its secret
 * token (get only, never listed — see firestore.rules) and leaves out
 * internal fields like who punched the bill.
 */
export type PublicBill = Omit<Bill, 'punchedBy' | 'voidedBy' | 'voidReason' | 'voidedAt'>;

/** 128-bit random token for the customer's bill link (crypto.randomUUID). */
function newPublicToken(): string {
  const webCrypto = globalThis.crypto;
  if (webCrypto?.randomUUID) return webCrypto.randomUUID();
  const bytes = new Uint8Array(16);
  webCrypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Issue a bill in ONE transaction: next bill number, the staff bill, the
 * customer's public copy, and closing the POS open order. Either all of it
 * happens or none of it does, so a dropped connection can't leave a bill
 * whose order is still open (and could be billed twice), and two tills can't
 * get the same number. Fails if the order was already billed or discarded.
 */
export async function createBillAndCloseOrder(
  openOrderId: string,
  billData: Omit<Bill, 'billNo' | 'publicToken' | 'createdAt' | 'status'>,
): Promise<{ billNo: string; publicToken: string }> {
  const counterRef = doc(firestore, 'counters', 'bills');
  const orderRef = doc(firestore, 'pos_open_orders', openOrderId);
  const billRef = doc(collection(firestore, 'bills'));
  const publicToken = newPublicToken();
  const publicRef = doc(firestore, 'public_bills', publicToken);

  const billNo = await runTransaction(firestore, async (tx) => {
    const [counterSnap, orderSnap] = await Promise.all([tx.get(counterRef), tx.get(orderRef)]);
    if (!orderSnap.exists() || orderSnap.data().billedAt) {
      throw new Error('This order was already billed or removed. Refresh and check Billed Today.');
    }
    const next = (counterSnap.exists() ? (counterSnap.data().current as number) || 0 : 0) + 1;
    const number = `DAJAJ-${String(next).padStart(6, '0')}`;

    const now = new Date();
    // Business day in India time (same rule as the staff app's offline bills).
    const businessDate = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const bill = { ...billData, billNo: number, publicToken, status: 'issued' as const, businessDate, createdAt: serverTimestamp() };
    const publicCopy: Record<string, unknown> = { ...bill };
    delete publicCopy.punchedBy; // internal — not on the customer's copy

    tx.set(counterRef, { current: next }, { merge: true });
    tx.set(billRef, bill);
    tx.set(publicRef, publicCopy);
    tx.delete(orderRef);
    return number;
  });

  return { billNo, publicToken };
}

/** Customer bill link: the public copy, fetched by its secret token. */
export async function getPublicBill(publicToken: string): Promise<PublicBill | null> {
  if (!publicToken) return null;
  const snap = await getDoc(doc(firestore, 'public_bills', publicToken));
  return snap.exists() ? (snap.data() as PublicBill) : null;
}

export async function getBillByNumber(billNo: string): Promise<Bill | null> {
  const billsRef = collection(firestore, 'bills');
  const q = query(billsRef, where('billNo', '==', billNo));
  const querySnapshot = await getDocs(q);
  
  if (querySnapshot.empty) {
    return null;
  }
  
  const doc = querySnapshot.docs[0];
  return doc.data() as Bill;
}

export async function updateBillByNumber(
  billNo: string,
  updates: Partial<Pick<Bill, 'paymentMode' | 'customer'>>,
): Promise<void> {
  const billsRef = collection(firestore, 'bills');
  const q = query(billsRef, where('billNo', '==', billNo));
  const snapshot = await getDocs(q);
  if (snapshot.empty) throw new Error('Bill not found');
  const billDoc = snapshot.docs[0];
  await updateDoc(billDoc.ref, updates as Record<string, unknown>);
  // Keep the customer's public copy in step (name / payment mode shown on the link).
  const token = (billDoc.data() as Bill).publicToken;
  if (token) {
    const publicRef = doc(firestore, 'public_bills', token);
    if ((await getDoc(publicRef)).exists()) await updateDoc(publicRef, updates as Record<string, unknown>);
  }
}

export async function getBillsByDate(date: Date): Promise<Bill[]> {
  const billsRef = collection(firestore, 'bills');
  
  // Get start and end of the selected date
  const startDate = new Date(date);
  startDate.setHours(0, 0, 0, 0);
  
  const endDate = new Date(date);
  endDate.setHours(23, 59, 59, 999);
  
  const startTimestamp = Timestamp.fromDate(startDate);
  const endTimestamp = Timestamp.fromDate(endDate);
  
  const q = query(
    billsRef,
    where('createdAt', '>=', startTimestamp),
    where('createdAt', '<=', endTimestamp)
  );
  
  const querySnapshot = await getDocs(q);
  const bills: Bill[] = [];
  
  querySnapshot.forEach((doc) => {
    bills.push(doc.data() as Bill);
  });
  
  // Sort by createdAt descending (newest first)
  bills.sort((a, b) => {
    const aTime = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : 0;
    const bTime = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : 0;
    return bTime - aTime;
  });
  
  return bills;
}

