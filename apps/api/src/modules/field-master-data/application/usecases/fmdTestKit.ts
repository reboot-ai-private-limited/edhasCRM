import { samePhoneRegex } from '../../domain/phone.js';
import { buildPaginatedResult, type PaginatedResult } from '@/shared/http/pagination.js';
import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import type { ConfigReader } from '@/shared/config/readConfig.js';
import type { ApprovalKindDefinition, ApprovalRequest, ApprovalStatus } from '@/modules/approval/approval.public.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { Chemist } from '../../domain/chemist.entity.js';
import type { ChemistFilter, ChemistRepositoryPort } from '../../domain/chemist.repository.port.js';
import type { Doctor } from '../../domain/doctor.entity.js';
import { DuplicateRecordError } from '../../domain/duplicateRecord.error.js';
import type { AssignedDoctor, AssignedScope, DoctorFilter, DoctorRepositoryPort } from '../../domain/doctor.repository.port.js';
import type { DoctorAssignment } from '../../domain/doctorAssignment.entity.js';
import type { ChemistAssignment } from '../../domain/chemistAssignment.entity.js';
import type { ChemistAssignmentRepositoryPort } from '../../domain/chemistAssignment.repository.port.js';
import type { DoctorAssignmentRepositoryPort } from '../../domain/doctorAssignment.repository.port.js';
import type { PageQuery } from '../../domain/masterStatus.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { CoverageScope, Distributor, DistributorDocument } from '../../domain/distributor.entity.js';
import { coverageMeets } from '../distributorCoverage.js';
import type { DistributorFilter, DistributorRepositoryPort } from '../../domain/distributor.repository.port.js';
import type { SampleAllocation } from '../../domain/sampleAllocation.entity.js';
import type { SampleAllocationRepositoryPort } from '../../domain/sampleAllocation.repository.port.js';
import type { Product } from '../../domain/product.entity.js';
import type { ProductFilter, ProductRepositoryPort } from '../../domain/product.repository.port.js';
import type { Specialty } from '../../domain/specialty.entity.js';
import type { SpecialtyFilter, SpecialtyRepositoryPort } from '../../domain/specialty.repository.port.js';
import type { TerritoryPort } from '../../domain/territory.port.js';
import { NO_DOCTOR_REFERENCES, type DoctorArchivePort, type DoctorReferences, type DoctorReferencesPort } from '../../domain/doctorRetirement.js';
import { DoctorRetirement } from '../doctorRetirement.js';

/** In-memory fakes for Field Master Data's use-case tests — no Mongo, no other module's internals. */

const paged = <T>(rows: T[], f: { page: number; pageSize: number }): PaginatedResult<T> =>
  buildPaginatedResult(rows.slice((f.page - 1) * f.pageSize, f.page * f.pageSize), rows.length, f);

export class FakeProducts implements ProductRepositoryPort {
  rows: Product[] = [];
  async listActive() {
    return this.rows.filter((p) => p.status === 'active');
  }
  private taken(sku: string, exceptId?: string) {
    return this.rows.some((p) => p.id !== exceptId && p.sku.trim().toLowerCase() === sku.trim().toLowerCase());
  }
  async list(f: ProductFilter) {
    const search = f.search?.toLowerCase();
    return paged(
      this.rows.filter(
        (p) =>
          (!f.category || p.category === f.category) &&
          (!f.status || p.status === f.status) &&
          (!search || p.name.toLowerCase().includes(search) || p.sku.toLowerCase().includes(search)),
      ),
      f,
    );
  }
  async findById(id: string) {
    return this.rows.find((p) => p.id === id) ?? null;
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.id));
  }
  async listAllActive() {
    return this.rows.filter((r) => r.status === 'active');
  }
  async create(input: Omit<Product, 'id'>) {
    if (this.taken(input.sku)) return null;
    const row = { ...input, id: `product-${this.rows.length + 1}` };
    this.rows.push(row);
    return row;
  }
  async update(id: string, change: Partial<Omit<Product, 'id'>>) {
    if (change.sku !== undefined && this.taken(change.sku, id)) return null;
    const i = this.rows.findIndex((p) => p.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...this.rows[i]!, ...change };
    return this.rows[i]!;
  }
}

