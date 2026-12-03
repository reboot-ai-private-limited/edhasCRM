import type { HqRepositoryPort } from '../../domain/hq.repository.port.js';
import type { Place } from '../../domain/place.entity.js';
import type { PlaceRepositoryPort } from '../../domain/place.repository.port.js';
import type { Route } from '../../domain/route.entity.js';
import type { RouteAssignmentRepositoryPort } from '../../domain/routeAssignment.repository.port.js';
import type { RouteRepositoryPort } from '../../domain/route.repository.port.js';
import type { RouteSummary } from '../../domain/routeView.js';
import type { UserHqAssignmentRepositoryPort } from '../../domain/userHqAssignment.repository.port.js';
import { toRouteSummaries } from './routeSummaries.js';

/**
 * Routes are chosen per person (decision-log 2026-11-29, replacing "every route of your HQ" from 2026-11-26): Admin ticks which routes each
 * employee works, out of the routes that touch their HQ (either end, so a route into another HQ's town counts too). A tick counts only
 * while the route is active and still touches the person's HQ, so moving someone to another HQ drops their old routes from use.
 *
 * For a manager's plan the caller passes the manager and everyone below them, so they get their own ticks plus their team's. A day spent in
 * one's own HQ town needs no route and is always open. TA/DA always reads the one main HQ.
 */
export class ListRoutesForUsersUseCase {
  constructor(
    private readonly userHqs: UserHqAssignmentRepositoryPort,
    private readonly routes: RouteRepositoryPort,
    private readonly places: PlaceRepositoryPort,
    private readonly hqs: HqRepositoryPort,
    private readonly assignments: RouteAssignmentRepositoryPort,
  ) {}

  async execute(userIds: string[]): Promise<RouteSummary[]> {
    const byUser = await this.byUser(userIds);
    const routes = new Map([...byUser.values()].flat().map((r) => [r.id, r]));
    return (await toRouteSummaries(this.hqs, [...routes.values()])).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Each person's usable ticked routes. */
  async byUser(userIds: string[]): Promise<Map<string, Route[]>> {
    const ids = [...new Set(userIds)];
    const out = new Map<string, Route[]>(ids.map((id) => [id, []]));
    if (ids.length === 0) return out;
    const [homes, ticks] = await Promise.all([this.userHqs.findActiveForUsers(ids), this.assignments.listActiveForUsers(ids)]);
    const homeOf = new Map(homes.map((a) => [a.userId, a.hqId]));
    const routes = new Map((await this.routes.findByIds([...new Set(ticks.map((t) => t.routeId))])).filter((r) => r.status === 'active').map((r) => [r.id, r]));
    const hqsOf = await this.endHqs([...routes.values()]);
    for (const t of ticks) {
      const route = routes.get(t.routeId);
      const home = homeOf.get(t.userId);
      if (!route || !home || !hqsOf.get(route.id)?.has(home)) continue;
      out.get(t.userId)?.push(route);
    }
    return out;
  }

  /**
   * Each person's places (2026-11-29): their HQ town, and both ends of every route ticked for them. What their Tour Plan's From and To
   * offer, where they may add a doctor, and what "serves where they work" reads.
   */
  async placesByUser(userIds: string[]): Promise<Map<string, Place[]>> {
    const ids = [...new Set(userIds)];
    const [homes, routes] = await Promise.all([this.userHqs.findActiveForUsers(ids), this.byUser(ids)]);
    const homeOf = new Map(homes.map((a) => [a.userId, a.hqId]));
    const towns = new Map(
      await Promise.all([...new Set(homes.map((a) => a.hqId))].map(async (hqId) => [hqId, await this.places.findHqTown(hqId)] as const)),
    );
    const wanted = new Map<string, Set<string>>();
    for (const id of ids) {
      const set = new Set<string>();
      const town = towns.get(homeOf.get(id) ?? '');
      if (town) set.add(town.id);
      for (const r of routes.get(id) ?? []) for (const p of [r.fromPlaceId, r.toPlaceId]) if (p) set.add(p);
      wanted.set(id, set);
    }
    const all = new Map((await this.places.findByIds([...new Set([...wanted.values()].flatMap((s) => [...s]))])).filter((p) => p.status === 'active').map((p) => [p.id, p]));
    return new Map(ids.map((id) => [id, [...(wanted.get(id) ?? [])].map((p) => all.get(p)).filter((p): p is Place => p !== undefined)]));
  }

  /** Who works each of these routes now: everyone it is ticked for (and still usable for), as `{ routeId, userId }` pairs. */
  async holders(routeIds: string[]): Promise<Array<{ routeId: string; userId: string }>> {
    const ticks = await this.assignments.listActiveForRoutes(routeIds);
    const usable = await this.byUser([...new Set(ticks.map((t) => t.userId))]);
    return ticks.filter((t) => usable.get(t.userId)?.some((r) => r.id === t.routeId)).map((t) => ({ routeId: t.routeId, userId: t.userId }));
  }

  /** The HQs at each route's two ends (a route not yet on places: its own HQ). */
  private async endHqs(routes: Route[]): Promise<Map<string, Set<string>>> {
    const placeIds = [...new Set(routes.flatMap((r) => [r.fromPlaceId, r.toPlaceId]).filter((id): id is string => id !== null))];
    const placeHq = new Map((await this.places.findByIds(placeIds)).map((p) => [p.id, p.hqId]));
    return new Map(
      routes.map((r) => [
        r.id,
        new Set(r.fromPlaceId ? [placeHq.get(r.fromPlaceId), placeHq.get(r.toPlaceId ?? '')].filter((h): h is string => !!h) : [r.hqId]),
      ]),
    );
  }
}

/** The active routes ticked for one employee: Planning's route picker, the doctor rules and the phone's snapshot. */
export class ListRoutesForUserUseCase {
  constructor(private readonly forUsers: ListRoutesForUsersUseCase) {}

  execute(userId: string): Promise<RouteSummary[]> {
    return this.forUsers.execute([userId]);
  }
}
