/**
 * AI assistant — ask about your numbers or describe an expense; the AI replies
 * and may propose entries, which you approve or discard. Nothing is booked
 * without approval. Server: /api/finance/ai-chat/* (same as the website;
 * attaching screenshots stays on the website for now).
 */
import React, { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serverApi } from '@/core/api/serverApi';
import { AdminPage, Card, SmallButton } from '@/modules/admin/ui';

interface ProposedAction {
  id: string;
  kind: string;
  reasoning: string;
  confidence: number;
  status: 'pending' | 'approved' | 'discarded' | string;
}
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposedActions: ProposedAction[];
}

/** Newest exchange first, but each question stays above its answer. */
function newestTurnsFirst(messages: ChatMessage[]): ChatMessage[] {
  const turns: ChatMessage[][] = [];
  for (const m of messages) {
    if (m.role === 'user' || turns.length === 0) turns.push([m]);
    else turns[turns.length - 1].push(m);
  }
  return turns.reverse().flat();
}

const chatApi = {
  messages: () => serverApi<{ messages: ChatMessage[] }>('GET', '/finance/ai-chat/messages').then((r) => r.messages),
  send: (text: string) => serverApi('POST', '/finance/ai-chat/messages', { text, images: [] }),
  decide: (messageId: string, actionId: string, decision: 'approve' | 'discard') => serverApi('POST', '/finance/ai-chat/actions', { messageId, actionId, decision }),
  clear: () => serverApi('POST', '/finance/ai-chat/clear', {}),
};

export function AiAssistantScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ai-chat'], queryFn: chatApi.messages });
  const [text, setText] = useState('');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['ai-chat'] });
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));
  const send = useMutation({ mutationFn: () => chatApi.send(text.trim()), onSuccess: () => { setText(''); refresh(); }, onError: fail });
  const decide = useMutation({ mutationFn: (p: { m: string; a: string; d: 'approve' | 'discard' }) => chatApi.decide(p.m, p.a, p.d), onSuccess: refresh, onError: fail });
  const clear = useMutation({ mutationFn: chatApi.clear, onSuccess: refresh, onError: fail });

  return (
    <AdminPage loading={q.isLoading} error={q.error} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card title="Ask or tell">
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder={'e.g. "How much did we spend on chicken this month?"\nor "Paid ₹2,400 to Fayeeq for chicken by UPI"'}
          placeholderTextColor="#94a3b8"
          style={{ minHeight: 80, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 12, fontSize: 15, textAlignVertical: 'top', backgroundColor: '#fff' }}
        />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <SmallButton title={send.isPending ? 'Thinking…' : 'Send'} tone="primary" disabled={!text.trim() || send.isPending} onPress={() => send.mutate()} />
          <SmallButton title="Clear chat" onPress={() => Alert.alert('Clear the chat?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: () => clear.mutate() }])} />
        </View>
      </Card>
      {newestTurnsFirst(q.data ?? []).map((m) => (
        <Card key={m.id} title={m.role === 'user' ? 'You' : 'Assistant'}>
          <Text style={{ color: '#1e293b', fontSize: 15 }}>{m.text}</Text>
          {m.proposedActions.map((a) => (
            <View key={a.id} style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', gap: 6 }}>
              <Text style={{ fontWeight: '700', color: '#0f172a' }}>{a.reasoning}</Text>
              <Text style={{ fontSize: 12, color: '#64748b' }}>{a.kind.replace(/_/g, ' ')} · {Math.round(a.confidence * 100)}% sure · {a.status}</Text>
              {a.status === 'pending' ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <SmallButton title="Approve" tone="primary" onPress={() => decide.mutate({ m: m.id, a: a.id, d: 'approve' })} />
                  <SmallButton title="Discard" onPress={() => decide.mutate({ m: m.id, a: a.id, d: 'discard' })} />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      ))}
    </AdminPage>
  );
}
