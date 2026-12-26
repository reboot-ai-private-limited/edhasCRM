import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChoiceChips } from '@/components/choice-chips';
import { Notice } from '@/components/notice';
import { NumberedRow } from '@/components/numbered-row';
import { FormField } from '@/components/form-field';
import { OutletPicker } from '@/components/outlet-picker';
import { PrimaryButton } from '@/components/primary-button';
import { ProductLinesEditor, type ProductLine } from '@/components/product-lines-editor';
import { ScreenShell } from '@/components/screen-shell';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { CardSection, IconChip, InfoCard, Pill, StatusBanner, SummaryStrip, sym } from '@/components/ui-cards';
import { Spacing, type Accent } from '@/constants/theme';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDebounced } from '@/hooks/use-debounced';
import { useWindowed } from '@/hooks/use-windowed';
import { FyBanner } from '@/components/fy-banner';
import { useFormErrors } from '@/hooks/use-form-errors';
import { ApiError, NetworkError } from '@/lib/api';
import { useFinancialYear } from '@/lib/financial-year';
import { cancelOrder, deliveredOf, discountLabel, lineValue, listOrders, orderChanges, orderValue, type OrderStatus, type OrderView, type OutletType } from '@/lib/marketing';
import { formatRupees, rupeesToPaise } from '@/lib/money';
import { useSessionUser } from '@/lib/session';
import { createRecord, getRecord, removeRecord, sendNow, updateRecord, useColleagues, useOnline, useRecords, type OutboxRecord } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import { useCachedFetch } from '@/offline/cached-fetch';
import { businessToday, formatWhen, prettyDay } from '@/offline/day';
import type { ConfigSnapshot, FieldMasterDataSnapshot } from '@/types/sync';

type OrderPayload = {
  outletType: OutletType;
  outletId: string;
  orderDate: string;
  remarks: string | null;
  lines: { productId: string; quantity: number; unitPricePaise: number }[];
};
type Filter = 'ALL' | OrderStatus;
type Msg = { tone: 'danger' | 'success' | 'info'; text: string };

const STATUS_LABEL: Record<OrderStatus, string> = { PLACED: 'Placed', DONE: 'Done', CANCELLED: 'Cancelled' };
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'PLACED', label: 'Placed' },
  { value: 'DONE', label: 'Done' },
  { value: 'CANCELLED', label: 'Cancelled' },
];
const OUTLET_TYPES: { value: OutletType; label: string }[] = [
  { value: 'CHEMIST', label: 'Chemist' },
  { value: 'DISTRIBUTOR', label: 'Distributor' },
];

const STATUS_ACCENT: Record<OrderStatus, Accent> = { PLACED: 'orange', DONE: 'green', CANCELLED: 'red' };

/** The pill on an order: a chemist order is information only, so it shows that instead of a status. */
const pillFor = (o: OrderView): { text: string; accent: Accent } =>
  o.outlet.type === 'CHEMIST' ? { text: 'Info only', accent: 'slate' } : { text: STATUS_LABEL[o.status], accent: STATUS_ACCENT[o.status] };

const bannerFor = (o: OrderView): { accent: Accent; icon: ReturnType<typeof sym>; title: string; text: string } => {
  if (o.outlet.type === 'CHEMIST') {
    return { accent: 'slate', icon: sym('info.circle', 'info'), title: 'Information only', text: 'A chemist order is recorded and shown. It is not marked done or cancelled.' };
  }
  if (o.status === 'DONE') return { accent: 'green', icon: sym('checkmark.circle', 'check_circle'), title: 'Done', text: 'Counted as a primary sale at what was delivered.' };
  if (o.status === 'CANCELLED') return { accent: 'red', icon: sym('xmark.circle', 'cancel'), title: 'Cancelled', text: 'This order was cancelled.' };
  return { accent: 'orange', icon: sym('clock', 'schedule'), title: 'Placed', text: 'The office marks it done, with an invoice number, once the distributor has supplied it. You can still cancel it until then.' };
};

