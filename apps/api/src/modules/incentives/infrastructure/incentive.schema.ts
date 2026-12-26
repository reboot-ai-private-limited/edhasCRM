import { Schema, Types, model } from 'mongoose';
import type { Incentive, IncentiveRepositoryPort, SlabRepositoryPort, SlabSet } from '../domain/incentive.js';

const slabSchema = new Schema(
  { scope: { type: String, enum: ['GRADE', 'EMPLOYEE'], required: true }, refId: { type: String, required: true }, slabs: { type: [{ _id: false, fromPercent: Number, ratePercent: Number }], default: [] }, off: { type: Boolean, default: false } },
  { versionKey: false },
);
slabSchema.index({ scope: 1, refId: 1 }, { unique: true });
const SlabModel = model('IncentiveSlab', slabSchema);

const text = { type: String, default: null };
const money = { type: Number, default: 0 };
const schema = new Schema(
  {
    userId: { type: String, required: true },
    fromMonth: String,
    toMonth: String,
    months: [String],
    status: { type: String, enum: ['APPROVED', 'PAID', 'REJECTED', 'CANCELLED'], required: true },
    /** True while approved or paid: what the never-twice index looks at. */
    live: Boolean,
    targetPaise: Number,
    achievedPaise: Number,
    slabFromPercent: Number,
    ratePercent: Number,
    amountPaise: Number,
    tdsPaise: money,
    pfPaise: money,
    otherCutPaise: money,
    otherCutNote: text,
    employerPfPaise: money,
    payVia: text,
    salaryMonth: text,
    approvedByName: String,
    approvedAt: Date,
    paidOn: text,
    payMode: text,
    reference: text,
    paidByName: text,
    rejectReason: text,
  },
  { versionKey: false },
);
// One live incentive per employee and month, even if two people approve at once.
schema.index({ userId: 1, months: 1 }, { unique: true, partialFilterExpression: { live: true } });
const IncentiveModel = model('Incentive', schema);

const isLive = (status: Incentive['status']) => status === 'APPROVED' || status === 'PAID';

type Doc = Omit<Incentive, 'id'> & { _id: unknown; live?: boolean };
function toEntity({ _id, live: _live, ...d }: Doc): Incentive {
  return { ...d, id: String(_id), months: [...d.months] };
}

export class MongoSlabs implements SlabRepositoryPort {
  async list(): Promise<SlabSet[]> {
    return (await SlabModel.find().lean()).map((d) => ({ scope: d.scope, refId: d.refId, slabs: d.slabs.map((s) => ({ fromPercent: s.fromPercent!, ratePercent: s.ratePercent! })), off: d.off }));
  }
  async save(set: SlabSet) {
    await SlabModel.updateOne({ scope: set.scope, refId: set.refId }, { $set: set }, { upsert: true });
  }
  async remove(scope: SlabSet['scope'], refId: string) {
    await SlabModel.deleteOne({ scope, refId });
  }
}

export class MongoIncentives implements IncentiveRepositoryPort {
  async list(filter: Parameters<IncentiveRepositoryPort['list']>[0]) {
    const toMonth = { ...(filter.fromMonth && { $gte: filter.fromMonth }), ...(filter.toMonth && { $lte: filter.toMonth }) };
    const docs = await IncentiveModel.find({
      status: { $ne: 'CANCELLED' },
      ...(filter.userId && { userId: filter.userId }),
      ...(filter.salaryMonth && { salaryMonth: filter.salaryMonth }),
      ...(Object.keys(toMonth).length && { toMonth }),
    }).lean();
    return (docs as unknown as Doc[]).map(toEntity);
  }
  async findById(id: string) {
    const d = Types.ObjectId.isValid(id) ? await IncentiveModel.findById(id).lean() : null;
    return d ? toEntity(d as unknown as Doc) : null;
  }
  async create(input: Omit<Incentive, 'id'>) {
    try {
      // The index must exist before the first write, or the first two could both get in.
      await IncentiveModel.init();
      return toEntity((await IncentiveModel.create({ ...input, live: isLive(input.status) })).toObject() as unknown as Doc);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return null;
      throw err;
    }
  }
  async update(id: string, from: Incentive['status'], patch: Partial<Incentive>) {
    return (await IncentiveModel.updateOne({ _id: id, status: from }, { $set: { ...patch, ...(patch.status && { live: isLive(patch.status) }) } })).matchedCount === 1;
  }
  async remove(id: string) {
    await IncentiveModel.deleteOne({ _id: id });
  }
}
