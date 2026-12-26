import { Schema, Types, model, type ClientSession, type FilterQuery } from 'mongoose';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import { STOCK_STATUSES, type StockStatus } from '../domain/monthlyStock.entity.js';
import type { DoctorSaleEdit, DoctorSaleInput, DoctorSaleLine, DoctorSaleRepositoryPort, DoctorTeamReport, DoctorTeamReportRepositoryPort } from '../domain/doctorSales.js';

const oid = (id: string) => new Types.ObjectId(id);
const session = (ctx?: TransactionContext) => (ctx ? { session: ctx as ClientSession } : {});
const month = { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ } as const;

interface LineDoc {
  userId: Types.ObjectId;
  doctorId: Types.ObjectId;
  productId: Types.ObjectId;
  month: string;
  qty: number;
  ptsPaise: number | null;
  status: StockStatus;
  managerEdit?: { by: Types.ObjectId; at: Date; reason: string; originalQty: number } | undefined;
}
const lineSchema = new Schema<LineDoc>({
  userId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
  doctorId: { type: Schema.Types.ObjectId, required: true, ref: 'Doctor' },
  productId: { type: Schema.Types.ObjectId, required: true, ref: 'Product' },
  month,
  qty: { type: Number, required: true, min: 0 },
  ptsPaise: { type: Number, default: null },
  status: { type: String, required: true, enum: STOCK_STATUSES },
  managerEdit: { type: new Schema({ by: { type: Schema.Types.ObjectId, ref: 'User' }, at: Date, reason: String, originalQty: Number }, { _id: false }), required: false },
});
lineSchema.index({ userId: 1, month: 1, doctorId: 1, productId: 1 }, { unique: true });
lineSchema.index({ doctorId: 1, month: 1 });
export const DoctorSaleLineModel = model<LineDoc>('DoctorSaleLine', lineSchema);

const toLine = (d: LineDoc): DoctorSaleLine => ({
  userId: String(d.userId),
  doctorId: String(d.doctorId),
  productId: String(d.productId),
  month: d.month,
  qty: d.qty,
  ptsPaise: d.ptsPaise ?? null,
  status: d.status,
  managerEdit: d.managerEdit ? { by: String(d.managerEdit.by), at: d.managerEdit.at, reason: d.managerEdit.reason, originalQty: d.managerEdit.originalQty } : undefined,
});

