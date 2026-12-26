/** What kind of day a From → To is: read by TA/DA (Field Activity) and by the Tour Plan's "Return day" (Planning). */
type RouteType = 'HQ' | 'EX_STATION' | 'OUT_STATION';

/** A place as the From → To rule reads it: whose HQ it is and its type there. */
export interface DayPlace {
  id: string;
  hqId: string;
  type: RouteType;
}

/**
 * A town in another HQ, as the employee's day reads it (2026-11-29): when the route from their HQ town to it is marked Ex-station (or HQ),
 * it is a near town — a day trip there pays like an Ex-station place of their own HQ. Marked Out-station, or no such route: away, as before.
 */
export function asSeenFromHome(place: DayPlace, ownHqId: string, routeFromHomeTown: { routeType: RouteType; status?: string } | null): DayPlace {
  if (place.hqId === ownHqId || !routeFromHomeTown || routeFromHomeTown.status === 'inactive' || routeFromHomeTown.routeType === 'OUT_STATION') return place;
  return { ...place, hqId: ownHqId, type: routeFromHomeTown.routeType };
}

/** What kind of day a From → To is for the employee (decision-log 2026-11-26). */
export type PlaceDayKind = 'DAY_TRIP' | 'AWAY' | 'STAY' | 'RETURN';

/**
 * Away from home, for this employee: a place outside the HQ they are based in, or an out-station place of their own HQ. A manager working
 * in a team member's HQ is always away there.
 */
const isAway = (place: DayPlace, ownHqId: string) => place.hqId !== ownHqId || place.type === 'OUT_STATION';

export function placeDayKind(from: DayPlace, to: DayPlace, ownHqId: string): PlaceDayKind {
  const fromAway = isAway(from, ownHqId);
  const toAway = isAway(to, ownHqId);
  if (toAway) return from.id === to.id ? 'STAY' : 'AWAY';
  return fromAway ? 'RETURN' : 'DAY_TRIP';
}
