import { Types, type ClientSession, type FilterQuery } from 'mongoose';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { Order, OrderInvoice } from '../domain/order.entity.js';
import { STOCK_CODES, StockRefusal } from '../domain/stockRefusal.js';
import type { Discount } from '../domain/orderDiscount.js';
import { addDays, dayStartInstant, DEFAULT_DAY_START, parseCalendarDate, parseTimeOfDay } from '@/shared/time/businessTime.js';
import type { DistributorOrderSum, DistributorOrderSumFilter, OrderAmountFilter, OrderFilter, OrderRepositoryPort, UserOrderSum, UserOrderSumFilter } from '../domain/order.repository.port.js';
import { OrderModel, type OrderDoc } from './order.schema.js';

const oid = (id: string) => new Types.ObjectId(id);
const isDuplicateKey = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 11000;

type ItemDoc = OrderDoc['items'][number];
const toDiscount = (d: ItemDoc['discount']): Discount | null => (!d ? null : d.type === 'PERCENT' ? { type: 'PERCENT', percent: d.percent ?? 0 } : { type: 'FIXED', amountPaise: d.amountPaise ?? 0 });
const toItem = (i: ItemDoc): Order['items'][number] => ({
  productId: String(i.productId),
  quantity: i.quantity,
  unitPricePaise: i.unitPricePaise,
  amountPaise: i.amountPaise,
  suppliedQty: i.suppliedQty ?? null,
  freeQty: i.freeQty ?? 0,
  discount: toDiscount(i.discount),
  netAmountPaise: i.netAmountPaise ?? i.amountPaise,
  suppliedNetPaise: i.suppliedNetPaise ?? null,
  hsn: i.hsn ?? null,
  batchNo: i.batchNo ?? null,
  ...(i.batches?.length && { batches: i.batches.map((b) => ({ batchNo: b.batchNo, expiry: b.expiry, quantity: b.quantity })) }),
  expiry: i.expiry ?? null,
});

const toOrder = (d: OrderDoc & { _id: unknown }): Order => ({
  id: String(d._id),
  userId: String(d.userId),
  outlet: d.chemistId ? { type: 'CHEMIST', id: String(d.chemistId) } : { type: 'DISTRIBUTOR', id: String(d.distributorId) },
  orderDate: d.orderDate,
  status: d.status,
  totalAmountPaise: d.totalAmountPaise,
  remarks: d.remarks,
  discount: toDiscount(d.discount),
  orderDiscountPaise: d.orderDiscountPaise ?? 0,
  items: d.items.map(toItem),
  suppliedAmountPaise: d.suppliedAmountPaise ?? null,
  originalItems: d.originalItems && d.originalItems.length > 0 ? d.originalItems.map((i) => ({ productId: String(i.productId), quantity: i.quantity, unitPricePaise: i.unitPricePaise, amountPaise: i.amountPaise, suppliedQty: null, freeQty: i.freeQty ?? 0 })) : null,
  originalTotalAmountPaise: d.originalTotalAmountPaise ?? null,
  completedBy: d.completedBy ? String(d.completedBy) : null,
  completedAt: d.completedAt,
  invoiceNumber: d.invoiceNumber ?? null,
  batchChanges: d.batchChanges?.map((c) => ({ itemIndex: c.itemIndex, byName: c.byName, at: c.at, from: c.from, to: c.to })) ?? null,
  invoice: d.invoice ? { taxablePaise: d.invoice.taxablePaise, lines: d.invoice.lines.map((l) => ({ gstPercent: l.gstPercent, gstPaise: l.gstPaise })), gstPaise: d.invoice.gstPaise, roundOffPaise: d.invoice.roundOffPaise, totalPaise: d.invoice.totalPaise } : null,
  clientId: d.clientId,
  createdAt: d.createdAt,
  createdBy: d.createdBy ? String(d.createdBy) : null,
  editedBy: d.editedBy ? String(d.editedBy) : null,
  editedAt: d.editedAt ?? null,
  editHistory: d.editHistory && d.editHistory.length > 0 ? d.editHistory.map((e) => ({ by: String(e.by), byName: e.byName, at: e.at, items: e.items.map(toItem), totalAmountPaise: e.totalAmountPaise })) : null,
});

