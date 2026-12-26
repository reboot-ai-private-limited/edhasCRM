import type { ConfigReader } from '@/shared/config/readConfig.js';
import { CompanyExpensesUseCase } from './application/companyExpenses.usecase.js';
import { CompanyReportUseCase } from './application/companyReport.usecase.js';
import type { CostSourcesPort } from './domain/companyCosts.js';
import { MongoCompanyExpenses } from './infrastructure/companyExpense.js';
import { ProfitUseCase } from './application/profit.usecase.js';
import { PurchasesUseCase } from './application/purchases.usecase.js';
import { SuppliersUseCase } from './application/suppliers.usecase.js';
import type { ProductLookupPort } from './domain/purchase.js';
import type { FinanceNamesPort, SalesLinesPort } from './domain/salesPort.js';
import { CloudinaryPurchaseFiles } from './infrastructure/cloudinaryPurchaseFiles.js';
import { MongoPurchases, MongoSuppliers } from './infrastructure/mongoPurchases.js';
import { buildFinanceRouter } from './interface/finance.route.js';

export function buildFinanceContainer(products: ProductLookupPort, nameOf: (userId: string) => Promise<string>, config: ConfigReader, sales: SalesLinesPort, names: FinanceNamesPort, costs: CostSourcesPort) {
  const supplierRepository = new MongoSuppliers();
  const suppliers = new SuppliersUseCase(supplierRepository);
  const purchaseRepository = new MongoPurchases();
  const profit = new ProfitUseCase(purchaseRepository, sales, names);
  const purchases = new PurchasesUseCase(purchaseRepository, supplierRepository, products, new CloudinaryPurchaseFiles(), nameOf, config);
  const expenseRepository = new MongoCompanyExpenses();
  const expenses = new CompanyExpensesUseCase(expenseRepository, new CloudinaryPurchaseFiles('company-expenses'), nameOf);
  const company = new CompanyReportUseCase(purchaseRepository, expenseRepository, sales, names, costs);
  return { buildRouter: () => buildFinanceRouter(suppliers, purchases, profit, expenses, company) };
}
