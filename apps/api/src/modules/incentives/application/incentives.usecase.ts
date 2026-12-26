import { incentivePaise, reachedSlab, type ApproveIncentiveInput, type IncentiveCuts, type IncentiveDto, type IncentiveEligibleDto, type IncentiveSlab, type IncentiveSlabsDto } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Incentive, IncentiveRepositoryPort, IncentiveSources, SalaryLine, SlabRepositoryPort, SlabSet } from '../domain/incentive.js';

export function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  for (let month = from; month <= to && out.length < 36; month = `${y}-${String(m).padStart(2, '0')}`) {
    out.push(month);
    if (m === 12) [y, m] = [y + 1, 1];
    else m += 1;
  }
  return out;
}

const percentOf = (achieved: number, target: number) => (target > 0 ? Math.floor((achieved * 100) / target) : 0);
const netOf = (i: Pick<Incentive, 'amountPaise' | 'tdsPaise' | 'pfPaise' | 'otherCutPaise'>) => i.amountPaise - i.tdsPaise - i.pfPaise - i.otherCutPaise;
const live = (i: Incentive) => i.status === 'APPROVED' || i.status === 'PAID';
const periodName = (i: Pick<Incentive, 'fromMonth' | 'toMonth'>) => (i.fromMonth === i.toMonth ? i.fromMonth : `${i.fromMonth} to ${i.toMonth}`);

/** The lines an incentive paid with salary puts on that month's run: the incentive, then each cut. */
export function salaryLines(i: Incentive): SalaryLine[] {
  const reason = `Sales incentive for ${periodName(i)}`;
  const line = (part: string, amountPaise: number, label: string): SalaryLine => ({ id: `incentive:${i.id}:${part}`, amountPaise, label, reason });
  return [
    line('gross', i.amountPaise, 'Incentive'),
    ...(i.tdsPaise ? [line('tds', -i.tdsPaise, 'Incentive: tax (TDS)')] : []),
    ...(i.pfPaise ? [line('pf', -i.pfPaise, 'Incentive: PF')] : []),
    ...(i.otherCutPaise ? [line('other', -i.otherCutPaise, i.otherCutNote ? `Incentive: ${i.otherCutNote}` : 'Incentive: other cut')] : []),
  ];
}

function assertCuts(amountPaise: number, cuts: IncentiveCuts): void {
  if (cuts.tdsPaise + cuts.pfPaise + cuts.otherCutPaise > amountPaise) throw AppError.badRequest('The cuts are more than the incentive.', { field: 'tdsPaise' });
}