/** `field` moved back by the day start, so the small hours before it fall into the previous day (and month) when formatted. */
function shiftedBy(dayStart: string, field: string) {
  const { hour, minute } = parseTimeOfDay(dayStart);
  const minutes = hour * 60 + minute;
  return minutes === 0 ? field : { $dateSubtract: { startDate: field, unit: 'minute', amount: minutes } };
}

/** Per unwound line of a Done order: the units that arrived (supplied + free; an order marked Done before supply was recorded reads as fully supplied) and the rupees (supplied × price, free excluded). */
const SUPPLIED = { $ifNull: ['$items.suppliedQty', '$items.quantity'] };
const DELIVERED_UNITS = { $add: [SUPPLIED, { $ifNull: ['$items.freeQty', 0] }] };
const DELIVERED_PAISE = { $ifNull: ['$items.suppliedNetPaise', { $multiply: [SUPPLIED, '$items.unitPricePaise'] }] };
/** A line's rupees on an order not yet delivered: after discounts (older orders: the gross). */
const ORDERED_PAISE = { $ifNull: ['$items.netAmountPaise', '$items.amountPaise'] };

export class MongoOrderAdapter implements OrderRepositoryPort {
  async create(input: Omit<Order, 'id'>, ctx?: TransactionContext): Promise<Order> {
    const { outlet, ...rest } = input;
    const doc = {
      ...rest,
      userId: oid(input.userId),
      createdBy: input.createdBy ? oid(input.createdBy) : null,
      editedBy: null,
      editedAt: null,
      ...(outlet.type === 'CHEMIST' ? { chemistId: oid(outlet.id) } : { distributorId: oid(outlet.id) }),
      items: input.items.map((i) => ({ ...i, productId: oid(i.productId) })),
    };
    const [created] = await OrderModel.create([doc], ctx ? { session: ctx as ClientSession } : {});
    return toOrder(created!.toObject());
  }

  async sumDistributorOrders(f: DistributorOrderSumFilter): Promise<DistributorOrderSum[]> {
    const dayStart = f.dayStart ?? DEFAULT_DAY_START;
    const start = dayStartInstant(parseCalendarDate(f.from), dayStart, f.timeZone);
    const end = dayStartInstant(parseCalendarDate(addDays(f.to, 1)), dayStart, f.timeZone);
    const outlet = { distributorId: f.distributorId ? oid(f.distributorId) : { $type: 'objectId' } };
    const lines = [{ $unwind: '$items' }, ...(f.productId ? [{ $match: { 'items.productId': oid(f.productId) } }] : [])];
    const group = (month: unknown, done: boolean) => ({ $group: { _id: { m: month, d: '$distributorId', p: '$items.productId' }, quantity: { $sum: done ? DELIVERED_UNITS : '$items.quantity' }, amountPaise: { $sum: done ? DELIVERED_PAISE : ORDERED_PAISE } } });
    type Row = { _id: { m: string; d: Types.ObjectId; p: Types.ObjectId }; quantity: number; amountPaise: number };
    const [done, placed] = await Promise.all([
      OrderModel.aggregate<Row>([{ $match: { ...outlet, status: 'DONE', completedAt: { $gte: start, $lt: end } } }, ...lines, group({ $dateToString: { format: '%Y-%m', date: shiftedBy(dayStart, '$completedAt'), timezone: f.timeZone } }, true)]),
      OrderModel.aggregate<Row>([{ $match: { ...outlet, status: 'PLACED', orderDate: { $gte: f.from, $lte: f.to } } }, ...lines, group({ $substrBytes: ['$orderDate', 0, 7] }, false)]),
    ]);
    const rows = (status: 'DONE' | 'PLACED') => (r: Row): DistributorOrderSum => ({ month: r._id.m, distributorId: String(r._id.d), productId: String(r._id.p), status, quantity: r.quantity, amountPaise: r.amountPaise });
    return [...done.map(rows('DONE')), ...placed.map(rows('PLACED'))];
  }

