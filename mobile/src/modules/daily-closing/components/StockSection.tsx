/**
 * Stock & Shawarmas — mirrors the web Daily Closing section.
 * Opening / Closing / Order per item (Opening pre-filled from yesterday's
 * Closing + Order), a reason when Opening differs, shawarmas sold, and the
 * estimated-sales cross-check against Total Revenue.
 *
 * Saving: edits stay in local drafts; the whole table is saved 5 s after
 * typing stops, only when something changed, one save at a time. Offline it
 * is queued. The server reply never overwrites what's being typed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View, Text, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { KeyboardDoneBar } from '@/core/ui/components/KeyboardDoneBar';
import { colors, radius, shadow } from '@/core/ui/theme/colors';
import { formatCurrency } from '@/modules/daily-closing/utils/formatUtils';
import { useDailyStock, useSaveStock } from '@/modules/daily-closing/hooks/useDailyStock';
import { registerStockFlush } from '@/modules/daily-closing/stockPendingSave';
import {
  SHAWARMA_KINDS,
  buildStockPayload,
  computeEstimatedSales,
  draftsFromView,
  isMismatch,
  toNum,
  visibleItems,
  type DailyClosingStockView,
  type RowDraft,
  type StockPayload,
} from '@/modules/daily-closing/stock';

interface Props {
  date: string;
  readonly: boolean;
  /** Live Total Revenue from the closing (null until Closing Cash is saved). */
  totalRevenue: number | null;
  zomatoSales: number;
  swiggySales: number;
}

const SAVE_DELAY_MS = 5000;
const MARKUP_PCT = 30; // mirror of AGGREGATOR_MARKUP_PCT in lib/finance.ts
const KB_ID = 'stock-section-kb';

