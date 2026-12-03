'use client';

import { useQuery } from '@tanstack/react-query';
import { routeTicksApi, type HqRouteTicksDto } from '@/lib/api/endpoints/territory';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

/** The HQ's routes, the people based there and which routes each works (2026-11-29). */
export function useHqRouteTicks(hqId: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.routes.ticksHq(hqId),
      fetch: (token, signal) => routeTicksApi.forHq(token, hqId, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** One person's routes to tick (their HQ's) and their ticks; `null` with no HQ. */
export function useUserRouteTicks(userId: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.routes.ticksUser(userId),
      fetch: (token, signal) => routeTicksApi.forUser(token, userId, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** Saves exactly these routes for one person. Everything under `routes.all` reloads (their route list, the grid, team HQs). */
export function useSetRouteTicks(onDone?: () => void) {
  return useApiMutation<{ userId: string; routeIds: string[] }, HqRouteTicksDto>({
    call: (token, { userId, routeIds }) => routeTicksApi.set(token, userId, routeIds),
    invalidates: [keys.routes.all()],
    successMessage: 'Routes saved.',
    ...(onDone && { onSuccess: onDone }),
  });
}
