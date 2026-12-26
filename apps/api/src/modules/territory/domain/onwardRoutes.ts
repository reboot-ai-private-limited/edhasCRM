import type { Route } from './route.entity.js';

/**
 * Onward routes (decision-log 2026-12-08): a person who works an Out-station route from their HQ into another HQ's town may also be ticked
 * for the routes that start there. The "bases" are those far towns: place id → the person's routes that reach it. One hop only.
 */
export function outStationBases(homeRoutes: Route[], homeHqId: string, hqOfPlace: ReadonlyMap<string, string>): Map<string, string[]> {
  const bases = new Map<string, string[]>();
  for (const r of homeRoutes) {
    if (r.type !== 'OUT_STATION') continue;
    for (const placeId of [r.fromPlaceId, r.toPlaceId]) {
      const hq = placeId ? hqOfPlace.get(placeId) : undefined;
      if (placeId && hq && hq !== homeHqId) bases.set(placeId, [...(bases.get(placeId) ?? []), r.id]);
    }
  }
  return bases;
}
