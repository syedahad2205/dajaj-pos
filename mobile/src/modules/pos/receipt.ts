/**
 * Bill receipt text + sharing. A receipt can be shared the moment the bill
 * is made — even offline (WhatsApp queues it). Once the bill has synced, the
 * customer's bill link (with the official DAJAJ number) is added.
 */
import { Alert, Platform, Share as RNShare } from 'react-native';
import Share from 'react-native-share';
import { billPdfName, saveBillPdf } from '@/modules/pos/billPdf';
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

/**
 * Share the bill PDF on WhatsApp.
 * - Android: opens WhatsApp straight into the customer's chat (when we have
 *   their number) with the PDF attached. Falls back to WhatsApp Business, then
 *   the share sheet.
 * - iOS: WhatsApp only accepts images directly, so the PDF goes through the
 *   share sheet (WhatsApp is listed there); staff pick the chat.
 */
export async function shareOnWhatsApp(bill: LocalBill): Promise<void> {
  let path: string;
  try {
    path = await saveBillPdf(bill);
  } catch (e) {
    Alert.alert('Could not make the bill PDF', e instanceof Error ? e.message : 'Try again.');
    return;
  }
  const url = `file://${path}`;
  const filename = billPdfName(bill).replace(/\.pdf$/, '');
  const caption = `DAJAJ bill ${bill.billNo ?? ''} · ${rupees(bill.grandTotal)}`.replace('  ', ' ');
  const phone = waNumber(bill.customerMobile);

  if (Platform.OS === 'android') {
    for (const social of [Share.Social.WHATSAPP, Share.Social.WHATSAPPBUSINESS]) {
      try {
        await Share.shareSingle({
          social: social as never,
          url,
          type: 'application/pdf',
          filename,
          message: caption,
          ...(phone ? { whatsAppNumber: phone } : {}),
        } as Parameters<typeof Share.shareSingle>[0]);
        return;
      } catch {
        // not installed — try the next one
      }
    }
  }
  await openShareSheet(url, filename, caption);
}

/** Any app (SMS, email, print, Files…) — sends the PDF. */
export async function shareAnywhere(bill: LocalBill): Promise<void> {
  try {
    const path = await saveBillPdf(bill);
    await openShareSheet(`file://${path}`, billPdfName(bill).replace(/\.pdf$/, ''), receiptText(bill));
  } catch {
    // dismissed
  }
}

async function openShareSheet(url: string, filename: string, message: string): Promise<void> {
  try {
    await Share.open({ url, type: 'application/pdf', filename, failOnCancel: false, ...(Platform.OS === 'android' ? { message } : {}) });
  } catch {
    try {
      await RNShare.share({ message });
    } catch {
      Alert.alert('Could not share', 'No app available to share the bill.');
    }
  }
}