export class IncentivesUseCase {
  constructor(
    private readonly records: IncentiveRepositoryPort,
    private readonly slabs: SlabRepositoryPort,
    private readonly sources: IncentiveSources,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async slabSets(): Promise<IncentiveSlabsDto> {
    const [sets, grades, people] = await Promise.all([this.slabs.list(), this.sources.grades(), this.sources.people()]);
    const gradeSet = new Map(sets.filter((s) => s.scope === 'GRADE').map((s) => [s.refId, s]));
    return {
      choices: people.map((p) => ({ userId: p.userId, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
      grades: grades.map((g) => ({ scope: 'GRADE', refId: g.id, name: g.name, slabs: gradeSet.get(g.id)?.slabs ?? [], off: false })),
      employees: await Promise.all(sets.filter((s) => s.scope === 'EMPLOYEE').map(async (s) => ({ ...s, name: await this.sources.nameOf(s.refId) }))),
    };
  }

  async saveSlabs(set: SlabSet): Promise<void> {
    const froms = set.slabs.map((s) => s.fromPercent);
    if (new Set(froms).size !== froms.length) throw AppError.badRequest('Two slabs start at the same achievement.', { field: 'slabs' });
    // A grade with no slabs is a grade with no incentive: nothing to keep.
    if (set.scope === 'GRADE' && set.slabs.length === 0) return this.slabs.remove(set.scope, set.refId);
    await this.slabs.save({ ...set, slabs: [...set.slabs].sort((a, b) => a.fromPercent - b.fromPercent) });
  }

  removeSlabs(scope: SlabSet['scope'], refId: string): Promise<void> {
    return this.slabs.remove(scope, refId);
  }

  /** The employee's own slabs, else their grade's. */
  private async slabsFor(): Promise<(userId: string, gradeId: string | null) => IncentiveSlab[]> {
    const sets = await this.slabs.list();
    return (userId, gradeId) => {
      const own = sets.find((s) => s.scope === 'EMPLOYEE' && s.refId === userId);
      if (own) return own.off ? [] : own.slabs;
      return sets.find((s) => s.scope === 'GRADE' && s.refId === gradeId)?.slabs ?? [];
    };
  }

  /** Who has reached a slab in the periods of these months, and has no incentive for them yet. */
  async eligible(range: { fromMonth: string; toMonth: string }): Promise<IncentiveEligibleDto[]> {
    const [people, slabsFor, existing, current] = await Promise.all([this.sources.people(), this.slabsFor(), this.records.list({}), this.sources.currentMonth()]);
    const withSlabs = people.map((p) => ({ ...p, slabs: slabsFor(p.userId, p.gradeId) })).filter((p) => p.slabs.length > 0);
    // A manager's target is their team's, so their periods are those of the people below them.
    const targets = await this.sources.targets([...new Set(withSlabs.flatMap((p) => (p.isManager ? p.downline : [p.userId])))], range.fromMonth, range.toMonth);
    const out: IncentiveEligibleDto[] = [];
    for (const p of withSlabs) {
      const mine = new Set(p.isManager ? p.downline : [p.userId]);
      const periods = [...new Map(targets.filter((t) => mine.has(t.userId)).map((t) => [`${t.fromMonth}|${t.toMonth}`, t])).values()];
      for (const period of periods) {
        const months = monthsOf(period.fromMonth, period.toMonth);
        const taken = existing.some((i) => i.userId === p.userId && (live(i) ? i.months.some((m) => months.includes(m)) : i.status === 'REJECTED' && i.fromMonth === period.fromMonth && i.toMonth === period.toMonth));
        if (taken || period.fromMonth > current) continue;
        const a = await this.sources.achievement(p.userId, period.fromMonth, period.toMonth);
        const slab = reachedSlab(p.slabs, a.targetPaise, a.achievedPaise);
        if (!slab) continue;
        out.push({
          userId: p.userId,
          userName: p.name,
          gradeName: p.gradeName,
          fromMonth: period.fromMonth,
          toMonth: period.toMonth,
          targetPaise: a.targetPaise,
          achievedPaise: a.achievedPaise,
          percent: percentOf(a.achievedPaise, a.targetPaise),
          slabFromPercent: slab.fromPercent,
          ratePercent: slab.ratePercent,
          amountPaise: incentivePaise(a.achievedPaise, slab.ratePercent),
          state: period.toMonth >= current ? 'IN_PROGRESS' : a.waitingMonths.length > 0 ? 'WAITING_SALES' : 'READY',
          waitingMonths: a.waitingMonths,
        });
      }
    }
    return out.sort((a, b) => a.userName.localeCompare(b.userName) || a.fromMonth.localeCompare(b.fromMonth));
  }

  /** The figures are worked out again here, never taken from the screen, and then frozen. */
  private async figures(userId: string, fromMonth: string, toMonth: string): Promise<IncentiveEligibleDto> {
    const row = (await this.eligible({ fromMonth, toMonth })).find((r) => r.userId === userId && r.fromMonth === fromMonth && r.toMonth === toMonth);
    if (!row) throw AppError.conflict('No incentive is due for that employee and period, or one is already recorded.');
    return row;
  }

  private record(row: IncentiveEligibleDto, byName: string): Omit<Incentive, 'id'> {
    return {
      userId: row.userId,
      fromMonth: row.fromMonth,
      toMonth: row.toMonth,
      months: monthsOf(row.fromMonth, row.toMonth),
      status: 'APPROVED',
      targetPaise: row.targetPaise,
      achievedPaise: row.achievedPaise,
      slabFromPercent: row.slabFromPercent,
      ratePercent: row.ratePercent,
      amountPaise: row.amountPaise,
      tdsPaise: 0,
      pfPaise: 0,
      otherCutPaise: 0,
      otherCutNote: null,
      employerPfPaise: 0,
      payVia: null,
      salaryMonth: null,
      approvedByName: byName,
      approvedAt: this.now(),
      paidOn: null,
      payMode: null,
      reference: null,
      paidByName: null,
      rejectReason: null,
    };
  }

  private async assertSalaryMonth(userId: string, month: string | null, toMonth: string): Promise<string> {
    if (!month) throw AppError.badRequest('Choose the salary month.', { field: 'salaryMonth' });
    if (month < toMonth) throw AppError.badRequest('The salary month cannot be before the period ends.', { field: 'salaryMonth' });
    if ((await this.sources.salary.state(userId, month)).finalized) throw AppError.conflict(`The ${month} salary is already finalized. Choose a later month, or pay it separately.`, { field: 'salaryMonth' });
    return month;
  }

  async approve(actor: { id: string }, input: ApproveIncentiveInput): Promise<void> {
    const row = await this.figures(input.userId, input.fromMonth, input.toMonth);
    if (row.state !== 'READY') throw AppError.conflict(row.state === 'IN_PROGRESS' ? 'The period is not over yet.' : 'The sales of every month of the period must be approved first.');
    assertCuts(row.amountPaise, input);
    const salaryMonth = input.payVia === 'SALARY' ? await this.assertSalaryMonth(input.userId, input.salaryMonth, input.toMonth) : null;
    const saved = await this.records.create({
      ...this.record(row, await this.sources.nameOf(actor.id)),
      tdsPaise: input.tdsPaise,
      pfPaise: input.pfPaise,
      otherCutPaise: input.otherCutPaise,
      otherCutNote: input.otherCutNote,
      employerPfPaise: input.employerPfPaise,
      payVia: input.payVia,
      salaryMonth,
    });
    if (!saved) throw AppError.conflict('An incentive is already recorded for a month of this period.');
    if (salaryMonth) {
      try {
        await this.sources.salary.sync(saved.userId, salaryMonth);
      } catch (err) {
        await this.records.remove(saved.id);
        throw err;
      }
    }
    this.sources.announce('approved', saved);
  }

  async reject(actor: { id: string }, input: { userId: string; fromMonth: string; toMonth: string; reason: string }): Promise<void> {
    const row = await this.figures(input.userId, input.fromMonth, input.toMonth);
    await this.records.create({ ...this.record(row, await this.sources.nameOf(actor.id)), status: 'REJECTED', rejectReason: input.reason });
  }

  private async open(id: string): Promise<Incentive> {
    const i = await this.records.findById(id);
    if (!i || i.status === 'CANCELLED') throw AppError.notFound('No such incentive.');
    return i;
  }

  /** An approval not yet paid, or a rejection, can be taken back; it is then listed as due again. */
  async cancel(id: string): Promise<void> {
    const i = await this.open(id);
    if (i.status === 'PAID') throw AppError.conflict('A paid incentive cannot be cancelled.');
    if (i.salaryMonth && (await this.sources.salary.state(i.userId, i.salaryMonth)).finalized) throw AppError.conflict(`It is on the finalized ${i.salaryMonth} salary, so it can no longer be cancelled.`);
    if (!(await this.records.update(id, i.status, { status: 'CANCELLED' }))) throw AppError.conflict('This changed just now. Reload and try again.');
    if (i.salaryMonth) await this.sources.salary.sync(i.userId, i.salaryMonth);
  }

  async setCuts(id: string, cuts: IncentiveCuts): Promise<void> {
    const i = await this.open(id);
    if (i.status !== 'APPROVED') throw AppError.conflict('Only an approved, unpaid incentive can be changed.');
    assertCuts(i.amountPaise, cuts);
    if (i.salaryMonth && (await this.sources.salary.state(i.userId, i.salaryMonth)).finalized) throw AppError.conflict(`It is on the finalized ${i.salaryMonth} salary, so it can no longer be changed.`);
    if (!(await this.records.update(id, 'APPROVED', cuts))) throw AppError.conflict('This changed just now. Reload and try again.');
    if (i.salaryMonth) await this.sources.salary.sync(i.userId, i.salaryMonth);
  }

  /** For one paid separately; one on salary is paid when that salary is. */
  async pay(actor: { id: string }, id: string, input: { paidOn: string; payMode: string; reference: string | null }): Promise<void> {
    const i = await this.open(id);
    if (i.payVia === 'SALARY') throw AppError.conflict('This one is paid with the salary.');
    if (input.paidOn > (await this.sources.today())) throw AppError.badRequest('The paid date cannot be in the future.', { field: 'paidOn' });
    if (!(await this.records.update(id, 'APPROVED', { ...input, status: 'PAID', paidByName: await this.sources.nameOf(actor.id) }))) throw AppError.conflict('This incentive is not waiting to be paid.');
    this.sources.announce('paid', { ...i, ...input, status: 'PAID' });
  }

  /** One on salary counts as paid once its run is marked paid. */
  private async settled(i: Incentive): Promise<Incentive> {
    if (i.status !== 'APPROVED' || !i.salaryMonth) return i;
    const { paidOn } = await this.sources.salary.state(i.userId, i.salaryMonth);
    return paidOn ? { ...i, status: 'PAID', paidOn, payMode: 'Salary' } : i;
  }

  private async dto(i: Incentive, name: string, gradeName: string | null, achievedNowPaise: number | null): Promise<IncentiveDto> {
    const { months: _months, paidByName: _paidBy, status, approvedAt, ...rest } = i;
    return { ...rest, status: status as IncentiveDto['status'], userName: name, gradeName, percent: percentOf(i.achievedPaise, i.targetPaise), netPaise: netOf(i), approvedAt: approvedAt.toISOString(), achievedNowPaise };
  }

  /** The office's history. Flags a row whose sales have changed since it was approved. */
  async list(filter: { userId?: string | undefined; fromMonth?: string | undefined; toMonth?: string | undefined }): Promise<IncentiveDto[]> {
    const [records, people] = await Promise.all([this.records.list(filter), this.sources.people()]);
    const person = new Map(people.map((p) => [p.userId, p]));
    const rows = await Promise.all(
      records.map(async (record) => {
        const i = await this.settled(record);
        const now = i.status === 'REJECTED' ? null : (await this.sources.achievement(i.userId, i.fromMonth, i.toMonth)).achievedPaise;
        const p = person.get(i.userId);
        return this.dto(i, p?.name ?? (await this.sources.nameOf(i.userId)), p?.gradeName ?? null, now === null || now === i.achievedPaise ? null : now);
      }),
    );
    return rows.sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
  }

  /** The employee's own approved and paid incentives, and nobody else's: a manager does not see their team's here. */
  async mine(userId: string): Promise<IncentiveDto[]> {
    const records = (await this.records.list({ userId })).filter(live);
    const name = await this.sources.nameOf(userId);
    const rows = await Promise.all(records.map(async (r) => this.dto(await this.settled(r), name, null, null)));
    return rows.sort((a, b) => b.toMonth.localeCompare(a.toMonth));
  }

  /** Company cost: the full incentive and the employer's PF share, in the last month of the period it rewards. */
  async costs(range: { fromMonth: string; toMonth: string }): Promise<Array<{ userId: string; month: string; amountPaise: number }>> {
    return (await this.records.list(range)).filter(live).map((i) => ({ userId: i.userId, month: i.toMonth, amountPaise: i.amountPaise + i.employerPfPaise }));
  }

  async salaryLinesFor(userId: string, month: string): Promise<SalaryLine[]> {
    return (await this.records.list({ userId, salaryMonth: month })).filter(live).flatMap(salaryLines);
  }

  /** The run was marked paid: tell the people whose incentive was on it. */
  async salaryPaid(userId: string, month: string): Promise<void> {
    for (const i of (await this.records.list({ userId, salaryMonth: month })).filter(live)) this.sources.announce('paid', i);
  }
}
