import type { DayPlaces } from '@/shared/pay/placeDay.js';
import type { RouteDirectoryPort } from '../domain/routeDirectory.port.js';

type PlacedDay = { fromPlaceId?: string | null | undefined; toPlaceId?: string | null | undefined };
export type PlaceNames = { fromPlaceName: string | null; toPlaceName: string | null };

/**
 * Looks up the places named on a plan's days once (2026-11-30), so each day can carry `fromPlaceName` / `toPlaceName`: the phone then
 * says "Siliguri" for a day spent at one place even when that place is not among its own cached ones (a manager's team HQ, another
 * person's plan). A day spent at one place has no route, so without the name it had nothing to show but its working type.
 */
export async function makePlaceNamer(
  routes: RouteDirectoryPort,
  days: PlacedDay[],
): Promise<(day: PlacedDay) => PlaceNames> {
  const ids = [
    ...new Set(
      days.flatMap((d) => [d.fromPlaceId, d.toPlaceId]).filter((id): id is string => Boolean(id)),
    ),
  ];
  const names = new Map(
    ids.length > 0 && routes.getPlaces
      ? (await routes.getPlaces(ids)).map((p) => [p.id, p.name])
      : [],
  );
  return (day) => ({
    fromPlaceName: (day.fromPlaceId && names.get(day.fromPlaceId)) || null,
    toPlaceName: (day.toPlaceId && names.get(day.toPlaceId)) || null,
  });
}

/** Adds `places` (both names, which end is worked at, return day) to days read by other modules; `null` for a day without two named places. */
export async function withDayPlaces<T extends PlacedDay & { workAt?: 'FROM' | 'TO' | null | undefined; returnDay?: boolean | null | undefined }>(routes: RouteDirectoryPort, days: T[]): Promise<Array<T & { places: DayPlaces | null }>> {
  const namesOf = await makePlaceNamer(routes, days);
  return days.map((d) => {
    const { fromPlaceName, toPlaceName } = namesOf(d);
    const places = d.fromPlaceId && d.toPlaceId && fromPlaceName && toPlaceName ? { fromPlaceId: d.fromPlaceId, toPlaceId: d.toPlaceId, fromPlaceName, toPlaceName, workAt: d.workAt ?? null, returnDay: d.returnDay ?? null } : null;
    return { ...d, places };
  });
}
