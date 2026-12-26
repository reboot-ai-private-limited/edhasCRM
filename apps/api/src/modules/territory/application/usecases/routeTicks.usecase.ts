import { AppError } from '@/shared/errors/AppError.js';
import type { HqRepositoryPort } from '../../domain/hq.repository.port.js';
import { outStationBases } from '../../domain/onwardRoutes.js';
import type { Place } from '../../domain/place.entity.js';
import type { PlaceRepositoryPort } from '../../domain/place.repository.port.js';
import type { Route, RouteType } from '../../domain/route.entity.js';
import type { RouteAssignmentRepositoryPort } from '../../domain/routeAssignment.repository.port.js';
import type { RouteRepositoryPort } from '../../domain/route.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { UserHqAssignmentRepositoryPort } from '../../domain/userHqAssignment.repository.port.js';

/** The doctors each person holds, by place: what the "can't reach" warning reads (bound from Field Master Data). */
export type HeldDoctorsPort = (userIds: string[]) => Promise<Array<{ userId: string; placeId: string }>>;

export interface TickRoute {
  id: string;
  name: string;
  type: RouteType;
  distanceKm: string | null;
  fromPlaceId: string | null;
  toPlaceId: string | null;
  /** The other HQ's name when the route goes into another HQ, else `null`. */
  otherHqName: string | null;
  /** Onward routes only: the town it starts from, and the routes of which one must be ticked with it. */
  onwardFrom?: string;
  needsRouteIds?: string[];
}

export interface TickPerson {
  userId: string;
  employeeCode: string;
  name: string;
  status: 'active' | 'pending' | 'inactive';
  routeIds: string[];
  /** Places where they hold doctors that neither their HQ town nor any ticked route reaches. */
  unreachable: Array<{ placeId: string; placeName: string; doctors: number }>;
}

export interface HqRouteTicks {
  hqId: string;
  hqName: string;
  hqTownId: string | null;
  routes: TickRoute[];
  people: TickPerson[];
}

/**
 * Which routes each person works (decision-log 2026-11-29): Admin ticks them, per person, out of the active routes that touch the person's
 * HQ — plus onward routes from a town reached by a ticked Out-station route (2026-12-08). Stored as route assignments, so every tick and untick is kept as history.
 */
export class RouteTicksUseCase {
  private heldDoctors: HeldDoctorsPort = async () => [];

  constructor(
    private readonly hqs: HqRepositoryPort,
    private readonly places: PlaceRepositoryPort,
    private readonly routes: RouteRepositoryPort,
    private readonly userHqs: UserHqAssignmentRepositoryPort,
    private readonly assignments: RouteAssignmentRepositoryPort,
    private readonly users: UserDirectoryPort,
  ) {}

  bindHeldDoctors(port: HeldDoctorsPort): void {
    this.heldDoctors = port;
  }

  /** The grid for one HQ: its routes, the people based there and what is ticked for each. */
  async forHq(hqId: string): Promise<HqRouteTicks> {
    const hq = await this.hqs.findById(hqId);
    if (!hq) throw AppError.notFound('No such HQ.');
    const based = await this.userHqs.listActiveInHqs([hqId]);
    return this.build(hqId, hq.name, based.map((b) => b.userId));
  }

  /** One person's row: their HQ's routes and their ticks. An employee with no HQ has nothing to tick. */
  async forUser(userId: string): Promise<HqRouteTicks | null> {
    const home = await this.userHqs.findActive(userId);
    if (!home) return null;
    const hq = await this.hqs.findById(home.hqId);
    return hq ? this.build(hq.id, hq.name, [userId]) : null;
  }

  /** Sets exactly these routes for the person: new ticks are added, the rest end (kept as history). */
  async set(userId: string, routeIds: string[], actorId: string): Promise<HqRouteTicks> {
    const user = await this.users.findUserSummary(userId);
    if (!user) throw AppError.notFound('No such employee.');
    if (user.role !== 'FIELD') throw AppError.badRequest('Only field employees work routes.', { field: 'userId' });
    if (user.status === 'inactive') throw AppError.conflict('That employee is inactive.', { field: 'userId' });
    const home = await this.userHqs.findActive(userId);
    if (!home) throw AppError.conflict('Set this employee’s HQ first.', { field: 'routeIds' });

    const wanted = [...new Set(routeIds)];
    const touching = await this.routesTouching(home.hqId);
    const onward = await this.onwardRoutes(home.hqId, touching);
    const allowed = new Set([...touching.map((r) => r.id), ...onward.filter((o) => o.needs.some((id) => wanted.includes(id))).map((o) => o.route.id)]);
    const stray = wanted.filter((id) => !allowed.has(id));
    if (stray.length > 0) throw AppError.badRequest('Only active routes that touch the employee’s HQ, or start from an out-station town they have a ticked route to, can be ticked.', { field: 'routeIds', routeIds: stray });

    const current = await this.assignments.listActiveForUser(userId);
    for (const a of current) if (!wanted.includes(a.routeId)) await this.assignments.deactivate(a.id, actorId);
    const have = new Set(current.map((a) => a.routeId));
    for (const routeId of wanted) if (!have.has(routeId)) await this.assignments.create({ routeId, userId, assignedBy: actorId });
    const result = await this.forUser(userId);
    if (!result) throw AppError.internal('INTERNAL', { reason: 'USER_HQ_VANISHED', userId });
    return result;
  }

