import { model, Schema } from 'mongoose';

/** Names and numbers are compared ignoring case and spaces. */
export const keyOf = (value: string) => value.replace(/\s+/g, '').toUpperCase();

const supplierSchema = new Schema(
  {
    name: { type: String, required: true },
    nameKey: { type: String, required: true, unique: true },
    address: String,
    gstin: String,
    stateName: String,
    stateCode: String,
    phone: String,
    email: String,
    bankName: String,
    bankAccount: String,
    bankIfsc: String,
    declaration: String,
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true },
);
export const SupplierModel = model('Supplier', supplierSchema);

/** Written and read only through `MongoPurchases`, which owns the shape (`Purchase`). */
const purchaseSchema = new Schema(
  {
    supplierId: { type: String, required: true },
    supplier: { type: Schema.Types.Mixed, required: true },
    invoiceNumber: { type: String, required: true },
    numberKey: { type: String, required: true },
    invoiceDate: { type: String, required: true },
    eWayBillNo: String,
    deliveryNote: String,
    deliveryNoteDate: String,
    dispatchDocNo: String,
    dispatchedThrough: String,
    destination: String,
    buyer: { type: Schema.Types.Mixed, required: true },
    placeOfSupply: String,
    lines: { type: [Schema.Types.Mixed], required: true },
    totals: { type: Schema.Types.Mixed, required: true },
    attachment: { type: Schema.Types.Mixed, default: null },
    createdBy: { type: String, required: true },
    createdByName: { type: String, required: true },
    createdAt: { type: Date, required: true },
    updatedByName: { type: String, default: null },
    updatedAt: { type: Date, default: null },
    deletedBy: { type: String, default: null },
    deletedAt: { type: Date, default: null },
  },
  { minimize: false },
);
// A deleted invoice frees its number.
purchaseSchema.index({ supplierId: 1, numberKey: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
purchaseSchema.index({ invoiceDate: -1 });
export const PurchaseModel = model('Purchase', purchaseSchema);
