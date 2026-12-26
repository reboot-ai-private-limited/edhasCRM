import { IncentivesUseCase } from './application/incentives.usecase.js';
import type { IncentiveSources } from './domain/incentive.js';
import { MongoIncentives, MongoSlabs } from './infrastructure/incentive.schema.js';
import { buildIncentivesRouter } from './interface/incentives.route.js';

export function buildIncentivesContainer(sources: IncentiveSources) {
  const incentives = new IncentivesUseCase(new MongoIncentives(), new MongoSlabs(), sources);
  return {
    contract: {
      costs: (range: { fromMonth: string; toMonth: string }) => incentives.costs(range),
      salaryLines: (userId: string, month: string) => incentives.salaryLinesFor(userId, month),
      salaryPaid: (userId: string, month: string) => incentives.salaryPaid(userId, month),
    },
    buildRouter: () => buildIncentivesRouter(incentives),
  };
}
