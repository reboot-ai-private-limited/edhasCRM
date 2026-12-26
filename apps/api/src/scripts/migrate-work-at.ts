import { writeFileSync, readFileSync } from 'node:fs';
import mongoose, { Types } from 'mongoose';
import { env } from '@/config/env.js';
import { logger } from '@/shared/logging/logger.js';
import type { DayPlace } from '@/modules/field-activity/application/taDaCalculator.js';
import { planDailyWorkAt, planMonthlyWorkAt, unsetOf, type WorkAtBackup, type WorkAtChange, type WorkAtOwner } from './workAtMigration.js';

/**
 * One-off, idempotent (decision 2026-12-04): gives every saved Tour Plan / Daily Plan day between two different places a `workAt` (and an Out-station one a `returnDay`) — `FROM` on
 * a return (the day TA/DA reads as From away, To not), `TO` on any other — so doctors, chemists and "Works with" follow the place worked at.
 * Only adds the field: places, doctors, status, approvals and amounts are untouched, and a day that already has a choice is skipped.
 *
 *   pnpm --filter @edhas/api migrate:work-at                     dry run — counts and a doctor-mismatch report, changes nothing
 *   pnpm --filter @edhas/api migrate:work-at -- --apply          writes a backup file first, then the field
 *   pnpm --filter @edhas/api migrate:work-at -- --restore FILE   removes exactly what that backup says was added
 *
 * Take a `mongodump` as well before applying (docs/manual_deploy.md), and try it on a copy of the data first.
 */
