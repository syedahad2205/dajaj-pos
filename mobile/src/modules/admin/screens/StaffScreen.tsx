/**
 * Staff & roles (Admin only) — app version of dajaj.in/admin/staff.
 *   People: who can sign in; change a staff member's role, pause, remove.
 *   Roles:  custom roles with View/Edit per feature (RoleEditor).
 * Server: app/api/staff (services/staffService.ts, services/roleService.ts).
 */
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import { useAuthStore } from '@/core/auth/useAuthStore';
import { Button } from '@/core/ui/components/Button';
import { Modal } from '@/core/ui/components/Modal';
import type { StaffMember } from '@shared/staff';
import { MANAGER_ROLE_ID, summarize, type StaffRoleDoc } from '@shared/features';
import { AdminPage, Card, Chips, Field, Row, SmallButton } from '@/modules/admin/ui';
import { RoleEditor, type RoleDraft } from '@/modules/admin/screens/RoleEditor';

type RoleRow = StaffRoleDoc & { members: number };
const roleSummary = (r: StaffRoleDoc) => {
  const t = summarize(r.perms);
  return t.features ? `${t.features} features · ${t.write} with edit` : 'No access yet';
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function StaffScreen() {
  const qc = useQueryClient();
  const myUid = useAuthStore((st) => st.user?.uid);
  const staffQ = useQuery({ queryKey: ['staff'], queryFn: () => serverApi<{ staff: StaffMember[] }>('GET', '/staff') });
  const rolesQ = useQuery({ queryKey: ['staff-roles'], queryFn: () => serverApi<{ roles: RoleRow[] }>('GET', '/staff/roles') });
  const roles = rolesQ.data?.roles ?? [];
  const roleById = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  const [tab, setTab] = useState<'people' | 'roles'>('people');
  const [editing, setEditing] = useState<RoleDraft | null>(null);
  const [pickFor, setPickFor] = useState<StaffMember | null>(null);

  const [kind, setKind] = useState<'staff' | 'admin'>('staff');
  const [roleId, setRoleId] = useState(MANAGER_ROLE_ID);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['staff'] });
    void qc.invalidateQueries({ queryKey: ['staff-roles'] });
  };
  const fail = (title: string) => (e: unknown) => Alert.alert(title, errText(e));

  const add = useMutation({
    mutationFn: () => serverApi('POST', '/staff', { name, email, role: kind === 'admin' ? 'admin' : 'manager', roleId, password: password || undefined }),
    onSuccess: () => {
      const label = kind === 'admin' ? 'Administrator' : roleById.get(roleId)?.name ?? 'Staff';
      Alert.alert('Access given', `${name} can now sign in as ${label}.`);
      setName('');
      setEmail('');
      setPassword('');
      refresh();
    },
    onError: fail('Could not add'),
  });
  const patch = useMutation({
    mutationFn: (v: { uid: string; body: { active?: boolean; roleId?: string } }) => serverApi('PATCH', `/staff/${v.uid}`, v.body),
    onSuccess: () => {
      setPickFor(null);
      refresh();
    },
    onError: fail('Could not update'),
  });
  const remove = useMutation({ mutationFn: (m: StaffMember) => serverApi('DELETE', `/staff/${m.uid}`), onSuccess: refresh, onError: fail('Could not remove') });
  const saveRole = useMutation({
    mutationFn: (d: RoleDraft) => {
      const body = { name: d.name, description: d.description, perms: d.perms };
      return d.id ? serverApi('PATCH', `/staff/roles/${d.id}`, body) : serverApi('POST', '/staff/roles', body);
    },
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: fail('Could not save role'),
  });
  const deleteRole = useMutation({
    mutationFn: (id: string) => serverApi('DELETE', `/staff/roles/${id}`),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: fail('Could not delete role'),
  });

  if (editing) {
    const existing = editing.id ? roleById.get(editing.id) : undefined;
    return (
      <AdminPage>
        <RoleEditor
          key={editing.id ?? 'new'}
          initial={editing}
          saving={saveRole.isPending || deleteRole.isPending}
          onSave={(d) => saveRole.mutate(d)}
          onCancel={() => setEditing(null)}
          onDelete={
            existing && !existing.preset && existing.members === 0
              ? () =>
                  Alert.alert(`Delete "${existing.name}"?`, undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => deleteRole.mutate(existing.id) },
                  ])
              : undefined
          }
        />
      </AdminPage>
    );
  }

  const staff = staffQ.data?.staff ?? [];
  return (
    <AdminPage loading={staffQ.isLoading} error={staffQ.error ?? rolesQ.error} onRefresh={refresh} refreshing={staffQ.isRefetching}>
      <Chips
        options={[
          { value: 'people', label: `People (${staff.length})` },
          { value: 'roles', label: `Roles (${roles.length})` },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'people' ? (
        <>
          <Card title="Who has access">
            {staff.map((m) => (
              <View key={m.uid}>
                <Row
                  label={`${m.name || m.email}${m.uid === myUid ? ' (you)' : ''}`}
                  sub={`${m.email} · ${m.role === 'admin' ? 'Administrator' : m.roleName ?? 'Staff'}${m.active ? '' : ' · paused'}`}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 6 }}>
                  {m.role === 'manager' ? <SmallButton title="Change role" onPress={() => setPickFor(m)} /> : null}
                  {m.role === 'manager' ? <SmallButton title={m.active ? 'Pause' : 'Resume'} onPress={() => patch.mutate({ uid: m.uid, body: { active: !m.active } })} /> : null}
                  {m.uid !== myUid ? (
                    <SmallButton
                      title="Remove"
                      tone="danger"
                      onPress={() =>
                        Alert.alert('Remove access?', `${m.name || m.email} will no longer be able to sign in to Dajaj.`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(m) },
                        ])
                      }
                    />
                  ) : null}
                </View>
              </View>
            ))}
          </Card>

          <Card title="Give access">
            <Chips
              options={[
                { value: 'staff', label: 'Staff (with a role)' },
                { value: 'admin', label: 'Administrator' },
              ]}
              value={kind}
              onChange={setKind}
            />
            {kind === 'staff' ? (
              <View style={{ marginTop: 10 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 1, marginBottom: 6 }}>ROLE</Text>
                <Chips options={roles.map((r) => ({ value: r.id, label: r.name }))} value={roleId} onChange={setRoleId} />
                <Text style={{ fontSize: 12, color: '#64748b', marginTop: 6 }}>{roleById.get(roleId) ? roleSummary(roleById.get(roleId)!) : ''}</Text>
              </View>
            ) : (
              <Text style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>Administrator: everything, including Staff & roles.</Text>
            )}
            <View style={{ height: 10 }} />
            <Field label="Name" value={name} onChangeText={setName} placeholder="Full name" />
            <Field label="Email" value={email} onChangeText={setEmail} placeholder="name@example.com" autoCapitalize="none" keyboardType="email-address" />
            <Field label="Password (only for a new account)" value={password} onChangeText={setPassword} placeholder="At least 6 characters" secureTextEntry />
            <Button title={add.isPending ? 'Saving…' : 'Give access'} disabled={!name.trim() || !email.trim() || add.isPending} onPress={() => add.mutate()} />
          </Card>
        </>
      ) : (
        <>
          <Pressable onPress={() => setEditing({ name: '', description: '', perms: {} })} style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: '#fdba74', borderRadius: 18, padding: 16, backgroundColor: '#fff' }}>
            <Text style={{ fontWeight: '900', color: '#ea580c', fontSize: 15 }}>+ New role</Text>
            <Text style={{ color: '#64748b', fontSize: 12, marginTop: 2 }}>Pick exactly which features it can view and edit.</Text>
          </Pressable>
          {roles.map((r) => (
            <Card key={r.id}>
              <Text style={{ fontSize: 16, fontWeight: '900', color: '#0f172a' }}>
                {r.name}
                {r.preset ? <Text style={{ fontSize: 11, color: '#64748b', fontWeight: '700' }}>  ready-made</Text> : null}
              </Text>
              {r.description ? <Text style={{ fontSize: 13, color: '#475569' }}>{r.description}</Text> : null}
              <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                {roleSummary(r)} · {r.members} {r.members === 1 ? 'person' : 'people'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <SmallButton title="Edit" tone="primary" onPress={() => setEditing({ id: r.id, name: r.name, description: r.description ?? '', perms: r.perms })} />
                <SmallButton title="Duplicate" onPress={() => setEditing({ name: `Copy of ${r.name}`, description: r.description ?? '', perms: r.perms })} />
              </View>
            </Card>
          ))}
        </>
      )}

      <Modal visible={!!pickFor} title={`Role for ${pickFor?.name || pickFor?.email || ''}`} onClose={() => setPickFor(null)}>
        {roles.map((r) => (
          <Pressable key={r.id} onPress={() => pickFor && patch.mutate({ uid: pickFor.uid, body: { roleId: r.id } })}>
            <Row label={`${(pickFor?.roleId ?? MANAGER_ROLE_ID) === r.id ? '✓ ' : ''}${r.name}`} sub={roleSummary(r)} />
          </Pressable>
        ))}
      </Modal>
    </AdminPage>
  );
}
