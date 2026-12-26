type Tickable = { id: string; needsRouteIds?: string[] };

/** An onward route can be ticked only along with one of the out-station routes that reach its town. */
export const canTick = (route: Tickable, ticked: string[]) => !route.needsRouteIds || route.needsRouteIds.some((id) => ticked.includes(id));

/** Ticks or unticks one route, dropping onward routes that lose their way there. */
export function toggleTick(routes: Tickable[], ticked: string[], routeId: string): string[] {
  const next = ticked.includes(routeId) ? ticked.filter((x) => x !== routeId) : [...ticked, routeId];
  return next.filter((id) => canTick(routes.find((r) => r.id === id) ?? { id }, next));
}

/** "Tick all" means the HQ's own routes: onward routes are picked one by one, and any already ticked stay. */
export const tickAll = (routes: Tickable[], ticked: string[]) => [...new Set([...ticked, ...routes.filter((r) => !r.needsRouteIds).map((r) => r.id)])];
export const allTicked = (routes: Tickable[], ticked: string[]) => routes.every((r) => !!r.needsRouteIds || ticked.includes(r.id));