async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const restoreAt = process.argv.indexOf('--restore');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  try {
    if (restoreAt !== -1) return await restore(db, process.argv[restoreAt + 1]);
    logger.info({ database: db.databaseName, mode: apply ? 'APPLY' : 'dry run' }, 'work-at migration');

    const places = new Map<string, DayPlace & { isHqTown: boolean }>();
    for (const p of await db.collection('places').find({}, { projection: { hqId: 1, type: 1, isHqTown: 1 } }).toArray()) {
      places.set(String(p._id), { id: String(p._id), hqId: String(p.hqId), type: p.type, isHqTown: p.isHqTown === true });
    }
    const hqTown = new Map([...places.values()].filter((p) => p.isHqTown).map((p) => [p.hqId, p.id]));
    const routes = (await db.collection('routes').find({ fromPlaceId: { $ne: null } }, { projection: { fromPlaceId: 1, toPlaceId: 1, type: 1, status: 1 } }).toArray()).map((r) => ({
      id: String(r._id),      a: String(r.fromPlaceId), b: String(r.toPlaceId), routeType: r.type as DayPlace['type'], status: String(r.status),
    }));
    const hqOf = new Map<string, string>(
      (await db.collection('userhqassignments').find({ status: 'active' }, { projection: { userId: 1, hqId: 1 } }).toArray()).map((a) => [String(a.userId), String(a.hqId)]),
    );
    const owners = new Map<string, WorkAtOwner | null>();
    const ownerOf = (userId: string): WorkAtOwner | null => {
      if (owners.has(userId)) return owners.get(userId)!;
      const ownHqId = hqOf.get(userId);
      const town = ownHqId ? hqTown.get(ownHqId) : undefined;
      const owner: WorkAtOwner | null = ownHqId
        ? { ownHqId, isOutStationRoute: (routeId) => routes.some((r) => r.id === routeId && r.routeType === 'OUT_STATION'), place: (id) => places.get(id), routeFromHomeTown: (id) => (town ? (routes.find((r) => (r.a === town && r.b === id) || (r.a === id && r.b === town)) ?? null) : null) }
        : null;
      owners.set(userId, owner);
      return owner;
    };

    const changes: WorkAtChange[] = [];
    let noHq = 0;
    for (const doc of await db.collection('monthlyplans').find({}).toArray()) {
      const owner = ownerOf(String(doc.userId));
      if (!owner) { noHq++; continue; }
      const change = planMonthlyWorkAt(doc, owner);
      if (change) changes.push(change);
    }
    const dailyChanges: WorkAtChange[] = [];
    for (const doc of await db.collection('dailyplans').find({}).toArray()) {
      const owner = ownerOf(String(doc.userId));
      if (!owner) { noHq++; continue; }
      const change = planDailyWorkAt(doc, owner);
      if (change) { changes.push(change); dailyChanges.push(change); }
    }

    // Report only: days that now work at From but still list doctors from elsewhere — they stay as they are, and are refused with
    // "update the day in your Tour Plan" until the MR changes them.
    const fromDays = dailyChanges.filter((c) => c.set['workAt'] === 'FROM').map((c) => c.id);
    const mismatched: Array<{ plan: string; date: string; doctors: number }> = [];
    if (fromDays.length > 0) {
      const plans = await db.collection('dailyplans').find({ _id: { $in: fromDays.map((id) => new Types.ObjectId(id)) } }, { projection: { planDate: 1, fromPlaceId: 1, doctors: 1 } }).toArray();
      const docIds = [...new Set(plans.flatMap((p) => ((p.doctors as Array<{ doctorId: Types.ObjectId }>) ?? []).map((d) => d.doctorId)))];
      const placeOfDoctor = new Map((await db.collection('doctors').find({ _id: { $in: docIds } }, { projection: { placeId: 1 } }).toArray()).map((d) => [String(d._id), str(d.placeId)]));
      for (const p of plans) {
        const off = ((p.doctors as Array<{ doctorId: Types.ObjectId }>) ?? []).filter((d) => placeOfDoctor.get(String(d.doctorId)) !== str(p.fromPlaceId)).length;
        if (off > 0) mismatched.push({ plan: String(p._id), date: String(p.planDate), doctors: off });
      }
    }

    const count = (v: 'FROM' | 'TO') => changes.reduce((n, c) => n + Object.values(c.set).filter((x) => x === v).length, 0);
    logger.info(
      { documents: changes.length, monthlyDocuments: changes.length - dailyChanges.length, dailyDocuments: dailyChanges.length, daysSetFrom: count('FROM'), daysSetTo: count('TO'), daysGivenReturnDay: changes.reduce((n, c) => n + Object.values(c.set).filter((x) => typeof x === 'boolean').length, 0), plansOfPeopleWithNoHq: noHq, dailyPlansListingDoctorsElsewhere: mismatched.length, sample: mismatched.slice(0, 20) },
      apply ? 'applying' : 'dry run only — repeat with --apply',
    );
    if (!apply || changes.length === 0) return;

    const file = `plan-workat-backup-${Date.now()}.json`;
    const backup: WorkAtBackup = { createdAt: new Date().toISOString(), database: db.databaseName, changes };
    writeFileSync(file, JSON.stringify(backup, null, 2));
    logger.info({ file }, 'backup written — keep it; `--restore` undoes exactly this');
    for (const c of changes) await db.collection(c.collection).updateOne({ _id: new Types.ObjectId(c.id) }, { $set: c.set });
    logger.info({ documents: changes.length }, 'done');
  } finally {
    await mongoose.disconnect();
  }
}

const str = (v: unknown): string | null => (v == null ? null : String(v));

async function restore(db: NonNullable<typeof mongoose.connection.db>, file: string | undefined): Promise<void> {
  if (!file) throw new Error('Give the backup file: --restore plan-workat-backup-….json');
  const backup = JSON.parse(readFileSync(file, 'utf8')) as WorkAtBackup;
  if (backup.database !== db.databaseName) throw new Error(`That backup is of "${backup.database}", this is "${db.databaseName}". Nothing changed.`);
  for (const c of backup.changes) await db.collection(c.collection).updateOne({ _id: new Types.ObjectId(c.id) }, { $unset: unsetOf(c) });
  logger.info({ documents: backup.changes.length, file }, 'restored: the work-at choices it added are removed');
}

main().catch((err: unknown) => {
  logger.error({ err }, 'work-at migration failed');
  process.exit(1);
});
