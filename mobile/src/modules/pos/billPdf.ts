/**
 * Lightweight DAJAJ bill PDF (80 mm receipt width, built-in fonts, no
 * images — a few KB). Saved in the app's documents folder under bills/ so it
 * can be re-shared later, even offline. Rebuilt when the bill changes (e.g. it
 * gets its DAJAJ number after syncing, or is voided).
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import ReactNativeBlobUtil from 'react-native-blob-util';
import type { LocalBill } from '@/modules/pos/types';
import { billLink } from '@/modules/pos/receipt';

const BRAND = rgb(0.84, 0.25, 0.16); // DAJAJ red
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);

const WIDTH = 226; // 80 mm in points
const M = 14; // margin

// Built-in PDF fonts can't draw "₹" — use "Rs." so the file stays tiny.
const money = (n: number) => `Rs. ${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
/** Built-in fonts only cover Latin-1; replace anything else so drawing never throws. */
const safe = (s: string) =>
  s
    .replace(/[\u2000-\u200B\u202F\u205F\u3000]/g, ' ') // phones format times with narrow spaces
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

export const billsDir = () => `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/bills`;

export function billPdfName(bill: LocalBill): string {
  return `DAJAJ-bill-${(bill.billNo ?? bill.clientBillId.slice(0, 8)).replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  // Break over-long words (like a URL) into pieces that fit.
  const words = safe(text).split(/\s+/).flatMap((w) => {
    if (font.widthOfTextAtSize(w, size) <= maxWidth) return [w];
    const parts: string[] = [];
    let cur = '';
    for (const ch of w) {
      if (font.widthOfTextAtSize(cur + ch, size) > maxWidth) {
        parts.push(cur);
        cur = ch;
      } else cur += ch;
    }
    return cur ? [...parts, cur] : parts;
  });
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= maxWidth || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildBillPdfBase64(bill: LocalBill): Promise<string> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`DAJAJ bill ${bill.billNo ?? ''}`.trim());
  pdf.setAuthor('DAJAJ');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Lay out first to know the height, then draw.
  type Op = (page: PDFPage, y: number) => void;
  const ops: { h: number; op: Op }[] = [];
  const contentW = WIDTH - M * 2;
  const text = (s: string, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; center?: boolean; gap?: number } = {}) => {
    const size = opts.size ?? 9;
    const font = opts.font ?? regular;
    for (const line of wrap(s, font, size, contentW)) {
      const w = font.widthOfTextAtSize(line, size);
      ops.push({ h: size + (opts.gap ?? 3), op: (p, y) => p.drawText(line, { x: opts.center ? (WIDTH - w) / 2 : M, y, size, font, color: opts.color ?? INK }) });
    }
  };
  const row = (left: string, right: string, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    const size = opts.size ?? 9;
    const font = opts.font ?? regular;
    const rw = font.widthOfTextAtSize(safe(right), size);
    const lines = wrap(left, font, size, contentW - rw - 8);
    lines.forEach((line, i) => {
      ops.push({
        h: size + 3,
        op: (p, y) => {
          p.drawText(line, { x: M, y, size, font, color: opts.color ?? INK });
          if (i === 0) p.drawText(safe(right), { x: WIDTH - M - rw, y, size, font, color: opts.color ?? INK });
        },
      });
    });
  };
  const rule = () => ops.push({ h: 12, op: (p, y) => p.drawLine({ start: { x: M, y: y + 4 }, end: { x: WIDTH - M, y: y + 4 }, thickness: 0.6, color: MUTED, dashArray: [2, 2] }) });
  const space = (h: number) => ops.push({ h, op: () => undefined });

  const when = new Date(bill.deviceCreatedAt);
  text('DAJAJ', { size: 22, font: bold, color: BRAND, center: true, gap: 4 });
  text('The Spice of Spices', { size: 8, color: MUTED, center: true });
  space(4);
  if (bill.status === 'void') text(`CANCELLED${bill.voidReason ? ` - ${bill.voidReason}` : ''}`, { size: 10, font: bold, color: BRAND, center: true });
  rule();
  row('Bill', bill.billNo ?? `${bill.orderLabel} (provisional)`, { font: bold });
  row('Date', `${when.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ${when.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`);
  row('Customer', bill.customerName);
  if (bill.customerMobile) row('Mobile', bill.customerMobile);
  rule();
  for (const item of bill.items) {
    const extras = item.addons.map((a) => a.name.split(': ').pop()).filter(Boolean).join(', ');
    row(`${item.qty} x ${item.variant}`, money(item.itemTotal));
    if (extras) text(`   ${extras}`, { size: 7.5, color: MUTED, gap: 2 });
  }
  rule();
  if (bill.deliveryCharge > 0 || bill.discount > 0) row('Subtotal', money(bill.subtotal));
  if (bill.deliveryCharge > 0) row('Delivery', `+ ${money(bill.deliveryCharge)}`);
  if (bill.discount > 0) row(`Discount${bill.discountPercent ? ` (${bill.discountPercent}%)` : ''}`, `- ${money(bill.discount)}`);
  space(2);
  row('TOTAL', money(bill.grandTotal), { size: 13, font: bold });
  row('Paid by', bill.paymentMode, { color: MUTED });
  rule();
  const link = billLink(bill);
  if (link) {
    text('View your bill online:', { size: 7.5, color: MUTED, center: true, gap: 2 });
    text(link, { size: 6.5, color: MUTED, center: true, gap: 2 });
    space(4);
  }
  text('Thank you for ordering from DAJAJ!', { size: 9, font: bold, center: true });
  text('dajaj.in', { size: 8, color: BRAND, center: true });

  const height = M * 2 + ops.reduce((s, o) => s + o.h, 0);
  const page = pdf.addPage([WIDTH, height]);
  let y = height - M;
  for (const o of ops) {
    y -= o.h;
    o.op(page, y);
  }
  return pdf.saveAsBase64();
}

/** Build (or rebuild) the bill's PDF on the device and return its file path. */
export async function saveBillPdf(bill: LocalBill): Promise<string> {
  const dir = billsDir();
  if (!(await ReactNativeBlobUtil.fs.isDir(dir))) await ReactNativeBlobUtil.fs.mkdir(dir);
  const path = `${dir}/${billPdfName(bill)}`;
  const base64 = await buildBillPdfBase64(bill);
  await ReactNativeBlobUtil.fs.writeFile(path, base64, 'base64');
  // Once the bill has its DAJAJ number, drop the provisional copy.
  if (bill.billNo) {
    const provisional = `${dir}/${billPdfName({ ...bill, billNo: undefined })}`;
    if (provisional !== path && (await ReactNativeBlobUtil.fs.exists(provisional))) await ReactNativeBlobUtil.fs.unlink(provisional).catch(() => undefined);
  }
  return path;
}
