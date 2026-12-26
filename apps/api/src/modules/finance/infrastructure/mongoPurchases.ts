import { isValidObjectId } from 'mongoose';
import type { SupplierInput } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { NewPurchase, Purchase, PurchaseRepositoryPort, Supplier, SupplierRepositoryPort } from '../domain/purchase.js';
import { keyOf, PurchaseModel, SupplierModel } from './purchase.schema.js';

type Doc = Record<string, unknown> & { _id: unknown };
const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

const toSupplier = (d: Doc): Supplier => ({
  id: String(d._id),
  name: String(d.name),
  address: text(d.address),
  gstin: text(d.gstin),
  stateName: text(d.stateName),
  stateCode: text(d.stateCode),
  phone: text(d.phone),
  email: text(d.email),
  bankName: text(d.bankName),
  bankAccount: text(d.bankAccount),
  bankIfsc: text(d.bankIfsc),
  declaration: text(d.declaration),
  status: d.status === 'inactive' ? 'inactive' : 'active',
});

export class MongoSuppliers implements SupplierRepositoryPort {
  async list() {
    return ((await SupplierModel.find().sort({ nameKey: 1 }).lean()) as unknown as Doc[]).map(toSupplier);
  }
  async findById(id: string) {
    const d = isValidObjectId(id) ? ((await SupplierModel.findById(id).lean()) as unknown as Doc | null) : null;
    return d ? toSupplier(d) : null;
  }
  async findClash(name: string, gstin: string | null, exceptId?: string) {
    const d = (await SupplierModel.findOne({ $or: [{ nameKey: keyOf(name) }, ...(gstin ? [{ gstin }] : [])], ...(exceptId && { _id: { $ne: exceptId } }) }).lean()) as unknown as Doc | null;
    return d ? toSupplier(d) : null;
  }
  async create(input: SupplierInput) {
    const d = await SupplierModel.create({ ...input, nameKey: keyOf(input.name) });
    return toSupplier(d.toObject() as unknown as Doc);
  }
  async update(id: string, input: SupplierInput & { status: Supplier['status'] }) {
    const d = isValidObjectId(id) ? ((await SupplierModel.findByIdAndUpdate(id, { ...input, nameKey: keyOf(input.name) }, { new: true }).lean()) as unknown as Doc | null) : null;
    return d ? toSupplier(d) : null;
  }
}

function toPurchase(d: Doc): Purchase {
  const { _id, __v: _v, numberKey: _k, deletedBy: _by, deletedAt: _at, ...rest } = d;
  return { ...(rest as unknown as Omit<Purchase, 'id'>), id: String(_id) };
}

/** Two saves of one number at the same instant: the index refuses the second. */
async function unique<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw AppError.conflict('That invoice number is already entered for this supplier.', { field: 'invoiceNumber' });
    throw err;
  }
}

export class MongoPurchases implements PurchaseRepositoryPort {
  async list(filter: { supplierId?: string | undefined; from?: string | undefined; to?: string | undefined }) {
    const date = { ...(filter.from && { $gte: filter.from }), ...(filter.to && { $lte: filter.to }) };
    const docs = await PurchaseModel.find({ deletedAt: null, ...(filter.supplierId && { supplierId: filter.supplierId }), ...(Object.keys(date).length > 0 && { invoiceDate: date }) })
      .sort({ invoiceDate: -1, createdAt: -1 })
      .lean();
    return (docs as unknown as Doc[]).map(toPurchase);
  }
  async findById(id: string) {
    const d = isValidObjectId(id) ? ((await PurchaseModel.findOne({ _id: id, deletedAt: null }).lean()) as unknown as Doc | null) : null;
    return d ? toPurchase(d) : null;
  }
  async findByNumber(supplierId: string, invoiceNumber: string) {
    const d = (await PurchaseModel.findOne({ supplierId, numberKey: keyOf(invoiceNumber), deletedAt: null }).lean()) as unknown as Doc | null;
    return d ? toPurchase(d) : null;
  }
  async create(purchase: NewPurchase) {
    const d = await unique(() => PurchaseModel.create({ ...purchase, numberKey: keyOf(purchase.invoiceNumber) }));
    return toPurchase(d.toObject() as unknown as Doc);
  }
  async update(id: string, change: Partial<Omit<Purchase, 'id'>>) {
    const set = { ...change, ...(change.invoiceNumber && { numberKey: keyOf(change.invoiceNumber) }) };
    const d = (await unique(async () => PurchaseModel.findOneAndUpdate({ _id: id, deletedAt: null }, set, { new: true }).lean())) as unknown as Doc | null;
    return d ? toPurchase(d) : null;
  }
  async remove(id: string, by: string, at: Date) {
    await PurchaseModel.updateOne({ _id: id }, { deletedBy: by, deletedAt: at });
  }
}