export class FakeChemists implements ChemistRepositoryPort {
  rows: Chemist[] = [];
  async listActiveOnRoutes(routeIds: string[]) {
    return this.rows.filter((c) => c.status === 'active' && routeIds.includes(c.routeId));
  }
  async list(f: ChemistFilter) {
    const search = f.search?.toLowerCase();
    return paged(
      this.rows.filter(
        (c) =>
          (!f.routeId || c.routeId === f.routeId) &&
          (!f.routeIds || f.routeIds.includes(c.routeId)) &&
          (!f.placeId || c.placeId === f.placeId) &&
          (!f.placeIds || f.placeIds.includes(c.placeId)) &&
          (!f.excludeIds || !f.excludeIds.includes(c.id)) &&
          (!f.status || c.status === f.status) &&
          (!search || c.name.toLowerCase().includes(search) || (f.alsoIds ?? []).includes(c.id)),
      ),
      f,
    );
  }
  async listActiveAmong(ids: string[], f: { search?: string | undefined; routeId?: string | undefined; alsoIds?: string[] | undefined }, page: { page: number; pageSize: number }) {
    const search = f.search?.toLowerCase();
    return paged(
      this.rows
        .filter((c) => c.status === 'active' && ids.includes(c.id) && (!f.routeId || c.routeId === f.routeId))
        .filter((c) => !search || c.name.toLowerCase().includes(search) || (f.alsoIds ?? []).includes(c.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
      page,
    );
  }
  async findById(id: string) {
    return this.rows.find((c) => c.id === id) ?? null;
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.id));
  }
  async listAllActive() {
    return this.rows.filter((r) => r.status === 'active');
  }
  /** A fixture may leave the place out: it is the place of its route in `FakeTerritory` (`p-<routeId>`). */
  async create(input: Omit<Chemist, 'id' | 'placeId'> & { placeId?: string }) {
    const row = { ...input, placeId: input.placeId ?? placeOf(input.routeId), id: `chemist-${this.rows.length + 1}` };
    this.rows.push(row);
    return row;
  }
  async deleteProposed(id: string, _ctx: unknown) {
    const i = this.rows.findIndex((c) => c.id === id && c.status !== 'active');
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async createProposed(input: Omit<Chemist, 'id' | 'placeId'> & { placeId?: string }, _ctx: unknown) {
    if (this.rows.some((c) => c.addedBy === input.addedBy && c.clientRequestId !== null && c.clientRequestId === input.clientRequestId)) throw new DuplicateRecordError('client request');
    return this.create(input);
  }
  async findByPhone(phone: string, excludeId?: string) {
    return this.rows.find((r) => r.id !== excludeId && (r.status === 'pending' || r.status === 'active') && r.phone !== null && samePhoneRegex(phone).test(r.phone)) ?? null;
  }
  async findByClientRequest(addedBy: string, clientRequestId: string) {
    return this.rows.find((c) => c.addedBy === addedBy && c.clientRequestId === clientRequestId) ?? null;
  }
  async listAdded(addedBy: string, page: PageQuery) {
    return paged(this.rows.filter((c) => c.addedBy === addedBy).reverse(), page);
  }
  async listPendingAdded(addedBy: string) {
    return this.rows.filter((c) => c.addedBy === addedBy && c.status === 'pending');
  }
  async update(id: string, change: Partial<Omit<Chemist, 'id'>>, _ctx?: unknown) {
    const i = this.rows.findIndex((c) => c.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...this.rows[i]!, ...change };
    return this.rows[i]!;
  }
}

/** In these fakes, the place a route ends at. */
export const placeOf = (routeId: string) => `p-${routeId}`;

export class FakeTerritory implements TerritoryPort {
  routes = new Map<string, 'active' | 'inactive'>([
    ['route-1', 'active'],
    ['route-2', 'active'],
    ['route-3', 'active'],
    ['route-off', 'inactive'],
  ]);
  /** Where each Route sits: route-1 and route-2 share HQ h1 in zone z1; route-3 is elsewhere. */
  paths = new Map([
    ['route-1', { routeId: 'route-1', routeType: 'HQ' as const, hqId: 'h1', zoneId: 'z1' }],
    ['route-2', { routeId: 'route-2', routeType: 'HQ' as const, hqId: 'h1', zoneId: 'z1' }],
    ['route-3', { routeId: 'route-3', routeType: 'HQ' as const, hqId: 'h2', zoneId: 'z2' }],
  ]);
  async getRoutePath(routeId: string) {
    return this.paths.get(routeId) ?? null;
  }
  async listRouteIdsInScope(scope: { hqId?: string | undefined; zoneId?: string | undefined }) {
    return [...this.paths.values()]
      .filter((p) => (scope.hqId ? p.hqId === scope.hqId : scope.zoneId ? p.zoneId === scope.zoneId : false))
      .map((p) => p.routeId);
  }
  /** The Routes each user currently has. */
  userRoutes = new Map<string, string[]>();
  async getRoute(routeId: string) {
    const status = this.routes.get(routeId);
    return status ? { id: routeId, name: `Route ${routeId}`, hqName: 'Naxalbari', status, toPlaceId: placeOf(routeId) } : null;
  }
  async listRoutesForUser(userId: string) {
    return (this.userRoutes.get(userId) ?? []).map((id) => ({ id, hqId: this.paths.get(id)?.hqId ?? '' }));
  }
  /**
   * Places (2026-11-26): each route `r` ends at place `p-r`, in the route's HQ and with its status; a user's HQ has the places of the routes
   * in `userRoutes`, so the older "holds the route" tests read as "the place is in their HQ".
   */
  async getPlace(placeId: string) {
    const routeId = placeId.startsWith('p-') ? placeId.slice(2) : null;
    const status = routeId ? this.routes.get(routeId) : undefined;
    if (!routeId || !status) return null;
    return { id: placeId, hqId: this.paths.get(routeId)?.hqId ?? 'h1', name: `Place ${routeId}`, type: 'HQ' as const, isHqTown: false, status };
  }
  async getPlaces(placeIds: string[]) {
    return (await Promise.all(placeIds.map((id) => this.getPlace(id)))).filter((p) => p !== null);
  }
  async listPlacesForUser(userId: string) {
    return this.getPlaces((this.userRoutes.get(userId) ?? []).map(placeOf));
  }
  async listPlaceIdsInScope(scope: { hqId?: string | undefined; zoneId?: string | undefined }) {
    return (await this.listRouteIdsInScope(scope)).map(placeOf);
  }
  async anchorRouteForPlace(placeId: string) {
    const routeId = placeId.startsWith('p-') ? placeId.slice(2) : null;
    return routeId && this.routes.get(routeId) === 'active' ? routeId : null;
  }
  /** HQ h1 is in z1, h2 in z2; `h-off` is an inactive HQ of z1 and `z-off` an inactive zone. */
  hqs = new Map<string, { zoneId: string; status: 'active' | 'inactive' }>([
    ['h1', { zoneId: 'z1', status: 'active' }],
    ['h2', { zoneId: 'z2', status: 'active' }],
    ['h-off', { zoneId: 'z1', status: 'inactive' }],
  ]);
  zones = new Map<string, 'active' | 'inactive'>([
    ['z1', 'active'],
    ['z2', 'active'],
    ['z-off', 'inactive'],
  ]);
  async getHq(hqId: string) {
    const hq = this.hqs.get(hqId);
    return hq ? { id: hqId, name: `HQ ${hqId}`, ...hq } : null;
  }
  async getZone(zoneId: string) {
    const status = this.zones.get(zoneId);
    return status ? { id: zoneId, name: `Zone ${zoneId}`, status } : null;
  }
  async listHqIdsInZone(zoneId: string) {
    return [...this.hqs].filter(([, h]) => h.zoneId === zoneId).map(([id]) => id);
  }
}

export class FakeUsers implements UserDirectoryPort {
  rows: DirectoryUser[] = [
    { id: 'admin', name: 'Admin', employeeCode: 'A1', role: 'ADMIN', status: 'active' },
    { id: 'mr1', name: 'Asha MR', employeeCode: 'E1', role: 'FIELD', status: 'active' },
    { id: 'mr2', name: 'Ben MR', employeeCode: 'E2', role: 'FIELD', status: 'active' },
    { id: 'asm', name: 'Chitra ASM', employeeCode: 'E3', role: 'FIELD', status: 'active' },
    { id: 'gone', name: 'Left MR', employeeCode: 'E4', role: 'FIELD', status: 'inactive' },
    { id: 'stranger', name: 'Stranger', employeeCode: 'E5', role: 'FIELD', status: 'active' },
  ];
  /** manager → everyone below them. */
  downline = new Map<string, string[]>([['asm', ['mr1', 'mr2']]]);
  async findUserSummary(id: string) {
    return this.rows.find((u) => u.id === id) ?? null;
  }
  async getUserSummaries(ids: string[]) {
    return this.rows.filter((u) => ids.includes(u.id));
  }
  async getDownline(managerId: string) {
    return this.rows.filter((u) => (this.downline.get(managerId) ?? []).includes(u.id));
  }
  /** user → designation level; anyone not listed is an MR (1). */
  levels = new Map<string, number>([['asm', 2]]);
  async getDesignationLevels(ids: string[]) {
    return ids.map((userId) => ({ userId, level: this.levels.get(userId) ?? 1 }));
  }
  async findUserIdsByName(term: string, options: { restrictTo?: string[]; limit?: number } = {}) {
    const t = term.toLowerCase();
    return this.rows
      .filter((u) => (u.name.toLowerCase().includes(t) || u.employeeCode.toLowerCase().includes(t)) && (!options.restrictTo || options.restrictTo.includes(u.id)))
      .slice(0, options.limit ?? 200)
      .map((u) => u.id);
  }
}

export class FakeChemistAssignments implements ChemistAssignmentRepositoryPort {
  rows: ChemistAssignment[] = [];
  private n = 0;
  async listActiveForChemist(chemistId: string) {
    return this.rows.filter((r) => r.chemistId === chemistId && r.status === 'active');
  }
  async listActiveForChemists(ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.chemistId) && r.status === 'active');
  }
  async listActiveForUsers(ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.userId) && r.status === 'active');
  }
  async listForChemist(chemistId: string) {
    return this.rows.filter((r) => r.chemistId === chemistId).reverse();
  }
  async isAssigned(userId: string, chemistId: string) {
    return this.rows.some((r) => r.userId === userId && r.chemistId === chemistId && r.status === 'active');
  }
  async assign(i: { chemistId: string; userId: string; assignedBy: string }) {
    const existing = this.rows.find((r) => r.userId === i.userId && r.chemistId === i.chemistId && r.status === 'active');
    if (existing) return existing;
    const row: ChemistAssignment = { id: `ca-${++this.n}`, ...i, status: 'active', assignedAt: new Date(), unassignedAt: null, unassignedBy: null };
    this.rows.push(row);
    return row;
  }
  async unassign(chemistId: string, userId: string, by: string) {
    const row = this.rows.find((r) => r.userId === userId && r.chemistId === chemistId && r.status === 'active');
    if (!row) return false;
    Object.assign(row, { status: 'inactive', unassignedAt: new Date(), unassignedBy: by });
    return true;
  }
  async endAllForUser(userId: string, by: string) {
    const mine = this.rows.filter((r) => r.userId === userId && r.status === 'active');
    for (const r of mine) Object.assign(r, { status: 'inactive', unassignedAt: new Date(), unassignedBy: by });
    return mine.length;
  }
}

