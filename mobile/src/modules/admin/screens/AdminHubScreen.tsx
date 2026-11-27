/**
 * Admin tab: the admin areas of dajaj.in this person's role includes (all of
 * them for an Admin), grouped by section. Each data call is still checked by
 * the server/Firestore rules.
 */
import React from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, radius } from '@/core/ui/theme/colors';
import { useTabBarInset } from '@/core/ui/hooks/useTabBarInset';
import { modulesFor, type AdminModule } from '@/modules/admin/registry';
import { useIsAdmin, usePerms } from '@/core/auth/permissions';
import type { RootStackParamList } from '@/navigation/AppNavigator';

const SECTIONS = ['Store', 'Finance', 'Finance settings', 'Delivery platforms'] as const;

export function AdminHubScreen() {
  const tabInset = useTabBarInset();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const perms = usePerms();
  const isAdmin = useIsAdmin();
  const mine = modulesFor(perms, isAdmin);
  const sections = SECTIONS.map((title) => ({ title, data: mine.filter((m) => m.section === title) })).filter((s) => s.data.length > 0);

  const open = (m: AdminModule) => {
    if (m.screen) navigation.navigate('AdminModule', { key: m.key, title: m.title });
  };

  return (
    <SafeAreaView style={[styles.screen, { paddingBottom: tabInset }]} edges={['top', 'left', 'right']}>
      <Text style={styles.title}>Admin</Text>
      <SectionList
        sections={sections}
        keyExtractor={(m) => m.key}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 32 }}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item: m }) => (
          <Pressable onPress={() => open(m)} disabled={!m.screen} style={({ pressed }) => [styles.row, pressed && styles.pressed, !m.screen && styles.soon]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{m.title}</Text>
              <Text style={styles.rowDesc} numberOfLines={1}>{m.description}</Text>
            </View>
            <Text style={m.screen ? styles.chev : styles.soonTag}>{m.screen ? '›' : m.webOnly ? 'On website' : 'Soon'}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.pageBg },
  title: { fontSize: 22, fontWeight: '900', color: colors.slate900, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  section: { fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', color: colors.slate500, marginTop: 16, marginBottom: 6, marginLeft: 4 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.slate200, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 6 },
  pressed: { opacity: 0.7 },
  soon: { opacity: 0.55 },
  rowTitle: { fontSize: 15, fontWeight: '800', color: colors.slate900 },
  rowDesc: { fontSize: 12, color: colors.slate500, marginTop: 2 },
  chev: { fontSize: 24, color: colors.slate400, fontWeight: '700' },
  soonTag: { fontSize: 11, fontWeight: '800', color: colors.slate500, backgroundColor: colors.slate100, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
});
