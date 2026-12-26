import { computePurchaseTotals, gstStateCode, type PurchaseDefaultsDto, type PurchaseDto, type PurchaseInput, type PurchaseRowDto } from '@edhas/contracts';
import { parsePositiveInt, readConfigOr, type ConfigReader } from '@/shared/config/readConfig.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { ProductLookupPort, Purchase, PurchaseFileStoragePort, PurchaseRepositoryPort, SupplierRepositoryPort } from '../domain/purchase.js';
import { detectInvoiceFile, INVOICE_FILE_MESSAGE } from '../domain/invoiceFile.js';

export interface Actor {
  id: string;
}

/** Purchase invoices: Admin and the Accountant (the route says so). */
export class PurchasesUseCase {
  constructor(
    private readonly purchases: PurchaseRepositoryPort,
    private readonly suppliers: SupplierRepositoryPort,
    private readonly products: ProductLookupPort,
    private readonly files: PurchaseFileStoragePort,
    private readonly nameOf: (userId: string) => Promise<string>,
    private readonly config: ConfigReader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async defaults(): Promise<PurchaseDefaultsDto> {
    const text = (key: string, fallback: string) => readConfigOr(this.config, key, (v) => v, fallback);
    const [gstPercent, name, address, gstin, stateName] = await Promise.all([
      readConfigOr(this.config, 'PURCHASE_DEFAULT_GST_PERCENT', (v) => (v === '0' ? 0 : parsePositiveInt(28)(v)), 5),
      text('PURCHASE_BUYER_NAME', 'EDHAS PHARMA'),
      text('PURCHASE_BUYER_ADDRESS', 'SILIGURI, WEST BENGAL 734001'),
      text('PURCHASE_BUYER_GSTIN', '19AAHCE5668A1ZK'),
      text('PURCHASE_BUYER_STATE', 'West Bengal'),
    ]);
    return { gstPercent, buyer: { name, address, gstin, stateName } };
  }

  async list(filter: { supplierId?: string | undefined; from?: string | undefined; to?: string | undefined }): Promise<PurchaseRowDto[]> {
    return (await this.purchases.list(filter)).map((p) => ({
      id: p.id,
      invoiceNumber: p.invoiceNumber,
      invoiceDate: p.invoiceDate,
      supplierId: p.supplierId,
      supplierName: p.supplier.name,
      units: p.lines.reduce((n, l) => n + l.quantity + l.freeQty, 0),
      taxablePaise: p.totals.taxablePaise,
      gstPaise: p.totals.gstPaise,
      totalPaise: p.totals.totalPaise,
      hasAttachment: p.attachment !== null,
    }));
  }

  async get(id: string): Promise<PurchaseDto> {
    return toDto(await this.require(id));
  }

  async create(actor: Actor, input: PurchaseInput): Promise<PurchaseDto> {
    const built = await this.build(input);
    const saved = await this.purchases.create({ ...built, createdBy: actor.id, createdByName: await this.nameOf(actor.id), createdAt: this.now() });
    return toDto(saved);
  }

  async update(actor: Actor, id: string, input: PurchaseInput): Promise<PurchaseDto> {
    const current = await this.require(id);
    const built = await this.build(input, current);
    const saved = await this.purchases.update(id, { ...built, updatedByName: await this.nameOf(actor.id), updatedAt: this.now() });
    if (!saved) throw AppError.notFound('No such purchase invoice.');
    return toDto(saved);
  }

  async remove(actor: Actor, id: string): Promise<void> {
    await this.require(id);
    await this.purchases.remove(id, actor.id, this.now());
  }

  /** One file per invoice (the supplier's own PDF or a photo); a new one replaces the old. */
  async attach(id: string, file: { buffer: Buffer; name: string }): Promise<PurchaseDto> {
    const current = await this.require(id);
    if (!detectInvoiceFile(file.buffer)) throw AppError.badRequest(INVOICE_FILE_MESSAGE, { field: 'file' });
    const stored = await this.files.upload(file.buffer, id);
    const name = (file.name.split(/[\\/]/).pop() ?? '').slice(0, 120) || 'invoice';
    const saved = await this.purchases.update(id, { attachment: { ...stored, name } });
    if (current.attachment) await this.files.remove(current.attachment.publicId);
    return toDto(saved ?? current);
  }

  private async require(id: string): Promise<Purchase> {
    const found = await this.purchases.findById(id);
    if (!found) throw AppError.notFound('No such purchase invoice.');
    return found;
  }

  private async build(input: PurchaseInput, current?: Purchase) {
    const supplier = await this.suppliers.findById(input.supplierId);
    if (!supplier) throw AppError.badRequest('Choose the supplier.', { field: 'supplierId' });
    if (supplier.status !== 'active' && supplier.id !== current?.supplierId) throw AppError.conflict('That supplier is inactive.', { field: 'supplierId' });
    const same = await this.purchases.findByNumber(supplier.id, input.invoiceNumber);
    if (same && same.id !== current?.id) throw AppError.conflict(`Invoice ${same.invoiceNumber} from ${supplier.name} is already entered.`, { field: 'invoiceNumber' });

    const names = new Map<string, string>();
    for (const [i, line] of input.lines.entries()) {
      if (names.has(line.productId)) continue;
      const product = await this.products.getProduct(line.productId);
      if (!product) throw AppError.badRequest('Choose the product.', { field: `lines.${i}.productId` });
      names.set(line.productId, product.name);
    }
    const { status: _status, id: _id, ...snapshot } = supplier;
    const totals = computePurchaseTotals({
      lines: input.lines,
      freightPaise: input.freightPaise,
      roundOffPaise: input.roundOffPaise,
      supplierStateCode: supplier.stateCode ?? gstStateCode(supplier.gstin),
      buyerGstin: input.buyer.gstin,
    });
    const { lines, freightPaise: _freight, roundOffPaise: _roundOff, ...header } = input;
    return { ...header, supplier: snapshot, totals, lines: lines.map((l, i) => ({ ...l, productName: names.get(l.productId)!, amountPaise: totals.lineAmountsPaise[i]! })) };
  }
}

function toDto(p: Purchase): PurchaseDto {
  const { createdBy: _by, createdAt, updatedAt, attachment, ...rest } = p;
  return { ...rest, attachment: attachment ? { url: attachment.url, name: attachment.name } : null, createdAt: createdAt.toISOString(), updatedAt: updatedAt?.toISOString() ?? null };
}