export class FakeAssignments implements DoctorAssignmentRepositoryPort {
  rows: DoctorAssignment[] = [];
  async findActiveForDoctor(doctorId: string) {
    return this.rows.find((a) => a.doctorId === doctorId && a.status === 'active') ?? null;
  }
  async findActiveForDoctors(doctorIds: string[]) {
    return this.rows.filter((a) => a.status === 'active' && doctorIds.includes(a.doctorId));
  }
  async listActiveForUser(userId: string) {
    return this.rows.filter((a) => a.status === 'active' && a.userId === userId);
  }
  async listForDoctor(doctorId: string) {
    return this.rows.filter((a) => a.doctorId === doctorId).reverse();
  }
  async endActive(doctorId: string, by: string) {
    for (const a of this.rows) if (a.doctorId === doctorId && a.status === 'active') Object.assign(a, { status: 'inactive', unassignedAt: new Date(), unassignedBy: by });
  }
  async create(input: { doctorId: string; userId: string; assignedBy: string }) {
    if (await this.findActiveForDoctor(input.doctorId)) throw new DuplicateRecordError('active assignment');
    const row: DoctorAssignment = { ...input, id: `assignment-${this.rows.length + 1}`, status: 'active', assignedAt: new Date(), unassignedAt: null, unassignedBy: null };
    this.rows.push(row);
    return row;
  }
  async endActiveIfUser(doctorId: string, userId: string, by: string) {
    const a = await this.findActiveForDoctor(doctorId);
    if (a?.userId !== userId) return false;
    await this.endActive(doctorId, by);
    return true;
  }
}

