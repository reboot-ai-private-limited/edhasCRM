import { Types, type ClientSession } from 'mongoose';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import { buildPaginatedResult, toSkipLimit, type PaginatedResult } from '@/shared/http/pagination.js';
import type { Chemist } from '../domain/chemist.entity.js';
import type { ChemistFilter, ChemistRepositoryPort } from '../domain/chemist.repository.port.js';
import { DuplicateRecordError } from '../domain/duplicateRecord.error.js';
import type { PageQuery } from '../domain/masterStatus.js';
import { ChemistModel, type ChemistDoc } from './chemist.schema.js';
import { samePhoneRegex } from '../domain/phone.js';
import { escapeRegex, isDuplicateKey } from './mongoHelpers.js';

const toChemist = (doc: ChemistDoc & { _id: unknown }): Chemist => ({
  id: String(doc._id),
  placeId: doc.placeId ? String(doc.placeId) : '',
  routeId: String(doc.routeId),
  name: doc.name,
  address: doc.address,
  phone: doc.phone ?? null,
  location: doc.latitude === null || doc.longitude === null ? null : { latitude: doc.latitude, longitude: doc.longitude },
  capturedLocation:
    doc.capturedLatitude == null || doc.capturedLongitude == null ? null : { latitude: doc.capturedLatitude, longitude: doc.capturedLongitude },
  status: doc.status,
  addedBy: doc.addedBy ? String(doc.addedBy) : null,
  clientRequestId: doc.clientRequestId ?? null,
  approvedAt: doc.approvedAt ?? null,
});

/** Domain `location` ↔ the two stored columns. */
const toColumns = (change: Partial<Omit<Chemist, 'id'>>): Record<string, unknown> => {
  const { location, capturedLocation, routeId, placeId, addedBy, ...rest } = change;
  return {
    ...rest,
    ...(routeId !== undefined && { routeId: new Types.ObjectId(routeId) }),
    ...(placeId !== undefined && { placeId: placeId ? new Types.ObjectId(placeId) : null }),
    ...(addedBy !== undefined && { addedBy: addedBy === null ? null : new Types.ObjectId(addedBy) }),
    ...(location !== undefined && { latitude: location?.latitude ?? null, longitude: location?.longitude ?? null }),
    ...(capturedLocation !== undefined && {
      capturedLatitude: capturedLocation?.latitude ?? null,
      capturedLongitude: capturedLocation?.longitude ?? null,
    }),
  };
};

