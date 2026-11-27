/** Stock control — mark menu items out of stock (and back) for the day. Server: /api/mobile/v1/admin/stock (services/stockService.ts). */
import React, { useState } from 'react';
import { Alert, Switch, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import type { MenuTreeNode } from '@/modules/pos/types';
import { AdminPage, Card } from '@/modules/admin/ui';
import { useCan } from '@/core/auth/permissions';

export function StockScreen() {
  const canEdit = useCan('stock', 'write');
  const qc = useQueryClient();
  const menu = useQuery({ queryKey: ['admin-menu'], queryFn: () => serverApi<{ menu: MenuTreeNode[] }>('GET', '/mobile/v1/admin/menu').then((r) => r.menu) });
  const stock = useQuery({ queryKey: ['admin-stock'], queryFn: () => serverApi<{ outOfStock: string[] }>('GET', '/mobile/v1/admin/stock').then((r) => new Set(r.outOfStock)) });
  const [search, setSearch] = useState('');
  const set = useMutation({
    mutationFn: (p: { ids: string[]; out: boolean }) => serverApi('POST', '/mobile/v1/admin/stock', { nodeIds: p.ids, outOfStock: p.out }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-stock'] }),
    onError: (e) => Alert.alert('Failed', e instanceof Error ? e.message : String(e)),
  });
  const out = stock.data ?? new Set<string>();
  const q = search.trim().toLowerCase();

  return (
    <AdminPage loading={menu.isLoading || stock.isLoading} error={menu.error ?? stock.error} onRefresh={() => { void menu.refetch(); void stock.refetch(); }}>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search items" placeholderTextColor="#94a3b8" style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }} />
      <Text style={{ color: '#64748b', fontSize: 12 }}>{out.size} item(s) out of stock. Switch off = out of stock.</Text>
      {(menu.data ?? []).filter((c) => c.type === 'category').map((cat) => {
        const items = cat.children.filter((i) => i.type === 'variant' && (!q || i.name.toLowerCase().includes(q) || cat.name.toLowerCase().includes(q)));
        if (!items.length) return null;
        return (
          <Card key={cat.id} title={cat.name}>
            {items.map((i) => (
              <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                <Text style={{ flex: 1, fontWeight: '700', color: out.has(i.id) ? '#e11d48' : '#0f172a' }}>{i.name}{out.has(i.id) ? '  · out of stock' : ''}</Text>
                <Switch disabled={!canEdit} value={!out.has(i.id)} onValueChange={(inStock) => set.mutate({ ids: [i.id], out: !inStock })} />
              </View>
            ))}
          </Card>
        );
      })}
    </AdminPage>
  );
}
