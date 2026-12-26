import { COMPANY_EXPENSE_CATEGORIES } from '@edhas/contracts';
import { Schema, model } from 'mongoose';
import type { CompanyExpense, CompanyExpenseRepositoryPort } from '../domain/companyCosts.js';

const schema = new Schema(
  {
    date: { type: String, required: true, index: true },
    category: { type: String, enum: COMPANY_EXPENSE_CATEGORIES, required: true },
    amountPaise: { type: Number, required: true },
    paidTo: { type: String, default: null },
    note: { type: String, default: null },
    attachment: { type: { _id: false, url: String, publicId: String, name: String }, default: null },
    createdByName: { type: String, required: true },
    createdAt: { type: Date, required: true },
    updatedByName: { type: String, default: null },
    updatedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    deletedByName: { type: String, default: null },
  },
  { versionKey: false },
);
const CompanyExpenseModel = model('CompanyExpense', schema);

type Doc = Omit<CompanyExpense, 'id'> & { _id: unknown };
const toEntity = (d: Doc): CompanyExpense => ({
  id: String(d._id),
  date: d.date,
  category: d.category,
  amountPaise: d.amountPaise,
  paidTo: d.paidTo ?? null,
  note: d.note ?? null,
  attachment: d.attachment ? { url: d.attachment.url, publicId: d.attachment.publicId, name: d.attachment.name } : null,
  createdByName: d.createdByName,
  createdAt: d.createdAt,
  updatedByName: d.updatedByName ?? null,
  updatedAt: d.updatedAt ?? null,
});

export class MongoCompanyExpenses implements CompanyExpenseRepositoryPort {
  async list(filter: { from?: string | undefined; to?: string | undefined }) {
    const date = { ...(filter.from && { $gte: filter.from }), ...(filter.to && { $lte: filter.to }) };
    const docs = await CompanyExpenseModel.find({ deletedAt: null, ...(Object.keys(date).length && { date }) }).sort({ date: -1, _id: -1 }).lean();
    return (docs as unknown as Doc[]).map(toEntity);
  }
  async findById(id: string) {
    const d = await CompanyExpenseModel.findOne({ _id: id, deletedAt: null }).lean();
    return d ? toEntity(d as unknown as Doc) : null;
  }
  async create(input: Omit<CompanyExpense, 'id'>) {
    return toEntity((await CompanyExpenseModel.create(input)).toObject() as unknown as Doc);
  }
  async update(id: string, patch: Partial<Omit<CompanyExpense, 'id'>>) {
    const d = await CompanyExpenseModel.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: patch }, { new: true }).lean();
    return d ? toEntity(d as unknown as Doc) : null;
  }
  async remove(id: string, byName: string, at: Date) {
    return (await CompanyExpenseModel.updateOne({ _id: id, deletedAt: null }, { $set: { deletedAt: at, deletedByName: byName } })).modifiedCount === 1;
  }
}