/** A speciality list, with the starter names a test usually wants. */
export class FakeSpecialties implements SpecialtyRepositoryPort {
  rows: Specialty[] = [];
  private nextId = 1;
  constructor(names: string[] = ['General Physician', 'ENT', 'Cardiologist', 'Pediatrician']) {
    for (const name of names) this.rows.push({ id: `sp-${this.nextId++}`, name, status: 'active' });
  }
  async list(f: SpecialtyFilter) {
    const search = f.search?.toLowerCase();
    return paged(this.rows.filter((s) => (!f.status || s.status === f.status) && (!search || s.name.toLowerCase().includes(search))), f);
  }
  // Copies, like a database: a caller holding the old row must not see a later update through it.
  async findById(id: string) {
    const row = this.rows.find((s) => s.id === id);
    return row ? { ...row } : null;
  }
  async findByName(name: string) {
    const row = this.rows.find((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());
    return row ? { ...row } : null;
  }
  async listActive() {
    return this.rows.filter((s) => s.status === 'active').sort((a, b) => a.name.localeCompare(b.name));
  }
  async create(input: { name: string }) {
    if (await this.findByName(input.name)) return null;
    const row: Specialty = { id: `sp-${this.nextId++}`, name: input.name, status: 'active' };
    this.rows.push(row);
    return row;
  }
  async update(id: string, change: { name?: string; status?: 'active' | 'inactive' }) {
    const row = this.rows.find((s) => s.id === id);
    if (!row) return null;
    if (change.name !== undefined) {
      const clash = await this.findByName(change.name);
      if (clash && clash.id !== id) return null;
      row.name = change.name;
    }
    if (change.status) row.status = change.status;
    return { ...row };
  }
  async addMissing(names: string[]) {
    let added = 0;
    for (const n of names) if (await this.create({ name: n })) added += 1;
    return added;
  }
}

export class FakeDoctors implements DoctorRepositoryPort {
  rows: Doctor[] = [];
  constructor(private readonly assignments: FakeAssignments) {}
  async renameSpecialty(from: string, to: string) {
    const hit = this.rows.filter((d) => d.specialty.trim().toLowerCase() === from.trim().toLowerCase());
    for (const d of hit) d.specialty = to;
    return hit.length;
  }
  async list(f: DoctorFilter) {
    const search = f.search?.toLowerCase();
    const assignedIds = f.unassigned ? new Set((await Promise.all(this.rows.map((d) => this.assignments.findActiveForDoctor(d.id)))).flatMap((a) => (a ? [a.doctorId] : []))) : null;
    return paged(
      this.rows.filter(
        (d) =>
          (!f.routeId || d.routeId === f.routeId) &&
          (!f.routeIds || f.routeIds.includes(d.routeId)) &&
          (!f.placeId || d.placeId === f.placeId) &&
          (!f.placeIds || f.placeIds.includes(d.placeId)) &&
          (!f.excludeDoctorIds || !f.excludeDoctorIds.includes(d.id)) &&
          (!f.status || d.status === f.status) &&
          (!f.onlyDoctorIds || f.onlyDoctorIds.includes(d.id)) &&
          (!assignedIds || !assignedIds.has(d.id)) &&
          (!search || d.name.toLowerCase().includes(search) || (f.alsoDoctorIds ?? []).includes(d.id)),
      ),
      f,
    );
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((d) => ids.includes(d.id));
  }
  async findById(id: string) {
    return this.rows.find((d) => d.id === id) ?? null;
  }
  /** A fixture may leave the place out: it is the place of its route in `FakeTerritory` (`p-<routeId>`). */
  async create(input: Omit<Doctor, 'id' | 'placeId'> & { placeId?: string }) {
    const row = { ...input, placeId: input.placeId ?? placeOf(input.routeId), id: `doctor-${this.rows.length + 1}` };
    this.rows.push(row);
    return row;
  }
  /** Check and insert in one synchronous step, like the unique index does in Mongo. */
  async deleteProposed(id: string, _ctx: unknown) {
    const i = this.rows.findIndex((d) => d.id === id && d.status !== 'active');
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async createProposed(input: Omit<Doctor, 'id' | 'placeId'> & { placeId?: string }) {
    if (this.rows.some((d) => d.addedBy === input.addedBy && d.clientRequestId !== null && d.clientRequestId === input.clientRequestId)) throw new DuplicateRecordError('client request');
    const row = { ...input, placeId: input.placeId ?? placeOf(input.routeId), id: `doctor-${this.rows.length + 1}` };
    this.rows.push(row);
    return row;
  }
  async findByPhone(phone: string, excludeId?: string) {
    return this.rows.find((r) => r.id !== excludeId && (r.status === 'pending' || r.status === 'active') && r.phone !== null && samePhoneRegex(phone).test(r.phone)) ?? null;
  }
  async findByClientRequest(addedBy: string, clientRequestId: string) {
    return this.rows.find((d) => d.addedBy === addedBy && d.clientRequestId === clientRequestId) ?? null;
  }
  async update(id: string, change: Partial<Omit<Doctor, 'id'>>) {
    const i = this.rows.findIndex((d) => d.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...this.rows[i]!, ...change };
    return this.rows[i]!;
  }
  async listPendingAdded(addedBy: string) {
    return this.rows.filter((d) => d.addedBy === addedBy && d.status === 'pending');
  }
  async listAdded(addedBy: string, f: PageQuery) {
    return paged(this.rows.filter((d) => d.addedBy === addedBy).reverse(), f);
  }
  async listAssigned(scopes: AssignedScope[], f: Omit<DoctorFilter, 'status' | keyof PageQuery>, page: PageQuery | null) {
    const search = f.search?.toLowerCase();
    const items: AssignedDoctor[] = [];
    for (const d of this.rows) {
      const a = await this.assignments.findActiveForDoctor(d.id);
      const scope = scopes.find((s) => s.userId === a?.userId);
      if (!a || !scope || d.status !== 'active') continue;
      if (scope.placeIds !== null && !scope.placeIds.includes(d.placeId)) continue;
      if (f.routeId && d.routeId !== f.routeId) continue;
      if (f.placeId && d.placeId !== f.placeId) continue;
      if (search && !d.name.toLowerCase().includes(search) && !(f.alsoUserIds ?? []).includes(a.userId)) continue;
      items.push({ ...d, assignedUserId: a.userId });
    }
    items.sort((x, y) => x.name.localeCompare(y.name));
    return { items: page ? items.slice((page.page - 1) * page.pageSize, page.page * page.pageSize) : items, total: items.length };
  }
}

export class FakeConfig implements ConfigReader {
  values = new Map<string, string>([['DOCTOR_VISIBILITY_FOLLOWS_ROUTE', 'true'], ['MANAGER_CAN_ADD_DOCTORS', 'false'], ['MANAGER_CAN_ADD_CHEMISTS', 'false'], ['MANAGERS_CAN_HOLD_OUTLETS', 'false'], ['AUTO_ASSIGN_CHEMIST_ON_APPROVAL', 'true']]);
  async get(key: string) {
    return this.values.get(key) ?? '';
  }
}

export class FakeTransactions implements TransactionRunnerPort {
  async run<T>(fn: (ctx: unknown) => Promise<T>) {
    return fn({});
  }
}

/** Stands in for the approval module: keeps one request per record and lets a test play the deciders. */
export class FakeApprovals implements ApprovalsPort {
  kinds = new Map<string, ApprovalKindDefinition>();
  requests: ApprovalRequest[] = [];
  registerKind(definition: ApprovalKindDefinition) {
    this.kinds.set(definition.kind, definition);
  }
  async submit(input: { kind: string; recordId: string; submitterId: string }) {
    const i = this.requests.findIndex((r) => r.kind === input.kind && r.recordId === input.recordId);
    if (i >= 0) {
      const again = { ...this.requests[i]!, status: 'SUBMITTED' as ApprovalStatus, cycle: this.requests[i]!.cycle + 1 };
      this.requests[i] = again;
      return again;
    }
    const request: ApprovalRequest = {
      id: `request-${this.requests.length + 1}`,
      kind: input.kind,
      recordId: input.recordId,
      submitterId: input.submitterId,
      status: 'SUBMITTED',
      workflow: 'MANAGER_THEN_FINAL',
      cycle: 1,
      submittedAt: new Date(),
      decidedAt: null,
      history: [],
    };
    this.requests.push(request);
    return request;
  }
  async getForRecord(kind: string, recordId: string) {
    return this.requests.find((r) => r.kind === kind && r.recordId === recordId) ?? null;
  }
  async deleteForRecord(kind: string, recordId: string) {
    this.requests = this.requests.filter((r) => !(r.kind === kind && r.recordId === recordId));
  }
  /** Moves the request to `status` and runs the kind's `onStatusChange`, as the approval module would. */
  async decide(kind: string, recordId: string, status: ApprovalStatus, actorId = 'admin') {
    const request = this.requests.find((r) => r.kind === kind && r.recordId === recordId)!;
    const previousStatus = request.status;
    request.status = status;
    request.history.push({ action: 'APPROVE', authority: 'FINAL', actorId, actorRole: 'ADMIN', comment: null, at: new Date(), resultingStatus: status, cycle: request.cycle });
    await this.kinds.get(kind)!.onStatusChange?.(
      { requestId: request.id, kind, recordId, submitterId: request.submitterId, previousStatus, status, action: request.history.at(-1)!, request },
      {},
    );
  }
}

export class FakeDistributors implements DistributorRepositoryPort {
  rows: Distributor[] = [];
  async listActiveAssignedToAny(userIds: string[], f: { search?: string | undefined }, page: { page: number; pageSize: number }) {
    const search = f.search?.toLowerCase();
    return paged(
      this.rows.filter((d) => d.status === 'active' && d.assignedUserIds.some((u) => userIds.includes(u)) && (!search || d.name.toLowerCase().includes(search))).sort((a, b) => a.name.localeCompare(b.name)),
      page,
    );
  }
  async sumOpeningDues() {
    return this.rows.reduce((n, d) => n + d.openingDuesPaise, 0);
  }
  async countAssignee(userId: string) {
    return this.rows.filter((d) => d.assignedUserIds.includes(userId)).length;
  }
  async removeAssignee(userId: string) {
    const hit = this.rows.filter((d) => d.assignedUserIds.includes(userId));
    for (const d of hit) d.assignedUserIds = d.assignedUserIds.filter((u) => u !== userId);
    return hit.length;
  }
  async listActiveForUser(userId: string) {
    return this.rows.filter((d) => d.status === 'active' && d.assignedUserIds.includes(userId));
  }
  async delete(id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((d) => d.id !== id);
    return this.rows.length < before;
  }
  async addDocument(id: string, document: DistributorDocument) {
    const row = this.rows.find((d) => d.id === id);
    if (!row) return null;
    row.documents = [...row.documents, document];
    return row;
  }
  async removeDocument(id: string, documentId: string) {
    const row = this.rows.find((d) => d.id === id);
    const found = row?.documents.find((d) => d.id === documentId) ?? null;
    if (row && found) row.documents = row.documents.filter((d) => d.id !== documentId);
    return found;
  }
  async list(f: DistributorFilter) {
    const search = f.search?.toLowerCase();
    return paged(
      this.rows.filter(
        (d) =>
          (!f.scope || coverageMeets(d, f.scope)) &&
          (!f.assignedUserId || d.assignedUserIds.includes(f.assignedUserId)) &&
          (!f.assignedAny || d.assignedUserIds.some((id) => f.assignedAny!.includes(id))) &&
          (!f.notAssignedTo || !d.assignedUserIds.includes(f.notAssignedTo)) &&
          (!f.status || d.status === f.status) &&
          (!search || d.name.toLowerCase().includes(search) || d.gstNumber.toLowerCase().includes(search) || d.assignedUserIds.some((id) => (f.searchAssignedAny ?? []).includes(id))),
      ),
      f,
    );
  }
  async findById(id: string) {
    return this.rows.find((d) => d.id === id) ?? null;
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.id));
  }
  async listAllActive() {
    return this.rows.filter((r) => r.status === 'active');
  }
  async create(input: Omit<Distributor, 'id' | 'placeIds'> & { placeIds?: string[] }) {
    const row = { ...input, placeIds: input.placeIds ?? [], id: `distributor-${this.rows.length + 1}` };
    this.rows.push(row);
    return row;
  }
  async update(id: string, change: Partial<Omit<Distributor, 'id'>>) {
    const i = this.rows.findIndex((d) => d.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...this.rows[i]!, ...change };
    return this.rows[i]!;
  }
}

