/**
 * POS — take orders and bill, works offline.
 * Tablet (≥ 768 wide): Orders | Menu | Cart side by side.
 * Phone: Orders / Menu / Cart tabs at the top.
 * Tapping an item with no open order starts one automatically.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTabBarInset } from '@/core/ui/hooks/useTabBarInset';
import { useQuery } from '@tanstack/react-query';
import { colors, radius } from '@/core/ui/theme/colors';
import { useConnectivityStore } from '@/core/connectivity/useConnectivityStore';
import { useAuthStore } from '@/core/auth/useAuthStore';
import { fetchMenu } from '@/modules/pos/api';
import { usePosStore } from '@/modules/pos/store';
import { syncPosBills, pendingBillCount } from '@/modules/pos/sync';
import { addToCart, cartTotal, changeQty, collectVariants, instantAddModifiers, searchVariants } from '@/modules/pos/menu';
import { VariantSheet } from '@/modules/pos/components/VariantSheet';
import { BillSheet, type BillDetails } from '@/modules/pos/components/BillSheet';
import { BillDoneSheet } from '@/modules/pos/components/BillDoneSheet';
import type { MenuTreeNode, PosModifier } from '@/modules/pos/types';
import { useCan } from '@/core/auth/permissions';

type PhoneTab = 'orders' | 'menu' | 'cart';

export function PosScreen() {
  const canBill = useCan('pos', 'write');
  const tabInset = useTabBarInset();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const user = useAuthStore((s) => s.user);

  const menu = usePosStore((s) => s.menu);
  const setMenu = usePosStore((s) => s.setMenu);
  const orders = usePosStore((s) => s.orders);
  const activeOrderId = usePosStore((s) => s.activeOrderId);
  const bills = usePosStore((s) => s.bills);
  const { newOrder, selectOrder, setItems, renameOrder, discardOrder, billOrder } = usePosStore.getState();

  const [tab, setTab] = useState<PhoneTab>('menu');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [choosing, setChoosing] = useState<{ variant: MenuTreeNode; categoryName: string } | null>(null);
  const [billing, setBilling] = useState(false);
  const [done, setDone] = useState<{ clientBillId: string; cashReceived?: number } | null>(null);

  // Menu: refresh from the server when online; otherwise use the saved copy.
  const menuQuery = useQuery({ queryKey: ['posMenu'], queryFn: fetchMenu, enabled: isOnline, staleTime: 5 * 60_000 });
  useEffect(() => {
    if (menuQuery.data) setMenu(menuQuery.data);
  }, [menuQuery.data, setMenu]);

  // Sync bills when we come online and when the app returns to the foreground.
  useEffect(() => {
    if (isOnline) void syncPosBills();
  }, [isOnline]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && useConnectivityStore.getState().isOnline) void syncPosBills();
    });
    return () => sub.remove();
  }, []);

  const categories = useMemo(() => menu.filter((n) => n.type === 'category'), [menu]);
  const activeCategory = categories.find((c) => c.id === categoryId) ?? categories[0] ?? null;
  const activeOrder = orders.find((o) => o.id === activeOrderId) ?? null;
  const unsynced = pendingBillCount();
  // keep `bills` subscribed so the unsynced count re-renders
  void bills;

  const ensureOrder = () => activeOrderId ?? newOrder();

  const add = (variant: MenuTreeNode, categoryName: string, modifiers: PosModifier[], qty = 1) => {
    const id = ensureOrder();
    const order = usePosStore.getState().orders.find((o) => o.id === id);
    setItems(id, addToCart(order?.items ?? [], variant, categoryName, modifiers, qty));
  };

  const tapItem = (variant: MenuTreeNode, category: MenuTreeNode) => {
    if (!variant.isAvailable || !category.isAvailable) return;
    const instant = instantAddModifiers(variant);
    if (instant === null) setChoosing({ variant, categoryName: category.name });
    else add(variant, category.name, instant);
  };

  const confirmBill = (details: BillDetails) => {
    if (!activeOrder) return;
    try {
      const { cashReceived, ...rest } = details;
      const bill = billOrder(activeOrder.id, { ...rest, madeBy: user?.email ?? user?.fullName ?? 'staff' });
      setBilling(false);
      setDone({ clientBillId: bill.clientBillId, cashReceived });
      setTab('menu');
      if (useConnectivityStore.getState().isOnline) void syncPosBills();
    } catch (e) {
      Alert.alert('Could not bill', e instanceof Error ? e.message : 'Try again.');
    }
  };

  // ── Panels ────────────────────────────────────────────────────────────────
  const ordersPanel = (
    <View style={[styles.panel, isTablet && styles.ordersCol]}>
      <Pressable style={styles.newOrder} onPress={() => { newOrder(); setTab('menu'); }}>
        <Text style={styles.newOrderText}>+ New order</Text>
      </Pressable>
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
        ListEmptyComponent={<Text style={styles.muted}>No open orders. Tap a menu item to start one.</Text>}
        renderItem={({ item: o }) => (
          <Pressable onPress={() => { selectOrder(o.id); setTab('cart'); }} style={[styles.orderCard, o.id === activeOrderId && styles.orderCardOn]}>
            <View style={styles.rowBetween}>
              <Text style={styles.orderLabel} numberOfLines={1}>{o.label}</Text>
              <Pressable hitSlop={18} style={styles.discardBtn} onPress={() => Alert.alert('Discard order?', o.label, [{ text: 'Keep', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => discardOrder(o.id) }])}>
                <Text style={styles.discard}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.muted}>{o.items.reduce((n, i) => n + i.qty, 0)} item{o.items.reduce((n, i) => n + i.qty, 0) === 1 ? '' : 's'} · ₹{cartTotal(o.items).toFixed(0)}{o.reopenedFrom ? ` · reopened ${o.reopenedFrom}` : ''}</Text>
          </Pressable>
        )}
      />
    </View>
  );

  const shownItems = search.trim()
    ? searchVariants(categories, search)
    : activeCategory
      ? collectVariants(activeCategory).map((variant) => ({ category: activeCategory, variant }))
      : [];

  const columns = isTablet ? 3 : 2;
  const cartCount = activeOrder?.items.reduce((n, i) => n + i.qty, 0) ?? 0;

  const menuPanel = (
    <View style={[styles.panel, styles.menuCol]}>
      <TextInput style={styles.search} value={search} onChangeText={setSearch} placeholder="Search items…" placeholderTextColor={colors.slate400} clearButtonMode="while-editing" />
      {menu.length === 0 ? (
        <Text style={styles.muted}>
          {menuQuery.isLoading || menuQuery.isFetching ? 'Loading menu…' : isOnline ? (menuQuery.error instanceof Error ? menuQuery.error.message : 'No menu.') : 'Menu not downloaded yet — connect once to load it.'}
          {isOnline && !menuQuery.isFetching ? <Text style={styles.retry} onPress={() => void menuQuery.refetch()}>  Retry</Text> : null}
        </Text>
      ) : null}
      <View style={styles.menuBody}>
        {/* Category rail: every category visible at once, one tap to switch. */}
        {!search.trim() ? (
          <ScrollView style={[styles.rail, isTablet && styles.railTablet]} contentContainerStyle={{ gap: 6, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
            {categories.map((c) => {
              const on = activeCategory?.id === c.id;
              return (
                <Pressable key={c.id} onPress={() => setCategoryId(c.id)} style={[styles.railItem, on && styles.railItemOn]}>
                  <Text style={[styles.railText, on && styles.railTextOn]} numberOfLines={2}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        <FlatList
          style={{ flex: 1 }}
          data={padRow(shownItems, columns)}
          keyExtractor={(x, i) => (x ? `${x.category.id}:${x.variant.id}` : `pad-${i}`)}
          numColumns={columns}
          key={`grid-${columns}`}
          columnWrapperStyle={{ gap: 8 }}
          contentContainerStyle={{ gap: 8, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={search.trim() ? <Text style={styles.muted}>No items match “{search.trim()}”.</Text> : null}
          renderItem={({ item }) => {
            if (!item) return <View style={styles.tileSpacer} />;
            const { category, variant } = item;
            const unavailable = !variant.isAvailable || !category.isAvailable;
            const needsChoice = instantAddModifiers(variant) === null;
            const qtyInCart = activeOrder?.items.filter((i) => i.variantId === variant.id).reduce((n, i) => n + i.qty, 0) ?? 0;
            return (
              <Pressable
                disabled={unavailable}
                onPress={() => tapItem(variant, category)}
                style={({ pressed }) => [styles.tile, qtyInCart > 0 && styles.tileOn, pressed && styles.tilePressed, unavailable && styles.itemOff]}
              >
                {qtyInCart > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{qtyInCart}</Text></View> : null}
                <Text style={styles.tileName} numberOfLines={3}>{variant.name}</Text>
                {search.trim() ? <Text style={styles.mutedSmall} numberOfLines={1}>{category.name}</Text> : null}
                <View style={styles.tileFoot}>
                  <Text style={styles.tilePrice}>₹{variant.price}</Text>
                  <Text style={styles.tileHint}>{unavailable ? 'Sold out' : needsChoice ? 'Options ›' : '+'}</Text>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
      {!isTablet && activeOrder && cartCount > 0 ? (
        <Pressable style={styles.cartBar} onPress={() => setTab('cart')}>
          <Text style={styles.cartBarText} numberOfLines={1}>{activeOrder.label} · {cartCount} item{cartCount === 1 ? '' : 's'}</Text>
          <Text style={styles.cartBarTotal}>₹{cartTotal(activeOrder.items).toFixed(0)}  View cart ›</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const cartPanel = (
    <View style={[styles.panel, isTablet && styles.cartCol]}>
      {!activeOrder ? (
        <Text style={styles.muted}>Tap a menu item to start an order, or pick one from Orders.</Text>
      ) : (
        <>
          <TextInput style={styles.labelInput} value={activeOrder.label} onChangeText={(v) => renameOrder(activeOrder.id, v)} placeholder="Customer name" placeholderTextColor={colors.slate400} />
          <FlatList
            data={activeOrder.items}
            keyExtractor={(i) => i.id}
            style={{ flex: 1 }}
            ListEmptyComponent={<Text style={styles.muted}>No items yet.</Text>}
            renderItem={({ item }) => (
              <View style={styles.cartRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cartName} numberOfLines={1}>{item.variantLabel}</Text>
                  <Text style={styles.mutedSmall} numberOfLines={1}>{item.name}{item.modifiers.length ? ` · ${item.modifiers.map((m) => m.name).join(', ')}` : ''}</Text>
                </View>
                <View style={styles.stepper}>
                  <Pressable style={styles.stepBtn} onPress={() => setItems(activeOrder.id, changeQty(activeOrder.items, item.id, -1))}><Text style={styles.stepText}>−</Text></Pressable>
                  <Text style={styles.qty}>{item.qty}</Text>
                  <Pressable style={styles.stepBtn} onPress={() => setItems(activeOrder.id, changeQty(activeOrder.items, item.id, 1))}><Text style={styles.stepText}>+</Text></Pressable>
                </View>
                <Text style={styles.cartPrice}>₹{item.itemTotal}</Text>
              </View>
            )}
          />
          <Pressable disabled={!canBill || activeOrder.items.length === 0} onPress={() => setBilling(true)} style={[styles.billBtn, (!canBill || activeOrder.items.length === 0) && styles.billBtnOff]}>
            <Text style={styles.billBtnText}>{canBill ? `Bill · ₹${cartTotal(activeOrder.items).toFixed(0)}` : 'View only — your role can\'t bill'}</Text>
          </Pressable>
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={[styles.screen, { paddingBottom: tabInset }]} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>DAJAJ POS</Text>
        <View style={styles.headerRight}>
          {!isOnline ? <Text style={styles.offline}>Offline — bills saved on device</Text> : null}
          {unsynced > 0 ? (
            <Pressable onPress={() => void syncPosBills({ retryFailed: true })}>
              <Text style={styles.pending}>{unsynced} to sync</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {!isTablet ? (
        <View style={styles.tabs}>
          {(['orders', 'menu', 'cart'] as PhoneTab[]).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabOn]}>
              <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>
                {t === 'orders' ? `Orders${orders.length ? ` (${orders.length})` : ''}` : t === 'menu' ? 'Menu' : activeOrder?.items.length ? `Cart ₹${cartTotal(activeOrder.items).toFixed(0)}` : 'Cart'}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.body}>
        {isTablet ? (
          <>
            {ordersPanel}
            {menuPanel}
            {cartPanel}
          </>
        ) : tab === 'orders' ? ordersPanel : tab === 'menu' ? menuPanel : cartPanel}
      </View>

      <BillDoneSheet
        clientBillId={done?.clientBillId ?? null}
        cashReceived={done?.cashReceived}
        onClose={() => setDone(null)}
        onNewOrder={() => {
          setDone(null);
          newOrder();
          setTab('menu');
        }}
      />

      <VariantSheet
        variant={choosing?.variant ?? null}
        onClose={() => setChoosing(null)}
        onAdd={(modifiers, qty) => {
          if (choosing) add(choosing.variant, choosing.categoryName, modifiers, qty);
          setChoosing(null);
        }}
      />
      <BillSheet order={billing ? activeOrder : null} onClose={() => setBilling(false)} onConfirm={confirmBill} />
    </SafeAreaView>
  );
}

/** Fill the last grid row with blanks so tiles keep equal widths. */
function padRow<T>(items: T[], columns: number): (T | null)[] {
  const extra = (columns - (items.length % columns)) % columns;
  return [...items, ...Array<null>(extra).fill(null)];
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.pageBg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  headerRight: { flexDirection: 'row', gap: 10, alignItems: 'center', flexShrink: 1 },
  title: { fontSize: 20, fontWeight: '900', color: colors.slate900 },
  offline: { fontSize: 12, fontWeight: '700', color: colors.amber800, backgroundColor: colors.amber100, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  pending: { fontSize: 12, fontWeight: '700', color: colors.orange600, backgroundColor: colors.orange50, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  tabs: { flexDirection: 'row', marginHorizontal: 12, backgroundColor: colors.slate100, borderRadius: radius.sm, padding: 3 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 8 },
  tabOn: { backgroundColor: colors.white },
  tabText: { fontSize: 14, fontWeight: '700', color: colors.slate500 },
  tabTextOn: { color: colors.slate900 },
  body: { flex: 1, flexDirection: 'row', gap: 10, padding: 12 },
  panel: { flex: 1, gap: 8 },
  ordersCol: { flex: 0, width: 220 },
  menuCol: { flex: 1 },
  retry: { color: colors.orange600, fontWeight: '800' },
  cartCol: { flex: 0, width: 320, backgroundColor: colors.white, borderRadius: radius.card, padding: 12, borderWidth: 1, borderColor: colors.slate200 },
  newOrder: { backgroundColor: colors.emerald700, borderRadius: radius.sm, paddingVertical: 14, alignItems: 'center' },
  newOrderText: { color: colors.white, fontWeight: '800', fontSize: 15 },
  orderCard: { backgroundColor: colors.white, borderRadius: radius.sm, padding: 12, borderWidth: 2, borderColor: colors.slate200, gap: 2 },
  orderCardOn: { borderColor: colors.orange600, backgroundColor: colors.orange50 },
  orderLabel: { fontSize: 15, fontWeight: '800', color: colors.slate900, flex: 1 },
  discard: { color: colors.slate400, fontSize: 18 },
  discardBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  muted: { color: colors.slate500, fontSize: 13 },
  mutedSmall: { color: colors.slate400, fontSize: 11 },
  search: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.slate900 },
  menuBody: { flex: 1, flexDirection: 'row', gap: 8 },
  rail: { flexGrow: 0, width: 92 },
  railTablet: { width: 140 },
  railItem: { paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.sm, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate200, minHeight: 44, justifyContent: 'center' },
  railItemOn: { backgroundColor: colors.slate900, borderColor: colors.slate900 },
  railText: { fontSize: 12, fontWeight: '700', color: colors.slate600 },
  railTextOn: { color: colors.white },
  tileSpacer: { flex: 1, padding: 10, borderWidth: 2, borderColor: 'transparent' },
  tile: { flex: 1, minHeight: 96, backgroundColor: colors.white, borderRadius: radius.sm, padding: 10, borderWidth: 2, borderColor: colors.slate200, justifyContent: 'space-between', gap: 6 },
  tileOn: { borderColor: colors.orange600, backgroundColor: colors.orange50 },
  tilePressed: { transform: [{ scale: 0.97 }], opacity: 0.85 },
  tileName: { fontSize: 15, fontWeight: '800', color: colors.slate900, paddingRight: 22 },
  tileFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tilePrice: { fontSize: 15, fontWeight: '900', color: colors.slate900 },
  tileHint: { fontSize: 12, fontWeight: '800', color: colors.orange600 },
  itemOff: { opacity: 0.45 },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: colors.orange600, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, zIndex: 1 },
  cartBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, backgroundColor: colors.orange600, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 14 },
  cartBarText: { color: colors.white, fontWeight: '700', fontSize: 14, flex: 1 },
  cartBarTotal: { color: colors.white, fontWeight: '900', fontSize: 15 },
  badgeText: { color: colors.white, fontWeight: '900' },
  labelInput: { borderWidth: 1, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, fontWeight: '700', color: colors.slate900, backgroundColor: colors.white },
  cartRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.slate100 },
  cartName: { fontSize: 14, fontWeight: '700', color: colors.slate900 },
  cartPrice: { width: 56, textAlign: 'right', fontWeight: '800', color: colors.slate900 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.slate100, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 20, fontWeight: '800', color: colors.slate900 },
  qty: { minWidth: 22, textAlign: 'center', fontWeight: '800', color: colors.slate900 },
  billBtn: { backgroundColor: colors.orange600, borderRadius: radius.sm, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  billBtnOff: { opacity: 0.4 },
  billBtnText: { color: colors.white, fontSize: 17, fontWeight: '900' },
});
