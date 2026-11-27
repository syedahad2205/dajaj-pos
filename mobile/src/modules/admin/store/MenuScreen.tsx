/**
 * Menu builder (phone version): every category and item with its price and
 * availability. Turn items on/off, change prices and names, add an item to a
 * category, delete. Option groups (flavours etc.) are shown under each item;
 * restructuring them stays on the website. Server: /api/mobile/v1/admin/menu
 * (same lib/menu-builder.ts functions the website uses).
 */
import React, { useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import { Modal } from '@/core/ui/components/Modal';
import { Button } from '@/core/ui/components/Button';
import type { MenuTreeNode } from '@/modules/pos/types';
import { AdminPage, Card, Field, SmallButton, rupees } from '@/modules/admin/ui';
import { useCan } from '@/core/auth/permissions';

const menuApi = {
  tree: () => serverApi<{ menu: MenuTreeNode[] }>('GET', '/mobile/v1/admin/menu').then((r) => r.menu),
  update: (id: string, patch: { price?: number; isAvailable?: boolean; name?: string }) => serverApi('PATCH', `/mobile/v1/admin/menu/${id}`, patch),
  remove: (id: string) => serverApi('DELETE', `/mobile/v1/admin/menu/${id}`),
  addItem: (parentId: string, name: string, price: number, order: number) =>
    serverApi('POST', '/mobile/v1/admin/menu', {
      name, parentId, type: 'variant', price, selectionType: '', minSelection: 0, maxSelection: 0, description: '', imageUrl: '',
      isAvailable: true, trackInventory: false, inventoryMultiplier: null, inventoryTrackingMode: null, order,
    }),
};

export function MenuScreen() {
  const canEdit = useCan('menu', 'write');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-menu'], queryFn: menuApi.tree });
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [edit, setEdit] = useState<MenuTreeNode | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [adding, setAdding] = useState<MenuTreeNode | null>(null);
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['admin-menu'] });
    void qc.invalidateQueries({ queryKey: ['posMenu'] });
  };
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));

  const toggle = useMutation({ mutationFn: (n: MenuTreeNode) => menuApi.update(n.id, { isAvailable: !n.isAvailable }), onSuccess: done, onError: fail });
  const save = useMutation({
    mutationFn: () => menuApi.update(edit!.id, { name: name.trim(), ...(edit!.type === 'category' ? {} : { price: Number(price) }) }),
    onSuccess: () => { setEdit(null); done(); },
    onError: fail,
  });
  const add = useMutation({
    mutationFn: () => menuApi.addItem(adding!.id, name.trim(), Number(price), adding!.children.length + 1),
    onSuccess: () => { setAdding(null); done(); },
    onError: fail,
  });
  const remove = useMutation({ mutationFn: (n: MenuTreeNode) => menuApi.remove(n.id), onSuccess: () => { setEdit(null); done(); }, onError: fail });

  const categories = (q.data ?? []).filter((n) => n.type === 'category');
  const openEdit = (n: MenuTreeNode) => { setEdit(n); setName(n.name); setPrice(String(n.price ?? 0)); };

  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {categories.map((cat) => {
        const items = cat.children.filter((c) => c.type === 'variant');
        const isOpen = openCat === cat.id;
        return (
          <Card key={cat.id}>
            <Pressable onPress={() => setOpenCat(isOpen ? null : cat.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: cat.isAvailable ? '#0f172a' : '#94a3b8' }}>{cat.name}</Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>{items.length} items{cat.isAvailable ? '' : ' · hidden'}</Text>
              </View>
              <Switch disabled={!canEdit} value={cat.isAvailable} onValueChange={() => toggle.mutate(cat)} />
            </Pressable>
            {isOpen ? (
              <View style={{ marginTop: 8 }}>
                {items.map((item) => (
                  <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 0.5, borderTopColor: '#e2e8f0', gap: 8 }}>
                    <Pressable style={{ flex: 1 }} disabled={!canEdit} onPress={() => openEdit(item)}>
                      <Text style={{ fontWeight: '700', color: item.isAvailable ? '#0f172a' : '#94a3b8' }}>{item.name}</Text>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>
                        {rupees(item.price)}
                        {item.children.length ? ` · ${item.children.map((g) => g.name).join(', ')}` : ''}
                      </Text>
                    </Pressable>
                    <Switch disabled={!canEdit} value={item.isAvailable} onValueChange={() => toggle.mutate(item)} />
                  </View>
                ))}
                {canEdit ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <SmallButton title="+ Add item" onPress={() => { setAdding(cat); setName(''); setPrice(''); }} />
                  <SmallButton title="Rename" onPress={() => openEdit(cat)} />
                </View> : null}
              </View>
            ) : null}
          </Card>
        );
      })}

      <Modal visible={!!edit} title={edit?.type === 'category' ? 'Category' : 'Item'} onClose={() => setEdit(null)}>
        <Field label="Name" value={name} onChangeText={setName} />
        {edit?.type !== 'category' ? <Field label="Price (₹)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" /> : null}
        <Button title={save.isPending ? 'Saving…' : 'Save'} disabled={!name.trim() || save.isPending} onPress={() => save.mutate()} />
        <View style={{ height: 10 }} />
        <Button
          title="Delete"
          variant="danger"
          onPress={() =>
            Alert.alert(`Delete ${edit?.name}?`, edit?.type === 'category' ? 'Everything inside this category is deleted too.' : 'Its options are deleted too.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => edit && remove.mutate(edit) },
            ])
          }
        />
      </Modal>

      <Modal visible={!!adding} title={`Add to ${adding?.name ?? ''}`} onClose={() => setAdding(null)}>
        <Field label="Item name" value={name} onChangeText={setName} placeholder="e.g. Peri Peri Roll" />
        <Field label="Price (₹)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0" />
        <Button title={add.isPending ? 'Adding…' : 'Add item'} disabled={!name.trim() || !(Number(price) >= 0) || price === '' || add.isPending} onPress={() => add.mutate()} />
      </Modal>
    </AdminPage>
  );
}
