/**
 * Expense trends — every expense category, month by month. Same report as the
 * website's Reports page (components/finance/ExpenseTrends.tsx):
 *   1. Compare — lines for the categories you pick (any of them, up to 8, plus
 *      "All expenses"). Each line keeps its colour. Tap the chart for a month's values.
 *   2. Every category, biggest first: this month so far, last month + change, trend.
 *   3. Tap a category — its monthly bars and the biggest entries of a month.
 * Server: /api/finance/reports/expense-trends.
 */
import React, { useMemo, useState } from 'react';
import { Modal as RNModal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle, G, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_COMPARE, SERIES_COLORS, changePct, monthLabel, type ExpenseTrendCategory, type ExpenseTrends } from '@shared/finance/expenseTrends';
import { financeApi } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Empty } from '@/modules/admin/ui';
import { Modal } from '@/core/ui/components/Modal';
import { colors } from '@/core/ui/theme/colors';

const TOTAL_KEY = '__all__';
const TOTAL_LABEL = 'All expenses';

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function compactRupees(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(n / 100000).toFixed(abs >= 1000000 ? 0 : 1).replace(/\.0$/, '')}L`;
  if (abs >= 1000) return `₹${(n / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(n)}`;
}

function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

type Series = { key: string; name: string; color: string; values: number[] };

export function ExpenseTrendsScreen() {
  const [months, setMonths] = useState<'6' | '12'>('6');
  const q = useQuery({ queryKey: ['fin-expense-trends', months], queryFn: () => financeApi.expenseTrends(Number(months)) });
  const data = q.data;
  const [selected, setSelected] = useState<Array<{ key: string; slot: number }> | null>(null);
  const [picker, setPicker] = useState(false);
  const [open, setOpen] = useState<ExpenseTrendCategory | null>(null);
  const [showAll, setShowAll] = useState(false);

  const chosen = selected ?? (data ? data.categories.slice(0, 3).map((c, i) => ({ key: c.name, slot: i })) : []);
  const series: Series[] = useMemo(
    () =>
      !data
        ? []
        : chosen
            .map(({ key, slot }) => {
              const values = key === TOTAL_KEY ? data.monthTotals : data.categories.find((c) => c.name === key)?.totals;
              return values ? ({ key, name: key === TOTAL_KEY ? TOTAL_LABEL : key, color: SERIES_COLORS[slot] as string, values } as Series) : null;
            })
            .filter((s): s is Series => s !== null),
    [data, chosen],
  );

  const toggle = (key: string) => {
    const list = chosen;
    if (list.some((s) => s.key === key)) return setSelected(list.filter((s) => s.key !== key));
    if (list.length >= MAX_COMPARE) return;
    const used = new Set(list.map((s) => s.slot));
    setSelected([...list, { key, slot: SERIES_COLORS.findIndex((_, i) => !used.has(i)) }]);
  };

  const n = data?.months.length ?? 0;
  const cur = n - 1;
  const prev = n - 2;
  const rows = data ? (showAll ? data.categories : data.categories.slice(0, 10)) : [];
  const names = chosen.map((s) => (s.key === TOTAL_KEY ? TOTAL_LABEL : s.key));

  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Chips<'6' | '12'> options={[{ value: '6', label: '6 months' }, { value: '12', label: '12 months' }]} value={months} onChange={setMonths} />
      {data && data.categories.length === 0 ? <Empty text="No expenses in these months." /> : null}
      {data && data.categories.length > 0 ? (
        <>
          <Card title="Compare">
            <Pressable onPress={() => setPicker(true)} style={({ pressed }) => [styles.pickerBtn, pressed && { backgroundColor: colors.slate50 }]} accessibilityRole="button">
              <Text style={styles.pickerText} numberOfLines={1}>
                <Text style={styles.pickerLabel}>Lines  </Text>
                {names.length === 0 ? 'Choose categories' : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`}
              </Text>
              <Text style={styles.caret}>▾</Text>
            </Pressable>
            {series.length === 0 ? <Empty text="Pick categories to compare." /> : <LineChart months={data.months} series={series} />}
          </Card>

          <Card title={`Every category · ${monthLabel(data.months[cur])} so far · ${monthLabel(data.months[prev])}`}>
            {rows.map((c) => {
              const pct = prev >= 1 ? changePct(c.totals[prev], c.totals[prev - 1]) : null;
              return (
                <Pressable key={c.name} onPress={() => setOpen(c)} style={({ pressed }) => [styles.catRow, pressed && { backgroundColor: colors.slate50 }]} accessibilityRole="button" accessibilityHint="Shows its months">
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.catName} numberOfLines={1}>
                      {c.name}
                    </Text>
                    <Sparkline values={c.totals} />
                  </View>
                  <View style={styles.catNums}>
                    <Text style={styles.catCur}>{rupees(c.totals[cur])}</Text>
                    <Text style={styles.catPrev}>
                      {monthLabel(data.months[prev])} {rupees(c.totals[prev])}
                    </Text>
                    <ChangeBadge pct={pct} />
                  </View>
                </Pressable>
              );
            })}
            {data.categories.length > 10 ? (
              <Pressable onPress={() => setShowAll((v) => !v)} style={styles.moreBtn}>
                <Text style={styles.moreText}>{showAll ? 'Show top 10' : `Show all ${data.categories.length} categories`}</Text>
              </Pressable>
            ) : null}
            <Text style={styles.foot}>
              Change compares {monthLabel(data.months[prev])} with {monthLabel(data.months[prev - 1] ?? data.months[prev])} (full months). Tap a category for its months.
            </Text>
          </Card>

          <ComparePicker visible={picker} onClose={() => setPicker(false)} data={data} selected={chosen} onToggle={toggle} onClear={() => setSelected([])} />
          {open ? (
            <CategoryDetail
              category={open}
              months={data.months}
              onClose={() => setOpen(null)}
              comparing={chosen.some((s) => s.key === open.name)}
              canCompare={chosen.length < MAX_COMPARE}
              onCompare={() => toggle(open.name)}
            />
          ) : null}
        </>
      ) : null}
    </AdminPage>
  );
}

function ChangeBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <Text style={[styles.badge, { color: colors.slate400 }]}>—</Text>;
  const color = pct === 0 ? colors.slate500 : pct > 0 ? colors.rose600 : colors.emerald700;
  return <Text style={[styles.badge, { color }]}>{pct === 0 ? '– 0%' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`}</Text>;
}

function Sparkline({ values }: { values: number[] }) {
  const w = 90;
  const h = 22;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [2 + (i * (w - 4)) / Math.max(1, values.length - 1), h - 3 - (v / max) * (h - 6)] as const);
  return (
    <Svg width={w} height={h} style={{ marginTop: 4 }}>
      <Polyline points={pts.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke={SERIES_COLORS[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.5} fill={SERIES_COLORS[0]} />
    </Svg>
  );
}

function LineChart({ months, series }: { months: string[]; series: Series[] }) {
  const [W, setW] = useState(320);
  const [pick, setPick] = useState<number | null>(null);
  const H = 210;
  const left = 44;
  const right = series.length <= 4 ? Math.min(96, Math.round(W * 0.26)) : 10;
  const top = 10;
  const bottom = 24;
  const last = months.length - 1;
  const ticks = niceTicks(Math.max(1, ...series.flatMap((s) => s.values)));
  const yMax = ticks[ticks.length - 1];
  const x = (i: number) => left + (i * (W - left - right)) / Math.max(1, last);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / yMax);
  const endLabels =
    series.length <= 4
      ? series
          .map((s) => ({ name: s.name, y: y(s.values[last]) }))
          .sort((a, b) => a.y - b.y)
          .reduce<Array<{ name: string; y: number }>>((acc, l) => [...acc, { ...l, y: acc.length ? Math.max(l.y, acc[acc.length - 1].y + 13) : l.y }], [])
      : [];

  return (
    <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
      <View style={styles.legend}>
        {series.map((s) => (
          <View key={s.key} style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: s.color }]} />
            <Text style={styles.legendText}>{s.name}</Text>
          </View>
        ))}
      </View>
      <Pressable
        onPress={(e) => {
          const i = Math.round(((e.nativeEvent.locationX - left) / (W - left - right)) * last);
          setPick(Math.min(last, Math.max(0, i)));
        }}
      >
        <Svg width={W} height={H}>
          {ticks.map((t) => (
            <G key={t}>
              <Line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke={colors.slate200} strokeWidth={1} />
              <SvgText x={left - 6} y={y(t) + 4} fontSize={10} fill={colors.slate500} textAnchor="end">
                {compactRupees(t)}
              </SvgText>
            </G>
          ))}
          {months.map((m, i) => (
            <SvgText key={m} x={x(i)} y={H - 6} fontSize={10} fill={colors.slate500} textAnchor="middle">
              {monthLabel(m)}
            </SvgText>
          ))}
          {pick !== null ? <Line x1={x(pick)} x2={x(pick)} y1={top} y2={H - bottom} stroke={colors.slate400} strokeDasharray="3 3" /> : null}
          {series.map((s) => (
            <G key={s.key}>
              <Polyline points={s.values.slice(0, last).map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <Line x1={x(last - 1)} y1={y(s.values[last - 1])} x2={x(last)} y2={y(s.values[last])} stroke={s.color} strokeWidth={2} strokeDasharray="4 4" strokeLinecap="round" />
              {s.values.map((v, i) => (
                <Circle key={i} cx={x(i)} cy={y(v)} r={pick === i ? 5 : 3.5} fill={s.color} stroke="#ffffff" strokeWidth={2} />
              ))}
            </G>
          ))}
          {endLabels.map((l) => (
            <SvgText key={l.name} x={W - right + 8} y={l.y + 4} fontSize={10} fill={colors.slate700}>
              {l.name.length > 12 ? `${l.name.slice(0, 11)}…` : l.name}
            </SvgText>
          ))}
        </Svg>
      </Pressable>
      <Text style={styles.foot}>Dashed: {monthLabel(months[last])} so far. Tap the chart to see a month's numbers.</Text>
      {pick !== null ? (
        <View style={styles.pickBox}>
          <Text style={styles.pickTitle}>
            {monthLabel(months[pick], true)}
            {pick === last ? ' (so far)' : ''}
          </Text>
          {[...series]
            .sort((a, b) => b.values[pick] - a.values[pick])
            .map((s) => (
              <View key={s.key} style={styles.pickRow}>
                <View style={[styles.dot, { backgroundColor: s.color }]} />
                <Text style={styles.pickName} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={styles.pickVal}>{rupees(s.values[pick])}</Text>
              </View>
            ))}
        </View>
      ) : null}
    </View>
  );
}

function ComparePicker({
  visible,
  onClose,
  data,
  selected,
  onToggle,
  onClear,
}: {
  visible: boolean;
  onClose: () => void;
  data: ExpenseTrends;
  selected: Array<{ key: string; slot: number }>;
  onToggle: (key: string) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useState('');
  const insets = useSafeAreaInsets();
  const full = selected.length >= MAX_COMPARE;
  const options = [{ key: TOTAL_KEY, label: TOTAL_LABEL, total: data.monthTotals.reduce((s, v) => s + v, 0) }, ...data.categories.map((c) => ({ key: c.name, label: c.name, total: c.total }))].filter(
    (o) => !q.trim() || o.label.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <RNModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => undefined}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>Lines to compare</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.done}>Done</Text>
            </Pressable>
          </View>
          <TextInput value={q} onChangeText={setQ} placeholder="Search categories…" placeholderTextColor={colors.slate400} style={styles.search} />
          <Text style={styles.hint}>{full ? `Up to ${MAX_COMPARE} lines — untick one to add another.` : `Pick up to ${MAX_COMPARE}.`}</Text>
          <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
            {options.map((o) => {
              const sel = selected.find((s) => s.key === o.key);
              const disabled = !sel && full;
              return (
                <Pressable key={o.key} onPress={() => !disabled && onToggle(o.key)} style={[styles.option, disabled && { opacity: 0.4 }]} accessibilityRole="checkbox" accessibilityState={{ checked: !!sel, disabled }}>
                  <View style={[styles.check, sel && styles.checkOn]}>{sel ? <Text style={styles.checkMark}>✓</Text> : null}</View>
                  <View style={[styles.dot, sel ? { backgroundColor: SERIES_COLORS[sel.slot] } : { borderWidth: 1, borderColor: colors.slate200 }]} />
                  <Text style={[styles.optionText, o.key === TOTAL_KEY && { fontWeight: '800' }]} numberOfLines={1}>
                    {o.label}
                  </Text>
                  <Text style={styles.optionTotal}>{compactRupees(o.total)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {selected.length ? (
            <Pressable onPress={onClear} style={styles.moreBtn}>
              <Text style={[styles.moreText, { color: colors.slate500 }]}>Clear all</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </RNModal>
  );
}

function CategoryDetail({
  category,
  months,
  onClose,
  comparing,
  canCompare,
  onCompare,
}: {
  category: ExpenseTrendCategory;
  months: string[];
  onClose: () => void;
  comparing: boolean;
  canCompare: boolean;
  onCompare: () => void;
}) {
  const [pick, setPick] = useState(Math.max(0, months.length - 2));
  const [W, setW] = useState(320);
  const H = 200;
  const left = 42;
  const top = 18;
  const bottom = 22;
  const values = category.totals;
  const ticks = niceTicks(Math.max(1, ...values));
  const yMax = ticks[ticks.length - 1];
  const slot = (W - left - 4) / months.length;
  const barW = Math.min(36, slot - 3);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / yMax);
  const full = values.slice(0, -1);
  const avg = full.length ? full.reduce((s, v) => s + v, 0) / full.length : 0;
  const entries = category.topEntries[months[pick]] ?? [];

  return (
    <Modal visible title={category.name} onClose={onClose}>
      <Text style={styles.detailSub}>
        {rupees(category.total)} over {months.length} months
      </Text>
      <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
        <Svg width={W} height={H}>
          {ticks.map((t) => (
            <G key={t}>
              <Line x1={left} x2={W - 4} y1={y(t)} y2={y(t)} stroke={colors.slate200} />
              <SvgText x={left - 6} y={y(t) + 4} fontSize={10} fill={colors.slate500} textAnchor="end">
                {compactRupees(t)}
              </SvgText>
            </G>
          ))}
          {values.map((v, i) => {
            const cx = left + slot * i + slot / 2;
            const h = Math.max(0, H - bottom - y(v));
            const r = Math.min(4, h);
            const l = cx - barW / 2;
            const rt = cx + barW / 2;
            const on = i === pick;
            return (
              <G key={months[i]} onPress={() => setPick(i)}>
                <Path d={`M${left + slot * i},${top} h${slot} V${H - bottom} h${-slot} Z`} fill="transparent" />
                {h > 0 ? (
                  <Path
                    d={`M${l},${H - bottom} V${y(v) + r} Q${l},${y(v)} ${l + r},${y(v)} H${rt - r} Q${rt},${y(v)} ${rt},${y(v) + r} V${H - bottom} Z`}
                    fill={SERIES_COLORS[0]}
                    opacity={on ? 1 : 0.55}
                  />
                ) : null}
                {on ? (
                  <SvgText x={cx} y={y(v) - 5} fontSize={10} fontWeight="700" fill={colors.slate900} textAnchor="middle">
                    {compactRupees(v)}
                  </SvgText>
                ) : null}
                <SvgText x={cx} y={H - 6} fontSize={10} fill={on ? colors.slate900 : colors.slate500} fontWeight={on ? '700' : '400'} textAnchor="middle">
                  {monthLabel(months[i])}
                </SvgText>
              </G>
            );
          })}
          {avg > 0 ? (
            <G>
              <Line x1={left} x2={W - 4} y1={y(avg)} y2={y(avg)} stroke={colors.slate500} strokeDasharray="4 4" />
              <SvgText x={W - 6} y={y(avg) - 4} fontSize={9} fill={colors.slate600} textAnchor="end">
                avg {compactRupees(avg)}
              </SvgText>
            </G>
          ) : null}
        </Svg>
      </View>
      <Text style={styles.foot}>Dashed: average of the full months. The last bar is this month so far. Tap a bar to see that month.</Text>

      <Text style={styles.entriesTitle}>
        Biggest in {monthLabel(months[pick], true)}
        {pick === months.length - 1 ? ' (so far)' : ''} · {rupees(values[pick])}
      </Text>
      {entries.length === 0 ? <Empty text="Nothing this month." /> : null}
      {entries.map((e, i) => (
        <View key={i} style={styles.entryRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.entryLabel} numberOfLines={2}>
              {e.label}
            </Text>
            <Text style={styles.entryDate}>{e.date.split('-').reverse().slice(0, 2).join('/')}</Text>
          </View>
          <Text style={styles.entryAmt}>{rupees(e.amount)}</Text>
        </View>
      ))}
      <Pressable onPress={onCompare} disabled={!comparing && !canCompare} style={[styles.compareBtn, !comparing && !canCompare && { opacity: 0.4 }]}>
        <Text style={styles.compareText}>{comparing ? 'Remove from the comparison chart' : canCompare ? 'Add to the comparison chart' : `The chart already has ${MAX_COMPARE} lines`}</Text>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pickerBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.slate200, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 },
  pickerText: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.slate900 },
  pickerLabel: { fontSize: 13, fontWeight: '600', color: colors.slate500 },
  caret: { fontSize: 13, color: colors.slate500 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendSwatch: { width: 16, height: 3, borderRadius: 2 },
  legendText: { fontSize: 12, color: colors.slate700 },
  foot: { fontSize: 11, color: colors.slate500, marginTop: 6 },
  pickBox: { marginTop: 8, borderWidth: 1, borderColor: colors.slate200, borderRadius: 12, padding: 10, gap: 4 },
  pickTitle: { fontSize: 13, fontWeight: '800', color: colors.slate900, marginBottom: 2 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickName: { flex: 1, fontSize: 13, color: colors.slate700 },
  pickVal: { fontSize: 13, fontWeight: '700', color: colors.slate900 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.slate200 },
  catName: { fontSize: 14, fontWeight: '700', color: colors.slate900 },
  catNums: { alignItems: 'flex-end', flexShrink: 0 },
  catCur: { fontSize: 14, fontWeight: '800', color: colors.slate900 },
  catPrev: { fontSize: 11, color: colors.slate500, marginTop: 1 },
  badge: { fontSize: 11, fontWeight: '800', marginTop: 1 },
  moreBtn: { paddingVertical: 10, alignItems: 'center' },
  moreText: { fontSize: 13, fontWeight: '800', color: colors.sky600 },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 12, paddingTop: 8 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 10 },
  sheetTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate500 },
  done: { fontSize: 16, fontWeight: '800', color: colors.sky600 },
  search: { borderWidth: 1, borderColor: colors.slate200, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, color: colors.slate900 },
  hint: { fontSize: 11, color: colors.slate500, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 11 },
  check: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: colors.slate400, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.slate900, borderColor: colors.slate900 },
  checkMark: { color: colors.white, fontSize: 13, fontWeight: '900' },
  optionText: { flex: 1, fontSize: 15, color: colors.slate800 },
  optionTotal: { fontSize: 12, color: colors.slate400 },
  detailSub: { fontSize: 13, color: colors.slate500, marginTop: -8, marginBottom: 8 },
  entriesTitle: { fontSize: 14, fontWeight: '800', color: colors.slate900, marginTop: 14, marginBottom: 4 },
  entryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.slate200 },
  entryLabel: { fontSize: 14, color: colors.slate800 },
  entryDate: { fontSize: 11, color: colors.slate500, marginTop: 1 },
  entryAmt: { fontSize: 14, fontWeight: '700', color: colors.slate900 },
  compareBtn: { marginTop: 14, borderWidth: 1, borderColor: colors.slate200, borderRadius: 14, paddingVertical: 11, alignItems: 'center' },
  compareText: { fontSize: 14, fontWeight: '800', color: colors.slate800 },
});
