/**
 * Hosts one native admin module (picked by key) inside the root stack.
 * If the person's role can only view this area, a "View only" strip is shown
 * on top (screens also hide their edit buttons via usePermission).
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { moduleByKey } from '@/modules/admin/registry';
import type { RootStackParamList } from '@/navigation/AppNavigator';
import { useAuthStore } from '@/core/auth/useAuthStore';
import { can, featureDef } from '@shared/features';

export function AdminModuleScreen({ route }: NativeStackScreenProps<RootStackParamList, 'AdminModule'>) {
  const mod = moduleByKey(route.params.key);
  const user = useAuthStore((s) => s.user);
  if (!mod?.screen) return <Text style={{ padding: 16 }}>Not available yet.</Text>;
  const Screen = mod.screen;
  const def = mod.feature ? featureDef(mod.feature) : null;
  const viewOnly = user?.role !== 'admin' && !!mod.feature && !!def?.modes.includes('write') && !can(user?.perms, mod.feature, 'write');
  return (
    <View style={{ flex: 1 }}>
      {viewOnly ? <Text style={styles.viewOnly}>View only — your role ({user?.roleName}) can't change this.</Text> : null}
      <Screen />
    </View>
  );
}

const styles = StyleSheet.create({
  viewOnly: { backgroundColor: '#fffbeb', color: '#92400e', fontWeight: '700', fontSize: 13, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#fde68a' },
});
