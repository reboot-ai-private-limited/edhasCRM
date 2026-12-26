import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { DoctorSalesCard, spentText } from '@/components/doctor-sales-card';
import { SheetEditor } from '@/components/sheet-editor';
import { DoctorSalesGrid, type GridCell, type GridDoctor, type GridItem, type GridProduct } from '@/components/doctor-sales-grid';
import { FyBanner } from '@/components/fy-banner';
import { MonthStepper } from '@/components/month-stepper';
import { Notice } from '@/components/notice';
import { PrimaryButton } from '@/components/primary-button';
import { ReportRow } from '@/components/report-kit';
import { ScreenShell } from '@/components/screen-shell';
import { SecondaryFiles } from '@/components/secondary-files';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { InfoCard, Pill } from '@/components/ui-cards';
import { Spacing } from '@/constants/theme';
import { useCurrentUser } from '@/hooks/use-current-user';
import { usePlaces } from '@/hooks/use-places';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, NetworkError } from '@/lib/api';
import { findMyDoctorSalesRequest, getDoctorSales, getDoctorTeam, saveDoctorMrf, saveDoctorSales, submitDoctorSales, type DoctorSalesMonth, type DoctorSalesTeam } from '@/lib/doctor-sales';
import { useFinancialYear } from '@/lib/financial-year';
import { formatRupees } from '@/lib/money';
import { getRejectionReason } from '@/lib/planning';
import { useSessionUser } from '@/lib/session';
import { STOCK_COUNT_STATUS_ACCENT, STOCK_COUNT_STATUS_TEXT, isHeld } from '@/lib/stock-counts';
import { useCachedSource, useOnline } from '@/offline';
import { useCachedFetch } from '@/offline/cached-fetch';
import { monthOf, prettyDay, prettyMonth } from '@/offline/day';
import { useSyncNow } from '@/offline/hooks';
import type { FieldMasterDataSnapshot } from '@/types/sync';

const errorText = (err: unknown) => {
  if (err instanceof ApiError && err.data?.code === 'MONTH_CLOSED') return 'The last day to send this month has passed. Ask Admin to reopen it or allow a late entry.';
  return err instanceof ApiError || err instanceof NetworkError || err instanceof Error ? err.message : 'Something went wrong. Please try again.';
};

function useMonth() {
  const fy = useFinancialYear();
  const lastMonth = fy.isPast ? fy.lastMonth : monthOf(fy.today);
  const [picked, setMonth] = useState<string | null>(null);
  const month = !picked ? lastMonth : picked < fy.firstMonth ? fy.firstMonth : picked > lastMonth ? lastMonth : picked;
  return { fy, month, lastMonth, setMonth };
}

/** The month's units as typed: by doctor, then product, kept as text so a half-typed number is not lost. */
type Draft = Record<string, Record<string, string>>;
const draftOf = (data: DoctorSalesMonth): Draft => Object.fromEntries(data.doctors.map((d) => [d.doctorId, Object.fromEntries(d.lines.map((l) => [l.product.id, String(l.qty)]))]));
const NONE: Draft = {};