export class FakeSampleAllocations implements SampleAllocationRepositoryPort {
  rows: SampleAllocation[] = [];
  async find(doctorId: string, productId: string) {
    return this.rows.find((a) => a.doctorId === doctorId && a.productId === productId) ?? null;
  }
  async findById(id: string) {
    return this.rows.find((a) => a.id === id) ?? null;
  }
  async listForDoctor(doctorId: string) {
    return this.rows.filter((a) => a.doctorId === doctorId);
  }
  async listForDoctors(doctorIds: string[]) {
    return this.rows.filter((a) => doctorIds.includes(a.doctorId));
  }
  async issue(i: { doctorId: string; productId: string; quantity: number; by: string }) {
    const row = await this.find(i.doctorId, i.productId);
    if (row) {
      Object.assign(row, { quantityAllocated: row.quantityAllocated + i.quantity, quantityRemaining: row.quantityRemaining + i.quantity, allocatedBy: i.by });
      return row;
    }
    const created: SampleAllocation = { id: `allocation-${this.rows.length + 1}`, doctorId: i.doctorId, productId: i.productId, quantityAllocated: i.quantity, quantityRemaining: i.quantity, allocatedBy: i.by, allocatedAt: new Date() };
    this.rows.push(created);
    return created;
  }
  async setAllocated(i: { doctorId: string; productId: string; total: number; by: string }) {
    const row = await this.find(i.doctorId, i.productId);
    const given = row ? row.quantityAllocated - row.quantityRemaining : 0;
    if (!row || given > i.total) return null;
    Object.assign(row, { quantityAllocated: i.total, quantityRemaining: i.total - given, allocatedBy: i.by });
    return row;
  }
  async restoreRemaining(id: string, quantity: number) {
    const row = this.rows.find((a) => a.id === id);
    if (row) row.quantityRemaining += quantity;
  }
  /** One synchronous check-and-take, like the conditional update in Mongo. */
  async decrementRemaining(id: string, quantity: number) {
    const row = this.rows.find((a) => a.id === id);
    if (!row || row.quantityRemaining < quantity) return false;
    row.quantityRemaining -= quantity;
    return true;
  }
}

