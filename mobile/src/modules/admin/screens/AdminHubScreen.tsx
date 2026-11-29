/**
 * Admin tab: the admin areas of dajaj.in this person's role includes (all of
 * them for an Admin), grouped by section. Each section is a white card with a
 * grid of icon tiles (3 across on a phone, more on a tablet). Each data call
 * is still checked by the server/Firestore rules.
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, shadow } from '@/core/ui/theme/colors';
import { useTabBarInset } from '@/core/ui/hooks/useTabBarInset';
import { modulesFor, type AdminModule } from '@/modules/admin/registry';
import { accentFor, iconFor, SECTION_ACCENT } from '@/modules/admin/icons';
import { useIsAdmin, usePerms } from '@/core/auth/permissions';
import type { RootStackParamList } from '@/navigation/AppNavigator';

const SECTIONS = ['Store', 'Finance', 'Finance settings', 'Delivery platforms'] as const;

const PAGE_PAD = 16;
const CARD_PAD = 8;

function columnsFor(width: number) {
  if (width >= 1000) return 6;
  if (width >= 700) return 5;
  if (width >= 520) return 4;
  return 3;
}

export function AdminHubScreen() {
  const tabInset = useTabBarInset();
  const { width } = useWindowDimensions();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const perms = usePerms();
  const isAdmin = useIsAdmin();
  const mine = modulesFor(perms, isAdmin);
  const sections = SECTIONS.map((title) => ({ title, data: mine.filter((m) => m.section === title) })).filter((s) => s.data.length > 0);

  const cols = columnsFor(width);
  // Tablets: keep the grid a comfortable width instead of stretching edge to edge.
  const contentWidth = Math.min(width, 1100) - PAGE_PAD * 2;
  // Inner card width = minus padding and the 1px border on each side.
  const tileWidth = Math.floor((contentWidth - CARD_PAD * 2 - 2) / cols);

  const open = (m: AdminModule) => {
    if (m.screen) navigation.navigate('AdminModule', { key: m.key, title: m.title });
  };

  return (
    <SafeAreaView style={[styles.screen, { paddingBottom: tabInset }]} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={[styles.content, { width: contentWidth + PAGE_PAD * 2 }]}>
        <Text style={styles.title}>Admin</Text>
        {sections.map((s) => (
          <View key={s.title} style={styles.group}>
            <View style={styles.groupHead}>
              <View style={[styles.groupDot, { backgroundColor: SECTION_ACCENT[s.title].fg }]} />
              <Text style={styles.groupTitle}>{s.title}</Text>
            </View>
            <View style={styles.card}>
              {s.data.map((m) => (
                <Tile key={m.key} m={m} width={tileWidth} onPress={() => open(m)} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ m, width, onPress }: { m: AdminModule; width: number; onPress: () => void }) {
  const Icon = iconFor(m.key);
  const accent = accentFor(m);
  const ready = !!m.screen;
  return (
    <Pressable
      onPress={onPress}
      disabled={!ready}
      accessibilityRole="button"
      accessibilityLabel={`${m.title}. ${m.description}${ready ? '' : m.webOnly ? '. On website' : '. Coming soon'}`}
      style={({ pressed }) => [styles.tile, { width }, pressed && styles.tilePressed]}
    >
      <View style={[styles.iconBox, { backgroundColor: accent.bg }, !ready && styles.dim]}>
        <Icon size={26} color={accent.fg} strokeWidth={2} absoluteStrokeWidth />
      </View>
      <Text style={[styles.tileTitle, !ready && styles.dim]} numberOfLines={2}>{m.title}</Text>
      {!ready && <Text style={styles.tag}>{m.webOnly ? 'On website' : 'Soon'}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.pageBg },
  content: { alignSelf: 'center', paddingHorizontal: PAGE_PAD, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '900', color: colors.slate900, paddingHorizontal: 0, paddingTop: 10, paddingBottom: 4 },

  group: { marginTop: 18 },
  groupHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, marginLeft: 4 },
  groupDot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  groupTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', color: colors.slate500 },
  card: {
    flexDirection: 'row', flexWrap: 'wrap',
    backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.slate200,
    padding: CARD_PAD, ...shadow.card,
  },

  tile: { alignItems: 'center', paddingTop: 12, paddingBottom: 10, paddingHorizontal: 4, borderRadius: 14, minHeight: 96 },
  tilePressed: { backgroundColor: colors.slate100 },
  iconBox: { width: 54, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { marginTop: 8, fontSize: 12.5, lineHeight: 16, fontWeight: '700', color: colors.slate800, textAlign: 'center' },
  dim: { opacity: 0.5 },
  tag: { marginTop: 4, fontSize: 10, fontWeight: '800', color: colors.slate500, backgroundColor: colors.slate100, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
});
