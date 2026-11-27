/**
 * Zomato / Swiggy in the app (one screen, both platforms):
 *  - Reports: every imported report; open one to enter the payout and see the
 *    settlement by category and item.
 *  - Import: pick the platform's CSV, upload; if it covers dates already
 *    imported, confirm replacing them.
 *  - Analytics (Zomato): all imports combined.  Categories (Swiggy): item → category map.
 */
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { keepLocalCopy, pick, types } from '@react-native-documents/picker';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Button } from '@/core/ui/components/Button';
import { platformApi, isSettled, type ImportResult, type Platform, type PlatformImport } from '@/modules/admin/platforms/api';
import { AdminPage, Card, Chips, Empty, Field, Row, SmallButton, Stat, StatGrid, rupees } from '@/modules/admin/ui';
import { useCan } from '@/core/auth/permissions';

type Tab = 'reports' | 'import' | 'analytics' | 'categories';
const NAME: Record<Platform, string> = { zomato: 'Zomato', swiggy: 'Swiggy' };

/** Pick a CSV and return its text (copied into the app first, so Android content:// files work too). */
async function pickCsv(): Promise<{ name: string; text: string } | null> {
  const [file] = await pick({ type: [types.csv, types.plainText, types.allFiles] });
  if (!file) return null;
  const [copy] = await keepLocalCopy({ files: [{ uri: file.uri, fileName: file.name ?? 'report.csv' }], destination: 'cachesDirectory' });
  if (copy.status !== 'success') throw new Error(copy.copyError || 'Could not open the file.');
  const path = decodeURIComponent(copy.localUri.replace('file://', ''));
  return { name: file.name ?? 'report.csv', text: await ReactNativeBlobUtil.fs.readFile(path, 'utf8') };
}

export function makePlatformScreen(platform: Platform) {
  return function PlatformScreen() {
    const [tab, setTab] = useState<Tab>('reports');
    const canEdit = useCan(platform, 'write');
    const tabs: Array<{ value: Tab; label: string }> = [
      { value: 'reports', label: 'Reports & payouts' },
      ...(canEdit ? [{ value: 'import' as Tab, label: 'Import CSV' }] : []),
      platform === 'zomato' ? { value: 'analytics', label: 'Analytics' } : { value: 'categories', label: 'Item categories' },
    ];
    return (
      <AdminPage>
        <Chips options={tabs} value={tab} onChange={setTab} />
        {tab === 'reports' ? <Reports platform={platform} /> : null}
        {tab === 'import' ? <ImportCsv platform={platform} onDone={() => setTab('reports')} /> : null}
        {tab === 'analytics' ? <Analytics /> : null}
        {tab === 'categories' ? <SwiggyCategories /> : null}
      </AdminPage>
    );
  };
}

function Reports({ platform }: { platform: Platform }) {
  const q = useQuery({ queryKey: ['plat-imports', platform], queryFn: () => platformApi.imports(platform) });
  const [open, setOpen] = useState<PlatformImport | null>(null);
  if (open) return <ImportDetail platform={platform} imp={open} onBack={() => setOpen(null)} />;
  if (q.error) return <Text style={{ color: '#be123c' }}>{q.error instanceof Error ? q.error.message : String(q.error)}</Text>;
  return (
    <Card title={`${NAME[platform]} reports`}>
      {q.isLoading ? <Empty text="Loading…" /> : null}
      {q.data && q.data.length === 0 ? <Empty text="No reports imported yet." /> : null}
      {(q.data ?? []).map((i) => (
        <Row
          key={i.id}
          label={`${i.reportStartDate} → ${i.reportEndDate}`}
          sub={isSettled(platform, i) ? `Payout ${rupees(platform === 'zomato' ? i.finalPayout : i.netPayout)}${i.deductionPct !== undefined ? ` · ${(i.deductionPct * 100).toFixed(1)}% deducted` : ''}` : 'Payout not entered yet'}
          value={rupees(i.totalRevenue)}
          tone={isSettled(platform, i) ? undefined : 'bad'}
          onPress={() => setOpen(i)}
        />
      ))}
    </Card>
  );
}