/** The order form's fields top to bottom, so a failed save scrolls to the first one with a problem. */
const FIELD_ORDER = ['outlet', 'lines'];
const errorText =(err: unknown) =>
  err instanceof ApiError || err instanceof NetworkError || err instanceof Error ? err.message : 'Something went wrong. Please try again.';

/**
 * Orders (PRD §6.2, docs/mobile/orders-and-stock.md): an order for one of your chemists or distributors, by product.
 * A distributor order is Placed; only Admin or Accountant mark it Done (with an invoice number), the MR can only
 * Cancel it. A chemist order is information only: it is recorded and shown, never marked done or cancelled. Placing
 * works offline — the order is kept on the phone and sent when you're back online. Cancelling needs a connection.
 */
export default function OrdersScreen() {
  const online = useOnline();
  const me = useSessionUser();
  const { isManager } = useCurrentUser();
  const { colleagues } = useColleagues();
  const fy = useFinancialYear();
  const config = useCachedSource<ConfigSnapshot>('config');
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData');
  const { records } = useRecords(['ORDER']);
  const server = useCachedFetch(`orders:${fy.year}`, listOrders, records.filter((r) => r.status === 'SYNCED').length);

  const [mode, setMode] = useState<'list' | 'form' | 'detail'>('list');
  // One list for everything (decision 2026-11-18): the filter starts on All; a manager's list holds their own orders and the team's (the server returns the downline's).
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim().toLowerCase(), 300);
  const [editing, setEditing] = useState<OutboxRecord | null>(null);
  const [detail, setDetail] = useState<OrderView | null>(null);
  const [outletType, setOutletType] = useState<OutletType>('CHEMIST');
  const [outletId, setOutletId] = useState<string | null>(null);
  const [lines, setLines] = useState<ProductLine[]>([]);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const fe = useFormErrors(FIELD_ORDER);
  const [lineErrors, setLineErrors] = useState<Record<string, (string | undefined)[]>>({});

  const today = businessToday(config.data?.settings.BUSINESS_TIMEZONE, new Date(), config.data?.settings.DAY_START_TIME);
  const products = master.data?.products ?? [];
  const chemists = master.data?.chemists ?? [];
  const distributors = master.data?.distributors ?? [];
  const outlets = outletType === 'CHEMIST' ? chemists : distributors;
  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? 'Product';
  const outletName = (type: OutletType, id: string) => (type === 'CHEMIST' ? chemists : distributors).find((o) => o.id === id)?.name ?? (type === 'CHEMIST' ? 'Chemist' : 'Distributor');

  const waiting = records.filter((r) => !r.deleted && r.status !== 'SYNCED').reverse();
  const ownerName = (userId: string) => (me && userId === me.id ? 'Own' : (colleagues.find((c) => c.id === userId)?.name ?? 'Team member'));
  const hits = (outlet: string, owner: string) => !term || `${outlet} ${owner}`.toLowerCase().includes(term);
  // Chemist orders are information only: they sit in Placed (labelled) and never reach Done or Cancelled. Newest first.
  const all = [...(server.data ?? [])]
    .filter((o) => (filter === 'ALL' || o.status === filter) && (filter === 'ALL' || filter === 'PLACED' || o.outlet.type === 'DISTRIBUTOR') && hits(outletName(o.outlet.type, o.outlet.id), ownerName(o.userId)))
    .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.id.localeCompare(a.id));
  const waitingShown = filter === 'ALL' || filter === 'PLACED' ? waiting.filter((r) => hits(outletName((r.payload as OrderPayload).outletType, (r.payload as OrderPayload).outletId), '')) : [];
  const { visible, loadMore } = useWindowed(all, `${filter}|${term}`);
  const isMine = (o: OrderView) => !me || o.userId === me.id;

  /** The price a line starts with: PTS for a distributor, PTR for a chemist, else the MRP. */
  const defaultPrice = (productId: string, type: OutletType) => {
    const p = products.find((x) => x.id === productId);
    const paise = (type === 'DISTRIBUTOR' ? p?.ptsPaise : p?.ptrPaise) ?? p?.mrpPaise ?? null;
    return paise ? String(paise / 100) : '';
  };

  const total = lines.reduce((sum, l) => {
    const qty = Number(l.values[0]);
    const price = rupeesToPaise(l.values[1] ?? '');
    return sum + (qty > 0 && price ? qty * price : 0);
  }, 0);

  const startForm = (record: OutboxRecord | null) => {
    setMsg(null);
    setEditing(record);
    if (!record) {
      setOutletType('CHEMIST');
      setOutletId(null);
      setLines([]);
      setRemarks('');
    } else {
      const p = record.payload as OrderPayload;
      setOutletType(p.outletType);
      setOutletId(p.outletId);
      setLines(p.lines.map((l) => ({ productId: l.productId, values: [String(l.quantity), String(l.unitPricePaise / 100)] })));
      setRemarks(p.remarks ?? '');
    }
    setMode('form');
  };

  const save = async () => {
    const problems: Record<string, string> = {};
    const rowProblems: Record<string, (string | undefined)[]> = {};
    if (!outletId) problems.outlet = `Choose the ${outletType === 'CHEMIST' ? 'chemist' : 'distributor'}.`;
    if (lines.length === 0) problems.lines = 'Add at least one product.';
    const payloadLines: OrderPayload['lines'] = [];
    for (const l of lines) {
      const quantity = Number(l.values[0]);
      const unitPricePaise = rupeesToPaise(l.values[1] ?? '');
      const quantityProblem = !Number.isInteger(quantity) || quantity < 1 ? 'Enter a whole quantity.' : undefined;
      const priceProblem = unitPricePaise === null ? 'Enter the price in rupees.' : undefined;
      if (quantityProblem || priceProblem) {
        rowProblems[l.productId] = [quantityProblem, priceProblem];
        problems.lines = `Check ${productName(l.productId)}: ${quantityProblem ?? priceProblem}`;
      } else if (unitPricePaise !== null) payloadLines.push({ productId: l.productId, quantity, unitPricePaise });
    }
    if (!outletId || Object.keys(problems).length > 0) {
      setMsg({ tone: 'danger', text: 'Fix the fields marked in red.' });
      setLineErrors(rowProblems);
      return fe.fail(problems);
    }
    setLineErrors({});
    fe.clearAll();
    const payload: OrderPayload = { outletType, outletId, orderDate: today, remarks: remarks.trim() || null, lines: payloadLines };
    setBusy('save');
    try {
      const record = editing ? await updateRecord(editing.clientId, payload) : await createRecord('ORDER', payload);
      setMode('list');
      setFilter('ALL');
      if (!online) {
        setMsg({ tone: 'info', text: 'Saved on this phone. It will be sent when you’re online.' });
      } else {
        await sendNow(['ORDER']);
        const after = await getRecord(record.clientId);
        server.reload();
        if (after?.status === 'FAILED') {
          setMsg({ tone: 'danger', text: after.errorMessage ?? 'The server did not accept this order.' });
        } else {
          setMsg({ tone: 'success', text: 'Order placed.' });
        }
      }
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const retry = async () => {
    setBusy('retry');
    try {
      await sendNow(['ORDER']);
      server.reload();
    } finally {
      setBusy(null);
    }
  };

  const remove = async (r: OutboxRecord) => {
    try {
      await removeRecord(r.clientId);
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    }
  };

  const cancel = async (order: OrderView) => {
    setBusy('CANCELLED');
    try {
      const updated = await cancelOrder(order.id);
      setDetail(updated);
      server.reload();
      setMsg({ tone: 'success', text: 'Order cancelled.' });
    } catch (err) {
      // The order may have moved on (done elsewhere) or be a chemist order: say so, and show its current state.
      const code = err instanceof ApiError ? err.data?.code : undefined;
      if (code === 'ORDER_INFO_ONLY') setMsg({ tone: 'info', text: 'A chemist order is for information only. It is not marked done or cancelled.' });
      else if (code === 'ORDER_NOT_PLACED') setMsg({ tone: 'info', text: 'This order has already been marked done or cancelled.' });
      else setMsg({ tone: 'danger', text: errorText(err) });
      if (code === 'ORDER_INFO_ONLY' || code === 'ORDER_NOT_PLACED') server.reload();
    } finally {
      setBusy(null);
    }
  };

  if (mode === 'form') {
    return (
      <ScreenShell
        title={editing ? 'Change order' : 'New order'}
        footer={
          <View style={styles.block}>
            <PrimaryButton label={online ? 'Place order' : 'Save on this phone'} loading={busy === 'save'} onPress={save} />
            <PrimaryButton label="Cancel" variant="text" disabled={busy !== null} onPress={() => setMode('list')} />
          </View>
        }>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <CardSection icon={sym('building.2', 'domain')} accent="orange" title="Order for">
          <ChoiceChips
            options={OUTLET_TYPES}
            value={outletType}
            onChange={(t) => {
              setOutletType(t);
              setOutletId(null);
              setLines((ls) => ls.map((l) => ({ ...l, values: [l.values[0] ?? '', defaultPrice(l.productId, t)] })));
            }}
            disabled={busy !== null}
          />
          {outletType === 'CHEMIST' ? (
            <ThemedText type="small" themeColor="textSecondary">
              A chemist order is for information only: it is recorded, not marked done or cancelled.
            </ThemedText>
          ) : null}
          <FormField form={fe} name="outlet">
            <OutletPicker
              label={outletType === 'CHEMIST' ? 'Chemist' : 'Distributor'}
              options={[...outlets].sort((a, b) => a.name.localeCompare(b.name)).map((o) => ({ id: o.id, name: o.name, subtitle: o.address }))}
              value={outletId}
              onChange={(id) => {
                setOutletId(id);
                fe.clear('outlet');
              }}
              disabled={busy !== null}
              emptyText={outletType === 'CHEMIST' ? 'No chemists are assigned to you yet.' : 'No distributors are assigned to you yet.'}
            />
          </FormField>
        </CardSection>
        <CardSection icon={sym('shippingbox', 'inventory_2')} accent="teal" title="Products" count={lines.length || undefined}>
          {/* A row with a problem shows it on its own box; the whole-list outline is for "no products yet". */}
          <FormField form={fe} name="lines" outline={Object.keys(lineErrors).length === 0}>
            <ProductLinesEditor
              products={products.map((p) => ({ id: p.id, name: p.name, subtitle: p.packSize ?? undefined }))}
              columns={[{ label: 'Quantity' }, { label: 'Price (₹)', decimal: true }]}
              lines={lines}
              onChange={(l) => {
                setLines(l);
                setMsg(null);
                setLineErrors({});
                fe.clear('lines');
              }}
              defaults={(id) => ['', defaultPrice(id, outletType)]}
              disabled={busy !== null}
              errors={lineErrors}
              footer={(l) => {
                const qty = Number(l.values[0]);
                const price = rupeesToPaise(l.values[1] ?? '');
                return qty > 0 && price ? `Amount ${formatRupees(qty * price)}` : null;
              }}
            />
          </FormField>
          <View style={styles.spread}>
            <ThemedText type="smallBold">Total</ThemedText>
            <ThemedText type="smallBold">{formatRupees(total)}</ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            The server works out the final amounts from your quantities and prices.
          </ThemedText>
        </CardSection>
        <CardSection icon={sym('text.bubble', 'chat')} accent="purple" title="Remarks">
          <TextField label="Remarks (optional)" value={remarks} onChangeText={setRemarks} multiline maxLength={1000} editable={busy === null} />
        </CardSection>
      </ScreenShell>
    );
  }

  if (mode === 'detail' && detail) {
    const infoOnly = detail.outlet.type === 'CHEMIST';
    const canAct = detail.status === 'PLACED' && isMine(detail) && !infoOnly;
    return (
      <ScreenShell
        title="Order"
        footer={
          <View style={styles.block}>
            {canAct && online ? (
              <PrimaryButton label="Cancel this order" variant="text" loading={busy === 'CANCELLED'} disabled={busy !== null} onPress={() => cancel(detail)} />
            ) : null}
            <PrimaryButton label="Back to orders" variant="text" onPress={() => setMode('list')} />
          </View>
        }>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <StatusBanner {...bannerFor(detail)} />
        {canAct && !online ? <Notice tone="info">Cancelling an order needs a connection.</Notice> : null}
        <InfoCard>
          {isMine(detail) ? null : <ThemedText type="small" themeColor="textSecondary">{`Placed by ${ownerName(detail.userId)}`}</ThemedText>}
          <ThemedText type="smallBold">{outletName(detail.outlet.type, detail.outlet.id)}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{`${infoOnly ? 'Chemist' : 'Distributor'} · ${prettyDay(detail.orderDate)}`}</ThemedText>
          {detail.createdBy ? <ThemedText type="small" themeColor="textSecondary">Added by the office for you</ThemedText> : detail.editedBy ? <ThemedText type="small" themeColor="textSecondary">Changed by the office</ThemedText> : null}
        </InfoCard>
        {detail.originalItems && detail.originalItems.length > 0 ? (
          <CardSection icon={sym('clock.arrow.circlepath', 'history')} accent="slate" title="You ordered">
            {detail.originalItems.map((i, n) => (
              <View key={`${i.productId}:${n}`} style={styles.spread}>
                <View style={styles.grow}>
                  <ThemedText type="smallBold">{productName(i.productId)}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">{`${i.quantity} × ${formatRupees(i.unitPricePaise)}`}</ThemedText>
                </View>
                <ThemedText type="smallBold">{formatRupees(i.amountPaise)}</ThemedText>
              </View>
            ))}
            {detail.originalTotalAmountPaise != null ? (
              <View style={styles.spread}>
                <ThemedText type="smallBold">Your total</ThemedText>
                <ThemedText type="smallBold">{formatRupees(detail.originalTotalAmountPaise)}</ThemedText>
              </View>
            ) : null}
          </CardSection>
        ) : null}
        {orderChanges(detail, productName, formatRupees).length > 0 ? (
          <CardSection icon={sym('pencil', 'edit')} accent="orange" title="What the office changed">
            {orderChanges(detail, productName, formatRupees).map((c, n) => (
              <View key={`${c.at}:${n}`} style={styles.block}>
                <ThemedText type="smallBold">{`${c.byName} · ${formatWhen(c.at)}`}</ThemedText>
                {c.lines.length > 0 ? c.lines.map((l) => <ThemedText key={l} type="small">{l}</ThemedText>) : <ThemedText type="small" themeColor="textSecondary">Remarks or the order discount changed.</ThemedText>}
                <ThemedText type="small" themeColor="textSecondary">{`Total ${formatRupees(c.fromTotalPaise)} → ${formatRupees(c.toTotalPaise)}`}</ThemedText>
              </View>
            ))}
          </CardSection>
        ) : null}
        <CardSection icon={sym('shippingbox', 'inventory_2')} accent="teal" title={detail.originalItems ? 'Products now' : 'Products'} count={detail.items.length}>
          {/* The office can put one product on several lines (own price or discount each): show every line, keyed by position. */}
          {detail.items.map((i, n) => {
            const done = detail.status === 'DONE' && !infoOnly;
            const d = deliveredOf(i);
            return (
              <View key={`${i.productId}:${n}`} style={styles.spread}>
                <View style={styles.grow}>
                  <ThemedText type="smallBold">{productName(i.productId)}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">{`Ordered ${i.quantity} × ${formatRupees(i.unitPricePaise)}`}</ThemedText>
                  {i.discount ? <ThemedText type="small">{`Discount ${discountLabel(i.discount, formatRupees)}`}</ThemedText> : null}
                  {done ? (
                    <ThemedText type="small">{`Supplied ${d.suppliedQty}${d.freeQty > 0 ? ` · Free ${d.freeQty}` : ''}${d.shortQty > 0 ? ` · Not supplied ${d.shortQty}` : ''}`}</ThemedText>
                  ) : (i.freeQty ?? 0) > 0 ? (
                    <ThemedText type="small">{`+ ${i.freeQty} free planned`}</ThemedText>
                  ) : null}
                </View>
                <ThemedText type="smallBold">{formatRupees(lineValue(i, done))}</ThemedText>
              </View>
            );
          })}
          {detail.discount ? (
            <View style={styles.spread}>
              <ThemedText type="small">{`Order discount (${discountLabel(detail.discount, formatRupees)})`}</ThemedText>
              <ThemedText type="small">{`− ${formatRupees(detail.orderDiscountPaise ?? 0)}`}</ThemedText>
            </View>
          ) : null}
          <View style={styles.spread}>
            <ThemedText type="smallBold">{detail.status === 'DONE' && !infoOnly ? 'Ordered total' : 'Total'}</ThemedText>
            <ThemedText type="smallBold">{formatRupees(detail.totalAmountPaise)}</ThemedText>
          </View>
          {detail.status === 'DONE' && !infoOnly ? (
            <View style={styles.spread}>
              <ThemedText type="smallBold">Delivered amount</ThemedText>
              <ThemedText type="smallBold">{formatRupees(orderValue(detail))}</ThemedText>
            </View>
          ) : null}
          {detail.status === 'DONE' && !infoOnly ? (
            <ThemedText type="small" themeColor="textSecondary">Free units are never charged.</ThemedText>
          ) : null}
        </CardSection>
        {detail.status === 'DONE' && !infoOnly ? (
          <CardSection icon={sym('doc.text', 'receipt_long')} accent="green" title="Final billing">
            <View style={styles.spread}>
              <ThemedText type="small">You ordered</ThemedText>
              <ThemedText type="small">{formatRupees(detail.originalTotalAmountPaise ?? detail.totalAmountPaise)}</ThemedText>
            </View>
            {detail.originalTotalAmountPaise != null && detail.originalTotalAmountPaise !== detail.totalAmountPaise ? (
              <View style={styles.spread}>
                <ThemedText type="small">After the office’s changes</ThemedText>
                <ThemedText type="small">{formatRupees(detail.totalAmountPaise)}</ThemedText>
              </View>
            ) : null}
            <View style={styles.spread}>
              <ThemedText type="small">Delivered</ThemedText>
              <ThemedText type="small">{formatRupees(orderValue(detail))}</ThemedText>
            </View>
            {detail.invoice ? (
              <>
                <View style={styles.spread}>
                  <ThemedText type="small">GST</ThemedText>
                  <ThemedText type="small">{formatRupees(detail.invoice.gstPaise)}</ThemedText>
                </View>
                <View style={styles.spread}>
                  <ThemedText type="smallBold">{`Final bill${detail.invoiceNumber ? ` · ${detail.invoiceNumber}` : ''}`}</ThemedText>
                  <ThemedText type="smallBold">{formatRupees(detail.invoice.totalPaise)}</ThemedText>
                </View>
              </>
            ) : null}
          </CardSection>
        ) : null}
        {detail.remarks ? (
          <CardSection icon={sym('text.bubble', 'chat')} accent="purple" title="Remarks">
            <ThemedText type="small">{detail.remarks}</ThemedText>
          </CardSection>
        ) : null}
      </ScreenShell>
    );
  }

  const shownValue = all.reduce((sum, o) => sum + orderValue(o), 0);
  const shownProducts = all.reduce((sum, o) => sum + o.items.length, 0);
  return (
    <ScreenShell title="Orders" subtitle="Manage your chemist orders and fulfilment status" onRefresh={server.reload} refreshing={server.refreshing} onEndReached={loadMore}>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <FyBanner />
      <SummaryStrip
        items={[
          { label: filter === 'ALL' ? 'Orders' : `${STATUS_LABEL[filter]} orders`, value: String(all.length + waitingShown.length).padStart(2, '0'), accent: 'blue' },
          { label: 'Order value', value: formatRupees(shownValue), accent: 'teal' },
          { label: 'Products', value: String(shownProducts).padStart(2, '0'), accent: 'purple' },
        ]}
      />
      <View style={styles.sectionHead}>
        <View style={styles.grow}>
          <ThemedText type="smallBold" style={styles.sectionTitle}>Orders</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{isManager ? 'Yours and your team’s, newest first' : 'Newest first'}</ThemedText>
        </View>
        {fy.isPast ? null : <PrimaryButton label="+ New order" style={styles.newOrder} onPress={() => startForm(null)} />}
      </View>
      <ChoiceChips options={FILTERS} value={filter} onChange={(f) => (setMsg(null), setFilter(f))} />
      <TextField label={isManager ? 'Search a chemist, distributor or MR' : 'Search a chemist or distributor'} value={search} onChangeText={setSearch} autoCapitalize="none" />
      {server.error && online ? <Notice tone="danger">{server.error}</Notice> : null}
      {server.stale && server.fetchedAt ? <Notice tone="info">{`Showing the list from ${formatWhen(server.fetchedAt)}.`}</Notice> : null}

      {waitingShown.map((r) => {
        const p = r.payload as OrderPayload;
        const sum = p.lines.reduce((s, l) => s + l.quantity * l.unitPricePaise, 0);
        return (
          <ThemedView key={r.clientId} type="backgroundElement" style={styles.card}>
            <View style={styles.spread}>
              <ThemedText type="smallBold" style={styles.grow}>{`${outletName(p.outletType, p.outletId)} · ${formatRupees(sum)}`}</ThemedText>
              <Pill text="Waiting to send" accent="amber" />
            </View>
            <ThemedText type="small" themeColor="textSecondary">{`${p.lines.length} product${p.lines.length === 1 ? '' : 's'} · ${prettyDay(p.orderDate)}`}</ThemedText>
            <ThemedText type="small" themeColor={r.status === 'FAILED' ? 'danger' : 'textSecondary'}>
              {r.status === 'FAILED' ? (r.errorMessage ?? 'Not accepted') : 'Saved on this phone, waiting to be sent'}
            </ThemedText>
            {r.status !== 'QUEUED' ? (
              <View style={styles.row}>
                {r.status === 'FAILED' ? <PrimaryButton label="Try again" variant="text" loading={busy === 'retry'} onPress={retry} /> : null}
                <PrimaryButton label="Change" variant="text" onPress={() => startForm(r)} />
                <PrimaryButton label="Remove" variant="text" onPress={() => remove(r)} />
              </View>
            ) : null}
          </ThemedView>
        );
      })}

      {server.loading && !server.data ? (
        <Notice tone="info">Loading…</Notice>
      ) : all.length === 0 && waitingShown.length === 0 ? (
        <Notice tone="info">{server.data ? (term || filter !== 'ALL' ? 'No order matches.' : 'No orders yet.') : 'Connect once to load the orders.'}</Notice>
      ) : null}
      {visible.map((o, i) => {
        const chemist = o.outlet.type === 'CHEMIST';
        const own = !me || o.userId === me.id;
        return (
          <NumberedRow key={o.id} n={i + 1}>
            <InfoCard>
              <View style={styles.spread}>
                <IconChip icon={chemist ? sym('cross.case', 'medical_services') : sym('building.2', 'domain')} accent={chemist ? 'teal' : 'orange'} />
                <View style={styles.grow}>
                  <ThemedText type="smallBold" numberOfLines={1}>
                    {`${outletName(o.outlet.type, o.outlet.id)}${isManager ? ` (${own ? 'Own' : ownerName(o.userId)})` : ''}`}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">{`${chemist ? 'Chemist' : 'Distributor'} · ${prettyDay(o.orderDate)} · ${o.items.length} product${o.items.length === 1 ? '' : 's'}`}</ThemedText>
                </View>
                <ThemedText type="smallBold">{formatRupees(orderValue(o))}</ThemedText>
              </View>
              <View style={styles.spread}>
                <Pill {...pillFor(o)} />
                {o.createdBy ? <Pill text="Added by office" accent="slate" /> : o.editedBy ? <Pill text="Changed by office" accent="slate" /> : null}
                <PrimaryButton label="View order →" variant="text" onPress={() => (setMsg(null), setDetail(o), setMode('detail'))} />
              </View>
            </InfoCard>
          </NumberedRow>
        );
      })}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
  card: { borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.one },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  newOrder: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.two + 2 },
});
