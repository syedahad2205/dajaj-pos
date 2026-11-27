/** Pick modifiers (size, add-ons…) for an item that has choices, then add it. */
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import { colors, radius } from '@/core/ui/theme/colors';
import { defaultSelections, modifierGroups, modifierOptions, perUnit, selectionsValid, toModifiers } from '@/modules/pos/menu';
import type { MenuTreeNode, PosModifier } from '@/modules/pos/types';

interface Props {
  variant: MenuTreeNode | null;
  onClose: () => void;
  onAdd: (modifiers: PosModifier[], qty: number) => void;
}

export function VariantSheet({ variant, onClose, onAdd }: Props) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (variant) {
      setSelected(defaultSelections(variant));
      setQty(1);
    }
  }, [variant]);

  if (!variant) return null;
  const modifiers = toModifiers(variant, selected);
  const valid = selectionsValid(variant, selected);

  const toggle = (group: MenuTreeNode, optionId: string) =>
    setSelected((s) => {
      const current = s[group.id] ?? [];
      if (group.selectionType === 'single' || group.maxSelection === 1) return { ...s, [group.id]: current.includes(optionId) && group.minSelection === 0 ? [] : [optionId] };
      if (current.includes(optionId)) return { ...s, [group.id]: current.filter((id) => id !== optionId) };
      if (group.maxSelection > 0 && current.length >= group.maxSelection) return s;
      return { ...s, [group.id]: [...current, optionId] };
    });

  return (
    <Modal visible title={variant.name} onClose={onClose}>
      <ScrollView style={styles.body} contentContainerStyle={{ gap: 14 }}>
        {modifierGroups(variant).map((group) => (
          <View key={group.id} style={{ gap: 6 }}>
            <Text style={styles.groupTitle}>
              {group.name}
              {group.minSelection > 0 ? '  · required' : ''}
            </Text>
            <View style={styles.options}>
              {modifierOptions(group).map((opt) => {
                const on = (selected[group.id] ?? []).includes(opt.id);
                return (
                  <Pressable key={opt.id} onPress={() => toggle(group, opt.id)} style={[styles.option, on && styles.optionOn]}>
                    <Text style={[styles.optionText, on && styles.optionTextOn]}>{opt.name}</Text>
                    {opt.price > 0 ? <Text style={[styles.optionPrice, on && styles.optionTextOn]}>+₹{opt.price}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
        <View style={styles.qtyRow}>
          <Text style={styles.groupTitle}>Quantity</Text>
          <View style={styles.stepper}>
            <Pressable style={styles.stepBtn} onPress={() => setQty((q) => Math.max(1, q - 1))}><Text style={styles.stepText}>−</Text></Pressable>
            <Text style={styles.qty}>{qty}</Text>
            <Pressable style={styles.stepBtn} onPress={() => setQty((q) => q + 1)}><Text style={styles.stepText}>+</Text></Pressable>
          </View>
        </View>
      </ScrollView>
      <Button
        title={`Add · ₹${perUnit(variant.price, modifiers) * qty}`}
        disabled={!valid}
        onPress={() => onAdd(modifiers, qty)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { maxHeight: 460, marginBottom: 12 },
  groupTitle: { fontSize: 13, fontWeight: '800', color: colors.slate800 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.slate200, backgroundColor: colors.white, minWidth: 90 },
  optionOn: { borderColor: colors.orange600, backgroundColor: colors.orange50 },
  optionText: { fontSize: 14, fontWeight: '700', color: colors.slate700 },
  optionTextOn: { color: colors.orange600 },
  optionPrice: { fontSize: 12, color: colors.slate500, marginTop: 2 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.slate100, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '800', color: colors.slate900 },
  qty: { fontSize: 18, fontWeight: '800', minWidth: 28, textAlign: 'center', color: colors.slate900 },
});