function ImportDetail({ platform, imp, onBack }: { platform: Platform; imp: PlatformImport; onBack: () => void }) {
  const canEdit = useCan(platform, 'write');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['plat-report', platform, imp.id], queryFn: () => platformApi.report(platform, imp.id) });
  const [a, setA] = useState(String((platform === 'zomato' ? imp.netOrderValue : imp.totalCustomerPaid) ?? ''));
  const [b, setB] = useState(String((platform === 'zomato' ? imp.finalPayout : imp.netPayout) ?? ''));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['plat-imports', platform] });
    void qc.invalidateQueries({ queryKey: ['plat-report', platform, imp.id] });
  };
  const fail = (e: unknown) => Alert.alert('Failed', e instanceof Error ? e.message : String(e));
  const settle = useMutation({
    mutationFn: () =>
      platformApi.settle(platform, platform === 'zomato' ? { importId: imp.id, netOrderValue: Number(a), finalPayout: Number(b) } : { importId: imp.id, totalCustomerPaid: Number(a), netPayout: Number(b) }),
    onSuccess: () => { refresh(); Alert.alert('Payout saved', 'The settlement is posted to Finance.'); },
    onError: fail,
  });
  const remove = useMutation({ mutationFn: () => platformApi.remove(platform, imp.id), onSuccess: () => { refresh(); onBack(); }, onError: fail });
  const r = q.data?.report;
  const labels = platform === 'zomato' ? ['Net Order Value (A)', 'Final Payout received'] : ['Total Customer Paid (A)', 'Net Payout received'];

  return (
    <View style={{ gap: 10 }}>
      <SmallButton title="‹ All reports" onPress={onBack} />
      <Card title={`${imp.reportStartDate} → ${imp.reportEndDate}`}>
        <Row label="Sales in the CSV" value={rupees(imp.totalRevenue)} />
        <Row label="Items sold" value={String(imp.totalQuantity)} />
        {imp.ordersParsed ? <Row label="Orders" value={String(imp.ordersParsed)} /> : null}
      </Card>
      {canEdit ? (
        <Card title={`Payout (from the ${NAME[platform]} payout statement)`}>
          <Field label={labels[0]} value={a} onChangeText={setA} keyboardType="decimal-pad" />
          <Field label={labels[1]} value={b} onChangeText={setB} keyboardType="decimal-pad" />
          <Button title={settle.isPending ? 'Saving…' : 'Save payout'} disabled={!(Number(a) > 0) || b === '' || settle.isPending} onPress={() => settle.mutate()} />
        </Card>
      ) : null}
      {r ? (
        <>
          <StatGrid>
            <Stat label="Deductions" value={rupees(r.totalDeductions)} tone="bad" />
            <Stat label="Deduction %" value={`${(r.deductionPct * 100).toFixed(1)}%`} />
          </StatGrid>
          <Card title="By category (after deductions)">
            {r.categories.map((c) => <Row key={c.category} label={c.category} sub={`${c.qty} sold · ${rupees(c.grossRevenue)} gross`} value={rupees(c.netRevenue)} />)}
          </Card>
          <Card title="Top items">
            {r.items.slice(0, 25).map((i) => <Row key={i.itemName} label={i.itemName} sub={`${i.category} · ${i.qty} sold`} value={rupees(i.netRevenue)} />)}
          </Card>
        </>
      ) : (
        <Card title="By category">
          {(q.data?.categories ?? []).map((c) => <Row key={c.category} label={c.category} sub={`${c.totalQuantity} sold`} value={rupees(c.totalRevenue)} />)}
        </Card>
      )}
      <Button
        title="Delete this import"
        variant="danger"
        onPress={() => Alert.alert('Delete this import?', 'Its sales and any posted settlement are removed.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove.mutate() }])}
      />
    </View>
  );
}

function ImportCsv({ platform, onDone }: { platform: Platform; onDone: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [conflict, setConflict] = useState<Extract<ImportResult, { status: 'conflict' }> | null>(null);
  const run = useMutation({
    mutationFn: (replaceOverlapping: boolean) => platformApi.importCsv(platform, { fileName: file!.name, csvText: file!.text, replaceOverlapping }),
    onSuccess: (res) => {
      if (res.status === 'conflict') return setConflict(res);
      void qc.invalidateQueries({ queryKey: ['plat-imports', platform] });
      Alert.alert('Imported', `${res.summary} for ${res.startDate} → ${res.endDate}. Now enter the payout.${res.warnings.length ? `\n\nNotes: ${res.warnings.join('; ')}` : ''}`);
      setFile(null);
      setConflict(null);
      onDone();
    },
    onError: (e) => Alert.alert('Import failed', e instanceof Error ? e.message : String(e)),
  });
  const choose = async () => {
    try {
      const f = await pickCsv();
      if (f) { setFile(f); setConflict(null); }
    } catch (e) {
      if ((e as { code?: string })?.code !== 'OPERATION_CANCELED') Alert.alert('Could not open file', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card title={`Import ${NAME[platform]} CSV`}>
      <Text style={{ color: '#64748b', marginBottom: 10 }}>
        {platform === 'zomato' ? 'Download the item-wise sales report from the Zomato partner site, then pick it here.' : 'Download "Past Orders" from the Swiggy partner site, then pick it here.'}
      </Text>
      <SmallButton title={file ? `Change file (${file.name})` : 'Choose CSV file'} onPress={() => void choose()} />
      {file && !conflict ? (
        <View style={{ marginTop: 12 }}>
          <Button title={run.isPending ? 'Importing…' : 'Import'} disabled={run.isPending} onPress={() => run.mutate(false)} />
        </View>
      ) : null}
      {conflict ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          <Text style={{ color: '#b45309', fontWeight: '700' }}>
            {conflict.startDate} → {conflict.endDate} overlaps {conflict.conflicts.length} existing import(s):
          </Text>
          {conflict.conflicts.map((c) => <Text key={c.id} style={{ color: '#64748b' }}>• {c.reportStartDate} → {c.reportEndDate} ({c.fileName})</Text>)}
          <Button title={run.isPending ? 'Replacing…' : 'Replace them with this file'} variant="danger" disabled={run.isPending} onPress={() => run.mutate(true)} />
          <SmallButton title="Cancel" onPress={() => { setConflict(null); setFile(null); }} />
        </View>
      ) : null}
    </Card>
  );
}

function Analytics() {
  const imports = useQuery({ queryKey: ['plat-imports', 'zomato'], queryFn: () => platformApi.imports('zomato') });
  const ids = (imports.data ?? []).map((i) => i.id);
  const q = useQuery({ queryKey: ['plat-analytics', ids.join(',')], queryFn: () => platformApi.analytics(ids), enabled: ids.length > 0 });
  const a = q.data;
  if (!a) return <Empty text={imports.isLoading || q.isLoading ? 'Loading…' : 'Import a Zomato report first.'} />;
  return (
    <View style={{ gap: 10 }}>
      <StatGrid>
        <Stat label="Sales (all imports)" value={rupees(a.totalRevenue)} />
        <Stat label="Items sold" value={String(a.totalQuantity)} />
        {a.hasSettlement ? <Stat label="Paid out" value={rupees(a.totalFinalPayout)} /> : null}
        {a.hasSettlement ? <Stat label="Deduction %" value={`${((a.overallDeductionPct ?? 0) * 100).toFixed(1)}%`} /> : null}
      </StatGrid>
      {a.revenueByPeriod.length ? (
        <Card title="By period">
          {a.revenueByPeriod.map((p) => <Row key={p.label} label={p.label} value={rupees(p.revenue)} />)}
        </Card>
      ) : null}
      <Card title="By category">
        {a.categories.map((c) => <Row key={c.category} label={c.category} sub={`${c.qty} sold · ${c.pct.toFixed(1)}%`} value={rupees(c.revenue)} />)}
      </Card>
      <Card title="Top items">
        {a.items.slice(0, 30).map((i) => <Row key={i.itemName} label={i.itemName} sub={`${i.category} · ${i.qty} sold`} value={rupees(i.revenue)} />)}
      </Card>
    </View>
  );
}

function SwiggyCategories() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['swiggy-cats'], queryFn: platformApi.swiggyCategories });
  const [edit, setEdit] = useState<{ itemName: string; category: string; subCategory: string } | null>(null);
  const save = useMutation({
    mutationFn: () => platformApi.setCategory(edit!.itemName, edit!.category, edit!.subCategory),
    onSuccess: () => { setEdit(null); void qc.invalidateQueries({ queryKey: ['swiggy-cats'] }); },
    onError: (e) => Alert.alert('Failed', e instanceof Error ? e.message : String(e)),
  });
  return (
    <View style={{ gap: 10 }}>
      {edit ? (
        <Card title={edit.itemName}>
          <Field label="Category" value={edit.category} onChangeText={(v) => setEdit({ ...edit, category: v })} />
          <Field label="Sub-category" value={edit.subCategory} onChangeText={(v) => setEdit({ ...edit, subCategory: v })} />
          <Button title={save.isPending ? 'Saving…' : 'Save'} disabled={!edit.category.trim() || save.isPending} onPress={() => save.mutate()} />
          <SmallButton title="Cancel" onPress={() => setEdit(null)} />
        </Card>
      ) : null}
      <Card title="Item → category">
        {(q.data ?? []).map((c) => (
          <Row key={c.id} label={c.itemName} sub={[c.category, c.subCategory].filter(Boolean).join(' › ')} onPress={() => setEdit({ itemName: c.itemName, category: c.category, subCategory: c.subCategory })} />
        ))}
      </Card>
    </View>
  );
}
