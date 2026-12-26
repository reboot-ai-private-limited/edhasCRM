import type { PurchaseBuyer, PurchaseInput, PurchaseLineInput, PurchaseTotals, SupplierDto, SupplierInput } from '@edhas/contracts';

export type Supplier = SupplierDto;

export interface PurchaseLine extends PurchaseLineInput {
  productName: string;
  amountPaise: number;
}

export interface Purchase extends Omit<PurchaseInput, 'lines' | 'roundOffPaise' | 'freightPaise' | 'buyer'> {
  id: string;
  /** The supplier as they were when the invoice was saved. */
  supplier: SupplierInput;
  buyer: PurchaseBuyer;
  lines: PurchaseLine[];
  totals: PurchaseTotals;
  attachment: { url: string; publicId: string; name: string } | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedByName: string | null;
  updatedAt: Date | null;
}

export type NewPurchase = Omit<Purchase, 'id' | 'attachment' | 'updatedByName' | 'updatedAt'>;

export interface SupplierRepositoryPort {
  list(): Promise<Supplier[]>;
  findById(id: string): Promise<Supplier | null>;
  /** Another supplier with this name (ignoring case and spaces) or GSTIN. */
  findClash(name: string, gstin: string | null, exceptId?: string): Promise<Supplier | null>;
  create(input: SupplierInput): Promise<Supplier>;
  update(id: string, input: SupplierInput & { status: Supplier['status'] }): Promise<Supplier | null>;
}

export interface PurchaseRepositoryPort {
  /** Not deleted, newest first. */
  list(filter: { supplierId?: string | undefined; from?: string | undefined; to?: string | undefined }): Promise<Purchase[]>;
  findById(id: string): Promise<Purchase | null>;
  findByNumber(supplierId: string, invoiceNumber: string): Promise<Purchase | null>;
  create(purchase: NewPurchase): Promise<Purchase>;
  update(id: string, change: Partial<Omit<Purchase, 'id'>>): Promise<Purchase | null>;
  /** Kept in the database with who and when; gone from every list. */
  remove(id: string, by: string, at: Date): Promise<void>;
}

export interface PurchaseFileStoragePort {
  upload(file: Buffer, purchaseId: string): Promise<{ url: string; publicId: string }>;
  remove(publicId: string): Promise<void>;
}

/** What a purchase invoice reads from the product list. */
export interface ProductLookupPort {
  getProduct(productId: string): Promise<{ id: string; name: string; hsn: string | null } | null>;
}