  async sumUserOrders(f: UserOrderSumFilter): Promise<UserOrderSum[]> {
    const dayStart = f.dayStart ?? DEFAULT_DAY_START;
    const start = dayStartInstant(parseCalendarDate(f.from), dayStart, f.timeZone);
    const end = dayStartInstant(parseCalendarDate(addDays(f.to, 1)), dayStart, f.timeZone);
    if (f.userIds && f.userIds.length === 0) return [];
    const match = { distributorId: { $type: 'objectId' }, status: 'DONE', completedAt: { $gte: start, $lt: end }, ...(f.userIds && { userId: { $in: f.userIds.map(oid) } }) };
    type Row = { _id: { m: string; u: Types.ObjectId; d: Types.ObjectId; p: Types.ObjectId }; quantity: number; amountPaise: number };
    const rows = await OrderModel.aggregate<Row>([
      { $match: match },
      { $unwind: '$items' },
      ...(f.productId ? [{ $match: { 'items.productId': oid(f.productId) } }] : []),
      { $group: { _id: { m: { $dateToString: { format: '%Y-%m', date: shiftedBy(dayStart, '$completedAt'), timezone: f.timeZone } }, u: '$userId', d: '$distributorId', p: '$items.productId' }, quantity: { $sum: DELIVERED_UNITS }, amountPaise: { $sum: DELIVERED_PAISE } } },
    ]);
    return rows.map((r) => ({ month: r._id.m, userId: String(r._id.u), distributorId: String(r._id.d), productId: String(r._id.p), quantity: r.quantity, amountPaise: r.amountPaise }));
  }

  async sumAmount(filter: OrderAmountFilter): Promise<number> {
    if (filter.userIds.length === 0) return 0;
    const match = { userId: { $in: filter.userIds.map(oid) }, status: { $ne: 'CANCELLED' }, orderDate: { $gte: filter.from, $lte: filter.to } };
    const pipeline = filter.productId
      ? [{ $match: match }, { $unwind: '$items' }, { $match: { 'items.productId': oid(filter.productId) } }, { $group: { _id: null, total: { $sum: ORDERED_PAISE } } }]
      : [{ $match: match }, { $group: { _id: null, total: { $sum: '$totalAmountPaise' } } }];
    const [row] = await OrderModel.aggregate<{ total: number }>(pipeline);
    return row?.total ?? 0;
  }

  async findById(id: string): Promise<Order | null> {
    const doc = await OrderModel.findById(id).lean();
    return doc ? toOrder(doc) : null;
  }

  async correctBatches(orderId: string, changes: Parameters<OrderRepositoryPort['correctBatches']>[1]): Promise<void> {
    const set = Object.fromEntries(
      changes.flatMap((c) => [
        [`items.${c.itemIndex}.batchNo`, c.batches[0]!.batchNo],
        [`items.${c.itemIndex}.expiry`, c.batches[0]!.expiry],
        [`items.${c.itemIndex}.batches`, c.batches.length > 1 ? c.batches : []],
      ]),
    );
    await OrderModel.updateOne({ _id: oid(orderId), status: 'DONE' }, { $set: set, $push: { batchChanges: { $each: changes.map((c) => c.log) } } });
  }

  async list(filter: OrderFilter, limit: number): Promise<Order[]> {
    const q: FilterQuery<OrderDoc> = {};
    if (filter.userIds) q.userId = { $in: filter.userIds.map(oid) };
    if (filter.status) q.status = filter.status;
    if (filter.from || filter.to) q.orderDate = { ...(filter.from && { $gte: filter.from }), ...(filter.to && { $lte: filter.to }) };
    if (filter.outlet) q[filter.outlet.type === 'CHEMIST' ? 'chemistId' : 'distributorId'] = oid(filter.outlet.id);
    return (await OrderModel.find(q).sort({ orderDate: -1, _id: -1 }).limit(limit).lean()).map(toOrder);
  }