  private async routesTouching(hqId: string): Promise<Route[]> {
    return (await this.routes.list({ touchingHqId: hqId, status: 'active', page: 1, pageSize: 100_000 })).items;
  }

  /** The active routes that don't touch the HQ but start from a town an Out-station route of the HQ reaches, with those routes. */
  private async onwardRoutes(hqId: string, touching: Route[]): Promise<Array<{ route: Route; baseId: string; needs: string[] }>> {
    const ends = [...new Set(touching.flatMap((r) => [r.fromPlaceId, r.toPlaceId]).filter((id): id is string => id !== null))];
    const hqOfPlace = new Map((await this.places.findByIds(ends)).map((p) => [p.id, p.hqId]));
    const found = new Map<string, { route: Route; baseId: string; needs: string[] }>();
    const own = new Set(touching.map((r) => r.id));
    for (const [baseId, needs] of outStationBases(touching, hqId, hqOfPlace)) {
      for (const route of await this.routes.listTouchingPlace(baseId)) {
        if (route.status !== 'active' || own.has(route.id)) continue;
        const had = found.get(route.id);
        found.set(route.id, { route, baseId: had?.baseId ?? baseId, needs: [...(had?.needs ?? []), ...needs] });
      }
    }
    return [...found.values()];
  }

  private async build(hqId: string, hqName: string, userIds: string[]): Promise<HqRouteTicks> {
    const [touching, town, ticks, held, people] = await Promise.all([
      this.routesTouching(hqId),
      this.places.findHqTown(hqId),
      this.assignments.listActiveForUsers(userIds),
      this.heldDoctors(userIds),
      Promise.all(userIds.map((id) => this.users.findUserSummary(id))),
    ]);
    const onward = await this.onwardRoutes(hqId, touching);
    const onwardOf = new Map(onward.map((o) => [o.route.id, o]));
    const routes = [...touching, ...onward.map((o) => o.route)];
    const ends = [...new Set(routes.flatMap((r) => [r.fromPlaceId, r.toPlaceId]).filter((id): id is string => id !== null))];
    const placeIds = [...new Set([...ends, ...held.map((h) => h.placeId)])];
    const placeOf = new Map((await this.places.findByIds(placeIds)).map((p): [string, Place] => [p.id, p]));
    const otherHqIds = [...new Set([...placeOf.values()].map((p) => p.hqId).filter((h) => h !== hqId))];
    const otherHqName = new Map((await this.hqs.findByIds(otherHqIds)).map((h) => [h.id, h.name]));
    const usable = new Map(routes.map((r) => [r.id, r]));

    const tickRoutes: TickRoute[] = routes
      .map((r) => {
        const other = [r.fromPlaceId, r.toPlaceId].map((id) => placeOf.get(id ?? '')).find((p) => p && p.hqId !== hqId);
        const via = onwardOf.get(r.id);
        return {
          id: r.id,
          name: r.name,
          type: r.type,
          distanceKm: r.distanceKm,
          fromPlaceId: r.fromPlaceId,
          toPlaceId: r.toPlaceId,
          otherHqName: other ? (otherHqName.get(other.hqId) ?? '') : null,
          ...(via && { onwardFrom: placeOf.get(via.baseId)?.name ?? '', needsRouteIds: via.needs }),
        };
      })
      .sort((a, b) => Number(!!a.needsRouteIds) - Number(!!b.needsRouteIds) || Number(a.otherHqName !== null) - Number(b.otherHqName !== null) || a.name.localeCompare(b.name));

    const rows: TickPerson[] = [];
    userIds.forEach((userId, i) => {
      const u = people[i];
      if (!u || u.status === 'inactive') return;
      const listed = ticks.filter((t) => t.userId === userId && usable.has(t.routeId)).map((t) => t.routeId);
      const mine = listed.filter((id) => onwardOf.get(id)?.needs.some((n) => listed.includes(n)) ?? true);
      const reached = new Set<string>(town ? [town.id] : []);
      for (const id of mine) for (const p of [usable.get(id)?.fromPlaceId, usable.get(id)?.toPlaceId]) if (p) reached.add(p);
      const missing = new Map<string, number>();
      for (const h of held) if (h.userId === userId && !reached.has(h.placeId)) missing.set(h.placeId, (missing.get(h.placeId) ?? 0) + 1);
      rows.push({
        userId,
        employeeCode: u.employeeCode,
        name: u.name,
        status: u.status,
        routeIds: mine,
        unreachable: [...missing].map(([placeId, doctors]) => ({ placeId, placeName: placeOf.get(placeId)?.name ?? 'Unknown place', doctors })).sort((a, b) => b.doctors - a.doctors),
      });
    });
    rows.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
    return { hqId, hqName, hqTownId: town?.id ?? null, routes: tickRoutes, people: rows };
  }
}
