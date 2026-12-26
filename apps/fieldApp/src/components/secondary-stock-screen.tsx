import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { FyBanner } from '@/components/fy-banner';
import { MonthStepper } from '@/components/month-stepper';
import { Notice } from '@/components/notice';
import { OutletPicker } from '@/components/outlet-picker';
import { PrimaryButton } from '@/components/primary-button';
import { ScreenShell } from '@/components/screen-shell';
import { SecondaryFiles } from '@/components/secondary-files';
import { SheetEditor } from '@/components/sheet-editor';
import { SheetTable, type SheetCell, type SheetPick, type SheetRow } from '@/components/sheet-table';
import { ThemedText } from '@/components/themed-text';
import { InfoCard, Pill, StatusBanner, SummaryStrip, sym } from '@/components/ui-cards';
import { Spacing } from '@/constants/theme';

import { useTheme } from '@/hooks/use-theme';
import { withdrawRequest } from '@/lib/approvals';
import { ApiError, NetworkError } from '@/lib/api';
import { useFinancialYear } from '@/lib/financial-year';
import { formatRupees } from '@/lib/money';
import { getRejectionReason } from '@/lib/planning';
import { useSessionUser } from '@/lib/session';
import {
  STOCK_COUNT_STATUS_ACCENT,
  STOCK_COUNT_STATUS_TEXT,
  adjustedNote,
  closingOf,
  findMyStockCountRequest,
  getStockCounts,
  isHeld,
  saveStockCounts,
  submitStockCounts,
  type SecondaryStockInput,
  type SecondaryStockLine,
  type StockCountDistributor,
  type StockCountsMonth,
} from '@/lib/stock-counts';
import { useOnline } from '@/offline';
import { useCachedFetch } from '@/offline/cached-fetch';
import { monthOf } from '@/offline/day';

/** What the MR has typed for one product of one distributor; strings so a half-typed number is not lost. */
type Edit = { o: string; p: string; i: string };
type Field = 'o' | 'p' | 'i';
const FIELDS: Field[] = ['o', 'p', 'i'];
const FIELD_LABEL: Record<Field, string> = { o: 'Opening', p: 'Primary', i: 'Secondary' };
const keyOf = (distributorId: string, productId: string) => `${distributorId}:${productId}`;

const toQty = (s: string) => (s.trim() === '' ? 0 : /^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);

const COLUMNS = [
  { id: 'o', label: 'Opening' },
  { id: 'p', label: 'Primary' },
  { id: 'i', label: 'Secondary', sub: 'units' },
  { id: 'c', label: 'Closing' },
  { id: 'v', label: '₹', sub: 'secondary' },
];

/** The server's reasons in the phone's words; anything else shows the server's own message. */
const errorText = (err: unknown) => {
  if (err instanceof ApiError) {
    switch (err.data?.code) {
      case 'ATTACHMENT_REQUIRED':
        return 'Attach at least one proof file before submitting.';
      case 'SECONDARY_NOTHING_TO_SEND':
        return 'There is nothing to send for this month. Save some figures first.';
      case 'SECONDARY_LOCKED':
        return 'This month is with your manager or approved, so it can’t be changed. Wait for the decision, or ask for it to be sent back.';
      case 'OUTLET_NOT_YOURS':
        return 'That distributor is not assigned to you.';
      case 'MR_ONLY':
        return 'Only a medical representative enters secondary sales.';
      case 'MONTH_CLOSED':
        return 'This month is closed. Ask Admin to reopen it or allow a late entry.';
      case 'MONTH_NOT_STARTED':
        return 'This month has not started yet.';
      case 'INVALID_PAYLOAD':
        return 'Secondary can’t be more than opening plus primary.';
    }
  }
  return err instanceof ApiError || err instanceof NetworkError || err instanceof Error ? err.message : 'Something went wrong. Please try again.';
};