export class MongoDoctorSaleAdapter implements DoctorSaleRepositoryPort {
  async replaceMonth(userId: string, m: string, lines: readonly DoctorSaleInput[], ctx?: TransactionContext): Promise<void> {
    await DoctorSaleLineModel.deleteMany({ userId: oid(userId), month: m }, session(ctx));
    if (lines.length === 0) return;
    await DoctorSaleLineModel.insertMany(lines.map((l) => ({ userId: oid(userId), doctorId: oid(l.doctorId), productId: oid(l.productId), month: m, qty: l.qty, ptsPaise: null, status: 'DRAFT' })), session(ctx));
  }
  async listByUser(userId: string, m: string): Promise<DoctorSaleLine[]> {
    return (await DoctorSaleLineModel.find({ userId: oid(userId), month: m }).sort({ _id: 1 }).lean()).map(toLine);
  }
  async listRange(f: Parameters<DoctorSaleRepositoryPort['listRange']>[0]): Promise<DoctorSaleLine[]> {
    if (f.userIds && f.userIds.length === 0) return [];
    const q: FilterQuery<LineDoc> = { month: { $gte: f.fromMonth, $lte: f.toMonth }, status: { $in: [...(f.statuses ?? ['APPROVED'])] } };
    if (f.userIds) q.userId = { $in: f.userIds.map(oid) };
    if (f.doctorId) q.doctorId = oid(f.doctorId);
    return (await DoctorSaleLineModel.find(q).sort({ month: 1, _id: 1 }).limit(100_000).lean()).map(toLine);
  }
  async setStatus(f: { userId: string; month: string }, from: readonly StockStatus[], to: StockStatus, ctx?: TransactionContext): Promise<number> {
    return (await DoctorSaleLineModel.updateMany({ userId: oid(f.userId), month: f.month, status: { $in: [...from] } }, { $set: { status: to } }, session(ctx))).modifiedCount;
  }
  async freezePrices(userId: string, m: string, pts: ReadonlyMap<string, number | null>, ctx?: TransactionContext): Promise<void> {
    if (pts.size === 0) return;
    await DoctorSaleLineModel.bulkWrite([...pts].map(([productId, ptsPaise]) => ({ updateMany: { filter: { userId: oid(userId), month: m, productId: oid(productId) }, update: { $set: { ptsPaise } } } })), session(ctx));
  }
  async applyEdits(userId: string, m: string, edits: readonly DoctorSaleEdit[], ctx?: TransactionContext): Promise<number> {
    if (edits.length === 0) return 0;
    const res = await DoctorSaleLineModel.bulkWrite(
      edits.map((e) => ({ updateOne: { filter: { userId: oid(userId), month: m, doctorId: oid(e.doctorId), productId: oid(e.productId), status: { $in: ['PENDING', 'APPROVED'] as StockStatus[] } }, update: { $set: { qty: e.qty, managerEdit: { ...e.managerEdit, by: oid(e.managerEdit.by) } } } } })),
      session(ctx),
    );
    return res.modifiedCount;
  }
  async addLines(userId: string, m: string, lines: Parameters<DoctorSaleRepositoryPort['addLines']>[2], ctx?: TransactionContext): Promise<void> {
    if (lines.length === 0) return;
    await DoctorSaleLineModel.insertMany(
      lines.map((l) => ({ userId: oid(userId), doctorId: oid(l.doctorId), productId: oid(l.productId), month: m, qty: l.qty, ptsPaise: l.ptsPaise, status: l.status, managerEdit: { ...l.managerEdit, by: oid(l.managerEdit.by) } })),
      session(ctx),
    );
  }
  async deleteByUser(userId: string, m: string, ctx?: TransactionContext): Promise<number> {
    return (await DoctorSaleLineModel.deleteMany({ userId: oid(userId), month: m }, session(ctx))).deletedCount;
  }
}

/** The sums and MR sources are a snapshot read back whole, so they are stored as they are. */
const teamSchema = new Schema({ userId: { type: Schema.Types.ObjectId, required: true, ref: 'User' }, month, status: { type: String, required: true, enum: STOCK_STATUSES }, requestId: { type: String, required: true }, lines: { type: [Schema.Types.Mixed], default: [] }, sources: { type: [Schema.Types.Mixed], default: [] } });
teamSchema.index({ userId: 1, month: 1 }, { unique: true });
export const DoctorTeamReportModel = model('DoctorTeamReport', teamSchema);

export class MongoDoctorTeamReportAdapter implements DoctorTeamReportRepositoryPort {
  async find(userId: string, m: string): Promise<DoctorTeamReport | null> {
    const d = (await DoctorTeamReportModel.findOne({ userId: oid(userId), month: m }).lean()) as unknown as DoctorTeamReport | null;
    return d ? { userId, month: m, status: d.status, requestId: d.requestId, lines: d.lines, sources: d.sources } : null;
  }
  async save(r: DoctorTeamReport, ctx?: TransactionContext): Promise<void> {
    await DoctorTeamReportModel.updateOne({ userId: oid(r.userId), month: r.month }, { $set: { status: r.status, requestId: r.requestId, lines: r.lines, sources: r.sources } }, { upsert: true, ...session(ctx) });
  }
  async setStatus(f: { userId: string; month: string }, from: readonly StockStatus[], to: StockStatus, ctx?: TransactionContext): Promise<void> {
    await DoctorTeamReportModel.updateOne({ userId: oid(f.userId), month: f.month, status: { $in: [...from] } }, { $set: { status: to } }, session(ctx));
  }
  async deleteByUser(userId: string, m: string, ctx?: TransactionContext): Promise<number> {
    return (await DoctorTeamReportModel.deleteMany({ userId: oid(userId), month: m }, session(ctx))).deletedCount;
  }
}
