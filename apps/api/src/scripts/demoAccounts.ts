import bcrypt from 'bcrypt';
import type mongoose from 'mongoose';
import { logger } from '@/shared/logging/logger.js';
import { DoctorAssignmentModel } from '@/modules/field-master-data/infrastructure/doctorAssignment.schema.js';
import { DoctorModel } from '@/modules/field-master-data/infrastructure/doctor.schema.js';
import { ChemistModel } from '@/modules/field-master-data/infrastructure/chemist.schema.js';
import { ChemistAssignmentModel } from '@/modules/field-master-data/infrastructure/chemistAssignment.schema.js';
import { DistributorModel } from '@/modules/field-master-data/infrastructure/distributor.schema.js';
import { PlaceModel } from '@/modules/territory/infrastructure/place.schema.js';
import { pairKeyOf } from '@/modules/territory/domain/place.entity.js';
import { DesignationModel } from '@/modules/identity/infrastructure/designation.schema.js';
import { EmployeeProfileModel } from '@/modules/identity/infrastructure/employeeProfile.schema.js';
import { PayBandModel } from '@/modules/identity/infrastructure/payBand.schema.js';
import { RoleModel } from '@/modules/identity/infrastructure/role.schema.js';
import { UserModel } from '@/modules/identity/infrastructure/user.schema.js';
import { HqModel } from '@/modules/territory/infrastructure/hq.schema.js';
import { RouteAssignmentModel } from '@/modules/territory/infrastructure/routeAssignment.schema.js';
import { RouteModel } from '@/modules/territory/infrastructure/route.schema.js';
import { UserHqAssignmentModel } from '@/modules/territory/infrastructure/userHqAssignment.schema.js';
import { ZoneModel } from '@/modules/territory/infrastructure/zone.schema.js';

/**
 * The Google Play reviewer's demo Manager: DEMOMGR (an ASM) with three field employees under them (DEMOMR1-3), on a
 * demo zone, HQ, two places and the route between them, with a few doctors, chemists and one distributor. Login skips the device-approval step for demo accounts, so the reviewer is not stopped at
 * "waiting for Admin approval". Safe to run in production; the demo users carry `isDemo`, so payroll, attendance and the
 * daily jobs leave them out, and the account cannot be deleted.
 *
 *   DEMO_MANAGER_PASSWORD='…' pnpm --filter @edhas/api seed:demo-manager            create; if already there, adds only missing users
 *
 * DEMOMR1 is the reviewer's login, DEMOMR2 is for our internal testing, DEMOMR3 is the one the reviewer deletes. Demo
 * accounts can be deleted (Play tests deletion); the same password is reused when restoring them.
 *   DEMO_MANAGER_PASSWORD='…' pnpm --filter @edhas/api seed:demo-manager -- --reset-password
 *   pnpm --filter @edhas/api seed:demo-manager -- --remove                          delete every demo record again
 *
 * The password is read from the environment and never written down.
 */
const CODES = { manager: 'DEMOMGR', mrs: ['DEMOMR1', 'DEMOMR2', 'DEMOMR3'] } as const;
const ZONE = 'DEMO Zone';
const HQ = 'DEMO HQ';
/** The place the demo doctors and chemists are in; the day's route runs from the HQ town to it (Places, 2026-11-26). */
const DESTINATION = 'DEMO Market';
const ROUTE = `${HQ} to ${DESTINATION}`;
const DISTRIBUTOR = 'DEMO Pharma Distributors';
const CHEMISTS = ['DEMO Medical Hall', 'DEMO Seva Pharmacy', 'DEMO Care Chemist'] as const;
const PLACE = { label: 'Siliguri, West Bengal', latitude: 26.7271, longitude: 88.3953, placeId: 'demo-place-siliguri' };
const DOCTORS = [
  ['DEMO Dr. A. Sen', 'General Physician', 'MBBS'],
  ['DEMO Dr. R. Gurung', 'Paediatrician', 'MD'],
  ['DEMO Dr. S. Roy', 'Cardiologist', 'DM'],
  ['DEMO Dr. P. Thapa', 'Dermatologist', 'MD'],
  ['DEMO Dr. M. Das', 'Gynaecologist', 'MS'],
  ['DEMO Dr. K. Basnet', 'Orthopaedic', 'MS'],
] as const;

