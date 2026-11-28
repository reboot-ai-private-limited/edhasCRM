import { beforeEach, describe, expect, it } from 'vitest';
import type { ApprovalKindDefinition } from '../../domain/approvalKind.js';
import type { ApprovalRequest } from '../../domain/approvalRequest.entity.js';
import type {
  ApprovalListFilter,
  ApprovalListPage,
  ApprovalRequestRepositoryPort,
  ExpectedState,
} from '../../domain/approvalRequest.repository.port.js';
import type { Actor } from '../../domain/approvalRules.js';
import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import type { ApprovalStatusChange } from '../../domain/approvalKind.js';
import type { ConfigProviderPort } from '../../domain/configProvider.port.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { ApprovalKindRegistry } from '../approvalKindRegistry.js';
import { BulkDecideApprovalUseCase } from './bulkDecideApproval.usecase.js';
import { DecideApprovalUseCase } from './decideApproval.usecase.js';
import { GetApprovalDetailUseCase } from './getApprovalDetail.usecase.js';
import { ListApprovalsUseCase } from './listApprovals.usecase.js';
import { ReopenApprovalUseCase } from './reopenApproval.usecase.js';
import { SubmitApprovalUseCase } from './submitApproval.usecase.js';
import { WithdrawApprovalUseCase } from './withdrawApproval.usecase.js';

