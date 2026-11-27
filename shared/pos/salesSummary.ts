/**
 * Item sales for a set of bills: by category (with its variants) and by
 * variant, most sold first. Used by the web Sales page and the app.
 */
export interface SalesLine {
  category: string;
  variant: string;
  qty: number;
  revenue: number;
}

export interface SalesCategory {
  category: string;
  qty: number;
  revenue: number;
  variants: SalesLine[];
}

export interface SalesSummary {
  categories: SalesCategory[];
  variants: SalesLine[];
  totalQty: number;
  totalRevenue: number;
}

export function summarizeSales(bills: Array<{ items: Array<{ name?: string; variant?: string; qty: number; itemTotal: number }> }>): SalesSummary {
  const variants = new Map<string, SalesLine>();
  const categories = new Map<string, { qty: number; revenue: number; variants: Map<string, SalesLine> }>();
  for (const bill of bills) {
    for (const item of bill.items) {
      const category = item.name || "Uncategorized";
      const variant = item.variant || "Default";
      const key = `${category}|||${variant}`;
      const v = variants.get(key) ?? { category, variant, qty: 0, revenue: 0 };
      v.qty += item.qty;
      v.revenue += item.itemTotal;
      variants.set(key, v);
      const c = categories.get(category) ?? { qty: 0, revenue: 0, variants: new Map<string, SalesLine>() };
      c.qty += item.qty;
      c.revenue += item.itemTotal;
      const cv = c.variants.get(variant) ?? { category, variant, qty: 0, revenue: 0 };
      cv.qty += item.qty;
      cv.revenue += item.itemTotal;
      c.variants.set(variant, cv);
      categories.set(category, c);
    }
  }
  const variantRows = Array.from(variants.values()).sort((a, b) => b.qty - a.qty);
  return {
    variants: variantRows,
    categories: Array.from(categories.entries())
      .map(([category, d]) => ({ category, qty: d.qty, revenue: d.revenue, variants: Array.from(d.variants.values()).sort((a, b) => b.qty - a.qty) }))
      .sort((a, b) => b.qty - a.qty),
    totalQty: variantRows.reduce((s, r) => s + r.qty, 0),
    totalRevenue: variantRows.reduce((s, r) => s + r.revenue, 0),
  };
}