const keyOf = (s: string) => s.trim().toLowerCase();

interface Ctx {
  passwordHash: string;
  field: { _id: mongoose.Types.ObjectId };
  payBand: { _id: mongoose.Types.ObjectId } | null;
  hq: { _id: mongoose.Types.ObjectId };
  zone: { _id: mongoose.Types.ObjectId };
  route: { _id: mongoose.Types.ObjectId };
  admin: { _id: mongoose.Types.ObjectId };
  now: Date;
}

async function makeUser(
  c: Ctx,
  employeeCode: string,
  name: string,
  designationId: mongoose.Types.ObjectId,
  managerId: mongoose.Types.ObjectId | null,
) {
  const { passwordHash, field, payBand, hq, zone, route, admin, now } = c;
    const user = await UserModel.create({
      employeeCode,
      name,
      email: null,
      phone: null,
      status: 'active',
      roleId: field._id,
      passwordHash,
      lastLoginAt: null,
      isBlocked: false,
      isDemo: true,
    });
    await EmployeeProfileModel.create({
      userId: user._id,
      designationId,
      payBandId: payBand?._id ?? null,
      managerId,
      dateOfJoining: new Date('2025-04-01T00:00:00.000Z'),
      hqId: hq._id,
      zoneId: zone._id,
      // Every detail an Active field employee needs (2026-11-28): without them the next profile save turns the account Pending,
      // and a pending person drops out of team lists, reports and payroll.
      mobileNumber: '9000000000',
      guardianName: null,
      dateOfBirth: new Date('1990-01-15T00:00:00.000Z'),
      address: { line1: 'Demo address', line2: null, district: 'Darjeeling', state: 'West Bengal', pincode: '734001', country: 'India' },
      qualification: null,
      bankDetails: { bankName: 'DEMO Bank', ifsc: 'DEMO0000001', accountNumber: '999900000000', accountHolderName: user.name, branchName: 'Siliguri' },
      documents: [],
    });
    await UserHqAssignmentModel.create({ userId: user._id, hqId: hq._id, status: 'active', assignedAt: now, assignedBy: admin._id, unassignedAt: null, unassignedBy: null });
    await RouteAssignmentModel.create({ routeId: route._id, userId: user._id, status: 'active', assignedAt: now, assignedBy: admin._id, unassignedAt: null, unassignedBy: null });
    return user;
}

/** Adds any demo MR that is missing (e.g. DEMOMR3) to the existing demo manager; existing users are left untouched. */
async function topUp(passwordHash: string): Promise<void> {
  const manager = await UserModel.findOne({ employeeCode: CODES.manager, isDemo: true }).lean();
  const [field, mr, payBand, zone, adminRole] = await Promise.all([
    RoleModel.findOne({ name: 'FIELD' }).lean(),
    DesignationModel.findOne({ name: 'MR' }).lean(),
    PayBandModel.findOne({}).lean(),
    ZoneModel.findOne({ nameKey: keyOf(ZONE) }).lean(),
    RoleModel.findOne({ name: 'ADMIN' }).lean(),
  ]);
  const hq = zone ? await HqModel.findOne({ zoneId: zone._id, nameKey: keyOf(HQ) }).lean() : null;
  const route = hq ? await RouteModel.findOne({ hqId: hq._id, nameKey: keyOf(ROUTE) }).lean() : null;
  const admin = adminRole ? await UserModel.findOne({ roleId: adminRole._id }).lean() : null;
  if (!manager || !field || !mr || !zone || !hq || !route || !admin) {
    logger.info('demo data is already there but incomplete — use --remove to start again');
    return;
  }
  const ctx: Ctx = { passwordHash, field, payBand, hq, zone, route, admin, now: new Date() };
  const added: string[] = [];
  for (const [i, code] of CODES.mrs.entries()) {
    if (await UserModel.findOne({ employeeCode: code }, { _id: 1 }).lean()) continue;
    await makeUser(ctx, code, `Demo MR ${['One', 'Two', 'Three'][i]}`, mr._id, manager._id);
    added.push(code);
  }
  logger.info({ added }, added.length ? 'missing demo users added' : 'demo data is already there — use --remove to start again, or --reset-password');
}