class FakeRequests implements ApprovalRequestRepositoryPort {
  async findByRecords(kind: string, recordIds: string[]) {
    return [...this.rows.values()].filter((r) => r.kind === kind && recordIds.includes(r.recordId));
  }
  rows = new Map<string, ApprovalRequest>();
  async list(filter: ApprovalListFilter, page: ApprovalListPage) {
    const matches = [...this.rows.values()]
      .filter(
        (r) =>
          (!filter.statuses || filter.statuses.includes(r.status)) &&
          (!filter.kinds || filter.kinds.includes(r.kind)) &&
          (!filter.submitterIds || filter.submitterIds.includes(r.submitterId)) &&
          (!filter.awaitingManagerOf ||
            (r.workflow !== 'MANAGER_CHAIN' || !r.lastApproverId
              ? filter.awaitingManagerOf.includes(r.submitterId)
              : filter.awaitingManagerOf.includes(r.lastApproverId))) &&
          (!filter.approval || r.history.some((h) => h.authority === 'AUTO') === (filter.approval === 'auto')),
      )
      .sort((a, b) => (a.submittedAt.getTime() - b.submittedAt.getTime()) * (page.sortOrder === 'asc' ? 1 : -1));
    const items =
      page.page !== undefined && page.pageSize !== undefined
        ? matches.slice((page.page - 1) * page.pageSize, page.page * page.pageSize)
        : matches;
    return { items, total: matches.length };
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByRecord(kind: string, recordId: string) {
    return [...this.rows.values()].find((r) => r.kind === kind && r.recordId === recordId) ?? null;
  }
  async deleteByRecord(kind: string, recordId: string) {
    for (const [id, r] of this.rows) if (r.kind === kind && r.recordId === recordId) this.rows.delete(id);
  }
  async create(input: Omit<ApprovalRequest, 'id'>) {
    const row = { ...input, id: `req-${this.rows.size + 1}` };
    this.rows.set(row.id, row);
    return row;
  }
  async transition(id: string, expected: ExpectedState, change: Parameters<ApprovalRequestRepositoryPort['transition']>[2]) {
    const row = this.rows.get(id);
    if (!row || row.status !== expected.status || row.cycle !== expected.cycle || (row.lastApproverId ?? null) !== (expected.lastApproverId ?? null)) return null;
    const updated = {
      ...row,
      ...change.newCycle,
      lastApproverId: change.newCycle ? null : (change.lastApproverId ?? row.lastApproverId ?? null),
      status: change.status,
      decidedAt: change.decidedAt,
      history: [...row.history, change.action],
    };
    this.rows.set(id, updated);
    return updated;
  }
}

/** Commits by keeping the rows; a throw inside `fn` restores them, like an aborted transaction. */
class FakeTransactions implements TransactionRunnerPort {
  /**
   * Runs once, before the next transaction starts — i.e. after the use case read the request but
   * before its conditional write: a competing decision committing in its own transaction.
   */
  beforeNextRun: (() => Promise<void>) | undefined;
  constructor(private readonly requests: FakeRequests) {}
  async run<T>(fn: (ctx: unknown) => Promise<T>): Promise<T> {
    const hook = this.beforeNextRun;
    this.beforeNextRun = undefined;
    await hook?.();
    const snapshot = new Map(this.requests.rows);
    try {
      return await fn('tx');
    } catch (err) {
      this.requests.rows = snapshot;
      throw err;
    }
  }
}

/** nsm (top) → asm → mr; plus an HR user and an Admin. Mutable, to reassign managers mid-test. */
let managerOf: Record<string, string | null>;
const ROLE: Record<string, Actor['role']> = { nsm: 'FIELD', zsm: 'FIELD', rsm: 'FIELD', asm: 'FIELD', asm2: 'FIELD', mr: 'FIELD', hr: 'HR', admin: 'ADMIN' };
const person = (id: string): DirectoryUser => ({
  id,
  employeeCode: id.toUpperCase(),
  name: id,
  role: ROLE[id]!,
  managerId: managerOf[id] ?? null,
});
const chainOf = (id: string): DirectoryUser[] => {
  const chain: DirectoryUser[] = [];
  for (let m = managerOf[id]; m; m = managerOf[m]) chain.push(person(m));
  return chain;
};
const users: UserDirectoryPort = {
  findUserSummary: async (id) => (id in ROLE ? person(id) : null),
  getUserSummaries: async (ids) => ids.filter((id) => id in ROLE).map(person),
  getDirectReports: async (managerId) => Object.keys(managerOf).filter((id) => managerOf[id] === managerId).map(person),
  getDownline: async (managerId) =>
    Object.keys(managerOf)
      .map((id) => ({ id, depth: chainOf(id).findIndex((m) => m.id === managerId) + 1 }))
      .filter((m) => m.depth > 0)
      .map((m) => ({ ...person(m.id), depth: m.depth })),
  getManagerChain: async (id) => chainOf(id),
  findUserIdsByName: async (term, options) =>
    Object.keys(ROLE).filter((id) => id.includes(term.toLowerCase()) && (!options?.restrictTo || options.restrictTo.includes(id))),
};
const as = (id: string): Actor => ({ id, role: ROLE[id]! });

/** Everything the owning module was told, and a switch to make its handler fail. */
let changes: Array<{ change: ApprovalStatusChange; ctx: unknown }>;
/** What the owner was told about requests approved at submit. */
let autoChanges: Array<{ change: ApprovalStatusChange; ctx: unknown }>;
let handlerFails: boolean;
const onStatusChange = async (change: ApprovalStatusChange, ctx: unknown) => {
  if (handlerFails) throw new Error('owning module write failed');
  changes.push({ change, ctx });
};

/** Describes only the record `mrPlan`, so a record the owner does not know shows by its kind alone. */
const describeRecords = async (ids: string[]) =>
  new Map(ids.filter((id) => id === 'mrPlan').map((id) => [id, { title: 'Dr Rao', subtitle: 'Naxalbari · SLG-1' }]));
const PLAN: ApprovalKindDefinition = { kind: 'TEST_PLAN', finalApproverRoles: ['ADMIN'], onStatusChange, describeRecords };
const QUICK: ApprovalKindDefinition = { kind: 'TEST_QUICK', finalApproverRoles: ['ADMIN'] };
const LEAVE: ApprovalKindDefinition = { kind: 'TEST_LEAVE', finalApproverRoles: ['HR', 'ADMIN'] };
const HR_PLAN: ApprovalKindDefinition = { kind: 'TEST_HR_PLAN', finalApproverRoles: ['HR', 'ADMIN'], overrideRoles: ['HR', 'ADMIN'], managerOnly: true };
const TOUR: ApprovalKindDefinition = { kind: 'TEST_TOUR', finalApproverRoles: ['ADMIN'], managerOnly: true, managerReopen: true };
const CHANGE: ApprovalKindDefinition = { kind: 'TEST_CHANGE', finalApproverRoles: ['ADMIN'], managerOnly: true };
/** Like a doctor service: one approval by default, and Admin may send it up every layer or let it through unseen. */
const SERVICE: ApprovalKindDefinition = { kind: 'TEST_SERVICE', finalApproverRoles: ['HR', 'ADMIN'], overrideRoles: ['HR', 'ADMIN'], managerOnly: true, routableAs: ['FULL_CHAIN', 'AUTO_APPROVE'], onStatusChange, onAutoApproved: async (change, ctx) => { if (handlerFails) throw new Error('owning module write failed'); autoChanges.push({ change, ctx }); } };

/** The `APPROVAL_MANAGER_ONLY_KINDS` value; TEST_QUICK skips the final stage. */
let managerOnlyKinds: string;
let slaDays = '3';
let fullChainKinds = 'NONE';
let autoApproveKinds = 'NONE';
const config: ConfigProviderPort = {
  get: async (key) =>
    key === 'APPROVAL_SLA_DAYS' ? slaDays : key === 'APPROVAL_FULL_CHAIN_KINDS' ? fullChainKinds : key === 'APPROVAL_AUTO_APPROVE_KINDS' ? autoApproveKinds : managerOnlyKinds,
};

let requests: FakeRequests;
let transactions: FakeTransactions;
let submit: SubmitApprovalUseCase;
let decide: DecideApprovalUseCase;
let withdraw: WithdrawApprovalUseCase;
let reopen: ReopenApprovalUseCase;
let lists: ListApprovalsUseCase;
let detail: GetApprovalDetailUseCase;
let bulk: BulkDecideApprovalUseCase;
/** What bulk handed its fault reporter. */
let faults: Array<{ requestId: string; err: unknown }>;

beforeEach(() => {
  faults = [];
  managerOf = { mr: 'asm', asm: 'nsm', asm2: 'nsm', nsm: null };
  managerOnlyKinds = ' test_quick , NONE';
  slaDays = '3';
  fullChainKinds = 'NONE';
  autoApproveKinds = 'NONE';
  changes = [];
  autoChanges = [];
  handlerFails = false;
  requests = new FakeRequests();
  transactions = new FakeTransactions(requests);
  const kinds = new ApprovalKindRegistry();
  [PLAN, QUICK, LEAVE, CHANGE, HR_PLAN, TOUR, SERVICE].forEach((k) => kinds.register(k));
  submit = new SubmitApprovalUseCase(requests, users, kinds, config);
  decide = new DecideApprovalUseCase(requests, users, kinds, transactions);
  withdraw = new WithdrawApprovalUseCase(requests, kinds, transactions);
  reopen = new ReopenApprovalUseCase(requests, kinds, transactions, users);
  lists = new ListApprovalsUseCase(requests, users, kinds, config);
  detail = new GetApprovalDetailUseCase(requests, users, kinds, config);
  bulk = new BulkDecideApprovalUseCase(decide, (requestId, err) => faults.push({ requestId, err }));
});

const submitAs = (submitterId: string, kind = PLAN.kind, recordId = `rec-${submitterId}`) =>
  submit.execute({ kind, recordId, submitterId });
const approve = (requestId: string, actorId: string, comment?: string) =>
  decide.execute({ requestId, actor: as(actorId), decision: 'APPROVE', comment });
const reject = (requestId: string, actorId: string, comment?: string) =>
  decide.execute({ requestId, actor: as(actorId), decision: 'REJECT', comment });

describe('the standard two-stage flow', () => {
  it('goes MR → their manager → Admin, recording who acted and why they could', async () => {
    const req = await submitAs('mr');
    expect(req.status).toBe('SUBMITTED');

    expect((await approve(req.id, 'asm', 'Looks fine')).status).toBe('MANAGER_APPROVED');
    const done = await approve(req.id, 'admin');
    expect(done.status).toBe('APPROVED');
    expect(done.decidedAt).toBeInstanceOf(Date);
    expect(done.history.map((h) => [h.action, h.authority, h.actorId, h.resultingStatus])).toEqual([
      ['SUBMIT', 'SUBMITTER', 'mr', 'SUBMITTED'],
      ['APPROVE', 'MANAGER', 'asm', 'MANAGER_APPROVED'],
      ['APPROVE', 'FINAL', 'admin', 'APPROVED'],
    ]);
  });

  it("a manager's own request goes to their manager, not to themselves (ASM → NSM → Admin)", async () => {
    const req = await submitAs('asm');
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 403 });
    expect((await approve(req.id, 'nsm')).status).toBe('MANAGER_APPROVED');
  });

