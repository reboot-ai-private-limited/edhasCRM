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
