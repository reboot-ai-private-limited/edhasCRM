import type { SupplierInput } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Supplier, SupplierRepositoryPort } from '../domain/purchase.js';

export class SuppliersUseCase {
  constructor(private readonly suppliers: SupplierRepositoryPort) {}

  list(): Promise<Supplier[]> {
    return this.suppliers.list();
  }

  async create(input: SupplierInput): Promise<Supplier> {
    await this.assertNew(input);
    return this.suppliers.create(input);
  }

  async update(id: string, input: SupplierInput & { status: Supplier['status'] }): Promise<Supplier> {
    await this.assertNew(input, id);
    const saved = await this.suppliers.update(id, input);
    if (!saved) throw AppError.notFound('No such supplier.');
    return saved;
  }

  private async assertNew(input: SupplierInput, exceptId?: string): Promise<void> {
    const clash = await this.suppliers.findClash(input.name, input.gstin, exceptId);
    if (clash) throw AppError.conflict(`${clash.name} already has this name or GSTIN. Choose it from the list instead.`, { field: 'name', supplierId: clash.id });
  }
}
