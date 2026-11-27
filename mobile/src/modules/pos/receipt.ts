/**
 * Bill receipt text + sharing. A receipt can be shared the moment the bill
 * is made — even offline (WhatsApp queues it). Once the bill has synced, the
 * customer's bill link (with the official DAJAJ number) is added.
 */
import { Alert, Linking, Share } from 'react-native';
import { BACKEND_URL } from '@/config';
import type { LocalBill } from '@/modules/pos/types';

const rupees = (n: number) => `₹${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;

export function billLink(bill: Pick<LocalBill, 'billNo' | 'publicToken'>): string | null {
  return bill.billNo && bill.publicToken ? `${BACKEND_URL}/bill/${bill.billNo}?token=${encodeURIComponent(bill.publicToken)}` : null;
}

export function receiptText(bill: LocalBill): string {
  const when = new Date(bill.deviceCreatedAt);
  const lines: string[] = [];
  lines.push('*DAJAJ* — The Spice of Spices');
  lines.push(`${bill.billNo ?? bill.orderLabel} · ${when.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${when.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`);
  lines.push('');
  for (const item of bill.items) {
    const extras = item.addons.map((a) => a.name.split(': ').pop()).filter(Boolean).join(', ');
    lines.push(`${item.qty} × ${item.variant}${extras ? ` (${extras})` : ''} — ${rupees(item.itemTotal)}`);
  }
  lines.push('');
  if (bill.deliveryCharge > 0 || bill.discount > 0) lines.push(`Subtotal ${rupees(bill.subtotal)}`);
  if (bill.deliveryCharge > 0) lines.push(`Delivery +${rupees(bill.deliveryCharge)}`);
  if (bill.discount > 0) lines.push(`Discount −${rupees(bill.discount)}`);
  lines.push(`*Total ${rupees(bill.grandTotal)}* · ${bill.paymentMode}`);
  const link = billLink(bill);
  if (link) {
    lines.push('');
    lines.push(`Your bill: ${link}`);
  }
  lines.push('');
  lines.push('Thank you for ordering from DAJAJ!');
  return lines.join('\n');
}

/** Indian 10-digit numbers get the 91 country code; anything else is used as typed. */
function waNumber(mobile?: string): string {
  const digits = (mobile ?? '').replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

/** Open WhatsApp with the receipt (to the customer's number if we have it). Falls back to the share sheet. */
export async function shareOnWhatsApp(bill: LocalBill): Promise<void> {
  const text = receiptText(bill);
  const phone = waNumber(bill.customerMobile);
  const url = phone ? `whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}` : `whatsapp://send?text=${encodeURIComponent(text)}`;
  try {
    await Linking.openURL(url);
  } catch {
    try {
      await Share.share({ message: text });
    } catch {
      Alert.alert('Could not share', 'WhatsApp is not available on this device.');
    }
  }
}

/** Any app (SMS, email, copy…). */
export async function shareAnywhere(bill: LocalBill): Promise<void> {
  try {
    await Share.share({ message: receiptText(bill) });
  } catch {
    // dismissed
  }
}