export async function removeDemoAccounts(): Promise<void> {
  const users = await UserModel.find({ employeeCode: { $in: [CODES.manager, ...CODES.mrs] }, isDemo: true }, { _id: 1 }).lean();
  const ids = users.map((u) => u._id);
  const zone = await ZoneModel.findOne({ nameKey: keyOf(ZONE) }).lean();
  const hqs = zone ? await HqModel.find({ zoneId: zone._id }, { _id: 1 }).lean() : [];
  const routes = await RouteModel.find({ hqId: { $in: hqs.map((h) => h._id) } }, { _id: 1 }).lean();
  const doctors = await DoctorModel.find({ routeId: { $in: routes.map((r) => r._id) }, name: /^DEMO / }, { _id: 1 }).lean();
  const routeIds = routes.map((r) => r._id);
  const chemists = await ChemistModel.find({ routeId: { $in: routeIds }, name: /^DEMO / }, { _id: 1 }).lean();
  const out = {
    chemistAssignments: (await ChemistAssignmentModel.deleteMany({ chemistId: { $in: chemists.map((c) => c._id) } })).deletedCount,
    chemists: (await ChemistModel.deleteMany({ _id: { $in: chemists.map((c) => c._id) } })).deletedCount,
    distributors: (await DistributorModel.deleteMany({ name: DISTRIBUTOR, routeIds: { $in: routeIds } })).deletedCount,
    places: (await PlaceModel.deleteMany({ hqId: { $in: hqs.map((h) => h._id) } })).deletedCount,
    doctorAssignments: (await DoctorAssignmentModel.deleteMany({ doctorId: { $in: doctors.map((d) => d._id) } })).deletedCount,
    doctors: (await DoctorModel.deleteMany({ _id: { $in: doctors.map((d) => d._id) } })).deletedCount,
    routeAssignments: (await RouteAssignmentModel.deleteMany({ userId: { $in: ids } })).deletedCount,
    hqAssignments: (await UserHqAssignmentModel.deleteMany({ userId: { $in: ids } })).deletedCount,
    routes: (await RouteModel.deleteMany({ _id: { $in: routes.map((r) => r._id) } })).deletedCount,
    hqs: (await HqModel.deleteMany({ _id: { $in: hqs.map((h) => h._id) } })).deletedCount,
    zones: zone ? (await ZoneModel.deleteOne({ _id: zone._id })).deletedCount : 0,
    profiles: (await EmployeeProfileModel.deleteMany({ userId: { $in: ids } })).deletedCount,
    users: (await UserModel.deleteMany({ _id: { $in: ids } })).deletedCount,
  };
  logger.info(out, 'demo data removed');
}