export class MongoChemistAdapter implements ChemistRepositoryPort {
  async list(filter: ChemistFilter): Promise<PaginatedResult<Chemist>> {
    const query: Record<string, unknown> = {};
    if (filter.routeId) query['routeId'] = new Types.ObjectId(filter.routeId);
    if (filter.routeIds) query['routeId'] = { $in: filter.routeIds.map((id) => new Types.ObjectId(id)) };
    if (filter.placeId) query['placeId'] = new Types.ObjectId(filter.placeId);
    if (filter.placeIds) query['placeId'] = { $in: filter.placeIds.map((id) => new Types.ObjectId(id)) };
    if (filter.excludeIds?.length) query['_id'] = { $nin: filter.excludeIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) };
    if (filter.status) query['status'] = filter.status;
    if (filter.search) {
      const byName = { name: new RegExp(escapeRegex(filter.search), 'i') };
      const also = (filter.alsoIds ?? []).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
      if (also.length > 0) query['$or'] = [byName, { _id: { $in: also } }];
      else Object.assign(query, byName);
    }
    const [docs, total] = await Promise.all([
      ChemistModel.find(query).sort({ name: 1, _id: 1 }).skip(toSkipLimit(filter).skip).limit(filter.pageSize).lean(),
      ChemistModel.countDocuments(query),
    ]);
    return buildPaginatedResult(docs.map(toChemist), total, filter);
  }

  async listActiveOnRoutes(routeIds: string[]): Promise<Chemist[]> {
    if (routeIds.length === 0) return [];
    const docs = await ChemistModel.find({ routeId: { $in: routeIds.map((id) => new Types.ObjectId(id)) }, status: 'active' }).sort({ name: 1, _id: 1 }).lean();
    return docs.map(toChemist);
  }

  async listActiveAmong(ids: string[], filter: { search?: string | undefined; routeId?: string | undefined; placeId?: string | undefined; alsoIds?: string[] | undefined }, page: PageQuery): Promise<PaginatedResult<Chemist>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return buildPaginatedResult([], 0, page);
    const query: Record<string, unknown> = { _id: { $in: valid.map((id) => new Types.ObjectId(id)) }, status: 'active' };
    if (filter.routeId) query['routeId'] = new Types.ObjectId(filter.routeId);
    if (filter.placeId) query['placeId'] = new Types.ObjectId(filter.placeId);
    if (filter.search) {
      const byName = { name: new RegExp(escapeRegex(filter.search), 'i') };
      const also = (filter.alsoIds ?? []).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
      query['$or'] = also.length > 0 ? [byName, { _id: { $in: also } }] : [byName];
    }
    const [docs, total] = await Promise.all([
      ChemistModel.find(query).sort({ name: 1, _id: 1 }).skip(toSkipLimit(page).skip).limit(page.pageSize).lean(),
      ChemistModel.countDocuments(query),
    ]);
    return buildPaginatedResult(docs.map(toChemist), total, page);
  }

  async listAllActive(): Promise<Chemist[]> {
    return (await ChemistModel.find({ status: 'active' }).sort({ name: 1, _id: 1 }).lean()).map(toChemist);
  }

  async findByIds(ids: string[]): Promise<Chemist[]> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return (await ChemistModel.find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } }).lean()).map(toChemist);
  }

  async findById(id: string, ctx?: TransactionContext): Promise<Chemist | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await ChemistModel.findById(id, null, ctx !== undefined ? { session: ctx as ClientSession } : {}).lean();
    return doc ? toChemist(doc) : null;
  }

  async create(input: Omit<Chemist, 'id'>): Promise<Chemist> {
    const doc = await ChemistModel.create(toColumns(input));
    return toChemist(doc.toObject());
  }

  async deleteProposed(id: string, ctx: TransactionContext): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    return (await ChemistModel.deleteOne({ _id: id, status: { $ne: 'active' } }, { session: ctx as ClientSession })).deletedCount === 1;
  }
  async createProposed(input: Omit<Chemist, 'id'>, ctx: TransactionContext): Promise<Chemist> {
    try {
      const [doc] = await ChemistModel.create([toColumns(input)], { session: ctx as ClientSession });
      return toChemist(doc!.toObject());
    } catch (err) {
      if (isDuplicateKey(err)) throw new DuplicateRecordError('client request');
      throw err;
    }
  }

  async findByPhone(phone: string, excludeId?: string): Promise<Chemist | null> {
    const doc = await ChemistModel.findOne({
      phone: samePhoneRegex(phone),
      status: { $in: ['pending', 'active'] },
      ...(excludeId !== undefined && Types.ObjectId.isValid(excludeId) && { _id: { $ne: new Types.ObjectId(excludeId) } }),
    }).lean();
    return doc ? toChemist(doc) : null;
  }

  async findByClientRequest(addedBy: string, clientRequestId: string): Promise<Chemist | null> {
    const doc = await ChemistModel.findOne({ addedBy: new Types.ObjectId(addedBy), clientRequestId }).lean();
    return doc ? toChemist(doc) : null;
  }

  async listPendingAdded(addedBy: string): Promise<Chemist[]> {
    const docs = await ChemistModel.find({ addedBy: new Types.ObjectId(addedBy), status: 'pending' }).sort({ _id: 1 }).lean();
    return docs.map(toChemist);
  }

  async listAdded(addedBy: string, page: PageQuery): Promise<PaginatedResult<Chemist>> {
    const query = { addedBy: new Types.ObjectId(addedBy) };
    const [docs, total] = await Promise.all([
      ChemistModel.find(query).sort({ _id: -1 }).skip(toSkipLimit(page).skip).limit(page.pageSize).lean(),
      ChemistModel.countDocuments(query),
    ]);
    return buildPaginatedResult(docs.map(toChemist), total, page);
  }

  async update(id: string, change: Partial<Omit<Chemist, 'id'>>, ctx?: TransactionContext): Promise<Chemist | null> {
    const doc = await ChemistModel.findByIdAndUpdate(id, toColumns(change), {
      new: true,
      ...(ctx !== undefined && { session: ctx as ClientSession }),
    }).lean();
    return doc ? toChemist(doc) : null;
  }
}