  it('only the direct manager acts at Stage 1 — a manager further up is read-only', async () => {
    const req = await submitAs('mr');
    await expect(approve(req.id, 'nsm')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('after the manager approves, only the final approvers can act', async () => {
    const req = await submitAs('mr');
    await approve(req.id, 'asm');
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 403 });
    await expect(approve(req.id, 'hr')).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('rejection', () => {
  it('needs a reason, and can happen at either stage', async () => {
    const a = await submitAs('mr', PLAN.kind, 'a');
    await expect(reject(a.id, 'asm', '   ')).rejects.toMatchObject({ statusCode: 400, publicDetails: { field: 'comment' } });
    expect(await reject(a.id, 'asm', 'Wrong route')).toMatchObject({ status: 'REJECTED' });

    const b = await submitAs('mr', PLAN.kind, 'b');
    await approve(b.id, 'asm');
    const rejected = await reject(b.id, 'admin', 'Over budget');
    expect(rejected).toMatchObject({ status: 'REJECTED' });
    expect(rejected.history.at(-1)).toMatchObject({ authority: 'FINAL', comment: 'Over budget' });
  });

  it('a decided request cannot be acted on again', async () => {
    const req = await submitAs('mr');
    await reject(req.id, 'asm', 'No');
    await expect(approve(req.id, 'admin')).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('special routes', () => {
  it('top of chain: the final approver decides alone, in one step', async () => {
    const req = await submitAs('nsm');
    const done = await approve(req.id, 'admin');
    expect(done).toMatchObject({ status: 'APPROVED' });
    expect(done.history.at(-1)?.authority).toBe('TOP_OF_CHAIN');
  });

  it('Admin can override the manager at Stage 1, and that approval is final', async () => {
    const req = await submitAs('mr');
    const done = await approve(req.id, 'admin');
    expect(done.status).toBe('APPROVED');
    expect(done.history.at(-1)?.authority).toBe('ADMIN_OVERRIDE');
  });

  it('kinds listed in APPROVAL_MANAGER_ONLY_KINDS end at the manager (case/space-insensitive)', async () => {
    const req = await submitAs('mr', QUICK.kind);
    expect(req.workflow).toBe('MANAGER_ONLY');
    expect((await approve(req.id, 'asm')).status).toBe('APPROVED');
  });

  it('a kind declared managerOnly ends at the manager whatever the config says, and Admin still can override', async () => {
    managerOnlyKinds = 'NONE';
    const req = await submitAs('mr', CHANGE.kind);
    expect(req.workflow).toBe('MANAGER_ONLY');
    expect((await approve(req.id, 'asm')).status).toBe('APPROVED');
  });

  it('a managerOnly kind: Admin approving first is final too, so whoever acts first decides', async () => {
    managerOnlyKinds = 'NONE';
    const req = await submitAs('mr', CHANGE.kind);
    const done = await approve(req.id, 'admin');
    expect(done.status).toBe('APPROVED');
    expect(done.history.at(-1)?.authority).toBe('ADMIN_OVERRIDE');
  });

  it('Leave: HR can give the final approval; HR cannot act on other kinds or override the manager', async () => {
    const leave = await submitAs('mr', LEAVE.kind);
    await expect(approve(leave.id, 'hr')).rejects.toMatchObject({ statusCode: 403 });
    await approve(leave.id, 'asm');
    expect((await approve(leave.id, 'hr')).status).toBe('APPROVED');

    const plan = await submitAs('mr');
    await approve(plan.id, 'asm');
    await expect(approve(plan.id, 'hr')).rejects.toMatchObject({ statusCode: 403 });
  });

  it("the approver follows the submitter's CURRENT manager", async () => {
    const req = await submitAs('mr');
    managerOf.mr = 'asm2';
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 403 });
    expect((await approve(req.id, 'asm2')).status).toBe('MANAGER_APPROVED');
  });
});

describe('integrity', () => {
  it('one request per record', async () => {
    await submitAs('mr');
    await expect(submitAs('mr')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('when two approvers race, the second gets a 409 and the first decision stands', async () => {
    const req = await submitAs('mr');
    transactions.beforeNextRun = async () => {
      await reject(req.id, 'admin', 'Rejected first');
    };
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 409 });
    expect(requests.rows.get(req.id)?.status).toBe('REJECTED');
  });

  it('a decision on a cycle the approver has not seen is refused', async () => {
    const req = await submitAs('mr');
    await withdraw.execute(req.id, as('mr'));
    await submitAs('mr'); // edited and resubmitted: cycle 2

    const stale = decide.execute({ requestId: req.id, actor: as('asm'), decision: 'APPROVE', expectedCycle: 1 });
    await expect(stale).rejects.toMatchObject({ statusCode: 409 });
    expect(requests.rows.get(req.id)).toMatchObject({ status: 'SUBMITTED', cycle: 2 });

    const seen = await decide.execute({ requestId: req.id, actor: as('asm'), decision: 'APPROVE', expectedCycle: 2 });
    expect(seen).toMatchObject({ status: 'MANAGER_APPROVED', cycle: 2 });
  });

  it('a withdraw + resubmit landing between the read and the write is a 409, not an approval of cycle 2', async () => {
    const req = await submitAs('mr');
    transactions.beforeNextRun = async () => {
      await withdraw.execute(req.id, as('mr'));
      await submitAs('mr');
    };
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 409 });
    const row = requests.rows.get(req.id);
    expect(row).toMatchObject({ status: 'SUBMITTED', cycle: 2 });
    expect(row?.history.some((h) => h.action === 'APPROVE')).toBe(false);
  });

  it('a kind must include ADMIN as a final approver, and can only be registered once', () => {
    const kinds = new ApprovalKindRegistry();
    expect(() => kinds.register({ kind: 'X', finalApproverRoles: ['HR'] })).toThrow();
    kinds.register(PLAN);
    expect(() => kinds.register(PLAN)).toThrow();
  });
});

describe('withdraw', () => {
  it('the submitter can withdraw until the manager acts, then edit and resubmit', async () => {
    const req = await submitAs('mr');
    const withdrawn = await withdraw.execute(req.id, as('mr'), 'Wrong date');
    expect(withdrawn).toMatchObject({ status: 'WITHDRAWN' });
    expect(withdrawn.history.at(-1)).toMatchObject({ action: 'WITHDRAW', authority: 'SUBMITTER', comment: 'Wrong date' });
  });

  it('only the submitter, and not once the manager has approved', async () => {
    const req = await submitAs('mr');
    await expect(withdraw.execute(req.id, as('asm'))).rejects.toMatchObject({ statusCode: 403 });
    await approve(req.id, 'asm');
    await expect(withdraw.execute(req.id, as('mr'))).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('resubmit', () => {
  it('after a rejection, starts cycle 2 on the same request with the full history kept', async () => {
    const first = await submitAs('mr');
    await reject(first.id, 'asm', 'Add the second route');
    const again = await submitAs('mr');

    expect(again).toMatchObject({ id: first.id, status: 'SUBMITTED', cycle: 2, decidedAt: null });
    expect(again.history.map((h) => [h.action, h.cycle])).toEqual([
      ['SUBMIT', 1],
      ['REJECT', 1],
      ['RESUBMIT', 2],
    ]);
    expect((await approve(again.id, 'asm')).history.at(-1)?.cycle).toBe(2);
  });

  it('picks up a workflow config change from the next cycle, never mid-cycle', async () => {
    const req = await submitAs('mr');
    managerOnlyKinds = 'TEST_PLAN';
    expect((await approve(req.id, 'asm')).status).toBe('MANAGER_APPROVED'); // still this cycle's workflow
    await reject(req.id, 'admin', 'Redo');
    const again = await submitAs('mr');
    expect(again.workflow).toBe('MANAGER_ONLY');
  });

  it('is refused while pending or approved, and for anyone but the submitter', async () => {
    const req = await submitAs('mr');
    await expect(submitAs('mr')).rejects.toMatchObject({ statusCode: 409 });
    await approve(req.id, 'admin');
    await expect(submitAs('mr')).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('reopen') });
    await expect(submit.execute({ kind: PLAN.kind, recordId: 'rec-mr', submitterId: 'asm' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('reopen', () => {
  it('Admin can reopen an approved request (reason required); the submitter can then resubmit', async () => {
    const req = await submitAs('mr');
    await approve(req.id, 'asm');
    await approve(req.id, 'admin');

    await expect(reopen.execute(req.id, as('admin'), ' ')).rejects.toMatchObject({ statusCode: 400 });
    const reopened = await reopen.execute(req.id, as('admin'), 'Wrong doctor listed');
    expect(reopened).toMatchObject({ status: 'REOPENED', decidedAt: null });
    expect(reopened.history.at(-1)).toMatchObject({ action: 'REOPEN', authority: 'ADMIN_OVERRIDE' });
    expect((await submitAs('mr')).cycle).toBe(2);
  });

  it('HR overrides the manager on a kind that lists HR in overrideRoles, but never reopens (Admin only)', async () => {
    const plan = await submitAs('mr', HR_PLAN.kind);
    const done = await approve(plan.id, 'hr');
    expect(done.status).toBe('APPROVED');
    expect(done.history.at(-1)?.authority).toBe('ADMIN_OVERRIDE');
    await expect(reopen.execute(plan.id, as('hr'), 'Wrong day')).rejects.toMatchObject({ statusCode: 403 });
    expect(await reopen.execute(plan.id, as('admin'), 'Wrong day')).toMatchObject({ status: 'REOPENED' });

    const leave = await submitAs('mr', LEAVE.kind);
    await expect(approve(leave.id, 'hr')).rejects.toMatchObject({ statusCode: 403 });
    await approve(leave.id, 'asm');
    await approve(leave.id, 'hr');
    await expect(reopen.execute(leave.id, as('hr'), 'x')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('only Admin (or a manager for a managerReopen kind), and only from APPROVED', async () => {
    const req = await submitAs('mr');
    await expect(reopen.execute(req.id, as('admin'), 'x')).rejects.toMatchObject({ statusCode: 409 });
    await approve(req.id, 'admin');
    await expect(reopen.execute(req.id, as('asm'), 'x')).rejects.toMatchObject({ statusCode: 403 });
    await expect(reopen.execute(req.id, as('hr'), 'x')).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('a manager reopens a Tour Plan (decision-log 2026-11-19)', () => {
  it('the submitter’s manager, and a manager above them, may reopen an approved plan of this kind; the owner resubmits', async () => {
    const plan = await submitAs('mr', TOUR.kind);
    await approve(plan.id, 'asm');
    expect(await reopen.execute(plan.id, as('asm'), 'Customer moved')).toMatchObject({ status: 'REOPENED' });
    expect((await submitAs('mr', TOUR.kind)).cycle).toBe(2);
    await approve(plan.id, 'asm');
    expect(await reopen.execute(plan.id, as('nsm'), 'Again')).toMatchObject({ status: 'REOPENED' });
  });

  it('not someone outside the chain, not the owner, not before it is approved, and not for another kind', async () => {
    const plan = await submitAs('mr', TOUR.kind);
    await expect(reopen.execute(plan.id, as('asm'), 'x')).rejects.toMatchObject({ statusCode: 409 });
    await approve(plan.id, 'asm');
    await expect(reopen.execute(plan.id, as('asm2'), 'x')).rejects.toMatchObject({ statusCode: 403 });
    await expect(reopen.execute(plan.id, as('mr'), 'x')).rejects.toMatchObject({ statusCode: 403 });
    const other = await submitAs('mr', CHANGE.kind);
    await approve(other.id, 'asm');
    await expect(reopen.execute(other.id, as('asm'), 'x')).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('owning-module callback', () => {
  it('fires on every decision, withdraw and reopen — inside the transaction — but not on submit', async () => {
    const a = await submitAs('mr', PLAN.kind, 'a');
    expect(changes).toHaveLength(0);
    await approve(a.id, 'asm');
    await approve(a.id, 'admin');
    await reopen.execute(a.id, as('admin'), 'fix');
    const b = await submitAs('mr', PLAN.kind, 'b');
    await withdraw.execute(b.id, as('mr'));

    expect(changes.map(({ change }) => [change.recordId, change.previousStatus, change.status])).toEqual([
      ['a', 'SUBMITTED', 'MANAGER_APPROVED'],
      ['a', 'MANAGER_APPROVED', 'APPROVED'],
      ['a', 'APPROVED', 'REOPENED'],
      ['b', 'SUBMITTED', 'WITHDRAWN'],
    ]);
    expect(changes.every(({ ctx }) => ctx === 'tx')).toBe(true);
    expect(changes[1]?.change.action).toMatchObject({ actorId: 'admin', authority: 'FINAL' });
  });

  it("a failing handler rolls the status change back, so the two can't disagree", async () => {
    const req = await submitAs('mr');
    handlerFails = true;
    await expect(approve(req.id, 'asm')).rejects.toThrow('owning module write failed');
    expect(requests.rows.get(req.id)).toMatchObject({ status: 'SUBMITTED' });
    expect(requests.rows.get(req.id)?.history).toHaveLength(1);
  });

  it('kinds without a handler work the same', async () => {
    const req = await submitAs('mr', LEAVE.kind);
    await expect(approve(req.id, 'asm')).resolves.toMatchObject({ status: 'MANAGER_APPROVED' });
  });
});

describe('lists', () => {
  const PAGE = { page: 1, pageSize: 20 };
  /** A request per (submitter, kind), submitted a millisecond apart so ordering is deterministic. */
  async function seed() {
    const out: Record<string, ApprovalRequest> = {};
    for (const [key, submitter, kind] of [
      ['mrPlan', 'mr', PLAN.kind],
      ['mrLeave', 'mr', LEAVE.kind],
      ['asmPlan', 'asm', PLAN.kind],
      ['nsmLeave', 'nsm', LEAVE.kind],
    ] as const) {
      out[key] = await submitAs(submitter, kind, key);
      requests.rows.set(out[key]!.id, { ...out[key]!, submittedAt: new Date(Date.UTC(2026, 8, 1, 0, 0, Object.keys(out).length)) });
    }
    return out;
  }

  it("a manager's inbox is their direct reports' Stage-1 requests, with names and canAct", async () => {
    const r = await seed();
    const inbox = await lists.inbox(as('asm'), {}, PAGE);
    expect(inbox.items.map((i) => i.recordId)).toEqual(['mrPlan', 'mrLeave']);
    expect(inbox.items[0]).toMatchObject({ canAct: true, submitter: { id: 'mr', employeeCode: 'MR' } });
    await approve(r.mrPlan!.id, 'asm');
    expect((await lists.inbox(as('asm'), {}, PAGE)).items.map((i) => i.recordId)).toEqual(['mrLeave']);
  });

  it('searches the list by the submitter’s name, only within what the caller may see', async () => {
    await seed();
    expect((await lists.inbox(as('asm'), { search: 'MR' }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrPlan', 'mrLeave']);
    expect((await lists.inbox(as('asm'), { search: 'nsm' }, PAGE)).total).toBe(0);
    expect((await lists.inbox(as('asm'), { search: 'zzz' }, PAGE)).total).toBe(0);
    const admin = await lists.inbox(as('admin'), { search: 'mr' }, { page: 1, pageSize: 1 });
    expect(admin.total).toBe(2);
    expect(admin.items).toHaveLength(1);
    expect((await lists.all(as('admin'), { search: 'mr', kind: LEAVE.kind }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrLeave']);
  });

  it('a row carries what its kind says it is about, and null when it says nothing', async () => {
    await seed();
    const inbox = await lists.inbox(as('asm'), {}, PAGE);
    expect(inbox.items.find((i) => i.recordId === 'mrPlan')?.subject).toEqual({ title: 'Dr Rao', subtitle: 'Naxalbari · SLG-1' });
    expect(inbox.items.find((i) => i.recordId === 'mrLeave')?.subject).toBeNull();
  });

  it('History can leave out what is still open', async () => {
    const r = await seed();
    await approve(r.mrPlan!.id, 'asm');
    await approve(r.mrPlan!.id, 'admin');
    expect((await lists.all(as('admin'), {}, PAGE)).total).toBe(4);
    expect((await lists.all(as('admin'), { decided: true }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrPlan']);
  });

  it('the inbox summary counts what the inbox lists, per kind, and follows each decision', async () => {
    const r = await seed();
    for (const [id, row] of requests.rows) requests.rows.set(id, { ...row, submittedAt: new Date() });
    expect(await lists.inboxSummary(as('asm'))).toEqual({
      total: 2,
      overdue: 0,
      byKind: [
        { kind: LEAVE.kind, count: 1, overdue: 0 },
        { kind: PLAN.kind, count: 1, overdue: 0 },
      ],
    });
    requests.rows.set(r.mrPlan!.id, { ...requests.rows.get(r.mrPlan!.id)!, submittedAt: new Date(Date.now() - 40 * 86_400_000) });
    expect(await lists.inboxSummary(as('asm'))).toMatchObject({ total: 2, overdue: 1 });
    await approve(r.mrPlan!.id, 'asm');
    expect(await lists.inboxSummary(as('asm'))).toMatchObject({ total: 1, overdue: 0, byKind: [{ kind: LEAVE.kind, count: 1 }] });
    expect(await lists.inboxSummary(as('mr'))).toEqual({ total: 0, overdue: 0, byKind: [] });
  });

  it('lists what waits at Stage 1 with the manager, due time and overdue flag, leaving out those with no manager or already past Stage 1', async () => {
    const r = await seed();
    for (const [id, row] of requests.rows) requests.rows.set(id, { ...row, submittedAt: new Date() });
    requests.rows.set(r.mrPlan!.id, { ...requests.rows.get(r.mrPlan!.id)!, submittedAt: new Date(Date.now() - 40 * 86_400_000) });
    await approve(r.mrLeave!.id, 'asm');
    const waiting = await lists.waitingOnManagers();
    // mrLeave is past the manager; nsm has no manager. What is left: mrPlan (overdue) and asmPlan (waiting on nsm).
    expect(waiting.map((w) => [w.recordId, w.managerId, w.overdue])).toEqual([['mrPlan', 'asm', true], ['asmPlan', 'nsm', false]]);
    expect(waiting[0]).toMatchObject({ kind: PLAN.kind, submitterId: 'mr', cycle: 1 });
    expect((await lists.waitingOnManagers({ kinds: [LEAVE.kind] })).map((w) => w.recordId)).toEqual([]);
  });

  it("HR's inbox is Leave only: manager-approved, or from a submitter with no manager", async () => {
    const r = await seed();
    expect((await lists.inbox(as('hr'), {}, PAGE)).items.map((i) => i.recordId)).toEqual(['nsmLeave']);
    await approve(r.mrLeave!.id, 'asm');
    await approve(r.mrPlan!.id, 'asm');
    expect((await lists.inbox(as('hr'), {}, PAGE)).items.map((i) => i.recordId)).toEqual(['mrLeave', 'nsmLeave']);
  });

  it("Admin's inbox is everything open, oldest first, filterable by status, kind and manager", async () => {
    const r = await seed();
    await approve(r.mrPlan!.id, 'asm');
    const all = await lists.inbox(as('admin'), {}, PAGE);
    expect(all.items.map((i) => i.recordId)).toEqual(['mrPlan', 'mrLeave', 'asmPlan', 'nsmLeave']);
    expect(all.items.every((i) => i.canAct)).toBe(true);
    expect((await lists.inbox(as('admin'), { status: 'MANAGER_APPROVED' }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrPlan']);
    expect((await lists.inbox(as('admin'), { kind: LEAVE.kind }, PAGE)).total).toBe(2);
    expect((await lists.inbox(as('admin'), { managerId: 'asm' }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrPlan', 'mrLeave']);
    expect((await lists.inbox(as('admin'), { status: 'APPROVED' }, PAGE)).total).toBe(0);
  });

  it('all: Admin sees every request in any status, newest first, and can filter to the decided ones', async () => {
    const r = await seed();
    await approve(r.mrPlan!.id, 'asm');
    await approve(r.mrPlan!.id, 'admin');
    const all = await lists.all(as('admin'), {}, PAGE);
    expect(all.items.map((i) => i.recordId)).toEqual(['nsmLeave', 'asmPlan', 'mrLeave', 'mrPlan']);
    expect((await lists.all(as('admin'), { status: 'APPROVED' }, PAGE)).items.map((i) => [i.recordId, i.status])).toEqual([['mrPlan', 'APPROVED']]);
    expect((await lists.all(as('admin'), { kind: LEAVE.kind }, PAGE)).total).toBe(2);
    expect((await lists.all(as('admin'), { managerId: 'asm' }, PAGE)).items.map((i) => i.recordId)).toEqual(['mrLeave', 'mrPlan']);
    // The inbox, by contrast, no longer shows the approved one.
    expect((await lists.inbox(as('admin'), {}, PAGE)).items.map((i) => i.recordId)).not.toContain('mrPlan');
  });

  it("all: HR sees Leave in any status and nothing else; others are refused", async () => {
    const r = await seed();
    await approve(r.mrLeave!.id, 'asm');
    await approve(r.mrLeave!.id, 'hr');
    const all = await lists.all(as('hr'), {}, PAGE);
    expect(all.items.map((i) => [i.recordId, i.status])).toEqual([
      ['nsmLeave', 'SUBMITTED'],
      ['mrLeave', 'APPROVED'],
    ]);
    expect((await lists.all(as('hr'), { kind: PLAN.kind }, PAGE)).total).toBe(0);
    await expect(lists.all(as('asm'), {}, PAGE)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('team: direct reports are actionable, deeper levels read-only', async () => {
    await seed();
    const team = await lists.team(as('nsm'), 'all', {}, PAGE);
    expect(team.items.map((i) => [i.recordId, i.canAct])).toEqual([
      ['asmPlan', true],
      ['mrLeave', false],
      ['mrPlan', false],
    ]);
    expect((await lists.team(as('nsm'), 'indirect', {}, PAGE)).total).toBe(2);
  });

  it('mine: only my own, newest first', async () => {
    await seed();
    expect((await lists.mine(as('mr'), {}, PAGE)).items.map((i) => i.recordId)).toEqual(['mrLeave', 'mrPlan']);
  });

  it('detail: named history; visible to submitter, their chain, Admin and HR-for-Leave; 404 for anyone else', async () => {
    const r = await seed();
    await approve(r.mrPlan!.id, 'asm', 'ok');
    const d = await detail.execute(r.mrPlan!.id, as('nsm'));
    expect(d.history.map((h) => [h.action, h.actor?.name])).toEqual([
      ['SUBMIT', 'mr'],
      ['APPROVE', 'asm'],
    ]);
    expect(d).toMatchObject({ canAct: false, canWithdraw: false, canReopen: false });
    await expect(detail.execute(r.mrPlan!.id, as('asm2'))).rejects.toMatchObject({ statusCode: 404 });
    await expect(detail.execute(r.mrPlan!.id, as('hr'))).rejects.toMatchObject({ statusCode: 404 });
    await expect(detail.execute(r.mrLeave!.id, as('hr'))).resolves.toMatchObject({ canAct: false });
    expect(await detail.execute(r.mrLeave!.id, as('mr'))).toMatchObject({ canWithdraw: true });
  });
});

describe('bulk', () => {
  it('decides each independently and reports per item', async () => {
    const a = await submitAs('mr', PLAN.kind, 'a');
    const b = await submitAs('mr', PLAN.kind, 'b');
    const other = await submitAs('asm', PLAN.kind, 'c');
    await reject(b.id, 'asm', 'no');

    const results = await bulk.execute({
      requests: [a, b, other, a].map((r) => ({ requestId: r.id, expectedCycle: r.cycle })),
      actor: as('asm'),
      decision: 'APPROVE',
    });
    expect(results).toEqual([
      { requestId: a.id, ok: true, status: 'MANAGER_APPROVED' },
      { requestId: b.id, ok: false, statusCode: 409, message: expect.any(String) },
      { requestId: other.id, ok: false, statusCode: 403, message: expect.any(String) },
    ]);
    expect(faults).toHaveLength(0);
  });

  it('a genuine fault on one item is reported and returned as a 500 for it; the rest still go through', async () => {
    const a = await submitAs('mr', PLAN.kind, 'a');
    const c = await submitAs('mr', PLAN.kind, 'c');
    // A request whose kind no module registers any more — acting on it is a wiring fault.
    const gone = { ...a, id: 'req-gone', kind: 'TEST_GONE', recordId: 'gone' };
    requests.rows.set(gone.id, gone);

    const results = await bulk.execute({
      requests: [a, gone, c].map((r) => ({ requestId: r.id, expectedCycle: r.cycle })),
      actor: as('admin'),
      decision: 'APPROVE',
    });
    expect(results).toEqual([
      { requestId: a.id, ok: true, status: 'APPROVED' },
      { requestId: gone.id, ok: false, statusCode: 500, message: 'Something went wrong. Please try again shortly.' },
      { requestId: c.id, ok: true, status: 'APPROVED' },
    ]);
    expect(faults.map((f) => f.requestId)).toEqual([gone.id]);
  });

  it("a failing owning-module handler is a fault for that item, not the whole batch", async () => {
    const a = await submitAs('mr', PLAN.kind, 'a');
    const leave = await submitAs('mr', LEAVE.kind, 'l');
    handlerFails = true; // PLAN's handler throws a plain Error; LEAVE has none

    const results = await bulk.execute({
      requests: [a, leave].map((r) => ({ requestId: r.id, expectedCycle: r.cycle })),
      actor: as('asm'),
      decision: 'APPROVE',
    });
    expect(results.map((r) => (r.ok ? r.status : r.statusCode))).toEqual([500, 'MANAGER_APPROVED']);
    expect(requests.rows.get(a.id)).toMatchObject({ status: 'SUBMITTED' });
    expect(faults).toHaveLength(1);
  });
});

describe('list date range', () => {
  it('an end before the start is a 400 on `to`', async () => {
    const range = { from: new Date('2026-09-28T00:00:00+05:30'), to: new Date('2026-09-27T23:59:59+05:30') };
    await expect(lists.mine(as('mr'), range, { page: 1, pageSize: 20 })).rejects.toMatchObject({
      statusCode: 400,
      publicDetails: { field: 'to' },
    });
  });
});

const PAGE = { page: 1, pageSize: 20 };

describe('approver turnaround (APPROVAL_SLA_DAYS)', () => {
  const DAY = 86_400_000;
  const age = (id: string, days: number) => {
    const r = requests.rows.get(id)!;
    requests.rows.set(id, { ...r, submittedAt: new Date(Date.now() - days * DAY) });
  };
  const inboxItem = async (actor: string) => (await lists.inbox(as(actor), {}, PAGE)).items[0]!;

  it('is only a flag: past the SLA it shows overdue and can still be acted on by the manager and Admin', async () => {
    const req = await submitAs('mr');
    expect(await inboxItem('asm')).toMatchObject({ overdue: false });
    age(req.id, 4);
    expect(await inboxItem('asm')).toMatchObject({ overdue: true, canAct: true });
    expect((await inboxItem('admin')).canAct).toBe(true);
    expect((await approve(req.id, 'asm')).status).toBe('MANAGER_APPROVED');
  });

  it('the days come from config, read on every call', async () => {
    const req = await submitAs('mr');
    age(req.id, 2);
    expect((await inboxItem('asm')).overdue).toBe(false);
    slaDays = '1';
    const item = await inboxItem('asm');
    expect(item.overdue).toBe(true);
    expect(item.dueAt?.getTime()).toBe(requests.rows.get(req.id)!.submittedAt.getTime() + DAY);
  });

  it('a decided request is never overdue and has no due date', async () => {
    const req = await submitAs('mr');
    age(req.id, 10);
    await approve(req.id, 'asm');
    await approve(req.id, 'admin');
    expect(await detail.execute(req.id, as('mr'))).toMatchObject({ overdue: false, dueAt: null });
  });

  it('waiting on the final approver, the clock runs from the manager’s approval', async () => {
    const req = await submitAs('mr');
    age(req.id, 10);
    await approve(req.id, 'asm');
    expect(await detail.execute(req.id, as('admin'))).toMatchObject({ status: 'MANAGER_APPROVED', overdue: false });
  });
});

describe('autoApprove submit', () => {
  it('records the submission already APPROVED by AUTO authority and needs no approver', async () => {
    const req = await submit.execute({ kind: PLAN.kind, recordId: 'auto-1', submitterId: 'mr', autoApprove: true });
    expect(req.status).toBe('APPROVED');
    expect(req.decidedAt).toBeInstanceOf(Date);
    expect(req.history.map((h) => [h.action, h.authority, h.resultingStatus])).toEqual([['SUBMIT', 'AUTO', 'APPROVED']]);
    expect((await lists.inbox(as('asm'), {}, PAGE)).items).toHaveLength(0);
  });

  it('is in the reviewed list marked AUTO, and the approval filter separates it from a manual decision', async () => {
    await submit.execute({ kind: PLAN.kind, recordId: 'auto-2', submitterId: 'mr', autoApprove: true });
    const manual = await submit.execute({ kind: PLAN.kind, recordId: 'manual-1', submitterId: 'asm' });
    await decide.execute({ requestId: manual.id, actor: as('admin'), decision: 'APPROVE', expectedCycle: 1 });

    const reviewed = await lists.all(as('admin'), { decided: true }, PAGE);
    expect(reviewed.items.map((i) => i.recordId).sort()).toEqual(['auto-2', 'manual-1']);
    expect(reviewed.items.find((i) => i.recordId === 'auto-2')?.lastAction.authority).toBe('AUTO');

    const auto = await lists.all(as('admin'), { decided: true, approval: 'auto' }, PAGE);
    expect(auto.items.map((i) => i.recordId)).toEqual(['auto-2']);
    const person = await lists.all(as('admin'), { decided: true, approval: 'person' }, PAGE);
    expect(person.items.map((i) => i.recordId)).toEqual(['manual-1']);
  });
});

describe('a kind switched to go up every layer (APPROVAL_FULL_CHAIN_KINDS)', () => {
  /** mr → asm → rsm → zsm, with zsm at the top. */
  beforeEach(() => {
    managerOf = { mr: 'asm', asm: 'rsm', rsm: 'zsm', zsm: null };
    fullChainKinds = 'TEST_SERVICE';
  });
  const inboxOf = async (id: string) => (await lists.inbox(as(id), {}, PAGE)).items.map((i) => i.recordId);

  it('with every setting off the kind is exactly what it always was: one approval by the manager', async () => {
    fullChainKinds = 'NONE';
    const req = await submitAs('mr', SERVICE.kind);
    expect(req.workflow).toBe('MANAGER_ONLY');
    expect((await approve(req.id, 'asm')).status).toBe('APPROVED');
  });

  it('goes up one manager at a time and is decided by the top one', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    expect(req.workflow).toBe('MANAGER_CHAIN');
    expect(await inboxOf('asm')).toEqual(['rec-mr']);
    expect(await inboxOf('rsm')).toEqual([]);

    const first = await approve(req.id, 'asm', 'OK from me');
    expect(first).toMatchObject({ status: 'SUBMITTED', lastApproverId: 'asm' });
    expect(await inboxOf('asm')).toEqual([]);
    expect(await inboxOf('rsm')).toEqual(['rec-mr']);

    expect((await approve(req.id, 'rsm')).status).toBe('SUBMITTED');
    expect(await inboxOf('zsm')).toEqual(['rec-mr']);
    const done = await approve(req.id, 'zsm');
    expect(done.status).toBe('APPROVED');
    expect(done.history.map((h) => [h.action, h.authority, h.actorId, h.resultingStatus])).toEqual([
      ['SUBMIT', 'SUBMITTER', 'mr', 'SUBMITTED'],
      ['APPROVE', 'MANAGER', 'asm', 'SUBMITTED'],
      ['APPROVE', 'MANAGER', 'rsm', 'SUBMITTED'],
      ['APPROVE', 'MANAGER', 'zsm', 'APPROVED'],
    ]);
  });

  it('lets only the manager whose turn it is act: not a manager above or below, not HR, not Admin', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    for (const who of ['rsm', 'zsm', 'hr', 'admin']) await expect(approve(req.id, who)).rejects.toMatchObject({ statusCode: 403 });
    await approve(req.id, 'asm');
    for (const who of ['asm', 'zsm', 'hr', 'admin']) await expect(approve(req.id, who)).rejects.toMatchObject({ statusCode: 403 });
    expect(await detail.execute(req.id, as('rsm'))).toMatchObject({ canAct: true });
    expect(await detail.execute(req.id, as('admin'))).toMatchObject({ canAct: false });
  });

  it('shows whose turn it is and which step, and starts each layer’s turnaround when the one below passed it up', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    const [first] = (await lists.inbox(as('asm'), {}, PAGE)).items;
    expect(first).toMatchObject({ level: 1, awaiting: { id: 'asm' } });
    await approve(req.id, 'asm');
    const [second] = (await lists.inbox(as('rsm'), {}, PAGE)).items;
    expect(second).toMatchObject({ level: 2, awaiting: { id: 'rsm' }, overdue: false });
    requests.rows.set(req.id, { ...requests.rows.get(req.id)!, submittedAt: new Date(Date.now() - 40 * 86_400_000) });
    // The request is old, but this layer only just got it.
    expect((await lists.inbox(as('rsm'), {}, PAGE)).items[0]?.overdue).toBe(false);
  });

  it('a rejection at any layer is final; the resubmission starts again at the first manager', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    await approve(req.id, 'asm');
    expect((await reject(req.id, 'rsm', 'Not needed')).status).toBe('REJECTED');
    const again = await submitAs('mr', SERVICE.kind);
    expect(again).toMatchObject({ status: 'SUBMITTED', cycle: 2, lastApproverId: null });
    expect(await inboxOf('asm')).toEqual(['rec-mr']);
    expect(await inboxOf('rsm')).toEqual([]);
  });

  it('the owner hears about the final answer only, not about each layer', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    await approve(req.id, 'asm');
    await approve(req.id, 'rsm');
    expect(changes).toHaveLength(0);
    await approve(req.id, 'zsm');
    expect(changes.map((c) => c.change.status)).toEqual(['APPROVED']);
  });

  it('follows a manager reassigned mid-chain: the next one up is whoever manages the last approver now', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    await approve(req.id, 'asm');
    managerOf.asm = 'zsm';
    await expect(approve(req.id, 'rsm')).rejects.toMatchObject({ statusCode: 403 });
    expect((await approve(req.id, 'zsm')).status).toBe('APPROVED');
  });

  it('a submitter with nobody above goes straight to the final approvers, so it can always be decided', async () => {
    const req = await submitAs('zsm', SERVICE.kind);
    expect((await approve(req.id, 'admin')).history.at(-1)?.authority).toBe('TOP_OF_CHAIN');
  });

  it('two approvals of the same layer at once: one advances it, the other is refused', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    transactions.beforeNextRun = async () => {
      await approve(req.id, 'asm');
    };
    await expect(approve(req.id, 'asm')).rejects.toMatchObject({ statusCode: 409 });
    expect(requests.rows.get(req.id)?.history).toHaveLength(2);
  });

  it('the submitter can withdraw it at any layer', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    await approve(req.id, 'asm');
    expect((await withdraw.execute(req.id, as('mr'))).status).toBe('WITHDRAWN');
  });

  it('a setting change reaches only the next submission, never one in flight', async () => {
    const req = await submitAs('mr', SERVICE.kind);
    fullChainKinds = 'NONE';
    expect((await approve(req.id, 'asm')).status).toBe('SUBMITTED');
    const other = await submitAs('mr', SERVICE.kind, 'rec-2');
    expect(other.workflow).toBe('MANAGER_ONLY');
  });

  it('a kind that did not declare the mode is never routed that way, whatever the setting says', async () => {
    fullChainKinds = 'TEST_CHANGE';
    expect((await submitAs('mr', CHANGE.kind)).workflow).toBe('MANAGER_ONLY');
  });
});

describe('a kind switched to need no approver (APPROVAL_AUTO_APPROVE_KINDS)', () => {
  it('is approved on submission with AUTO authority, and a resubmission is too', async () => {
    autoApproveKinds = 'TEST_SERVICE';
    const req = await submitAs('mr', SERVICE.kind);
    expect(req).toMatchObject({ status: 'APPROVED', workflow: 'MANAGER_ONLY' });
    expect(req.history.map((h) => h.authority)).toEqual(['AUTO']);
    expect((await lists.inbox(as('asm'), {}, PAGE)).items).toHaveLength(0);
  });

  it('runs the owner’s follow-up for a request approved at submit, in the caller’s transaction, as the submitter', async () => {
    autoApproveKinds = 'TEST_SERVICE';
    const req = await submit.execute({ kind: SERVICE.kind, recordId: 'rec-mr', submitterId: 'mr' }, 'tx-1');
    expect(autoChanges).toHaveLength(1);
    expect(autoChanges[0]).toMatchObject({ ctx: 'tx-1', change: { requestId: req.id, recordId: 'rec-mr', previousStatus: 'SUBMITTED', status: 'APPROVED', action: { authority: 'AUTO', actorId: 'mr' } } });
    // The ordinary hook is for decisions: nothing was decided.
    expect(changes).toHaveLength(0);
  });

  it('runs it again for a resubmission that is approved at submit', async () => {
    const first = await submitAs('mr', SERVICE.kind);
    await reject(first.id, 'asm', 'No');
    autoApproveKinds = 'TEST_SERVICE';
    await submitAs('mr', SERVICE.kind);
    expect(autoChanges).toHaveLength(1);
    expect(autoChanges[0]?.change.action).toMatchObject({ action: 'RESUBMIT', authority: 'AUTO' });
  });

  it('does not run it for a request that goes to a manager, and a failing follow-up fails the submit', async () => {
    await submitAs('mr', SERVICE.kind);
    expect(autoChanges).toHaveLength(0);
    autoApproveKinds = 'TEST_SERVICE';
    handlerFails = true;
    await expect(submitAs('asm', SERVICE.kind)).rejects.toThrow('owning module write failed');
  });

  it('beats the full-chain setting if a kind is somehow in both', async () => {
    autoApproveKinds = 'TEST_SERVICE';
    fullChainKinds = 'TEST_SERVICE';
    expect((await submitAs('mr', SERVICE.kind)).status).toBe('APPROVED');
  });
});
