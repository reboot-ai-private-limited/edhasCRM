import { appEvents } from '@/shared/events/appEvents.js';
import { logger } from '@/shared/logging/logger.js';
import { parseBoolean, readBusinessDay, readConfigOr, type ConfigReader } from '@/shared/config/readConfig.js';
import type { InboxPublicContract } from '@/modules/inbox/inbox.public.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** What the person is told the request was, and the screen a tap opens (docs/mobile/notifications.md). */
const KINDS: Record<string, { label: string; route: string }> = {
  DAILY_PLAN: { label: 'daily plan', route: '/plan/daily' },
  MONTHLY_PLAN: { label: 'monthly plan', route: '/plan/monthly' },
  LEAVE: { label: 'leave request', route: '/leave' },
  DCR: { label: 'daily report', route: '/dcr' },
  EXPENSE_MONTH: { label: 'monthly expenses', route: '/expenses' },
  SECONDARY_SALES: { label: 'secondary sales', route: '/secondary' },
  DOCTOR_SALES: { label: 'doctor-wise sales', route: '/doctor-sales' },
  NEW_DOCTOR: { label: 'new doctor', route: '/doctors' },
  NEW_CHEMIST: { label: 'new chemist', route: '/chemists' },
  DOCTOR_SERVICE: { label: 'doctor service', route: '/services' },
};

const GRANT_WHAT = { DAILY_PLAN: 'today’s daily plan', MONTHLY_PLAN: 'the monthly plan', EXPENSE_MONTH: 'the monthly expenses' } as const;

const monthName = (month: string): string =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

/**
 * Immediate messages (as opposed to the scheduled reminders): the answer to something the employee sent, an exception that lets them
 * submit late, an unblock. Each becomes an Inbox message, which the Inbox also pushes. Registered once, at composition.
 */
export function registerPushEvents(inbox: InboxPublicContract, config: ConfigReader): void {
  appEvents.clear(); // composition can run more than once in one process (tests); never register twice

  const send = (userId: string, title: string, body: string, data: Record<string, string>) =>
    inbox.notify([userId], { title, body, kind: 'UPDATE', expiresAt: new Date(Date.now() + WEEK_MS), data });

  appEvents.on('approval.decided', async (e) => {
    const kind = KINDS[e.kind] ?? { label: 'request', route: '/inbox' };
    const approved = e.status === 'APPROVED';
    const reason = e.comment ? e.comment : approved ? '' : 'Open it to see why.';
    await send(e.submitterId, `Your ${kind.label} was ${approved ? 'approved' : 'rejected'}`, approved ? (reason || 'Nothing more to do.') : reason, {
      type: `DECISION_${e.kind}`,
      route: kind.route,
      recordId: e.recordId,
      status: e.status,
    });
  });

  // A request that goes up every layer: the next manager is told it is their turn (an Inbox message like a team alert, so the same switch),
  // and the employee is told how far it has got.
  appEvents.on('approval.advanced', async (e) => {
    const kind = KINDS[e.kind] ?? { label: 'request', route: '/inbox' };
    await send(e.submitterId, `Your ${kind.label} was approved by a manager`, 'It has gone to the next manager for approval.', {
      type: `ADVANCED_${e.kind}`,
      route: kind.route,
      recordId: e.recordId,
    });
    if (!(await readConfigOr(config, 'TEAM_ALERTS_ENABLED', parseBoolean, true))) return;
    await send(e.nextApproverId, `A ${kind.label} is waiting for you`, 'A manager below you approved it. It needs your approval next.', {
      type: `APPROVAL_TURN_${e.kind}`,
      route: '/team/approvals',
      recordId: e.recordId,
    });
  });

  appEvents.on('approval.reopened', async (e) => {
    const kind = KINDS[e.kind] ?? { label: 'request', route: '/inbox' };
    const plan = e.kind === 'MONTHLY_PLAN';
    await send(e.submitterId, `Your ${kind.label} was reopened`, `${e.comment ? `${e.comment}. ` : ''}${plan ? 'Change the days after today and send it again; days already worked stay as they are.' : 'Change it and send it again.'}`, {
      type: `REOPENED_${e.kind}`,
      route: kind.route,
      recordId: e.recordId,
    });
  });

  for (const kind of ['approved', 'paid'] as const) {
    appEvents.on(`incentive.${kind}`, async (e) => {
      const period = e.fromMonth === e.toMonth ? monthName(e.fromMonth) : `${monthName(e.fromMonth)} to ${monthName(e.toMonth)}`;
      const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(e.amountPaise / 100);
      await send(e.userId, kind === 'paid' ? 'Incentive received' : 'Incentive approved', `${amount} for ${period}.`, { type: `INCENTIVE_${kind.toUpperCase()}`, route: '/incentives', recordId: e.incentiveId });
    });
  }

  appEvents.on('submit.exception.granted', async (e) => {
    const { timeZone } = await readBusinessDay(config);
    const until = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(e.expiresAt);
    await send(e.userId, 'You can send it late', `You may send ${GRANT_WHAT[e.kind]} until ${until}.`, {
      type: `LATE_GRANT_${e.kind}`,
      route: KINDS[e.kind === 'EXPENSE_MONTH' ? 'EXPENSE_MONTH' : e.kind]?.route ?? '/inbox',
      period: e.planKey,
    });
  });

  appEvents.on('monthly.plan.amended', async (e) => {
    await send(e.userId, 'Your tour plan was edited', `${e.byName} edited your plan for ${monthName(e.planMonth)}${e.reason ? `: ${e.reason}` : '.'}`, {
      type: 'PLAN_AMENDED_MONTHLY_PLAN',
      route: KINDS.MONTHLY_PLAN?.route ?? '/inbox',
      recordId: e.planId,
      period: e.planMonth,
    });
  });

  appEvents.on('sample.request.done', async (e) => {
    const what = e.kind === 'SAMPLE' ? 'samples' : 'LBL';
    await send(e.userId, `Your ${what} request is done`, `You were credited ${e.lines.map((l) => `${l.productName} × ${l.credited}`).join(', ')}.`, {
      type: 'SAMPLE_REQUEST_DONE',
      route: '/sample-requests',
      recordId: e.requestId,
    });
  });

  appEvents.on('gift.request.reviewed', async (e) => {
    await send(e.userId, e.accepted ? 'Your gift request was accepted' : 'Your gift request was rejected', e.accepted ? `${e.giftName}: give it at your next call to that doctor.` : `${e.giftName}${e.reason ? `: ${e.reason}` : '.'}`, {
      type: e.accepted ? 'GIFT_REQUEST_ACCEPTED' : 'GIFT_REQUEST_REJECTED',
      route: '/gifts',
      recordId: e.giftId,
    });
  });

  appEvents.on('user.unblocked', async (e) => {
    await send(e.userId, 'You can submit again', 'Your account was unblocked. Send the reports you owe.', { type: 'UNBLOCKED', route: '/dcr' });
  });

  logger.debug('push events registered');
}