/** Creates the demo accounts (or tops them up). The caller owns the database connection. */
export async function seedDemoAccounts(password: string | undefined, opts: { resetPassword: boolean }): Promise<void> {
  if (!password || Buffer.byteLength(password) < 8 || Buffer.byteLength(password) > 72) {
    throw new Error('Set DEMO_MANAGER_PASSWORD (8 to 72 bytes) in the environment.');
  }
  const passwordHash = await bcrypt.hash(password, 12);

  const existing = await UserModel.findOne({ employeeCode: CODES.manager });
  if (existing) {
    if (!existing.isDemo) throw new Error(`${CODES.manager} exists but is not a demo account; refusing to touch it.`);
    if (opts.resetPassword) {
      await UserModel.updateMany({ employeeCode: { $in: [CODES.manager, ...CODES.mrs] }, isDemo: true }, { passwordHash });
      logger.info('demo passwords reset');
    } else {
      await topUp(passwordHash);
    }
    return;
  }

  const [field, asm, mr, payBand] = await Promise.all([
    RoleModel.findOne({ name: 'FIELD' }).lean(),
    DesignationModel.findOne({ name: 'ASM' }).lean(),
    DesignationModel.findOne({ name: 'MR' }).lean(),
    PayBandModel.findOne({}).lean(),
  ]);
  if (!field) throw new Error('No FIELD role: run the main seed first.');
  if (!asm || !mr) throw new Error('The ASM and MR designations are missing: create them in the portal first.');
  const admin = await UserModel.findOne({ roleId: (await RoleModel.findOne({ name: 'ADMIN' }).lean())?._id }).lean();
  if (!admin) throw new Error('No Admin exists: run the main seed first.');

  const now = new Date();
  const zone = await ZoneModel.create({ name: ZONE, nameKey: keyOf(ZONE), status: 'active' });
  const hq = await HqModel.create({ zoneId: zone._id, name: HQ, nameKey: keyOf(HQ), status: 'active' });
  const town = await PlaceModel.create({ hqId: hq._id, name: HQ, nameKey: keyOf(HQ), type: 'HQ', isHqTown: true, status: 'active' });
  const market = await PlaceModel.create({ hqId: hq._id, name: DESTINATION, nameKey: keyOf(DESTINATION), type: 'HQ', isHqTown: false, status: 'active' });
  const route = await RouteModel.create({
    hqId: hq._id,
    name: ROUTE,
    nameKey: keyOf(ROUTE),
    type: 'HQ',
    typeSource: 'MANUAL',
    destinationName: DESTINATION,
    distanceKm: '8',
    taPerKmRateOverridePaise: null,
    fromPlaceId: town._id,
    toPlaceId: market._id,
    pairKey: pairKeyOf(String(town._id), String(market._id)),
    status: 'active',
  });

  const ctx: Ctx = { passwordHash, field, payBand, hq, zone, route, admin, now };
  const manager = await makeUser(ctx, CODES.manager, 'Demo Manager', asm._id, null);
  const mrs = [await makeUser(ctx, CODES.mrs[0], 'Demo MR One', mr._id, manager._id), await makeUser(ctx, CODES.mrs[1], 'Demo MR Two', mr._id, manager._id), await makeUser(ctx, CODES.mrs[2], 'Demo MR Three', mr._id, manager._id)];

  for (const [i, [name, specialty, qualification]] of DOCTORS.entries()) {
    const doctor = await DoctorModel.create({
      routeId: route._id,
      placeId: market._id,
      name,
      address: 'Hill Cart Road, Siliguri',
      email: null,
      clinicName: `${name.slice(5)} Clinic`,
      phone: '9000000000',
      specialty,
      qualification,
      dateOfBirth: null,
      anniversary: null,
      visitFrequency: 2,
      latitude: PLACE.latitude + i * 0.002,
      longitude: PLACE.longitude + i * 0.002,
      capturedLatitude: null,
      capturedLongitude: null,
      status: 'active',
      addedBy: admin._id,
      clientRequestId: null,
      approvedAt: now,
    });
    await DoctorAssignmentModel.create({ doctorId: doctor._id, userId: mrs[i % 2]!._id, status: 'active', assignedAt: now, assignedBy: admin._id, unassignedAt: null, unassignedBy: null });
  }

  for (const [i, name] of CHEMISTS.entries()) {
    const at = { latitude: PLACE.latitude + i * 0.002, longitude: PLACE.longitude - i * 0.002 };
    const chemist = await ChemistModel.create({ routeId: route._id, placeId: market._id, name, address: 'Hill Cart Road, Siliguri', phone: '9000000000', ...at, capturedLatitude: null, capturedLongitude: null, status: 'active', addedBy: admin._id, clientRequestId: null, approvedAt: now });
    await ChemistAssignmentModel.create({ chemistId: chemist._id, userId: mrs[i % 2]!._id, status: 'active', assignedAt: now, assignedBy: admin._id, unassignedAt: null, unassignedBy: null });
  }
  await DistributorModel.create({ name: DISTRIBUTOR, routeIds: [route._id], placeIds: [market._id], hqIds: [hq._id], zoneIds: [zone._id], assignedUserIds: mrs.map((m) => m._id), address: 'Hill Cart Road, Siliguri', gstNumber: '19DEMO0000D1Z5', contactPerson: 'Demo Contact', mobile: '9000000000', latitude: PLACE.latitude, longitude: PLACE.longitude, openingDuesPaise: 0, status: 'active' });

  logger.info({ manager: CODES.manager, mrs: CODES.mrs, doctors: DOCTORS.length, chemists: CHEMISTS.length }, 'demo data created');
}
