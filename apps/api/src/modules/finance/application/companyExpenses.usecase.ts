import type { CompanyExpenseDto, CompanyExpenseInput } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { CompanyExpense, CompanyExpenseRepositoryPort } from '../domain/companyCosts.js';
import { detectInvoiceFile, INVOICE_FILE_MESSAGE } from '../domain/invoiceFile.js';
import type { PurchaseFileStoragePort } from '../domain/purchase.js';

const toDto = ({ attachment, createdAt, updatedAt, ...rest }: CompanyExpense): CompanyExpenseDto => ({
  ...rest,
  attachment: attachment ? { url: attachment.url, name: attachment.name } : null,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt?.toISOString() ?? null,
});
const missing = () => AppError.notFound('No such expense.');

/** The bills the app does not otherwise record: rent, courier and the like. */
export class CompanyExpensesUseCase {
  constructor(
    private readonly expenses: CompanyExpenseRepositoryPort,
    private readonly files: PurchaseFileStoragePort,
    private readonly nameOf: (userId: string) => Promise<string>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(filter: { from?: string | undefined; to?: string | undefined }) {
    return (await this.expenses.list(filter)).map(toDto);
  }

  async create(actor: { id: string }, input: CompanyExpenseInput) {
    return toDto(await this.expenses.create({ ...input, attachment: null, createdByName: await this.nameOf(actor.id), createdAt: this.now(), updatedByName: null, updatedAt: null }));
  }

  async update(actor: { id: string }, id: string, input: CompanyExpenseInput) {
    const saved = await this.expenses.update(id, { ...input, updatedByName: await this.nameOf(actor.id), updatedAt: this.now() });
    if (!saved) throw missing();
    return toDto(saved);
  }

  async remove(actor: { id: string }, id: string) {
    if (!(await this.expenses.remove(id, await this.nameOf(actor.id), this.now()))) throw missing();
  }

  async attach(id: string, file: { buffer: Buffer; name: string }) {
    const current = await this.expenses.findById(id);
    if (!current) throw missing();
    if (!detectInvoiceFile(file.buffer)) throw AppError.badRequest(INVOICE_FILE_MESSAGE, { field: 'file' });
    const stored = await this.files.upload(file.buffer, id);
    const saved = await this.expenses.update(id, { attachment: { ...stored, name: file.name.slice(0, 120) } });
    if (current.attachment) await this.files.remove(current.attachment.publicId).catch(() => undefined);
    return toDto(saved!);
  }
}
