import type { DoctorSalesMonthDto, DoctorSalesReportDto, DoctorSalesReportPersonDto, DoctorSalesHistoryDto, DoctorSalesTotalsDto } from '@edhas/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { readConfig, type ConfigReader } from '@/shared/config/readConfig.js';
import { leaveYearRange, parseMonthName } from '@/shared/time/businessTime.js';
import { yearMonths } from '../domain/salesFigures.js';

/** What the report reads: Sales for the figures, Identity and Territory for who and where. */
export interface DoctorSalesReportDeps {
  sales: {
    readDoctorMonth(userId: string, month: string): Promise<DoctorSalesMonthDto>;
    listDoctorSales(filter: { fromMonth: string; toMonth: string; userIds?: string[]; doctorId?: string; statuses?: Array<'PENDING' | 'APPROVED'> }): Promise<Array<{ userId: string; doctorId: string; month: string; qty: number; ptsPaise: number | null }>>;
    listDoctorCosts(doctorIds: string[]): Promise<Array<{ doctorId: string; month: string; servicesPaise: number; giftsPaise: number }>>;
  };
  identity: {
    getUserSummaries(ids: string[]): Promise<Array<{ id: string; name: string; employeeCode: string }>>;
    getDownline(managerId: string): Promise<Array<{ id: string }>>;
    listFieldEmployees(onlyIds?: string[]): Promise<Array<{ id: string; hqId: string | null }>>;
    getEmploymentDetails(userId: string): Promise<{ dateOfJoining: Date | null } | null>;
  };
  territory: { getHq(hqId: string): Promise<{ name: string } | null>; getPlace(placeId: string): Promise<{ name: string } | null> };
  master: {
    listActiveProducts(): Promise<Array<{ id: string; name: string; sku: string; packSize?: string | null; shortName?: string | null; ptsPaise: number | null }>>;
    listAssignedDoctors(userId: string): Promise<SheetDoctorSource[]>;
    getDoctor(doctorId: string): Promise<SheetDoctorSource | null>;
  };
  config: ConfigReader;
}

interface SheetDoctorSource {
  id: string;
  name: string;
  specialty: string;
  address: string;
  placeId: string;
  mrfLakhs?: number | null;
}

export interface DoctorSalesSheetRow {
  doctorId: string;
  name: string;
  specialty: string;
  area: string;
  address: string;
  mrfLakhs: number | null;
  /** Spent on the doctor in the report month. */
  servicesPaise: number;
  giftsPaise: number;
}

export interface DoctorSalesSheetModel {
  month: string;
  /** The financial year's months up to and including `month`. */
  months: string[];
  /** Every active product; `name` is its short name where it has one. */
  products: Array<{ id: string; name: string; packSize: string | null; ptsPaise: number | null }>;
  /** `doctors`: every doctor the MR holds, and any other with business this year, by area and name. */
  people: Array<{ person: DoctorSalesReportPersonDto; joinedOn: Date | null; business: Map<string, number[]>; doctors: DoctorSalesSheetRow[] }>;
}

type Reader = { id: string; role: string };
const OFFICE = new Set(['ADMIN', 'ACCOUNTANT', 'HR']);
const ZERO: DoctorSalesTotalsDto = { qty: 0, amountPaise: 0, servicesPaise: 0, giftsPaise: 0, costPaise: 0 };

/**
 * Doctor-wise sales for a month (2026-12-08), one block an MR who has sent it. The office reads everyone, a manager their team, an MR their own.
 * Reads only.
 */
export class DoctorSalesReport {
  constructor(private readonly d: DoctorSalesReportDeps) {}

  async read(actor: Reader, month: string, userId?: string): Promise<DoctorSalesReportDto> {
    const scope = await this.scope(actor, userId);
    const sent = await this.d.sales.listDoctorSales({ fromMonth: month, toMonth: month, ...(scope && { userIds: scope }), statuses: ['PENDING', 'APPROVED'] });
    const ids = [...new Set(sent.map((l) => l.userId))];
    const [summaries, roster] = await Promise.all([this.d.identity.getUserSummaries(ids), this.d.identity.listFieldEmployees(ids)]);
    const hqIds = new Map(roster.map((r) => [r.id, r.hqId]));
    const hqNames = new Map<string, string>();
    for (const id of new Set(roster.flatMap((r) => (r.hqId ? [r.hqId] : [])))) hqNames.set(id, (await this.d.territory.getHq(id))?.name ?? '');
    const people = await Promise.all(
      ids.map(async (id): Promise<DoctorSalesReportPersonDto> => {
        const who = summaries.find((s) => s.id === id);
        const data = await this.d.sales.readDoctorMonth(id, month);
        const hqId = hqIds.get(id) ?? null;
        return { userId: id, name: who?.name ?? '(removed)', employeeCode: who?.employeeCode ?? '', hqId, hqName: hqId ? (hqNames.get(hqId) ?? '') : '', status: data.status, doctors: data.doctors, totals: data.totals };
      }),
    );
    people.sort((a, b) => a.name.localeCompare(b.name));
    const totals = people.reduce<DoctorSalesTotalsDto>((t, p) => ({ qty: t.qty + p.totals.qty, amountPaise: t.amountPaise + p.totals.amountPaise, servicesPaise: t.servicesPaise + p.totals.servicesPaise, giftsPaise: t.giftsPaise + p.totals.giftsPaise, costPaise: t.costPaise + p.totals.costPaise }), ZERO);
    return { month, people, totals };
  }