/** The archive: a deleted doctor leaves `FakeDoctors` (and its assignments) and is kept here. */
export class FakeDoctorArchive implements DoctorArchivePort {
  rows = new Map<string, { doctor: Doctor; lastAssignedUserId: string | null; deletedBy: string }>();
  constructor(
    private readonly doctors: FakeDoctors,
    private readonly assignments: FakeAssignments,
  ) {}
  async remove(doctor: Doctor, lastAssignedUserId: string | null, actorId: string) {
    this.rows.set(doctor.id, { doctor: { ...doctor }, lastAssignedUserId, deletedBy: actorId });
    this.assignments.rows = this.assignments.rows.filter((a) => a.doctorId !== doctor.id);
    this.doctors.rows = this.doctors.rows.filter((d) => d.id !== doctor.id);
  }
  async findArchived(id: string) {
    const row = this.rows.get(id);
    return row ? { ...row.doctor, status: 'inactive' as const } : null;
  }
}

/** Other modules' side of a doctor's retirement: counts the test sets, and every `release` it was asked for. */
export class FakeDoctorReferences implements DoctorReferencesPort {
  counts: DoctorReferences = NO_DOCTOR_REFERENCES;
  released: Array<{ doctorId: string; userId: string | null }> = [];
  async count() {
    return this.counts;
  }
  async release(doctorId: string, userId: string | null) {
    this.released.push({ doctorId, userId });
    return 1;
  }
}

export function retirementKit(doctors: FakeDoctors, assignments: FakeAssignments, users: UserDirectoryPort, allocations = new FakeSampleAllocations()) {
  const archive = new FakeDoctorArchive(doctors, assignments);
  const references = new FakeDoctorReferences();
  const retirement = new DoctorRetirement(doctors, assignments, allocations, archive, users, new FakeTransactions());
  retirement.bind(references);
  return { retirement, archive, references, allocations };
}