export function StockSection({ date, readonly, totalRevenue, zomatoSales, swiggySales }: Props) {
  const { data: view, isLoading, isError } = useDailyStock(date);
  const saveStock = useSaveStock(date);

  const [rows, setRows] = useState<Record<string, RowDraft>>({});
  const [shawarma, setShawarma] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'pending' | 'saving' | 'queued' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');

  const loadedFor = useRef<string | null>(null);
  const lastSavedJson = useRef<string | null>(null);
  const latest = useRef<StockPayload | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  // Hydrate drafts once per day (not on every server reply).
  useEffect(() => {
    if (!view || loadedFor.current === date) return;
    const d = draftsFromView(view);
    setRows(d.rows);
    setShawarma(d.shawarma);
    lastSavedJson.current = JSON.stringify(buildStockPayload(visibleItems(view), d.rows, d.shawarma));
    loadedFor.current = date;
    setStatus('idle');
  }, [view, date]);

  const editable = !!view && !readonly && !view.locked;
  const items = view ? visibleItems(view) : [];
  const payload = view ? buildStockPayload(items, rows, shawarma) : null;
  latest.current = payload;

  const runSave = useCallback((): Promise<void> => {
    const run = chain.current.then(async () => {
      const body = latest.current;
      if (!body) return;
      const json = JSON.stringify(body);
      if (json === lastSavedJson.current) {
        setStatus('idle');
        return;
      }
      setStatus('saving');
      try {
        const outcome = await saveStock.mutateAsync(body);
        lastSavedJson.current = json;
        setErrorText('');
        setStatus(JSON.stringify(latest.current) === json ? (outcome === 'queued' ? 'queued' : 'idle') : 'pending');
      } catch (e) {
        setErrorText(e instanceof Error ? e.message : "Couldn't save stock.");
        setStatus('error');
        throw e;
      }
    });
    chain.current = run.catch(() => {});
    return run;
  }, [saveStock]);

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    await runSave();
  }, [runSave]);

  // Debounced autosave on any change.
  const json = payload ? JSON.stringify(payload) : null;
  useEffect(() => {
    if (!editable || json === null || loadedFor.current !== date) return;
    if (json === lastSavedJson.current) return;
    setStatus('pending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void runSave().catch(() => {});
    }, SAVE_DELAY_MS);
  }, [json, editable, date, runSave]);

  // Save right away when the app goes to background, and expose flush to Save & Close.
  useEffect(() => {
    registerStockFlush(flush);
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') void flush().catch(() => {});
    });
    return () => {
      sub.remove();
      registerStockFlush(null);
      void flush().catch(() => {});
    };
  }, [flush]);

  if (isLoading || !view) {
    return (
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>Stock & Shawarmas</Text>
        {isError ? <Text style={styles.error}>Couldn't load stock. Pull down to retry.</Text> : <ActivityIndicator color={colors.orange600} />}
      </View>
    );
  }

  const setRow = (id: string, patch: Partial<RowDraft>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  const priceOf = (id: string) =>
    (view.locked ? view.stock.find((r) => r.itemId === id)?.unitPrice : view.config.items.find((i) => i.id === id)?.unitPrice) ?? null;
  const estimate = computeEstimatedSales(
    items.map((i) => ({ itemId: i.id, itemName: i.name, opening: toNum(rows[i.id]?.opening ?? ''), closing: toNum(rows[i.id]?.closing ?? ''), order: toNum(rows[i.id]?.order ?? ''), unitPrice: priceOf(i.id) })),
    payload!.shawarmaSold,
    view.locked ? view.shawarmaPrices : view.config.shawarmaPrices,
  );
  const platform = (zomatoSales || 0) + (swiggySales || 0);
  const markupRemoved = Math.round(platform * MARKUP_PCT) / 100;
  const comparable = totalRevenue !== null ? totalRevenue - markupRemoved : null;
  const difference = comparable !== null ? Math.round((comparable - estimate.total) * 100) / 100 : null;
  const mismatched = items.filter((i) => isMismatch(view.expectedOpening[i.id], toNum(rows[i.id]?.opening ?? '')));

  const statusText =
    status === 'pending' ? 'Unsaved changes…' : status === 'saving' ? 'Saving…' : status === 'queued' ? 'Saved offline — will sync' : status === 'error' ? `Couldn't save — ${errorText}` : '';

  const numInput = (value: string, onChange: (v: string) => void, highlight = false) =>
    editable ? (
      <TextInput
        style={[styles.cell, highlight && styles.cellMismatch]}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        inputAccessoryViewID={KB_ID}
        placeholderTextColor={colors.slate400}
      />
    ) : (
      <Text style={styles.cellReadonly}>{value === '' ? '—' : value}</Text>
    );

  return (
    <View style={styles.card}>
      <KeyboardDoneBar nativeID={KB_ID} />
      <Text style={styles.sectionLabel}>Stock & Shawarmas</Text>
      {!view.hasPreviousStock ? (
        <Text style={styles.info}>First day of stock tracking: just enter Closing and Order.</Text>
      ) : null}

      <View style={[styles.row, styles.headRow]}>
        <Text style={[styles.itemCol, styles.head]}>Item</Text>
        <Text style={[styles.numCol, styles.head]}>Open</Text>
        <Text style={[styles.numCol, styles.head]}>Close</Text>
        <Text style={[styles.numCol, styles.head]}>Order</Text>
        <Text style={[styles.soldCol, styles.head]}>Sold</Text>
      </View>
      {items.map((item) => {
        const r = rows[item.id] ?? { opening: '', closing: '', order: '', reason: '' };
        const expected = view.expectedOpening[item.id];
        const mismatch = isMismatch(expected, toNum(r.opening));
        const line = estimate.lines.find((l) => l.itemId === item.id);
        const price = priceOf(item.id);
        return (
          <View key={item.id} style={styles.row}>
            <View style={styles.itemCol}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemSub}>{price === null ? 'price not set' : `${formatCurrency(price)}/pc`}</Text>
              {typeof expected === 'number' ? <Text style={[styles.itemSub, mismatch && styles.mismatchText]}>exp {expected}</Text> : null}
            </View>
            <View style={styles.numCol}>{numInput(r.opening, (v) => setRow(item.id, { opening: v }), mismatch)}</View>
            <View style={styles.numCol}>{numInput(r.closing, (v) => setRow(item.id, { closing: v }))}</View>
            <View style={styles.numCol}>{numInput(r.order, (v) => setRow(item.id, { order: v }))}</View>
            <Text style={styles.soldCol}>{line ? String(line.sold) : '—'}</Text>
          </View>
        );
      })}

      {mismatched.length > 0 ? (
        <View style={styles.mismatchBox}>
          <Text style={styles.mismatchTitle}>Opening doesn't match yesterday's Closing + Order — add a reason to close the day.</Text>
          {mismatched.map((i) => (
            <View key={i.id} style={styles.reasonRow}>
              <Text style={styles.reasonLabel}>
                {i.name}: {rows[i.id]?.opening} (expected {view.expectedOpening[i.id]})
              </Text>
              {editable ? (
                <TextInput
                  style={styles.reasonInput}
                  value={rows[i.id]?.reason ?? ''}
                  onChangeText={(v) => setRow(i.id, { reason: v })}
                  placeholder="e.g. 1 spoiled, delivery short by 2"
                  placeholderTextColor={colors.slate400}
                  maxLength={200}
                />
              ) : (
                <Text style={styles.cellReadonly}>{rows[i.id]?.reason || '—'}</Text>
              )}
            </View>
          ))}
        </View>
      ) : null}

      <Text style={[styles.sectionLabel, styles.subHeading]}>Total shawarmas sold</Text>
      <View style={styles.shawarmaGrid}>
        {SHAWARMA_KINDS.map((k) => (
          <View key={k.key} style={styles.shawarmaCell}>
            <Text style={styles.itemSub}>{k.label}</Text>
            {editable ? (
              <TextInput
                style={styles.cell}
                value={shawarma[k.key] ?? '0'}
                onChangeText={(v) => setShawarma((s) => ({ ...s, [k.key]: v }))}
                keyboardType="number-pad"
                inputAccessoryViewID={KB_ID}
              />
            ) : (
              <Text style={styles.cellReadonly}>{shawarma[k.key] ?? '0'}</Text>
            )}
          </View>
        ))}
      </View>

      <View style={styles.estimateBox}>
        <View style={styles.estRow}><Text style={styles.estLabel}>Estimated from stock</Text><Text style={styles.estValue}>{formatCurrency(estimate.stockTotal)}</Text></View>
        <View style={styles.estRow}><Text style={styles.estLabel}>Estimated from shawarmas</Text><Text style={styles.estValue}>{formatCurrency(estimate.shawarmaTotal)}</Text></View>
        <View style={styles.estRow}><Text style={[styles.estLabel, styles.bold]}>Estimated sales</Text><Text style={[styles.estValue, styles.bold]}>{formatCurrency(estimate.total)}</Text></View>
        <View style={styles.estRow}><Text style={styles.estLabel}>Total Revenue (actual)</Text><Text style={styles.estValue}>{totalRevenue !== null ? formatCurrency(totalRevenue) : '— (enter Closing Cash)'}</Text></View>
        {difference !== null ? (
          <View style={styles.estRow}>
            <Text style={styles.estLabel}>Difference (after {MARKUP_PCT}% off Zomato/Swiggy)</Text>
            <Text style={[styles.estValue, styles.bold, { color: difference < 0 ? colors.rose600 : colors.emerald700 }]}>
              {difference > 0 ? '+' : ''}{formatCurrency(difference)}
            </Text>
          </View>
        ) : null}
        {estimate.negativeItems.length > 0 ? <Text style={styles.warn}>Closing is more than Opening for {estimate.negativeItems.join(', ')} — counted as 0 sold.</Text> : null}
      </View>

      {statusText ? <Text style={[styles.status, status === 'error' && styles.error]}>{statusText}</Text> : null}
    </View>
  );
}