  async sheet(actor: Reader, month: string, userId?: string): Promise<DoctorSalesSheetModel> {
    const report = await this.read(actor, month, userId);
    const months = (await this.monthsOfYear(month)).filter((m) => m <= month);
    const products = (await this.d.master.listActiveProducts()).map((p) => ({ id: p.id, name: p.shortName || p.name, packSize: p.packSize ?? null, ptsPaise: p.ptsPaise }));
    const people = await Promise.all(
      report.people.map(async (person) => {
        const lines = await this.d.sales.listDoctorSales({ fromMonth: months[0]!, toMonth: month, userIds: [person.userId], statuses: ['PENDING', 'APPROVED'] });
        const business = new Map<string, number[]>();
        for (const l of lines) {
          const row = business.get(l.doctorId) ?? months.map(() => 0);
          row[months.indexOf(l.month)]! += l.qty * (l.ptsPaise ?? 0);
          business.set(l.doctorId, row);
        }
        return { person, joinedOn: (await this.d.identity.getEmploymentDetails(person.userId))?.dateOfJoining ?? null, business, doctors: await this.sheetDoctors(person, [...business.keys()], month) };
      }),
    );
    return { month, months, products, people };
  }

  private async sheetDoctors(person: DoctorSalesReportPersonDto, soldThisYear: string[], month: string): Promise<DoctorSalesSheetRow[]> {
    const known = new Map((await this.d.master.listAssignedDoctors(person.userId)).map((d) => [d.id, d]));
    const others = [...new Set([...person.doctors.map((d) => d.doctorId), ...soldThisYear])].filter((id) => !known.has(id));
    // A doctor since moved to someone else, or removed, keeps its row: the money is in the totals.
    for (const d of await Promise.all(others.map((id) => this.d.master.getDoctor(id)))) if (d) known.set(d.id, d);
    const ids = [...new Set([...known.keys(), ...others])];
    const costs = ids.length ? (await this.d.sales.listDoctorCosts(ids)).filter((c) => c.month === month) : [];
    const places = new Map<string, string>();
    for (const id of new Set([...known.values()].map((d) => d.placeId).filter(Boolean))) places.set(id, (await this.d.territory.getPlace(id))?.name ?? '');
    const rows = ids.map((id): DoctorSalesSheetRow => {
      const d = known.get(id);
      const mine = costs.filter((c) => c.doctorId === id);
      return {
        doctorId: id,
        name: d?.name ?? '(removed)',
        specialty: d?.specialty ?? '',
        area: d ? (places.get(d.placeId) ?? '') : '',
        address: d?.address ?? '',
        mrfLakhs: d?.mrfLakhs ?? null,
        servicesPaise: mine.reduce((n, c) => n + c.servicesPaise, 0),
        giftsPaise: mine.reduce((n, c) => n + c.giftsPaise, 0),
      };
    });
    return rows.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
  }

  /** One doctor's approved sales and cost, month by month, over the financial year holding `month`. */
  async history(doctorId: string, month: string): Promise<DoctorSalesHistoryDto> {
    const months = await this.monthsOfYear(month);
    const [lines, costs] = await Promise.all([this.d.sales.listDoctorSales({ fromMonth: months[0]!, toMonth: months[11]!, doctorId }), this.d.sales.listDoctorCosts([doctorId])]);
    return {
      doctorId,
      months: months.map((m) => ({
        month: m,
        amountPaise: lines.filter((l) => l.month === m).reduce((n, l) => n + l.qty * (l.ptsPaise ?? 0), 0),
        servicesPaise: costs.filter((c) => c.month === m).reduce((n, c) => n + c.servicesPaise, 0),
        giftsPaise: costs.filter((c) => c.month === m).reduce((n, c) => n + c.giftsPaise, 0),
      })),
    };
  }

  private async monthsOfYear(month: string): Promise<string[]> {
    const start = await readConfig(this.d.config, 'FY_START_MONTH', parseMonthName);
    const [y, m] = month.split('-').map(Number) as [number, number];
    return yearMonths(leaveYearRange(m >= start ? y : y - 1, start).from);
  }

  /** Whose reports the reader may see; `null` = everyone's. */
  private async scope(actor: Reader, userId?: string): Promise<string[] | null> {
    const office = OFFICE.has(actor.role);
    const below = office && !userId ? [] : (await this.d.identity.getDownline(userId ?? actor.id)).map((u) => u.id);
    if (!userId) return office ? null : [actor.id, ...below];
    if (!office && userId !== actor.id && !(await this.d.identity.getDownline(actor.id)).some((u) => u.id === userId)) throw AppError.forbidden('You can only see your own doctor sales and your team\'s.');
    return [userId, ...below];
  }
}
