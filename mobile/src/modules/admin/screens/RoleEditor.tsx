/**
 * Create or edit a custom staff role (app version of the website's role
 * editor): a name, and for every feature a "View" and an "Edit" switch,
 * grouped by area with quick "None / View all / All" buttons per group.
 * Feature list and meaning: shared/features.ts.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '@/core/ui/theme/colors';
import { Button } from '@/core/ui/components/Button';
import { Card, Field } from '@/modules/admin/ui';
import {
  FEATURES,
  FEATURE_GROUPS,
  cleanPermissions,
  summarize,
  type Access,
  type FeatureKey,
  type Permissions,
} from '@shared/features';

export interface RoleDraft {
  id?: string;
  name: string;
  description: string;
  perms: Permissions;
}

export function RoleEditor({
  initial,
  saving,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: RoleDraft;
  saving: boolean;
  onSave: (d: RoleDraft) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [perms, setPerms] = useState<Permissions>(initial.perms);
  const totals = useMemo(() => summarize(perms), [perms]);

  const has = (f: FeatureKey, a: Access) => !!perms[f]?.includes(a);
  const toggle = (f: FeatureKey, a: Access) =>
    setPerms((p) => {
      const now = new Set(p[f] ?? []);
      if (now.has(a)) now.delete(a);
      else now.add(a);
      return cleanPermissions({ ...p, [f]: [...now] });
    });
  const setGroup = (group: string, mode: 'none' | 'view' | 'all') =>
    setPerms((p) => {
      const next: Record<string, Access[]> = { ...(p as Record<string, Access[]>) };
      for (const f of FEATURES.filter((x) => x.group === group)) {
        const modes = f.modes as readonly Access[];
        next[f.key] = mode === 'none' ? [] : mode === 'view' ? modes.filter((m) => m === 'read') : [...modes];
      }
      return cleanPermissions(next);
    });

  return (
    <View style={{ gap: 10 }}>
      <Card>
        <Field label="Role name" value={name} onChangeText={setName} placeholder="e.g. Cashier, Accountant" maxLength={40} />
        <Field label="What it's for (optional)" value={description} onChangeText={setDescription} placeholder="Short note" />
        <Text style={styles.help}>
          <Text style={styles.helpStrong}>View</Text> opens it and shows the data. <Text style={styles.helpStrong}>Edit</Text> lets them add, change or delete.
        </Text>
      </Card>

      {FEATURE_GROUPS.map((group) => {
        const items = FEATURES.filter((f) => f.group === group);
        const on = items.filter((f) => (perms[f.key]?.length ?? 0) > 0).length;
        return (
          <Card key={group}>
            <View style={styles.groupHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.groupTitle}>{group}</Text>
                <Text style={styles.groupSub}>
                  {on} of {items.length} features
                </Text>
              </View>
            </View>
            <View style={styles.groupButtons}>
              <Mini title="None" onPress={() => setGroup(group, 'none')} />
              <Mini title="View all" onPress={() => setGroup(group, 'view')} />
              <Mini title="View + edit all" onPress={() => setGroup(group, 'all')} />
            </View>
            {items.map((f) => {
              const modes = f.modes as readonly Access[];
              return (
                <View key={f.key} style={styles.row}>
                  <Text style={styles.rowLabel} numberOfLines={2}>
                    {f.label}
                  </Text>
                  {modes.includes('read') ? <Toggle on={has(f.key, 'read')} label="View" onPress={() => toggle(f.key, 'read')} /> : <View style={styles.slot} />}
                  {modes.includes('write') ? (
                    <Toggle on={has(f.key, 'write')} label={modes.includes('read') ? 'Edit' : 'Add'} tone="edit" onPress={() => toggle(f.key, 'write')} />
                  ) : (
                    <Text style={[styles.slot, styles.viewOnly]}>view only</Text>
                  )}
                </View>
              );
            })}
          </Card>
        );
      })}

      <Card>
        <Text style={styles.summary}>
          {totals.features} features · {totals.read} view · {totals.write} edit
        </Text>
        <Button title={saving ? 'Saving…' : initial.id ? 'Save role' : 'Create role'} disabled={saving || !name.trim()} onPress={() => onSave({ id: initial.id, name: name.trim(), description: description.trim(), perms })} />
        <View style={{ height: 8 }} />
        <Button title="Cancel" variant="secondary" onPress={onCancel} />
        {onDelete ? (
          <>
            <View style={{ height: 8 }} />
            <Button title="Delete role" variant="danger" onPress={onDelete} />
          </>
        ) : null}
        <Text style={styles.note}>Managing staff and roles always stays with Admins.</Text>
      </Card>
    </View>
  );
}

function Toggle({ on, label, tone = 'view', onPress }: { on: boolean; label: string; tone?: 'view' | 'edit'; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      style={[styles.toggle, on && (tone === 'edit' ? styles.toggleEdit : styles.toggleView)]}
      hitSlop={6}
    >
      <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{on ? `✓ ${label}` : label}</Text>
    </Pressable>
  );
}

function Mini({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.mini}>
      <Text style={styles.miniText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: 12, color: colors.slate500 },
  helpStrong: { fontWeight: '800', color: colors.slate800 },
  groupHead: { flexDirection: 'row', alignItems: 'center' },
  groupTitle: { fontSize: 13, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.slate700 },
  groupSub: { fontSize: 12, color: colors.slate500 },
  groupButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 8 },
  mini: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.slate200, backgroundColor: colors.white },
  miniText: { fontSize: 12, fontWeight: '800', color: colors.slate600 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.slate200 },
  rowLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.slate900 },
  slot: { width: 76 },
  viewOnly: { textAlign: 'center', fontSize: 11, color: colors.slate400 },
  toggle: { width: 76, alignItems: 'center', paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.slate200, backgroundColor: colors.white },
  toggleView: { backgroundColor: colors.slate900, borderColor: colors.slate900 },
  toggleEdit: { backgroundColor: '#f97316', borderColor: '#f97316' },
  toggleText: { fontSize: 12, fontWeight: '900', color: colors.slate400 },
  toggleTextOn: { color: colors.white },
  summary: { fontSize: 14, fontWeight: '800', color: colors.slate900, marginBottom: 10 },
  note: { fontSize: 12, color: colors.slate500, marginTop: 10, textAlign: 'center' },
});

void radius;
