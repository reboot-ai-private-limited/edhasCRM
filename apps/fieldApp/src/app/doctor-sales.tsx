import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { DoctorSalesCard } from '@/components/doctor-sales-card';
import { FyBanner } from '@/components/fy-banner';
import { MonthStepper } from '@/components/month-stepper';
import { Notice } from '@/components/notice';
import { OutletPicker } from '@/components/outlet-picker';
import { PrimaryButton } from '@/components/primary-button';
import { ReportRow } from '@/components/report-kit';
import { ScreenShell } from '@/components/screen-shell';
import { SecondaryFiles } from '@/components/secondary-files';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { CollapsibleSection, InfoCard, Pill, StatusBanner, SummaryStrip, sym } from '@/components/ui-cards';
import { Spacing } from '@/constants/theme';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDoctorPicker } from '@/hooks/use-doctor-picker';
import { usePlaces } from '@/hooks/use-places';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, NetworkError } from '@/lib/api';
import { withdrawRequest } from '@/lib/approvals';
import { findMyDoctorSalesRequest, getDoctorSales, getDoctorTeam, saveDoctorSales, submitDoctorSales, submitDoctorTeam, type DoctorSalesMonth, type DoctorSalesTeam } from '@/lib/doctor-sales';
import { useFinancialYear } from '@/lib/financial-year';
import { formatRupees } from '@/lib/money';
import { getRejectionReason } from '@/lib/planning';
import { useSessionUser } from '@/lib/session';
import { ROLLUP_STATUS_ACCENT, ROLLUP_STATUS_TEXT, STOCK_COUNT_STATUS_ACCENT, STOCK_COUNT_STATUS_TEXT, isHeld } from '@/lib/stock-counts';
import { useCachedSource, useOnline } from '@/offline';
import { useCachedFetch } from '@/offline/cached-fetch';
import { monthOf, prettyDay } from '@/offline/day';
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

/** The month's doctors as typed: units by product, kept as text so a half-typed number is not lost. */
type Draft = Record<string, Record<string, string>>;
const draftOf = (data: DoctorSalesMonth): Draft => Object.fromEntries(data.doctors.map((d) => [d.doctorId, Object.fromEntries(d.lines.map((l) => [l.product.id, String(l.qty)]))]));

