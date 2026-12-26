import type { TerritoryPort } from '../domain/territory.port.js';

/**
 * "HQ · Town" for the approvals list (2026-12-10): where a new doctor or chemist sits. Places replaced routes, so no route is named;
 * a town that is not the HQ's own town carries its type, e.g. "KOLKATA · BARASAT (Ex-station)". `null` when the place is unknown.
 */
const TYPE_TEXT = { HQ: '', EX_STATION: ' (Ex-station)', OUT_STATION: ' (Out-station)' } as const;

export async function placeLine(territory: Pick<TerritoryPort, 'getPlace' | 'getHq'>, placeId: string): Promise<string | null> {
  const place = await territory.getPlace(placeId);
  if (!place) return null;
  const hq = await territory.getHq(place.hqId);
  const town = `${place.name}${place.isHqTown ? '' : TYPE_TEXT[place.type]}`;
  return hq ? (place.isHqTown ? hq.name : `${hq.name} · ${town}`) : town;
}
