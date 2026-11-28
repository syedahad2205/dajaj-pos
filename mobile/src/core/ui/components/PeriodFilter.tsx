/**
 * Date-range filter for list screens (Transactions, Passbook):
 *   usePeriod()      — state: a preset ("7 days", "This month", …) or a custom From–To range.
 *   <PeriodDropdown> — the "Period  7 days ▾" button (presets + "Custom range…").
 *   <CustomRangeRow> — shown under it when Custom is picked: [From date] → [To date],
 *                      each opening a calendar. Dates never go past today, and
 *                      From is never after To.
 * The website's Transactions and Account Statement pages have From/To date fields.
 */
import React, { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { istDateKey, presetRange } from '@shared/dates';
import { Dropdown } from '@/core/ui/components/Choice';
import { colors } from '@/core/ui/theme/colors';

export type PeriodPreset = 'today' | 'yesterday' | '7d' | 'month' | '30d';
export type PeriodKey = PeriodPreset | 'custom';

const OPTIONS: Array<{ value: PeriodKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: '30d', label: '30 days' },
  { value: 'custom', label: 'Custom' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateLabel = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export interface PeriodState {
  period: PeriodKey;
  /** The range to query, YYYY-MM-DD inclusive. */
  range: { from: string; to: string };
  setPeriod: (p: PeriodKey) => void;
  setFrom: (key: string) => void;
  setTo: (key: string) => void;
}

export function usePeriod(initial: PeriodPreset): PeriodState {
  const [period, setPeriodState] = useState<PeriodKey>(initial);
  const [custom, setCustom] = useState(() => presetRange(initial));
  const range = useMemo(() => (period === 'custom' ? custom : presetRange(period)), [period, custom]);
  return {
    period,
    range,
    setPeriod: (p) => {
      // Custom starts from whatever was showing, so the dates are already sensible.
      if (p === 'custom' && period !== 'custom') setCustom(range);
      setPeriodState(p);
    },
    setFrom: (from) => setCustom((c) => ({ from, to: from > c.to ? from : c.to })),
    setTo: (to) => setCustom((c) => ({ from: to < c.from ? to : c.from, to })),
  };
}

export function PeriodDropdown({ state, style }: { state: PeriodState; style?: StyleProp<ViewStyle> }) {
  return <Dropdown label="Period" options={OPTIONS} value={state.period} onChange={state.setPeriod} style={style} />;
}

export function CustomRangeRow({ state }: { state: PeriodState }) {
  if (state.period !== 'custom') return null;
  return (
    <View style={styles.row}>
      <DateButton label="From" value={state.range.from} onChange={state.setFrom} />
      <Text style={styles.arrow}>→</Text>
      <DateButton label="To" value={state.range.to} onChange={state.setTo} />
    </View>
  );
}

function DateButton({ label, value, onChange }: { label: string; value: string; onChange: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const insets = useSafeAreaInsets();
  const today = istDateKey();
  const max = new Date(`${today}T00:00:00`);
  const pick = (key: string) => onChange(key > today ? today : key);

  return (
    <>
      <Pressable
        onPress={() => {
          setDraft(value);
          setOpen(true);
        }}
        style={({ pressed }) => [styles.dateBtn, pressed && { backgroundColor: colors.slate50 }]}
        accessibilityRole="button"
        accessibilityLabel={`${label} date: ${dateLabel(value)}`}
      >
        <Text style={styles.dateLabel}>{label}</Text>
        <Text style={styles.dateValue} numberOfLines={1}>
          {dateLabel(value)}
        </Text>
      </Pressable>

      {/* Android shows its own calendar dialog. */}
      {open && Platform.OS === 'android' ? (
        <DateTimePicker
          value={new Date(`${value}T00:00:00`)}
          mode="date"
          display="calendar"
          maximumDate={max}
          onChange={(event, selected) => {
            setOpen(false);
            if (event.type === 'set' && selected) pick(keyOf(selected));
          }}
        />
      ) : null}

      {/* iOS: a calendar in a bottom sheet, confirmed with Done. */}
      {Platform.OS === 'ios' ? (
        <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
            <Pressable style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => undefined}>
              <View style={styles.sheetHead}>
                <Text style={styles.sheetTitle}>{label} date</Text>
                <Pressable
                  onPress={() => {
                    setOpen(false);
                    pick(draft);
                  }}
                  hitSlop={10}
                >
                  <Text style={styles.done}>Done</Text>
                </Pressable>
              </View>
              <DateTimePicker
                value={new Date(`${draft}T00:00:00`)}
                mode="date"
                display="inline"
                maximumDate={max}
                themeVariant="light"
                onChange={(_, selected) => {
                  if (selected) setDraft(keyOf(selected));
                }}
              />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { fontSize: 15, color: colors.slate400 },
  dateBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.slate200,
    backgroundColor: colors.white,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dateLabel: { fontSize: 11, fontWeight: '700', color: colors.slate500, textTransform: 'uppercase', letterSpacing: 0.6 },
  dateValue: { fontSize: 14, fontWeight: '700', color: colors.slate900, marginTop: 1 },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 12, paddingTop: 8 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 10 },
  sheetTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate500 },
  done: { fontSize: 16, fontWeight: '800', color: colors.sky600 },
});
