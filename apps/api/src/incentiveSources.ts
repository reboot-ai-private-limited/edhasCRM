import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { Incentive, IncentiveSources } from '@/modules/incentives/domain/incentive.js';
import type { MarketingPublicContract } from '@/modules/marketing/marketing.public.js';
import type { PayrollPublicContract } from '@/modules/payroll/payroll.public.js';
import type { ReportsPublicContract } from '@/modules/reports/reports.public.js';
import { readBusinessDay, type ConfigReader } from '@/shared/config/readConfig.js';
import { appEvents } from '@/shared/events/appEvents.js';
import { businessDate } from '@/shared/time/businessTime.js';

/** What Incentives reads from the other modules. Several are built after it, so they are asked for late. */
export function makeIncentiveSources(
  identity: IdentityPublicContract,
  config: ConfigReader,
  marketing: () => MarketingPublicContract,
  reports: () => ReportsPublicContract,
  payroll: () => PayrollPublicContract,
): IncentiveSources {
  const today = async () => {
    const { timeZone, dayStart } = await readBusinessDay(config);
    return businessDate(new Date(), timeZone, dayStart);
  };
  const nameOf = async (userId: string) => (await identity.findUserSummary(userId))?.name ?? '(removed)';
  return {
    people: async () => {
      const ids = await identity.listActiveFieldUserIds();
      const [summaries, levels, grades] = await Promise.all([identity.getUserSummaries(ids), identity.getDesignationLevels(ids), identity.listPayBands()]);
      const level = new Map(levels.map((l) => [l.userId, l.level]));
      const gradeName = new Map(grades.map((g) => [g.id, String(g.name)]));
      return Promise.all(
        summaries.map(async (u) => {
          const gradeId = (await identity.getPayBandRates(u.id).catch(() => null))?.id ?? null;
          const isManager = (level.get(u.id) ?? 1) > 1;
          return { userId: u.id, name: u.name, gradeId, gradeName: gradeId ? (gradeName.get(gradeId) ?? null) : null, isManager, downline: isManager ? (await identity.getDownline(u.id)).map((d) => d.id) : [] };
        }),
      );
    },
    grades: async () => (await identity.listPayBands()).map((g) => ({ id: g.id, name: String(g.name) })),
    nameOf,
    targets: (userIds, fromMonth, toMonth) => (userIds.length ? marketing().listTargetShares(userIds, fromMonth, toMonth) : Promise.resolve([])),
    achievement: (userId, fromMonth, toMonth) => reports().readAchievement(userId, fromMonth, toMonth),
    currentMonth: async () => (await today()).slice(0, 7),
    today,
    salary: {
      state: (userId, month) => payroll().getRunState(userId, month),
      sync: (userId, month) => payroll().syncIncentiveLines(userId, month),
    },
    announce: (event, i: Incentive) =>
      appEvents.emit(`incentive.${event}`, { userId: i.userId, incentiveId: i.id, amountPaise: i.amountPaise - i.tdsPaise - i.pfPaise - i.otherCutPaise, fromMonth: i.fromMonth, toMonth: i.toMonth }),
  };
}
