/**
 * Building blocks for the Admin screens, so every screen looks and behaves the
 * same and stays short: a scrolling page with pull-to-refresh and
 * loading/error states, cards, label/value rows, form fields and chips.
 */
import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, radius } from '@/core/ui/theme/colors';

export const rupees = (n: number | null | undefined, decimals = 0) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;

export function AdminPage({
  loading,
  error,
  onRefresh,
  refreshing = false,
  children,
}: {
  loading?: boolean;
  error?: unknown;
  onRefresh?: () => void;
  refreshing?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.pageContent}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
    >
      {loading ? <ActivityIndicator style={{ marginTop: 24 }} /> : null}
      {error ? <Text style={styles.error}>{error instanceof Error ? error.message : String(error)}</Text> : null}
      {!loading ? children : null}
    </ScrollView>
  );
}

export function Card({ title, right, children }: { title?: string; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <View style={styles.card}>
      {title || right ? (
        <View style={styles.cardHead}>
          {title ? <Text style={styles.cardTitle}>{title}</Text> : <View />}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Row({ label, value, sub, strong, onPress, tone }: { label: string; value?: string; sub?: string; strong?: boolean; onPress?: () => void; tone?: 'good' | 'bad' | 'muted' }) {
  const body = (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, strong && styles.strong]} numberOfLines={2}>{label}</Text>
        {sub ? <Text style={styles.rowSub} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {value !== undefined ? (
        <Text style={[styles.rowValue, strong && styles.strong, tone === 'good' && styles.good, tone === 'bad' && styles.bad, tone === 'muted' && styles.mutedText]}>{value}</Text>
      ) : null}
      {onPress ? <Text style={styles.chev}>›</Text> : null}
    </View>
  );
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.6 }}>{body}</Pressable> : body;
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, tone === 'good' && styles.good, tone === 'bad' && styles.bad]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

export function StatGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.statGrid}>{children}</View>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 4, marginBottom: 10 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={colors.slate400} {...props} style={[styles.input, props.style]} />
    </View>
  );
}

export function Chips<T extends string>({ options, value, onChange }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.chip, o.value === value && styles.chipOn]}>
          <Text style={[styles.chipText, o.value === value && styles.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SmallButton({ title, onPress, tone = 'default', disabled }: { title: string; onPress: () => void; tone?: 'default' | 'primary' | 'danger'; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.small, tone === 'primary' && styles.smallPrimary, tone === 'danger' && styles.smallDanger, disabled && { opacity: 0.4 }]}>
      <Text style={[styles.smallText, tone !== 'default' && { color: colors.white }]}>{title}</Text>
    </Pressable>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={styles.empty}>{text}</Text>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  pageContent: { padding: 12, gap: 10, paddingBottom: 40 },
  error: { color: colors.rose700, backgroundColor: colors.rose50, padding: 12, borderRadius: radius.sm, fontWeight: '600' },
  card: { backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.slate200, padding: 14, gap: 4 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  cardTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate500 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.slate200 },
  rowLabel: { fontSize: 14, color: colors.slate800 },
  rowSub: { fontSize: 12, color: colors.slate500, marginTop: 1 },
  rowValue: { fontSize: 14, fontWeight: '700', color: colors.slate900 },
  strong: { fontWeight: '900', color: colors.slate900 },
  good: { color: colors.emerald700 },
  bad: { color: colors.rose600 },
  mutedText: { color: colors.slate400 },
  chev: { fontSize: 20, color: colors.slate400 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200, padding: 12 },
  statLabel: { fontSize: 11, fontWeight: '700', color: colors.slate500, textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { fontSize: 20, fontWeight: '900', color: colors.slate900, marginTop: 4 },
  fieldLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: colors.slate400 },
  input: { borderWidth: 1, borderColor: colors.slate200, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.slate900, backgroundColor: colors.white },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.slate200, backgroundColor: colors.white },
  chipOn: { backgroundColor: colors.slate900, borderColor: colors.slate900 },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.slate600 },
  chipTextOn: { color: colors.white },
  small: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.slate200, backgroundColor: colors.white },
  smallPrimary: { backgroundColor: colors.slate900, borderColor: colors.slate900 },
  smallDanger: { backgroundColor: colors.rose600, borderColor: colors.rose600 },
  smallText: { fontSize: 13, fontWeight: '800', color: colors.slate800 },
  empty: { color: colors.slate500, fontSize: 13, padding: 8 },
});