  async update(id: string, change: { items: Order['items']; totalAmountPaise: number; discount: Order['discount']; orderDiscountPaise: number; remarks: string | null; byName: string; original?: { items: Order['items']; totalAmountPaise: number } }, by: string, at: Date, ifEditedAt: Date | null): Promise<boolean> {
    const res = await OrderModel.updateOne(
      { _id: oid(id), status: 'PLACED', editedAt: ifEditedAt },
      {
        $set: {
          items: change.items.map((i) => ({ ...i, productId: oid(i.productId) })),
          totalAmountPaise: change.totalAmountPaise,
          discount: change.discount ?? null,
          orderDiscountPaise: change.orderDiscountPaise,
          remarks: change.remarks,
          editedBy: oid(by),
          editedAt: at,
          ...(change.original && { originalItems: change.original.items.map((i) => ({ ...i, productId: oid(i.productId) })), originalTotalAmountPaise: change.original.totalAmountPaise }),
        },
        $push: { editHistory: { by: oid(by), byName: change.byName, at, items: change.items.map((i) => ({ ...i, productId: oid(i.productId) })), totalAmountPaise: change.totalAmountPaise } },
      },
    );
    return res.modifiedCount === 1;
  }

  async sumDoneByDistributor(distributorIds?: string[]): Promise<Map<string, number>> {
    if (distributorIds && distributorIds.length === 0) return new Map();
    const rows = await OrderModel.aggregate<{ _id: Types.ObjectId; amountPaise: number }>([
      { $match: { distributorId: distributorIds ? { $in: distributorIds.map(oid) } : { $type: 'objectId' }, status: 'DONE' } },
      // What a Done order is owed: its frozen invoice total (supplied + GST), or the supplied lines for an order from before invoices.
      { $project: { distributorId: 1, owed: { $ifNull: ['$invoice.totalPaise', { $sum: { $map: { input: '$items', as: 'i', in: { $ifNull: ['$$i.suppliedNetPaise', { $multiply: [{ $ifNull: ['$$i.suppliedQty', '$$i.quantity'] }, '$$i.unitPricePaise'] }] } } } }] } } },
      { $group: { _id: '$distributorId', amountPaise: { $sum: '$owed' } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.amountPaise]));
  }

  async complete(id: string, supply: { items: Order['items']; suppliedAmountPaise: number; invoiceNumber: string; invoice: OrderInvoice; ifEditedAt: Date | null }, by: string, at: Date): Promise<boolean> {
    try {
      const res = await OrderModel.updateOne(
        { _id: oid(id), status: 'PLACED', editedAt: supply.ifEditedAt },
        { $set: { status: 'DONE', completedBy: oid(by), completedAt: at, items: supply.items.map((i) => ({ ...i, productId: oid(i.productId) })), suppliedAmountPaise: supply.suppliedAmountPaise, invoiceNumber: supply.invoiceNumber, invoice: supply.invoice } },
      );
      return res.modifiedCount === 1;
    } catch (e) {
      if (isDuplicateKey(e)) throw new StockRefusal(STOCK_CODES.invoiceNumberTaken, `Invoice number ${supply.invoiceNumber} is already used.`);
      throw e;
    }
  }

  async setInvoice(id: string, invoiceNumber: string, invoice: OrderInvoice): Promise<boolean> {
    try {
      const res = await OrderModel.updateOne({ _id: oid(id), status: 'DONE', $or: [{ invoiceNumber: null }, { invoiceNumber: { $exists: false } }] }, { $set: { invoiceNumber, invoice } });
      return res.modifiedCount === 1;
    } catch (e) {
      if (isDuplicateKey(e)) throw new StockRefusal(STOCK_CODES.invoiceNumberTaken, `Invoice number ${invoiceNumber} is already used.`);
      throw e;
    }
  }

  async transition(id: string, to: 'DONE' | 'CANCELLED', by: string, at: Date): Promise<boolean> {
    const res = await OrderModel.updateOne({ _id: oid(id), status: 'PLACED' }, { $set: { status: to, completedBy: oid(by), completedAt: at } });
    return res.modifiedCount === 1;
  }
}
