/**
 * Managers & Admins — who can sign in and with which role. Admin-only.
 * Server: app/api/staff (services/staffService.ts).
 */
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import { useAuthStore } from '@/core/auth/useAuthStore';
import { Button } from '@/core/ui/components/Button';
import { ROLE_LABEL, type StaffRole } from '@shared/roles';
import type { StaffMember } from '@shared/staff';
import { AdminPage, Card, Chips, Field, Row, SmallButton } from '@/modules/admin/ui';

export function StaffScreen() {
  const qc = useQueryClient();
  const myUid = useAuthStore((st) => st.user?.uid);
  const list = useQuery({ queryKey: ['staff'], queryFn: () => serverApi<{ staff: StaffMember[] }>('GET', '/staff') });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<StaffRole>('manager');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['staff'] });

  const add = useMutation({
    mutationFn: () => serverApi('POST', '/staff', { name, email, role, password: password || undefined }),
    onSuccess: () => {
      setName('');
      setEmail('');
      setPassword('');
      refresh();
      Alert.alert('Access given', `${name} can now sign in as ${ROLE_LABEL[role]}.`);
    },
    onError: (e) => Alert.alert('Could not add', e instanceof Error ? e.message : String(e)),
  });
  const pause = useMutation({
    mutationFn: (m: StaffMember) => serverApi('PATCH', `/staff/${m.uid}`, { active: !m.active }),
    onSuccess: refresh,
    onError: (e) => Alert.alert('Could not update', e instanceof Error ? e.message : String(e)),
  });
  const remove = useMutation({
    mutationFn: (m: StaffMember) => serverApi('DELETE', `/staff/${m.uid}`),
    onSuccess: refresh,
    onError: (e) => Alert.alert('Could not remove', e instanceof Error ? e.message : String(e)),
  });

  const confirmRemove = (m: StaffMember) =>
    Alert.alert('Remove access?', `${m.name || m.email} will no longer be able to sign in to Dajaj.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(m) },
    ]);

  return (
    <AdminPage loading={list.isLoading} error={list.error} onRefresh={() => void list.refetch()} refreshing={list.isRefetching}>
      <Card title="Who has access">
        {(list.data?.staff ?? []).map((m) => (
          <View key={m.uid}>
            <Row label={m.name || m.email} sub={`${m.email} · ${ROLE_LABEL[m.role]}${m.active ? '' : ' · paused'}`} />
            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 6 }}>
              {m.role === 'manager' ? <SmallButton title={m.active ? 'Pause' : 'Resume'} onPress={() => pause.mutate(m)} /> : null}
              {m.uid !== myUid ? <SmallButton title="Remove" tone="danger" onPress={() => confirmRemove(m)} /> : <Text style={{ color: '#64748b', fontSize: 12 }}>This is you</Text>}
            </View>
          </View>
        ))}
      </Card>

      <Card title="Give access">
        <Chips options={[{ value: 'manager', label: 'Manager' }, { value: 'admin', label: 'Admin' }]} value={role} onChange={setRole} />
        <Text style={{ fontSize: 12, color: '#64748b', marginVertical: 8 }}>
          {role === 'manager' ? 'Manager: POS, Bills and Daily Closing.' : 'Admin: everything, including this page.'}
        </Text>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Full name" />
        <Field label="Email" value={email} onChangeText={setEmail} placeholder="name@example.com" autoCapitalize="none" keyboardType="email-address" />
        <Field label="Password (only for a new account)" value={password} onChangeText={setPassword} placeholder="At least 6 characters" secureTextEntry />
        <Button title={add.isPending ? 'Saving…' : `Give ${ROLE_LABEL[role]} access`} disabled={!name.trim() || !email.trim() || add.isPending} onPress={() => add.mutate()} />
      </Card>
    </AdminPage>
  );
}