/**
 * Secondary Sales for an MR (docs/mobile/secondary-and-targets.md, 2026-11-05; as a table 2026-12-10): pick a distributor, then every product is
 * a row with Opening and Primary (prefilled by the server, editable), Secondary (typed), Closing and the value (shown). Figures are typed in one
 * box above the keyboard. Save draft, attach at least one proof file, then Submit the month. Only approved rows count. Online only.
 */
export function SecondaryStockScreen() {
  const online = useOnline();
  const fy = useFinancialYear();
  const me = useSessionUser();
  const theme = useTheme();
  const navigation = useNavigation();
  const userId = me?.id ?? '';

  const lastMonth = fy.isPast ? fy.lastMonth : monthOf(fy.today);
  const clamp = (m: string) => (m < fy.firstMonth ? fy.firstMonth : m > lastMonth ? lastMonth : m);
  const [picked, setPicked] = useState<string | null>(null);
  const month = clamp(picked ?? lastMonth);

  const counts = useCachedFetch<StockCountsMonth>(`secondary-stock:${fy.year}:${userId}:${month}`, () => getStockCounts(userId, month));
  const data = counts.data?.month === month ? counts.data : null;

  const [edits, setEdits] = useState<{ month: string; rows: Record<string, Edit> }>({ month, rows: {} });
  const [busy, setBusy] = useState<'save' | 'submit' | 'withdraw' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success' | 'info'; text: string } | null>(null);
  const [distributorId, setDistributorId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState(false);
  const [selected, setSelected] = useState<{ productId: string; column: number } | null>(null);
  const rows = edits.month === month ? edits.rows : NO_ROWS;

  const distributors = useMemo(() => data?.distributors ?? [], [data]);
  const current = distributors.find((d) => d.distributorId === distributorId) ?? distributors[0];
  const held = data ? isHeld(data.status) || distributors.some((d) => isHeld(d.status)) : false;
  const rejected = data?.status === 'REJECTED';
  const readOnly = held || fy.isPast;

  const reason = useCachedFetch<string | null>(rejected ? `secondary-stock-reason:${month}` : 'secondary-stock-reason:none', async () => {
    if (!rejected || !me) return null;
    const request = await findMyStockCountRequest(me.id, month);
    return request ? getRejectionReason(request.id) : null;
  });

  /** The numbers on screen for a line: what was typed, else what the server holds (or suggests). */
  const valuesOf = (d: StockCountDistributor, l: SecondaryStockLine) => {
    const e = rows[keyOf(d.distributorId, l.product.id)];
    const o = e ? toQty(e.o) : l.openingQty;
    const p = e ? toQty(e.p) : l.primaryQty;
    const i = e ? toQty(e.i) : l.issuedQty;
    return { o, p, i, closing: closingOf(o, p, i), bad: [o, p, i].some(Number.isNaN) };
  };
  const typedOf = (d: StockCountDistributor, l: SecondaryStockLine, field: Field) => {
    const e = rows[keyOf(d.distributorId, l.product.id)];
    return e ? e[field] : String({ o: l.openingQty, p: l.primaryQty, i: l.issuedQty }[field]);
  };
  const setField = (d: StockCountDistributor, l: SecondaryStockLine, field: Field, text: string) => {
    const k = keyOf(d.distributorId, l.product.id);
    setEdits((e) => {
      const base = e.month === month ? e.rows : NO_ROWS;
      const start: Edit = base[k] ?? { o: String(l.openingQty), p: String(l.primaryQty), i: String(l.issuedQty) };
      return { month, rows: { ...base, [k]: { ...start, [field]: text.replace(/[^0-9]/g, '') } } };
    });
    setMsg(null);
  };

  const editedInputs = (): SecondaryStockInput[] =>
    distributors.flatMap((d) =>
      d.lines.flatMap((l) => {
        if (!rows[keyOf(d.distributorId, l.product.id)]) return [];
        const v = valuesOf(d, l);
        return [{ distributorId: d.distributorId, productId: l.product.id, openingQty: v.o, primaryQty: v.p, issuedQty: v.i }];
      }),
    );
  const problem = (list: SecondaryStockInput[]) => {
    for (const l of list) {
      if ([l.openingQty, l.primaryQty, l.issuedQty].some(Number.isNaN)) return 'Enter whole numbers only.';
      if (l.issuedQty > l.openingQty + l.primaryQty) return 'Secondary can’t be more than opening plus primary. Fix the red rows.';
    }
    return null;
  };

  const save = async (): Promise<boolean> => {
    const list = editedInputs();
    const bad = problem(list);
    if (bad) {
      setMsg({ tone: 'danger', text: bad });
      return false;
    }
    if (list.length === 0) return true;
    setBusy('save');
    try {
      await saveStockCounts(month, list);
      setEdits({ month, rows: {} });
      counts.reload();
      setMsg({ tone: 'success', text: 'Draft saved.' });
      return true;
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!data) return;
    if (data.attachmentCount < 1) return setMsg({ tone: 'danger', text: 'Attach at least one proof file before submitting.' });
    if (!(await save())) return;
    setBusy('submit');
    try {
      const r = await submitStockCounts(month);
      setMsg({ tone: 'success', text: `Sent to your manager (${r.sent} row${r.sent === 1 ? '' : 's'}).` });
      setSelected(null);
      counts.reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async () => {
    if (!me) return;
    setBusy('withdraw');
    try {
      const request = await findMyStockCountRequest(me.id, month);
      if (!request) throw new Error('The request was not found.');
      await withdrawRequest(request.id);
      setMsg({ tone: 'info', text: 'Withdrawn. You can change the month and send it again.' });
      counts.reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const rupees = (qty: number, pts: number | null) => (pts === null ? 'no PTS' : formatRupees(qty * pts));
  const needle = search.trim().toLowerCase();
  const lines = useMemo(() => (current ? current.lines.filter((l) => !needle || `${l.product.name} ${l.product.sku}`.toLowerCase().includes(needle)) : []), [current, needle]);

  // Each product as a row of five cells; the table redraws only the rows whose text changed.
  const sheetRows = (): SheetRow[] =>
    !current
      ? []
      : lines.map((l): SheetRow => {
          const v = valuesOf(current, l);
          const num = (n: number, field?: Field): SheetCell => ({ text: Number.isNaN(n) ? '?' : String(n), tone: l.managerEdit && field ? 'warning' : Number.isNaN(n) ? 'danger' : n === 0 ? 'muted' : undefined, bold: field === 'i' && n > 0 });
          return {
            id: l.product.id,
            title: l.product.name,
            alert: v.closing < 0,
            cells: [num(v.o, 'o'), num(v.p, 'p'), num(v.i, 'i'), { text: v.bad ? '—' : String(v.closing), tone: v.closing < 0 ? 'danger' : undefined, bold: true }, { text: v.bad ? '—' : rupees(v.i, l.ptsPaise), tone: l.ptsPaise === null ? 'muted' : undefined }],
          };
        });
  const sheet = sheetRows();
  const totalsFor = (d: StockCountDistributor) => {
    const t = { o: 0, p: 0, i: 0, closing: 0, paise: 0 };
    for (const l of d.lines) {
      const v = valuesOf(d, l);
      if (v.bad) continue;
      t.o += v.o;
      t.p += v.p;
      t.i += v.i;
      t.closing += v.closing;
      if (l.ptsPaise !== null) t.paise += v.i * l.ptsPaise;
    }
    return t;
  };
  const monthTotals = distributors.reduce((t, d) => ({ units: t.units + totalsFor(d).i, paise: t.paise + totalsFor(d).paise }), { units: 0, paise: 0 });
  const hasBelowZero = (d: StockCountDistributor) => d.lines.some((l) => valuesOf(d, l).closing < 0);
  const here = current ? totalsFor(current) : null;

  // The table's rows are memoised, so the touch handler keeps one identity while reading the newest data.
  const pick = (rowId: string, column: number) => {
    const l = lines.find((x) => x.product.id === rowId);
    if (!l || column < 0 || column > 4) return;
    if (readOnly) {
      const note = adjustedNote(l);
      if (note && column < 3) Alert.alert('Adjusted by your manager', note);
    } else if (column < 3) setSelected({ productId: rowId, column });
  };
  const handlers = useRef({ pick });
  useEffect(() => {
    handlers.current = { pick };
  });
  const onPick = useCallback((rowId: string, column: number) => handlers.current.pick(rowId, column), []);
  // Step to the neighbouring cell: Opening, Primary, Secondary, then the next product.
  const move = (step: -1 | 1) => {
    if (!selected || lines.length === 0) return;
    let r = Math.max(lines.findIndex((l) => l.product.id === selected.productId), 0);
    let c = selected.column + step;
    if (c > 2) [r, c] = [r + 1, 0];
    if (c < 0) [r, c] = [r - 1, 2];
    if (r < 0 || r >= lines.length) return;
    setSelected({ productId: lines[r]!.product.id, column: c });
  };

  const dirty = Object.keys(rows).length > 0;
  const unsaved = dirty;
  useEffect(() => {
    if (!unsaved) return;
    return navigation.addListener('beforeRemove', (e) => {
      e.preventDefault();
      Alert.alert('Leave without saving?', 'The figures you typed will be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
  }, [navigation, unsaved]);
  const changeMonth = (next: string) => {
    const go = () => {
      setEdits({ month: next, rows: {} });
      setSelected(null);
      setMsg(null);
      setPicked(next);
    };
    if (!unsaved) return go();
    Alert.alert('Change month without saving?', 'The figures you typed will be lost.', [{ text: 'Stay', style: 'cancel' }, { text: 'Change', style: 'destructive', onPress: go }]);
  };

  const nothing = data && distributors.length === 0;
  const needsFile = data !== null && data.attachmentCount < 1;
  const cellLine = selected ? lines.find((l) => l.product.id === selected.productId) : undefined;
  const field = selected ? FIELDS[selected.column] : undefined;

  const footer =
    data && !nothing ? (
      <View style={styles.stack}>
        {!readOnly && current && cellLine && field ? (
          <SheetEditor
            cell={`${cellLine.product.id}|${field}`}
            title={`${FIELD_LABEL[field]} · ${cellLine.product.name}`}
            subtitle={`${current.name} · Closing ${valuesOf(current, cellLine).closing}`}
            value={typedOf(current, cellLine, field)}
            onChange={(text) => setField(current, cellLine, field, text)}
            onMove={move}
            onDone={() => {
              setSelected(null);
              Keyboard.dismiss();
            }}
          />
        ) : null}
        <ThemedText type="small" themeColor={dirty ? 'warning' : 'textSecondary'}>
          {`${formatRupees(monthTotals.paise)} · ${distributors.length} distributor${distributors.length === 1 ? '' : 's'}${dirty ? ' · unsaved' : ''}${!readOnly && needsFile ? ' · attach proof to submit' : ''}`}
        </ThemedText>
        <View style={styles.footer}>
          <View style={styles.grow}>
            <PrimaryButton label={`Proof (${data.attachmentCount})`} variant="outline" onPress={() => setFiles(true)} />
          </View>
          {!readOnly ? (
            <>
              <View style={styles.grow}>
                <PrimaryButton label="Save draft" variant="outline" loading={busy === 'save'} disabled={!online || busy !== null || !dirty} onPress={() => void save()} />
              </View>
              <View style={styles.grow}>
                <PrimaryButton label="Submit" loading={busy === 'submit'} disabled={!online || busy !== null || needsFile} onPress={() => void submit()} />
              </View>
            </>
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <ScreenShell title="Secondary Sales" subtitle="Units by distributor and product" wide onRefresh={counts.reload} refreshing={counts.refreshing} footer={footer}>
      <FyBanner />
      <InfoCard>
        <View style={styles.between}>
          <ThemedText type="smallBold">Month</ThemedText>
          {data ? <Pill text={STOCK_COUNT_STATUS_TEXT[data.status]} accent={STOCK_COUNT_STATUS_ACCENT[data.status]} /> : null}
        </View>
        <MonthStepper value={month} onChange={changeMonth} min={fy.firstMonth} max={lastMonth} />
      </InfoCard>
      {!online ? <Notice tone="info">You’re offline. Secondary sales are saved and sent online only.</Notice> : null}
      {counts.error && online ? <Notice tone="danger">{counts.error}</Notice> : null}
      {data && !nothing ? (
        <SummaryStrip
          items={[
            { label: 'Secondary value', value: formatRupees(monthTotals.paise), accent: 'green' },
            { label: 'Units', value: monthTotals.units, accent: 'blue' },
            { label: 'Distributors', value: distributors.length, accent: 'teal' },
          ]}
        />
      ) : null}
      {data?.status === 'PENDING' ? (
        <StatusBanner accent="amber" icon={sym('clock', 'schedule')} title="Waiting for your manager" text="You can’t change the month while it is waiting. Withdraw it to edit." />
      ) : null}
      {data?.status === 'APPROVED' ? <StatusBanner accent="green" icon={sym('checkmark.circle', 'check_circle')} title="Approved" text="This month counts toward your achievement." /> : null}
      {rejected ? <Notice tone="danger" title="Sent back by your manager">{reason.data ?? 'Fix the figures and send the month again.'}</Notice> : null}
      {held && data?.status === 'PENDING' ? (
        <PrimaryButton label="Withdraw" variant="text" loading={busy === 'withdraw'} disabled={!online || busy !== null} onPress={() => void withdraw()} />
      ) : null}
      {counts.loading && !data ? <Notice tone="info">Loading…</Notice> : null}
      {nothing ? <Notice tone="info">No distributor is assigned to you, so there is nothing to enter.</Notice> : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      {data && current ? (
        <>
          <OutletPicker
            label="Distributor"
            searchable
            searchPlaceholder="Search distributor"
            emptyText="No distributor found."
            options={distributors.map((d) => ({ id: d.distributorId, name: `${d.name}${hasBelowZero(d) ? ' ⚠' : ''}`, subtitle: `${STOCK_COUNT_STATUS_TEXT[d.status]} · ${totalsFor(d).i} units` }))}
            value={current.distributorId}
            onChange={(id) => {
              setDistributorId(id);
              setSelected(null);
              setSearch('');
            }}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {`${here!.i} units · ${formatRupees(here!.paise)}${readOnly ? '' : ' · tap Opening, Primary or Secondary to type'}`}
          </ThemedText>
          <TextInput accessibilityLabel="Search product" placeholder="Search product" placeholderTextColor={theme.placeholder} value={search} onChangeText={setSearch} style={[styles.search, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]} />
          {needle ? <ThemedText type="small" themeColor="textSecondary">{`${lines.length} of ${current.lines.length} products`}</ThemedText> : null}
          {lines.length === 0 ? (
            <Notice tone="info">No product found.</Notice>
          ) : (
            <SheetTable
              columns={COLUMNS}
              rows={sheet}
              total={{ title: 'Total', cells: [here!.o, here!.p, here!.i, here!.closing].map((n) => ({ text: String(n), bold: true })).concat([{ text: formatRupees(here!.paise), bold: true }]) }}
              selected={selected && !readOnly ? ({ rowId: selected.productId, column: selected.column } satisfies SheetPick) : null}
              onPick={onPick}
            />
          )}
        </>
      ) : null}

      <Modal visible={files} transparent animationType="fade" onRequestClose={() => setFiles(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <ScrollView>{data ? <SecondaryFiles month={month} files={data.attachments} canEdit={!readOnly && !fy.isPast} online={online} onChanged={counts.reload} /> : null}</ScrollView>
            <PrimaryButton label="Close" variant="text" onPress={() => setFiles(false)} />
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

const NO_ROWS: Record<string, Edit> = {};

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  grow: { flex: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  footer: { flexDirection: 'row', gap: Spacing.three },
  search: { borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 16 },
  backdrop: { flex: 1, justifyContent: 'center', padding: Spacing.three, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.two, maxHeight: '80%' },
});
