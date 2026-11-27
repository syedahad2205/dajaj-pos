/**
 * Menu helpers — mirror of the web POS / VariantModal logic so the app adds
 * items exactly like the website does.
 */
import type { CartItem, MenuTreeNode, PosModifier } from '@/modules/pos/types';

export function collectVariants(node: MenuTreeNode): MenuTreeNode[] {
  const out: MenuTreeNode[] = [];
  for (const child of node.children) {
    if (child.type === 'variant') out.push(child);
    out.push(...collectVariants(child));
  }
  return out;
}

export const modifierGroups = (variant: MenuTreeNode) => variant.children.filter((c) => c.type === 'modifierGroup');
export const modifierOptions = (group: MenuTreeNode) => group.children.filter((c) => c.type === 'modifier');

/** First free option per group is pre-selected (same as web). */
export function defaultSelections(variant: MenuTreeNode): Record<string, string[]> {
  const initial: Record<string, string[]> = {};
  for (const group of modifierGroups(variant)) {
    const first = modifierOptions(group)[0];
    initial[group.id] = first && first.price === 0 ? [first.id] : [];
  }
  return initial;
}

export function toModifiers(variant: MenuTreeNode, selected: Record<string, string[]>): PosModifier[] {
  const out: PosModifier[] = [];
  for (const group of modifierGroups(variant)) {
    const ids = selected[group.id] ?? [];
    for (const m of modifierOptions(group).filter((o) => ids.includes(o.id))) {
      out.push({ id: m.id, name: m.name, price: m.price, groupName: group.name });
    }
  }
  return out;
}

/** Modifiers for a one-tap add, or null when the item needs choices (a required group). */
export function instantAddModifiers(variant: MenuTreeNode): PosModifier[] | null {
  const groups = modifierGroups(variant);
  if (groups.length === 0) return [];
  if (groups.some((g) => g.minSelection > 0)) return null;
  return toModifiers(variant, defaultSelections(variant));
}

export function selectionsValid(variant: MenuTreeNode, selected: Record<string, string[]>): boolean {
  return modifierGroups(variant).every((g) => {
    const n = selected[g.id]?.length ?? 0;
    return n >= g.minSelection && (g.maxSelection <= 0 || n <= g.maxSelection);
  });
}

const signature = (variantId: string, modifiers: PosModifier[]) =>
  `${variantId}:${[...modifiers].map((m) => m.id).sort().join(',')}`;

export const perUnit = (basePrice: number, modifiers: PosModifier[]) => basePrice + modifiers.reduce((s, m) => s + m.price, 0);

/** Add to a cart, merging with an identical line (same variant + same modifiers). */
export function addToCart(items: CartItem[], variant: MenuTreeNode, categoryName: string, modifiers: PosModifier[], qty = 1): CartItem[] {
  const sig = signature(variant.id, modifiers);
  const unit = perUnit(variant.price, modifiers);
  const existing = items.find((i) => signature(i.variantId, i.modifiers) === sig);
  if (existing) {
    return items.map((i) => (i.id === existing.id ? { ...i, qty: i.qty + qty, itemTotal: unit * (i.qty + qty) } : i));
  }
  return [
    ...items,
    {
      id: `${variant.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      variantId: variant.id,
      name: categoryName,
      variantLabel: variant.name,
      basePrice: variant.price,
      modifiers,
      qty,
      itemTotal: unit * qty,
    },
  ];
}

export function changeQty(items: CartItem[], itemId: string, delta: number): CartItem[] {
  return items.flatMap((i) => {
    if (i.id !== itemId) return [i];
    const qty = i.qty + delta;
    if (qty <= 0) return [];
    return [{ ...i, qty, itemTotal: perUnit(i.basePrice, i.modifiers) * qty }];
  });
}

export const cartTotal = (items: CartItem[]) => items.reduce((s, i) => s + i.itemTotal, 0);

export function searchVariants(categories: MenuTreeNode[], q: string): Array<{ category: MenuTreeNode; variant: MenuTreeNode }> {
  const needle = q.trim().toLowerCase();
  const out: Array<{ category: MenuTreeNode; variant: MenuTreeNode }> = [];
  for (const category of categories) {
    for (const variant of collectVariants(category)) {
      if (variant.name.toLowerCase().includes(needle) || category.name.toLowerCase().includes(needle)) out.push({ category, variant });
    }
  }
  return out;
}