/** An MR's month: add a doctor, tick products and type units, add the next; save, attach proof, send. Online only. */
function Entry() {
  const online = useOnline();
  const theme = useTheme();
  const me = useSessionUser();
  const userId = me?.id ?? '';
  const { fy, month, lastMonth, setMonth } = useMonth();
  const read = useCachedFetch<DoctorSalesMonth>(`doctor-sales:${fy.year}:${userId}:${month}`, () => getDoctorSales(userId, month));
  const data = read.data?.month === month ? read.data : null;
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData').data;
  const products = (master?.products ?? []) as { id: string; name: string; sku: string; ptsPaise?: number | null }[];
  const { whereOf } = usePlaces();
  const picker = useDoctorPicker(false, (master?.doctors ?? []).map((d) => ({ id: d.id, name: d.name, subtitle: whereOf(d) ?? undefined })));

  const [edit, setEdit] = useState<{ month: string; draft: Draft; names: Record<string, string> } | null>(null);
  const dirty = edit?.month === month;
  const draft = dirty ? edit.draft : data ? draftOf(data) : {};
  const names = dirty ? edit.names : {};
  const [busy, setBusy] = useState<'save' | 'submit' | 'withdraw' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success' | 'info'; text: string } | null>(null);
  const change = (next: Draft, more: Record<string, string> = {}) => {
    setEdit({ month, draft: next, names: { ...names, ...more } });
    setMsg(null);
  };

  const held = data ? isHeld(data.status) : false;
  const rejected = data?.status === 'REJECTED';
  const readOnly = held || fy.isPast;
  const reason = useCachedFetch<string | null>(rejected ? `doctor-sales-reason:${month}` : 'doctor-sales-reason:none', async () => {
    if (!rejected) return null;
    const request = await findMyDoctorSalesRequest(userId, month);
    return request ? getRejectionReason(request.id) : null;
  });

  const doctorName = (id: string) => data?.doctors.find((d) => d.doctorId === id)?.name ?? names[id] ?? master?.doctors.find((d) => d.id === id)?.name ?? 'Doctor';
  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? data?.doctors.flatMap((d) => d.lines).find((l) => l.product.id === id)?.product.name ?? 'Product';
  // A sent month keeps the price it was sent at; a draft uses today's.
  const ptsOf = (doctorId: string, productId: string) =>
    (held ? data?.doctors.find((d) => d.doctorId === doctorId)?.lines.find((l) => l.product.id === productId)?.ptsPaise : undefined) ?? products.find((p) => p.id === productId)?.ptsPaise ?? null;
  const totalOf = (doctorId: string) =>
    Object.entries(draft[doctorId] ?? {}).reduce((t, [pid, q]) => ({ units: t.units + Number(q || 0), paise: t.paise + Number(q || 0) * (ptsOf(doctorId, pid) ?? 0) }), { units: 0, paise: 0 });
  const doctorIds = Object.keys(draft);
  const total = doctorIds.reduce((t, id) => ({ units: t.units + totalOf(id).units, paise: t.paise + totalOf(id).paise }), { units: 0, paise: 0 });

  const run = async (what: 'save' | 'submit' | 'withdraw', work: () => Promise<string>) => {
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
    await saveDoctorSales(month, doctorIds.flatMap((doctorId) => Object.entries(draft[doctorId]!).map(([productId, q]) => ({ doctorId, productId, qty: Number(q || 0) }))));
    setEdit(null);
  };
  const needsFile = !data || (data.proofRequired !== false && data.attachments.length < 1);

  const footer =
    data && !readOnly ? (
      <View style={styles.stack}>
        <ThemedText type="small" themeColor={dirty ? 'warning' : 'textSecondary'}>{`${formatRupees(total.paise)} · ${doctorIds.length} doctor${doctorIds.length === 1 ? '' : 's'}${dirty ? ' · unsaved changes' : ''}`}</ThemedText>
        <View style={styles.footer}>
          <View style={styles.grow}>
            <PrimaryButton label="Save draft" variant="text" loading={busy === 'save'} disabled={!online || busy !== null || !dirty} onPress={() => void run('save', async () => { await store(); return 'Draft saved.'; })} />
          </View>
          <View style={styles.grow}>
            <PrimaryButton
              label="Submit"
              loading={busy === 'submit'}
              disabled={!online || busy !== null || needsFile || total.units === 0}
              onPress={() => void run('submit', async () => { if (dirty) await store(); return (await submitDoctorSales(month)).autoApproved ? 'Sent and approved.' : 'Sent to your manager.'; })}
            />
          </View>
        </View>
      </View>
    ) : null;

  return (
    <ScreenShell title="Doctor Sales" subtitle="Units by doctor and product" wide onRefresh={read.reload} refreshing={read.refreshing} footer={footer}>
      <FyBanner />
      <InfoCard>
        <View style={styles.between}>
          <ThemedText type="smallBold">Month</ThemedText>
          {data ? <Pill text={STOCK_COUNT_STATUS_TEXT[data.status]} accent={STOCK_COUNT_STATUS_ACCENT[data.status]} /> : null}
        </View>
        <MonthStepper value={month} onChange={setMonth} min={fy.firstMonth} max={lastMonth} />
        {data && !held ? <ThemedText type="small" themeColor="textSecondary">{`Send by ${prettyDay(data.dueDate)}`}</ThemedText> : null}
      </InfoCard>
      {!online ? <Notice tone="info">You’re offline. Doctor sales are saved and sent online only.</Notice> : null}
      {read.error && online ? <Notice tone="danger">{read.error}</Notice> : null}
      {read.loading && !data ? <Notice tone="info">Loading…</Notice> : null}
      {data?.status === 'PENDING' ? (
        <>
          <StatusBanner accent="amber" icon={sym('clock', 'schedule')} title="Waiting for your manager" text="Withdraw it to change it." />
          <PrimaryButton
            label="Withdraw"
            variant="text"
            loading={busy === 'withdraw'}
            disabled={!online || busy !== null}
            onPress={() => void run('withdraw', async () => {
              const request = await findMyDoctorSalesRequest(userId, month);
              if (!request) throw new Error('The request was not found.');
              await withdrawRequest(request.id);
              return 'Withdrawn. You can change it and send it again.';
            })}
          />
        </>
      ) : null}
      {data?.status === 'APPROVED' ? <StatusBanner accent="green" icon={sym('checkmark.circle', 'check_circle')} title="Approved" text="This month is final." /> : null}
      {rejected ? <Notice tone="danger" title="Sent back by your manager">{reason.data ?? 'Fix the figures and send the month again.'}</Notice> : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      {data && held ? <DoctorSalesCard doctors={data.doctors} totals={data.totals} /> : null}
      {data && !held ? (
        <>
          <SummaryStrip items={[{ label: 'Sales', value: formatRupees(total.paise), accent: 'green' }, { label: 'Units', value: total.units, accent: 'blue' }, { label: 'Doctors', value: doctorIds.length, accent: 'teal' }]} />
          {doctorIds.map((id, index) => {
            const rows = draft[id]!;
            const t = totalOf(id);
            return (
              <CollapsibleSection key={id} icon={sym('stethoscope', 'medical_services')} accent="blue" title={doctorName(id)} count={Object.keys(rows).length} summary={`${t.units} units · ${formatRupees(t.paise)}`} defaultOpen={dirty && index === doctorIds.length - 1}>
                {Object.entries(rows).map(([pid, q]) => (
                  <View key={pid} style={[styles.product, { borderColor: theme.border }]}>
                    <View style={styles.between}>
                      <ThemedText type="smallBold" style={styles.grow} numberOfLines={1}>{productName(pid)}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">{ptsOf(id, pid) === null ? 'no PTS' : formatRupees(Number(q || 0) * ptsOf(id, pid)!)}</ThemedText>
                    </View>
                    <TextField label="Units" keyboardType="number-pad" editable={!readOnly} value={q} onChangeText={(text) => change({ ...draft, [id]: { ...rows, [pid]: text.replace(/[^0-9]/g, '') } })} />
                  </View>
                ))}
                {!readOnly ? (
                  <>
                    <OutletPicker
                      label="Products (tick to add or remove)"
                      multiple
                      searchable
                      searchPlaceholder="Search product"
                      emptyText="No product to choose."
                      options={products.map((p) => ({ id: p.id, name: p.name, subtitle: p.sku }))}
                      values={Object.keys(rows)}
                      onChangeValues={(ids) => change({ ...draft, [id]: Object.fromEntries(ids.map((pid) => [pid, rows[pid] ?? ''])) })}
                    />
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${doctorName(id)}`} onPress={() => { const { [id]: _gone, ...rest } = draft; change(rest); }}>
                      <ThemedText type="smallBold" themeColor="danger">Remove this doctor</ThemedText>
                    </Pressable>
                  </>
                ) : null}
              </CollapsibleSection>
            );
          })}
          {doctorIds.length === 0 ? <Notice tone="info">No doctor added yet. Add one below, then tick the products.</Notice> : null}
          {!readOnly ? (
            <OutletPicker
              label="+ Add doctor"
              searchable
              avatars
              searchPlaceholder="Search doctor or area"
              emptyText="No doctor found."
              options={picker.options.filter((o) => !draft[o.id])}
              onSearch={picker.search}
              onEndReached={picker.more}
              loading={picker.loading}
              value={null}
              onChange={(id) => change({ ...draft, [id]: {} }, { [id]: picker.find(id)?.name ?? 'Doctor' })}
            />
          ) : null}
        </>
      ) : null}
      {data ? <SecondaryFiles month={month} scope="DOCTOR" optional={data.proofRequired === false} files={data.attachments} canEdit={!readOnly} online={online} onChanged={read.reload} /> : null}
    </ScreenShell>
  );
}

/** A manager's month: who has sent, the approved total doctor by doctor, and the team report to send up. */
function Team() {
  const online = useOnline();
  const me = useSessionUser();
  const userId = me?.id ?? '';
  const { fy, month, lastMonth, setMonth } = useMonth();
  const read = useCachedFetch<DoctorSalesTeam>(`doctor-sales-team:${fy.year}:${userId}:${month}`, () => getDoctorTeam(userId, month));
  const data = read.data?.month === month ? read.data : null;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg({ tone: 'success', text: await work() });
      read.reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const footer = data?.canSubmit && !fy.isPast ? <PrimaryButton label="Submit team report" loading={busy} disabled={!online || busy} onPress={() => void run(async () => ((await submitDoctorTeam(month)).autoApproved ? 'Sent and approved.' : 'Sent for approval.'))} /> : null;
  return (
    <ScreenShell title="Doctor Sales" subtitle="Your team’s month" wide onRefresh={read.reload} refreshing={read.refreshing} footer={footer}>
      <FyBanner />
      <InfoCard>
        <View style={styles.between}>
          <ThemedText type="smallBold">Month</ThemedText>
          {data ? <Pill text={ROLLUP_STATUS_TEXT[data.status]} accent={ROLLUP_STATUS_ACCENT[data.status]} /> : null}
        </View>
        <MonthStepper value={month} onChange={setMonth} min={fy.firstMonth} max={lastMonth} />
        {data ? <ThemedText type="small" themeColor="textSecondary">{`${data.approvedMrCount} of ${data.mrCount} MR reports approved · send by ${prettyDay(data.dueDate)}`}</ThemedText> : null}
      </InfoCard>
      {read.error && online ? <Notice tone="danger">{read.error}</Notice> : null}
      {read.loading && !data ? <Notice tone="info">Loading…</Notice> : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {data?.outOfDate ? <Notice tone="warning">An MR report changed after you sent this. Withdraw it and send it again.</Notice> : null}
      {data?.status === 'PENDING' ? (
        <PrimaryButton
          label="Withdraw"
          variant="text"
          disabled={!online || busy}
          onPress={() => void run(async () => {
            const request = await findMyDoctorSalesRequest(userId, month, true);
            if (!request) throw new Error('The request was not found.');
            await withdrawRequest(request.id);
            return 'Withdrawn.';
          })}
        />
      ) : null}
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
  product: { gap: Spacing.one, borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two },
});
