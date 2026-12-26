import type { PlaceRow, TerritorySnapshot } from '@/types/sync';

import { apiGet } from './api';

/** Where a day from a place can go: along a typed route (with its km), or staying there. */
export type Destination = { place: PlaceRow; routeId: string | null; distanceKm: string | null; stay: boolean; routeType?: PlaceRow['type'] | null; home?: boolean; fromHome?: boolean; canChangeReturnDay?: boolean };

/**
 * From → To for your own plan, offline (decision-log 2026-11-26): from the cached `territory` pull, staying at From plus every place of your HQ a
 * typed route reaches from it. No route, not offered.
 */
export function destinationsOffline(territory: TerritorySnapshot | null | undefined, fromPlaceId: string): Destination[] {
  const places = new Map((territory?.places ?? []).map((p) => [p.id, p]));
  const from = places.get(fromPlaceId);
  if (!from) return [];
  const out: Destination[] = [];
  for (const r of territory?.routes ?? []) {
    const other = r.fromPlaceId === fromPlaceId ? r.toPlaceId : r.toPlaceId === fromPlaceId ? r.fromPlaceId : null;
    const place = other && other !== fromPlaceId ? places.get(other) : undefined;
    // Offline every place is one of your own HQ's, so you are away only at an Out-station one.
    if (place) out.push({ place, routeId: r.id, distanceKm: r.distanceKm, stay: false, routeType: r.routeType, home: place.type !== 'OUT_STATION', fromHome: from.type !== 'OUT_STATION' });
  }
  return [{ place: from, routeId: null, distanceKm: null, stay: true }, ...out.sort((a, b) => a.place.name.localeCompare(b.place.name))];
}

/** A manager's plan, or someone else's being edited: the places it can go to (their HQ, and their team's), from the server. */
export const listPlanPlaces = (userId?: string) => apiGet<PlaceRow[]>(`/planning/places${userId ? `?userId=${userId}` : ''}`, { auth: true });

export const listDestinations = (fromPlaceId: string, userId?: string) =>
  apiGet<Destination[]>(`/planning/destinations?fromPlaceId=${fromPlaceId}${userId ? `&userId=${userId}` : ''}`, { auth: true });

/** Names for places seen so far (the cached ones and every list fetched), so a day can show "Siliguri → Naxalbari" offline. */
const known = new Map<string, PlaceRow>();
export function rememberPlaces(places: readonly PlaceRow[]): void {
  for (const p of places) known.set(p.id, p);
}
/** Names the server sent with a plan day (`fromPlaceName` / `toPlaceName`), for places outside this phone's own HQ. */
const knownNames = new Map<string, string>();
type NamedDay = { fromPlaceId?: string | null; toPlaceId?: string | null; fromPlaceName?: string | null; toPlaceName?: string | null; returnDay?: boolean | null; workAt?: 'FROM' | 'TO' | null };
export function rememberPlaceNames(day: NamedDay): void {
  if (day.fromPlaceId && day.fromPlaceName) knownNames.set(day.fromPlaceId, day.fromPlaceName);
  if (day.toPlaceId && day.toPlaceName) knownNames.set(day.toPlaceId, day.toPlaceName);
}
export const placeName = (id: string | null | undefined, territory?: TerritorySnapshot | null): string | null => {
  if (!id) return null;
  return known.get(id)?.name ?? knownNames.get(id) ?? territory?.places?.find((p) => p.id === id)?.name ?? null;
};

/**
 * Where a day goes, in words: "Siliguri → Naxalbari", or just "Naxalbari" for a day spent there. `null` for a day with no places (older
 * days, meetings) or whose place names this phone hasn't seen yet (an older server sends no names with the day).
 */
export function dayWhere(day: NamedDay, territory?: TerritorySnapshot | null): string | null {
  if (!day.fromPlaceId || !day.toPlaceId) return null;
  // Remember the cached places and the names the day came with, so a plain text summary elsewhere can name them too.
  if (territory?.places) rememberPlaces(territory.places);
  rememberPlaceNames(day);
  const from = placeName(day.fromPlaceId, territory);
  const to = placeName(day.toPlaceId, territory);
  if (!to) return null;
  if (day.fromPlaceId === day.toPlaceId) return to;
  const marked = day.returnDay == null ? '' : ` · Return day: ${day.returnDay ? 'Yes' : 'No'}`;
  const worked = day.workAt === 'FROM' ? (from ?? 'Start') : to;
  return `${from ?? 'Start'} → ${to} · Working at ${worked}${marked}`;
}

/**
 * The place a doctor or chemist sits on (2026-11-27: added by place). A draft saved by an older version, or an older server's record,
 * may carry only a route: its To place is used.
 */
export function outletPlaceId(record: { placeId?: string | null; routeId?: string | null }, territory?: TerritorySnapshot | null): string | null {
  if (record.placeId) return record.placeId;
  const route = record.routeId ? territory?.routes.find((r) => r.id === record.routeId) : undefined;
  return route?.toPlaceId ?? null;
}
