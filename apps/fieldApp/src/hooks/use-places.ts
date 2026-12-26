import { useMemo } from 'react';

import { useCurrentUser } from '@/hooks/use-current-user';
import { listPlanPlaces, outletPlaceId, placeName, rememberPlaces } from '@/lib/places';
import { useCachedSource } from '@/offline/cache';
import { useCachedFetch } from '@/offline/cached-fetch';
import type { PlaceRow, TerritorySnapshot } from '@/types/sync';

const none = async (): Promise<PlaceRow[]> => [];

/**
 * The places this employee deals with, and the place of a doctor, chemist or distributor by name (2026-12-08): rows say where someone
 * sits, never a route's name. The phone's own HQ places, plus — for a manager — the places of their team's HQs, kept for offline.
 */
export function usePlaces() {
  const { isManager } = useCurrentUser();
  const territory = useCachedSource<TerritorySnapshot>('territory');
  const team = useCachedFetch<PlaceRow[]>(isManager ? 'plan-places' : 'plan-places:none', isManager ? listPlanPlaces : none);
  return useMemo(() => {
    const places = [...new Map([...(territory.data?.places ?? []), ...(team.data ?? [])].map((p) => [p.id, p])).values()];
    rememberPlaces(places);
    return {
      places,
      /** `null` when the record has no place, or one this phone hasn't heard of. */
      whereOf: (record: { placeId?: string | null; routeId?: string | null } | null | undefined): string | null =>
        record ? placeName(outletPlaceId(record, territory.data), territory.data) : null,
      placeIdOf: (record: { placeId?: string | null; routeId?: string | null }) => outletPlaceId(record, territory.data),
    };
  }, [territory.data, team.data]);
}