// Re-export for callers that only need the type.
export type { DailyClosingStockView };

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.cardBorder, padding: 20, ...shadow.card },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase', color: colors.slate400, marginBottom: 8 },
  subHeading: { marginTop: 14 },
  info: { fontSize: 12, color: colors.sky600, backgroundColor: colors.sky50, borderRadius: radius.sm, padding: 8, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.slate100, gap: 6 },
  headRow: { borderBottomColor: colors.slate200 },
  head: { fontSize: 10, fontWeight: '700', color: colors.slate400, textTransform: 'uppercase' },
  itemCol: { flex: 1.6 },
  numCol: { flex: 1 },
  soldCol: { width: 40, textAlign: 'right', fontWeight: '700', color: colors.slate700 },
  itemName: { fontSize: 14, fontWeight: '700', color: colors.slate800 },
  itemSub: { fontSize: 11, color: colors.slate400 },
  mismatchText: { color: colors.rose600, fontWeight: '700' },
  cell: {
    backgroundColor: colors.slate50, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200,
    paddingVertical: 8, paddingHorizontal: 6, fontSize: 15, textAlign: 'center', color: colors.slate900, fontVariant: ['tabular-nums'],
  },
  cellMismatch: { borderColor: colors.rose600, backgroundColor: colors.rose50 },
  cellReadonly: { fontSize: 15, fontWeight: '600', color: colors.slate900, textAlign: 'center' },
  mismatchBox: { marginTop: 10, backgroundColor: colors.rose50, borderColor: colors.rose200, borderWidth: 1, borderRadius: radius.inner, padding: 10, gap: 8 },
  mismatchTitle: { fontSize: 12, fontWeight: '700', color: colors.rose700 },
  reasonRow: { gap: 4 },
  reasonLabel: { fontSize: 12, fontWeight: '600', color: colors.slate700 },
  reasonInput: { backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200, padding: 8, fontSize: 14, color: colors.slate900 },
  shawarmaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  shawarmaCell: { flexBasis: '47%', flexGrow: 1, gap: 4 },
  estimateBox: { marginTop: 14, backgroundColor: colors.slate50, borderRadius: radius.inner, padding: 12, gap: 4 },
  estRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  estLabel: { fontSize: 13, color: colors.slate500, flexShrink: 1 },
  estValue: { fontSize: 13, fontWeight: '600', color: colors.slate800 },
  bold: { fontWeight: '800', color: colors.slate900 },
  warn: { fontSize: 12, color: colors.amber800, marginTop: 4 },
  status: { fontSize: 12, color: colors.slate400, marginTop: 10 },
  error: { color: colors.rose600, fontSize: 12 },
});