/** An MR's month: every doctor against every product, type the units, save, attach proof, send. A sent month is locked. Online only. */
function Entry() {
  const online = useOnline();
  const theme = useTheme();
  const navigation = useNavigation();
  const sync = useSyncNow();
  const me = useSessionUser();
  const userId = me?.id ?? '';
  const { fy, month, lastMonth, setMonth } = useMonth();
  const read = useCachedFetch<DoctorSalesMonth>(`doctor-sales:${fy.year}:${userId}:${month}`, () => getDoctorSales(userId, month));
  const data = read.data?.month === month ? read.data : null;
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData').data;
  const { whereOf } = usePlaces();

  const [edit, setEdit] = useState<{ month: string; draft: Draft } | null>(null);
  const dirty = edit?.month === month;
  const saved = useMemo(() => (data ? draftOf(data) : NONE), [data]);
  const draft = dirty ? edit.draft : saved;
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success' | 'info'; text: string } | null>(null);
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState(false);
  const [mrfSaved, setMrfSaved] = useState<Record<string, number | null>>({});
  const [mrf, setMrf] = useState<{ id: string; text: string; error: string | null; busy: boolean } | null>(null);

  const held = data ? isHeld(data.status) : false;
  const rejected = data?.status === 'REJECTED';
  const readOnly = held || fy.isPast;
  const reason = useCachedFetch<string | null>(rejected ? `doctor-sales-reason:${month}` : 'doctor-sales-reason:none', async () => {
    if (!rejected) return null;
    const request = await findMyDoctorSalesRequest(userId, month);
    return request ? getRejectionReason(request.id) : null;
  });

  // Every doctor I hold, plus any in the saved month who has since moved. A locked month lists only the doctors it has figures for.
  const doctors = useMemo(() => {
    const mine = (master?.doctors ?? []).map((d): GridDoctor => ({ id: d.id, name: d.name, area: whereOf(d) ?? '', mrfLakhs: d.mrfLakhs ?? null, mine: true }));
    const gone = (data?.doctors ?? []).filter((d) => !mine.some((m) => m.id === d.doctorId)).map((d): GridDoctor => ({ id: d.doctorId, name: d.name, area: d.area, mrfLakhs: null, mine: false }));
    return [...mine, ...gone].sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
  }, [master?.doctors, data, whereOf]);
  const needle = search.trim().toLowerCase();
  // Search hides the doctors that do not match; their units are kept and still counted. The order stays area, then name.
  const shown = useMemo(
    () => doctors.filter((d) => (!held || saved[d.id]) && (!needle || `${d.name} ${d.area}`.toLowerCase().includes(needle))).map((d) => (d.id in mrfSaved ? { ...d, mrfLakhs: mrfSaved[d.id]! } : d)),
    [doctors, held, saved, needle, mrfSaved],
  );
  const items = useMemo(() => {
    const out: GridItem[] = [];
    let area: string | null = null;
    for (const doctor of shown) {
      if (doctor.area !== area) {
        area = doctor.area;
        out.push({ kind: 'area', id: `area:${area}`, area });
      }
      out.push({ kind: 'doctor', doctor });
    }
    return out;
  }, [shown]);

  // Active products, plus any already in the month. A sent month keeps the price it was sent at; a draft uses today's.
  const products = useMemo(() => {
    const active = (master?.products ?? []).map((p): GridProduct => ({ id: p.id, name: p.shortName || p.name, packSize: p.packSize, ptsPaise: p.ptsPaise ?? null }));
    const used = (data?.doctors ?? []).flatMap((d) => d.lines);
    const gone = [...new Map(used.filter((l) => !active.some((p) => p.id === l.product.id)).map((l) => [l.product.id, { id: l.product.id, name: l.product.name, packSize: null, ptsPaise: l.ptsPaise }])).values()];
    return [...active, ...gone];
  }, [master?.products, data]);
  const price = useMemo(() => new Map(products.map((p) => [p.id, p.ptsPaise])), [products]);
  // Each doctor's amount, from the price the month was sent at when it is locked, else today's.
  const amounts = useMemo(() => {
    const frozen = new Map((held ? (data?.doctors ?? []).flatMap((d) => d.lines.map((l) => [`${d.doctorId}|${l.product.id}`, l.ptsPaise] as const)) : []));
    return Object.fromEntries(Object.entries(draft).map(([doctorId, byProduct]) => [doctorId, Object.entries(byProduct).reduce((n, [pid, q]) => n + Number(q || 0) * (frozen.get(`${doctorId}|${pid}`) ?? price.get(pid) ?? 0), 0)]));
  }, [draft, held, data, price]);
  const lines = useMemo(() => Object.entries(draft).flatMap(([doctorId, byProduct]) => Object.entries(byProduct).flatMap(([productId, q]) => (Number(q) > 0 ? [{ doctorId, productId, qty: Number(q) }] : []))), [draft]);
  const total = { paise: Object.values(amounts).reduce((n, v) => n + v, 0), units: lines.reduce((n, l) => n + l.qty, 0), doctors: new Set(lines.map((l) => l.doctorId)).size };
  const corrected = useMemo(() => Object.fromEntries((data?.doctors ?? []).map((d) => [d.doctorId, d.lines.filter((l) => l.managerEdit).map((l) => l.product.id).join(',')])), [data]);
  const [selected, setSelected] = useState<GridCell | null>(null);

  const savedRef = useRef({ month, saved });
  useEffect(() => {
    savedRef.current = { month, saved };
  }, [month, saved]);
  const onUnits = useCallback((doctorId: string, productId: string, text: string) => {
    setEdit((e) => {
      const base = e?.month === savedRef.current.month ? e.draft : savedRef.current.saved;
      return { month: savedRef.current.month, draft: { ...base, [doctorId]: { ...base[doctorId], [productId]: text } } };
    });
    setMsg(null);
  }, []);

  const unsaved = edit !== null;
  useEffect(() => {
    if (!unsaved) return;
    return navigation.addListener('beforeRemove', (e) => {
      e.preventDefault();
      Alert.alert('Leave without saving?', 'The units you typed will be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
  }, [navigation, unsaved]);
  const changeMonth = (next: string) => {
    const go = () => {
      setEdit(null);
      setSelected(null);
      setMsg(null);
      setMonth(next);
    };
    if (!unsaved) return go();
    Alert.alert('Change month without saving?', 'The units you typed will be lost.', [{ text: 'Stay', style: 'cancel' }, { text: 'Change', style: 'destructive', onPress: go }]);
  };

  const describe = (doctorId: string) => {
    const doctor = doctors.find((d) => d.id === doctorId);
    const d = data?.doctors.find((x) => x.doctorId === doctorId);
    Alert.alert(doctor?.name ?? 'Doctor', [doctor?.area, d ? `This month: ${spentText(d)}` : null, d ? `This year: sales ${formatRupees(d.year.amountPaise)} · spent ${formatRupees(d.year.costPaise)}` : null].filter(Boolean).join('\n'));
  };
  const correction = (doctorId: string, productId: string) => data?.doctors.find((d) => d.doctorId === doctorId)?.lines.find((l) => l.product.id === productId)?.managerEdit;
  const showCorrection = (doctorId: string, productId: string) => {
    const c = correction(doctorId, productId);
    if (c) Alert.alert(`Adjusted by ${c.by.name}`, `${c.reason}\nYou entered ${c.originalQty}.`);
  };
  const pick = (doctorId: string, index: number) => {
    const product = products[index];
    if (!product) return;
    if (!readOnly) setSelected({ doctorId, productId: product.id });
    else showCorrection(doctorId, product.id);
  };
  // Step to the neighbouring cell: along the doctor's products, then on to the next doctor shown.
  const move = (step: -1 | 1) => {
    if (!selected || products.length === 0) return;
    const rows = shown.map((d) => d.id);
    let d = Math.max(rows.indexOf(selected.doctorId), 0);
    let p = products.findIndex((x) => x.id === selected.productId) + step;
    if (p >= products.length) [d, p] = [d + 1, 0];
    if (p < 0) [d, p] = [d - 1, products.length - 1];
    if (d < 0 || d >= rows.length) return;
    setSelected({ doctorId: rows[d]!, productId: products[p]!.id });
  };
  // The grid's rows are memoised, so these keep one identity while reading the newest data.
  const actions = useRef({ describe, pick, openMrf: (_id: string) => {} });
  useEffect(() => {
    actions.current = {
      describe,
      pick,
      openMrf: (id: string) => setMrf({ id, text: String((id in mrfSaved ? mrfSaved[id] : doctors.find((d) => d.id === id)?.mrfLakhs) ?? ''), error: null, busy: false }),
    };
  });
  const onDoctor = useCallback((id: string) => actions.current.describe(id), []);
  const onMrf = useCallback((id: string) => actions.current.openMrf(id), []);
  const onPick = useCallback((d: string, i: number) => actions.current.pick(d, i), []);

  const saveMrf = async () => {
    if (!mrf) return;
    const value = mrf.text.trim() === '' ? null : Number(mrf.text);
    if (value !== null && (!/^\d*\.?\d{0,2}$/.test(mrf.text.trim()) || !Number.isFinite(value))) return setMrf({ ...mrf, error: 'Enter lakhs like 0.30, with at most two decimals.' });
    setMrf({ ...mrf, busy: true, error: null });
    try {
      await saveDoctorMrf(mrf.id, value);
      setMrfSaved((m) => ({ ...m, [mrf.id]: value }));
      setMrf(null);
      void sync.run();
    } catch (err) {
      setMrf({ ...mrf, busy: false, error: errorText(err) });
    }
  };

  const run = async (what: 'save' | 'submit', work: () => Promise<string>) => {
    setBusy(what);
    try {
      const text = await work();
      setMsg({ tone: 'success', text });
      read.reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };
  const store = async () => {
    await saveDoctorSales(month, lines);
    setEdit(null);
  };
  const needsFile = !data || (data.proofRequired !== false && data.attachments.length < 1);
  const submit = () =>
    Alert.alert(`Send ${prettyMonth(month)}?`, `${formatRupees(total.paise)} from ${total.doctors} doctor${total.doctors === 1 ? '' : 's'}. You can’t change it after this.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Submit', onPress: () => void run('submit', async () => { if (dirty) await store(); return (await submitDoctorSales(month)).autoApproved ? 'Sent and approved.' : 'Sent to your manager.'; }) },
    ]);

  const cellDoctor = selected ? doctors.find((d) => d.id === selected.doctorId) : undefined;
  const cellProduct = selected ? products.find((p) => p.id === selected.productId) : undefined;
  const footer = data ? (
    <View style={styles.stack}>
      {selected && cellDoctor && cellProduct && !readOnly ? (
        <SheetEditor cell={`${selected.doctorId}|${selected.productId}`} title={`${cellProduct.name} · ${cellDoctor.name}`} subtitle={`Doctor total ${formatRupees(amounts[selected.doctorId] ?? 0)}`} value={draft[selected.doctorId]?.[selected.productId] ?? ''} onChange={(text) => onUnits(selected.doctorId, selected.productId, text)} onMove={move} onDone={() => { setSelected(null); Keyboard.dismiss(); }} />
      ) : null}
      <ThemedText type="small" themeColor={dirty ? 'warning' : 'textSecondary'}>{`${formatRupees(total.paise)} · ${total.units} units · ${total.doctors} doctor${total.doctors === 1 ? '' : 's'}${dirty ? ' · unsaved' : ''}${!readOnly && needsFile ? ' · attach proof to submit' : ''}`}</ThemedText>
      <View style={styles.footer}>
        <View style={styles.grow}>
          <PrimaryButton label={`Proof (${data.attachments.length})`} variant="outline" onPress={() => setFiles(true)} />
        </View>
        {!readOnly ? (
          <>
            <View style={styles.grow}>
              <PrimaryButton label="Save draft" variant="outline" loading={busy === 'save'} disabled={!online || busy !== null || !dirty} onPress={() => void run('save', async () => { await store(); return 'Draft saved.'; })} />
            </View>
            <View style={styles.grow}>
              <PrimaryButton label="Submit" loading={busy === 'submit'} disabled={!online || busy !== null || needsFile || total.units === 0} onPress={submit} />
            </View>
          </>
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <ScreenShell title="Doctor Sales" wide onRefresh={read.reload} refreshing={read.refreshing} footer={footer}>
      <FyBanner />
      <View style={styles.between}>
        <MonthStepper value={month} onChange={changeMonth} min={fy.firstMonth} max={lastMonth} />
        {data ? <Pill text={STOCK_COUNT_STATUS_TEXT[data.status]} accent={STOCK_COUNT_STATUS_ACCENT[data.status]} /> : null}
      </View>
      {!online ? <Notice tone="info">You’re offline. Doctor sales are saved and sent online only.</Notice> : null}
      {read.error && online ? <Notice tone="danger">{read.error}</Notice> : null}
      {read.loading && !data ? <Notice tone="info">Loading…</Notice> : null}
      {data && !held ? <ThemedText type="small" themeColor="textSecondary">{`Send by ${prettyDay(data.dueDate)}`}</ThemedText> : null}
      {held ? <ThemedText type="small" themeColor="textSecondary">{data?.status === 'APPROVED' ? 'Approved and locked. Only Admin can reopen it.' : 'Sent to your manager and locked.'}</ThemedText> : null}
      {rejected ? <Notice tone="danger" title="Sent back by your manager">{reason.data ?? 'Fix the figures and send the month again.'}</Notice> : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {data ? (
        <>
          <TextInput accessibilityLabel="Search doctor or area" placeholder="Search doctor or area" placeholderTextColor={theme.placeholder} value={search} onChangeText={setSearch} style={[styles.search, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]} />
          {needle ? (
            <View style={styles.between}>
              <ThemedText type="small" themeColor="textSecondary">{`${shown.length} of ${doctors.length} doctors`}</ThemedText>
              <PrimaryButton label="Clear" variant="text" onPress={() => setSearch('')} />
            </View>
          ) : null}
          {shown.length === 0 ? (
            <Notice tone="info">{doctors.length === 0 ? 'No doctor is assigned to you yet.' : 'No doctor found.'}</Notice>
          ) : (
            <DoctorSalesGrid items={items} products={products} units={draft} amounts={amounts} corrected={corrected} selected={readOnly ? null : selected} onPick={onPick} onDoctor={onDoctor} onMrf={onMrf} />
          )}
        </>
      ) : null}

      <Modal visible={files} transparent animationType="fade" onRequestClose={() => setFiles(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <ScrollView>{data ? <SecondaryFiles month={month} scope="DOCTOR" optional={data.proofRequired === false} files={data.attachments} canEdit={!readOnly} online={online} onChanged={read.reload} /> : null}</ScrollView>
            <PrimaryButton label="Close" variant="text" onPress={() => setFiles(false)} />
          </View>
        </View>
      </Modal>
      <Modal visible={mrf !== null} transparent animationType="fade" onRequestClose={() => setMrf(null)}>
        <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <ThemedText type="smallBold">{doctors.find((d) => d.id === mrf?.id)?.name}</ThemedText>
            <TextField label="MRF (in lakhs)" keyboardType="decimal-pad" autoFocus value={mrf?.text ?? ''} error={mrf?.error ?? undefined} onChangeText={(text) => setMrf((m) => (m ? { ...m, text, error: null } : m))} />
            <PrimaryButton label="Save" loading={mrf?.busy} disabled={!online} onPress={() => void saveMrf()} />
            <PrimaryButton label="Cancel" variant="text" onPress={() => setMrf(null)} />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenShell>
  );
}

/** A manager's month: who has sent and the approved total doctor by doctor. Nothing to send: approved MR reports count by themselves. */
function Team() {
  const online = useOnline();
  const me = useSessionUser();
  const userId = me?.id ?? '';
  const { fy, month, lastMonth, setMonth } = useMonth();
  const read = useCachedFetch<DoctorSalesTeam>(`doctor-sales-team:${fy.year}:${userId}:${month}`, () => getDoctorTeam(userId, month));
  const data = read.data?.month === month ? read.data : null;
  return (
    <ScreenShell title="Doctor Sales" subtitle="Your team’s month" wide onRefresh={read.reload} refreshing={read.refreshing}>
      <FyBanner />
      <InfoCard>
        <ThemedText type="smallBold">Month</ThemedText>
        <MonthStepper value={month} onChange={setMonth} min={fy.firstMonth} max={lastMonth} />
        {data ? <ThemedText type="small" themeColor="textSecondary">{`${data.approvedMrCount} of ${data.mrCount} MR reports approved`}</ThemedText> : null}
      </InfoCard>
      {read.error && online ? <Notice tone="danger">{read.error}</Notice> : null}
      {read.loading && !data ? <Notice tone="info">Loading…</Notice> : null}
      {data ? <DoctorSalesCard doctors={data.doctors} totals={data.totals} /> : null}
      {data?.sources.map((s) => (
        <ReportRow key={s.mrUserId} title={s.name} subtitle={`${s.employeeCode} · ${s.status === 'APPROVED' ? `${s.qty} units` : 'not counted yet'}`} value={s.status === 'APPROVED' ? formatRupees(s.amountPaise) : null} pill={s.status === 'APPROVED' ? { text: 'Approved', accent: 'green' } : { text: s.status === 'SUBMITTED' ? 'Waiting' : 'Not sent', accent: s.status === 'SUBMITTED' ? 'amber' : 'slate' }} />
      ))}
    </ScreenShell>
  );
}

export default function DoctorSalesScreen() {
  const { isManager } = useCurrentUser();
  return isManager ? <Team /> : <Entry />;
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  grow: { flex: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  footer: { flexDirection: 'row', gap: Spacing.three },
  search: { borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 16 },
  backdrop: { flex: 1, justifyContent: 'center', padding: Spacing.three, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.two, maxHeight: '80%' },
});
