/** Customer feedback from the QR on packaging: read, mark reviewed, delete. Server: /api/admin/feedback. */
import React from 'react';
import { Alert, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import { AdminPage, Card, Empty, SmallButton } from '@/modules/admin/ui';
import { useCan } from '@/core/auth/permissions';

interface FeedbackItem {
  id: string;
  customerName: string;
  mobileNumber: string | null;
  feedback: string;
  status: 'new' | 'reviewed';
  createdAt: string | null;
}

export function FeedbackScreen() {
  const canEdit = useCan('feedback', 'write');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['feedback'], queryFn: () => serverApi<{ feedback: FeedbackItem[] }>('GET', '/admin/feedback').then((r) => r.feedback) });
  const done = () => void qc.invalidateQueries({ queryKey: ['feedback'] });
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));
  const review = useMutation({ mutationFn: (id: string) => serverApi('PATCH', `/admin/feedback/${id}`, {}), onSuccess: done, onError: fail });
  const remove = useMutation({ mutationFn: (id: string) => serverApi('DELETE', `/admin/feedback/${id}`), onSuccess: done, onError: fail });
  const items = q.data ?? [];
  const fresh = items.filter((f) => f.status === 'new').length;

  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title={`${items.length} entries · ${fresh} new`}>
        {items.length === 0 && !q.isLoading ? <Empty text="No feedback yet." /> : null}
        {items.map((f) => (
          <View key={f.id} style={{ paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: '#e2e8f0', opacity: f.status === 'reviewed' ? 0.6 : 1 }}>
            <Text style={{ fontWeight: '800', color: '#0f172a' }}>{f.customerName || 'Customer'}{f.status === 'new' ? '  •  NEW' : ''}</Text>
            <Text style={{ color: '#64748b', fontSize: 12 }}>{[f.mobileNumber, f.createdAt ? new Date(f.createdAt).toLocaleString('en-IN') : ''].filter(Boolean).join(' · ')}</Text>
            <Text style={{ color: '#1e293b', marginVertical: 6 }}>{f.feedback}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {canEdit && f.status === 'new' ? <SmallButton title="Mark reviewed" onPress={() => review.mutate(f.id)} /> : null}
              {canEdit ? <SmallButton title="Delete" tone="danger" onPress={() => Alert.alert('Delete feedback?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(f.id) }])} /> : null}
            </View>
          </View>
        ))}
      </Card>
    </AdminPage>
  );
}
