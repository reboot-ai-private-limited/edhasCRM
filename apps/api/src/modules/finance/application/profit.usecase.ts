import type { FinanceReportDto, InvoiceProfitDto, ProfitFigures, ProfitRow, PurchaseBatchDto } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { addTo, batchCosts, bySupplier, costLines, noFigures, type CostedLine } from '../domain/profit.js';
import type { PurchaseRepositoryPort } from '../domain/purchase.js';
import type { FinanceNamesPort, SalesLinesPort } from '../domain/salesPort.js';

const UNKNOWN = '(removed)';

/** Product-sales profit, worked out when read and never stored: adding a purchase or correcting a batch changes it at once. */
export class ProfitUseCase {
  constructor(
    private readonly purchases: PurchaseRepositoryPort,
    private readonly sales: SalesLinesPort,
    private readonly names: FinanceNamesPort,
  ) {}

  async batches(): Promise<PurchaseBatchDto[]> {
    const [purchases, sales] = await Promise.all([this.purchases.list({}), this.sales()]);
    const sold = new Map<string, number>();
    for (const l of costLines(sales, batchCosts(purchases))) {
      if (l.batch) sold.set(`${l.productId}|${l.batch.batchNo}`, (sold.get(`${l.productId}|${l.batch.batchNo}`) ?? 0) + l.units);
    }
    return [...batchCosts(purchases).values()]
      .map((b) => ({ productId: b.productId, batchNo: b.batchNo, expiry: b.expiry, bought: b.units, left: b.units - (sold.get(`${b.productId}|${b.batchNo}`) ?? 0) }))
      .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.batchNo.localeCompare(b.batchNo));
  }

  async report(range: { from?: string | undefined; to?: string | undefined }): Promise<FinanceReportDto> {
    const inRange = (date: string) => (!range.from || date >= range.from) && (!range.to || date <= range.to);
    const [purchases, sales] = await Promise.all([this.purchases.list({}), this.sales()]);
    const lines = costLines(sales.filter((l) => inRange(l.date)), batchCosts(purchases));

    const [products, distributors, users] = await Promise.all([
      this.lookup(lines.map((l) => l.productId), (id) => this.names.product(id)),
      this.lookup(lines.map((l) => l.distributorId), (id) => this.names.distributor(id)),
      this.lookup(lines.map((l) => l.userId), (id) => this.names.user(id)),
    ]);

    const totals = noFigures();
    const group = () => new Map<string, ProfitRow>();
    const [months, byProduct, byDistributor, byInvoice, byUser, bySup] = [group(), group(), group(), group(), group(), group()];
    const add = (rows: Map<string, ProfitRow>, id: string, name: string, line: Parameters<typeof addTo>[1]) => {
      const row = rows.get(id) ?? { id, name, ...noFigures() };
      addTo(row, line);
      rows.set(id, row);
    };
    const suppliers = new Map(purchases.map((p) => [p.supplierId, p.supplier.name]));
    for (const l of lines) {
      addTo(totals, l);
      add(months, l.date.slice(0, 7), l.date.slice(0, 7), l);
      add(byProduct, l.productId, products.get(l.productId)!, l);
      add(byDistributor, l.distributorId, distributors.get(l.distributorId)!, l);
      add(byInvoice, l.orderId, l.invoiceNumber ?? '(no number)', l);
      add(byUser, l.userId, users.get(l.userId)!, l);
      for (const part of bySupplier(l)) add(bySup, part.supplierId, suppliers.get(part.supplierId) ?? UNKNOWN, part);
    }

    const bought = new Map<string, number>();
    for (const p of purchases) if (inRange(p.invoiceDate)) bought.set(p.supplierId, (bought.get(p.supplierId) ?? 0) + p.totals.taxablePaise);
    for (const id of bought.keys()) if (!bySup.has(id)) bySup.set(id, { id, name: suppliers.get(id) ?? UNKNOWN, ...noFigures() });

    const sorted = <T extends ProfitFigures>(rows: Iterable<T>) => [...rows].sort((a, b) => b.salesPaise - a.salesPaise);
    const orderOf = new Map(lines.map((l) => [l.orderId, l]));
    return {
      totals,
      months: [...months.values()].sort((a, b) => a.id.localeCompare(b.id)),
      products: sorted(byProduct.values()),
      distributors: sorted(byDistributor.values()),
      invoices: [...byInvoice.values()]
        .map((r) => {
          const l = orderOf.get(r.id)!;
          return { ...r, invoiceNumber: l.invoiceNumber, date: l.date, distributorName: distributors.get(l.distributorId)! };
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
      suppliers: sorted(bySup.values()).map((r) => ({ ...r, boughtPaise: bought.get(r.id) ?? 0 })),
      employees: sorted(byUser.values()),
      pending: lines
        .filter((l): l is CostedLine & { status: 'NO_BATCH' | 'NOT_PURCHASED' } => l.status !== 'MATCHED')
        .map((l) => ({ orderId: l.orderId, invoiceNumber: l.invoiceNumber, date: l.date, distributorName: distributors.get(l.distributorId)!, productName: products.get(l.productId)!, batchNo: l.batchNo, units: l.units, salesPaise: l.salesPaise, status: l.status }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  async invoice(orderId: string): Promise<InvoiceProfitDto> {
    const [purchases, sales] = await Promise.all([this.purchases.list({}), this.sales()]);
    const lines = costLines(sales.filter((l) => l.orderId === orderId), batchCosts(purchases));
    if (lines.length === 0) throw AppError.notFound('No delivered lines on this invoice.');
    const products = await this.lookup(lines.map((l) => l.productId), (id) => this.names.product(id));
    const totals = noFigures();
    for (const l of lines) addTo(totals, l);
    return {
      totals,
      lines: lines.map((l) => ({ productName: products.get(l.productId)!, batchNo: l.batchNo, units: l.units, salesPaise: l.salesPaise, costPaise: l.costPaise, profitPaise: l.costPaise === null ? null : l.salesPaise - l.costPaise, status: l.status })),
    };
  }

  private async lookup(ids: string[], name: (id: string) => Promise<string | null>): Promise<Map<string, string>> {
    return new Map(await Promise.all([...new Set(ids)].map(async (id) => [id, (await name(id)) ?? UNKNOWN] as const)));
  }
}
