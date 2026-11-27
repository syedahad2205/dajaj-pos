/**
 * Quick entry — log an expense in a few taps: amount, account it was paid
 * from, category, payee. Or start from a photo: take a picture of a receipt,
 * or pick a payment screenshot, and AI fills the form (same reader as the
 * website: /api/finance/quick-entry/analyze). Nothing is saved until you check
 * the details and tap Save. Server: /api/finance/quick-entry/save.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { launchCamera, launchImageLibrary, type ImagePickerResponse } from 'react-native-image-picker';
import { istDateKey } from '@shared/dates';
import { Button } from '@/core/ui/components/Button';
import { financeApi, type AiPayment, type QuickEntryAnalysis } from '@/modules/admin/finance/api';
import { AdminPage, Card, Chips, Field, SmallButton, rupees } from '@/modules/admin/ui';

const METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'cheque', label: 'Cheque' },
] as const;

// Small enough to upload quickly (server body limit ~4 MB), sharp enough to read.
const PHOTO_OPTIONS = { mediaType: 'photo' as const, includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.7 as const };

function Picker({ items, value, onChange }: { items: Array<{ id: string; name: string }>; value: string; onChange: (id: string) => void }) {
  return (
    <ScrollView horizontal={false} style={{ maxHeight: 220 }} nestedScrollEnabled>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {items.map((i) => (
          <Pressable key={i.id} onPress={() => onChange(i.id)} style={[styles.pick, value === i.id && styles.pickOn]}>
            <Text style={{ fontWeight: '700', color: value === i.id ? '#fff' : '#334155' }}>{i.name}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const nowTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export function QuickEntryScreen() {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['fin-accounts'], queryFn: financeApi.accounts });
  const categories = useQuery({ queryKey: ['fin-categories', 'expense'], queryFn: financeApi.expenseCategories });
  const [amount, setAmount] = useState('');
  const [payee, setPayee] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [method, setMethod] = useState<string>('upi');
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(istDateKey(new Date()));
  const [time, setTime] = useState(nowTime());

  // Photo → AI
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [ai, setAi] = useState<QuickEntryAnalysis | null>(null);
  const [aiNote, setAiNote] = useState('');

  const reset = () => {
    setAmount('');
    setPayee('');
    setNotes('');
    setReference('');
    setDate(istDateKey(new Date()));
    setTime(nowTime());
    setPhotoUri(null);
    setAi(null);
    setAiNote('');
  };

  const analyze = useMutation({
    mutationFn: (photo: { base64: string; type: string }) => financeApi.analyzeQuickEntry(`data:${photo.type};base64,${photo.base64}`, photo.type),
    onSuccess: (res) => {
      const x: AiPayment = res.extracted;
      setAi(res);
      if (x.amount) setAmount(String(x.amount));
      if (x.payee) setPayee(x.payee);
      if (x.referenceNumber) setReference(x.referenceNumber);
      if (x.notes) setNotes(x.notes);
      if (x.date) setDate(x.date);
      if (x.time) setTime(x.time);
      if (x.paymentMethod && METHODS.some((m) => m.value === x.paymentMethod)) setMethod(x.paymentMethod);
      if (res.defaultAccountId) setAccountId(res.defaultAccountId);
      if (res.matchedCategoryId) setCategoryId(res.matchedCategoryId);
      setAiNote(
        res.aiError
          ? res.aiError
          : !x.readable
            ? "Couldn't read this clearly — fill in the details below, or try a clearer photo."
            : x.status !== 'success' && x.status !== 'unknown'
              ? `The payment shows as "${x.status}". Check it went through before saving.`
              : '',
      );
    },
    onError: (e) => {
      setAiNote('');
      Alert.alert('Could not read the photo', e instanceof Error ? e.message : String(e));
    },
  });

  const handlePicked = (r: ImagePickerResponse) => {
    if (r.didCancel) return;
    if (r.errorCode) {
      Alert.alert('Photo', r.errorCode === 'camera_unavailable' ? 'No camera on this device.' : r.errorMessage ?? 'Could not open the photo.');
      return;
    }
    const a = r.assets?.[0];
    if (!a?.base64) return;
    setPhotoUri(a.uri ?? null);
    setAi(null);
    analyze.mutate({ base64: a.base64, type: a.type ?? 'image/jpeg' });
  };

  const save = useMutation({
    mutationFn: () =>
      financeApi.saveQuickEntry({
        amount: Number(amount),
        date,
        time,
        accountId,
        payee: payee.trim(),
        categoryId,
        paymentMethod: method,
        referenceNumber: reference.trim(),
        notes: notes.trim(),
        aiExtracted: ai?.extracted ?? null,
        matchedPayeeRuleId: ai?.matchedPayeeRuleId ?? null,
        duplicateOverridden: (ai?.duplicates.length ?? 0) > 0,
      }),
    onSuccess: () => {
      Alert.alert('Saved', `₹${amount} expense recorded.`);
      reset();
      void qc.invalidateQueries({ queryKey: ['fin-txns'] });
      void qc.invalidateQueries({ queryKey: ['fin-accounts'] });
    },
    onError: (e) => Alert.alert('Could not save', e instanceof Error ? e.message : String(e)),
  });

  const activeAccounts = (accounts.data ?? []).filter((a) => a.status === 'active');
  const activeCategories = (categories.data ?? []).filter((c) => c.active);
  const ready = Number(amount) > 0 && !!accountId && !!categoryId && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const dupes = ai?.duplicates ?? [];

  const confirmSave = () => {
    if (!dupes.length) return save.mutate();
    Alert.alert('Possible duplicate', `${dupes.length} similar ${dupes.length === 1 ? 'entry already exists' : 'entries already exist'} for this amount/date. Save anyway?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save anyway', onPress: () => save.mutate() },
    ]);
  };

  return (
    <AdminPage loading={accounts.isLoading || categories.isLoading} error={accounts.error ?? categories.error}>
      <Card title="Fill from a photo (AI)">
        <Text style={styles.help}>Take a photo of the receipt, or pick a UPI / bank payment screenshot. AI fills the form; you check it and save.</Text>
        <View style={styles.photoButtons}>
          <SmallButton title="📷  Take photo" tone="primary" disabled={analyze.isPending} onPress={() => void launchCamera({ ...PHOTO_OPTIONS, saveToPhotos: false }).then(handlePicked)} />
          <SmallButton title="🖼  Choose screenshot" disabled={analyze.isPending} onPress={() => void launchImageLibrary({ ...PHOTO_OPTIONS, selectionLimit: 1 }).then(handlePicked)} />
        </View>
        {photoUri ? (
          <View style={styles.photoRow}>
            <Image source={{ uri: photoUri }} style={styles.thumb} resizeMode="cover" />
            <View style={{ flex: 1 }}>
              {analyze.isPending ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator />
                  <Text style={styles.help}>Reading the payment…</Text>
                </View>
              ) : ai ? (
                <Text style={styles.aiDone}>
                  {ai.extracted.readable ? `Read with ${Math.round((ai.extracted.confidence ?? 0) * 100)}% confidence — check below.` : 'Not readable.'}
                </Text>
              ) : null}
              {aiNote ? <Text style={styles.aiWarn}>{aiNote}</Text> : null}
              {!analyze.isPending ? <SmallButton title="Clear photo" onPress={reset} /> : null}
            </View>
          </View>
        ) : null}
        {dupes.length ? (
          <View style={styles.dupes}>
            <Text style={styles.dupesTitle}>Already entered?</Text>
            {dupes.map((d) => (
              <Text key={d.transactionId} style={styles.dupeRow}>
                {d.date} {d.time} · {rupees(d.amount)} · {d.categoryName ?? d.description}
              </Text>
            ))}
          </View>
        ) : null}
      </Card>

      <Card title="Expense">
        <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Field label="Paid to" value={payee} onChangeText={setPayee} placeholder="Vendor / person" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
          </View>
          <View style={{ width: 110 }}>
            <Field label="Time" value={time} onChangeText={setTime} placeholder="HH:MM" />
          </View>
        </View>
        <Text style={styles.label}>PAID BY</Text>
        <Chips options={METHODS.map((m) => ({ value: m.value as string, label: m.label }))} value={method} onChange={setMethod} />
      </Card>
      <Card title="Paid from account">
        <Picker items={activeAccounts} value={accountId} onChange={setAccountId} />
      </Card>
      <Card title="Category">
        <Picker items={activeCategories} value={categoryId} onChange={setCategoryId} />
      </Card>
      <Card title="Optional">
        <Field label="Reference / UTR" value={reference} onChangeText={setReference} placeholder="Transaction reference" />
        <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Anything to remember" />
      </Card>
      <Button title={save.isPending ? 'Saving…' : `Save expense${Number(amount) > 0 ? ` · ₹${amount}` : ''}`} disabled={!ready || save.isPending || analyze.isPending} onPress={confirmSave} />
    </AdminPage>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: 12, color: '#64748b' },
  label: { fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 1, marginBottom: 4 },
  photoButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  photoRow: { flexDirection: 'row', gap: 12, marginTop: 12, alignItems: 'flex-start' },
  thumb: { width: 72, height: 96, borderRadius: 10, backgroundColor: '#e2e8f0' },
  aiDone: { fontSize: 13, fontWeight: '700', color: '#047857', marginBottom: 6 },
  aiWarn: { fontSize: 13, fontWeight: '600', color: '#b45309', marginBottom: 6 },
  dupes: { marginTop: 12, padding: 10, borderRadius: 12, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a' },
  dupesTitle: { fontWeight: '800', color: '#92400e', marginBottom: 4 },
  dupeRow: { fontSize: 12, color: '#92400e' },
  pick: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  pickOn: { borderColor: '#0f172a', backgroundColor: '#0f172a' },
});
