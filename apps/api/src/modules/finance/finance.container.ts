import type { ConfigReader } from '@/shared/config/readConfig.js';
import { PurchasesUseCase } from './application/purchases.usecase.js';
import { SuppliersUseCase } from './application/suppliers.usecase.js';
import type { ProductLookupPort } from './domain/purchase.js';
import { CloudinaryPurchaseFiles } from './infrastructure/cloudinaryPurchaseFiles.js';
import { MongoPurchases, MongoSuppliers } from './infrastructure/mongoPurchases.js';
import { buildFinanceRouter } from './interface/finance.route.js';

export function buildFinanceContainer(products: ProductLookupPort, nameOf: (userId: string) => Promise<string>, config: ConfigReader) {
  const supplierRepository = new MongoSuppliers();
  const suppliers = new SuppliersUseCase(supplierRepository);
  const purchases = new PurchasesUseCase(new MongoPurchases(), supplierRepository, products, new CloudinaryPurchaseFiles(), nameOf, config);
  return { buildRouter: () => buildFinanceRouter(suppliers, purchases) };
}
