/**
 * Pick-one controls that replace the old rows of filter "chips".
 *
 *   Segmented — 2–3 short options in one joined bar (e.g. Expense | Income).
 *   Dropdown  — a single button showing the current choice ("Period: 7 days ▾");
 *               tapping it opens a sheet listing the options.
 *   Choice    — picks one of the two automatically: Segmented when the options
 *               fit on one line, Dropdown otherwise.
 *
 * The website has the same pair: components/ui/SegmentedControl.tsx and
 * components/ui/NativeSelectField.tsx.
 */
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/core/ui/theme/colors';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

interface ChoiceProps<T extends string> {
  options: Array<ChoiceOption<T>>;
  value: T;
  onChange: (v: T) => void;
  /** Shown before the value on a Dropdown ("Period: 7 days") and as the sheet's title. */
  label?: string;
  style?: StyleProp<ViewStyle>;
}

/** Fits as a Segmented bar: at most 3 options with short labels. */
export function fitsSegmented(options: Array<ChoiceOption<string>>): boolean {
  return options.length >= 1 && options.length <= 3 && options.reduce((n, o) => n + o.label.length, 0) <= 34;
}

export function Choice<T extends string>(props: ChoiceProps<T>) {
  return fitsSegmented(props.options) ? <Segmented {...props} /> : <Dropdown {...props} />;
}

export function Segmented<T extends string>({ options, value, onChange, style }: ChoiceProps<T>) {
  return (
    <View style={[styles.segment, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.segmentItem, on && styles.segmentItemOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.segmentText, on && styles.segmentTextOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Dropdown<T extends string>({ options, value, onChange, label, style }: ChoiceProps<T>) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.slate50 }, style]}
        accessibilityRole="button"
        accessibilityLabel={`${label ? `${label}: ` : ''}${current?.label ?? 'Choose'}`}
      >
        <Text style={styles.buttonText} numberOfLines={1}>
          {label ? <Text style={styles.buttonLabel}>{label}  </Text> : null}
          {current?.label ?? 'Choose…'}
        </Text>
        <Text style={styles.caret}>▾</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => undefined}>
            {label ? <Text style={styles.sheetTitle}>{label}</Text> : null}
            <ScrollView style={{ maxHeight: 420 }}>
              {options.map((o) => {
                const on = o.value === value;
                return (
                  <Pressable
                    key={o.value}
                    onPress={() => {
                      setOpen(false);
                      if (!on) onChange(o.value);
                    }}
                    style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.slate50 }]}
                  >
                    <Text style={[styles.optionText, on && styles.optionTextOn]}>{o.label}</Text>
                    {on ? <Text style={styles.check}>✓</Text> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.slate100, borderRadius: 12, padding: 3 },
  segmentItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 6, borderRadius: 9 },
  segmentItemOn: {
    backgroundColor: colors.white,
    shadowColor: '#0f172a',
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.slate500 },
  segmentTextOn: { color: colors.slate900 },

  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.slate200,
    backgroundColor: colors.white,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  buttonText: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.slate900 },
  buttonLabel: { fontSize: 13, fontWeight: '600', color: colors.slate500 },
  caret: { fontSize: 13, color: colors.slate500 },

  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 8, paddingHorizontal: 8 },
  sheetTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate500, paddingHorizontal: 12, paddingVertical: 10 },
  option: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 14, borderRadius: 10 },
  optionText: { flex: 1, fontSize: 16, color: colors.slate800 },
  optionTextOn: { fontWeight: '800', color: colors.slate900 },
  check: { fontSize: 16, fontWeight: '900', color: colors.slate900 },
});
