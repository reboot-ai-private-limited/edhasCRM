import { z } from 'zod';
import { paiseSchema } from '@/shared/money/paise.js';
import { paginationQuerySchema } from '@/shared/http/pagination.js';
import { ROUTE_TYPES } from '../domain/route.entity.js';
import { TERRITORY_STATUSES } from '../domain/territoryStatus.js';

/** Checked here so a malformed id is a 400, not a Mongoose CastError surfacing as a 500. */
const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id.');

/** Trimmed, inner whitespace collapsed — so "Siliguri  HQ" can't sit beside "Siliguri HQ". */
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .transform((value) => value.replace(/\s+/g, ' '));

export const territoryIdParamsSchema = z.object({ id: objectIdSchema });

const listQuerySchema = paginationQuerySchema.omit({ sortBy: true }).extend({
  status: z.enum(TERRITORY_STATUSES).optional(),
});

export const createZoneBodySchema = z.object({ name: nameSchema });
export const updateZoneBodySchema = z
  .object({ name: nameSchema, status: z.enum(TERRITORY_STATUSES) })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update.');
export const listZonesQuerySchema = listQuerySchema;

export const createHqBodySchema = z.object({ zoneId: objectIdSchema, name: nameSchema });
export const updateHqBodySchema = z
  .object({ name: nameSchema, status: z.enum(TERRITORY_STATUSES) })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update.');
export const listHqsQuerySchema = listQuerySchema.extend({ zoneId: objectIdSchema.optional() });

/** Non-negative, up to 2 decimal places — what `Decimal128` stores losslessly (as `PayBand`). */
const decimalSchema = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Must be a number with up to 2 decimal places.');

/** Typed by Admin: more than 0, up to 2 decimal places. */
const distanceKmSchema = decimalSchema.refine((value) => Number(value) > 0, 'Must be greater than 0.');

const routeTaSchema = {
  /** Paise per km (₹7.50 = 750). */
  taPerKmRateOverridePaise: paiseSchema.nullable().optional(),
  /** A fixed TA for a day on this route (a bus fare), paise: paid as typed, never doubled or capped. */
  taFixedPaise: paiseSchema.nullable().optional(),
};
const oneTaChoice = (body: { taPerKmRateOverridePaise?: number | null | undefined; taFixedPaise?: number | null | undefined }) =>
  body.taPerKmRateOverridePaise == null || body.taFixedPaise == null;
const ONE_TA_CHOICE = { message: 'Choose either a rate per km or a fixed amount, not both.', path: ['taFixedPaise'] };

/** Place ↔ Place (decision-log 2026-11-26), or the older "<HQ> to <destination>" form, which becomes HQ town ↔ a place of that name. */
export const createRouteBodySchema = z
  .union([
    z.object({
      fromPlaceId: objectIdSchema,
      toPlaceId: objectIdSchema,
      /** Typed by Admin, one way: more than 0, up to 2 decimals. */
      distanceKm: distanceKmSchema,
      /** Only for a route between two HQs (2026-11-29): Ex- or Out-station; left out, Out-station. */
      type: z.enum(ROUTE_TYPES).optional(),
      ...routeTaSchema,
    }),
    z.object({
      hqId: objectIdSchema,
      destinationName: nameSchema,
      distanceKm: distanceKmSchema,
      /** Left out: the new place's type follows the km. */
      type: z.enum(ROUTE_TYPES).optional(),
      ...routeTaSchema,
    }),
  ])
  .refine(oneTaChoice, ONE_TA_CHOICE);
export const updateRouteBodySchema = z
  .object({
    destinationName: nameSchema,
    distanceKm: distanceKmSchema,
    type: z.enum(ROUTE_TYPES),
    /** `AUTO`: hand the type back to the km. Choosing a `type` makes it MANUAL. */
    typeSource: z.literal('AUTO'),
    status: z.enum(TERRITORY_STATUSES),
    /** `null` clears the override, falling back to the MR's PayBand rate. Setting it clears `taFixedPaise`. */
    taPerKmRateOverridePaise: paiseSchema.nullable(),
    /** `null` clears it. Setting it clears `taPerKmRateOverridePaise`. */
    taFixedPaise: paiseSchema.nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update.')
  .refine(oneTaChoice, ONE_TA_CHOICE);
export const listRoutesQuerySchema = listQuerySchema.extend({
  hqId: objectIdSchema.optional(),
  zoneId: objectIdSchema.optional(),
  type: z.enum(ROUTE_TYPES).optional(),
  /** Routes with this place at either end. */
  placeId: objectIdSchema.optional(),
  /** Routes with either end at a place of this HQ. */
  touchingHqId: objectIdSchema.optional(),
});

export const createPlaceBodySchema = z
  .object({
    hqId: objectIdSchema,
    name: nameSchema,
    type: z.enum(ROUTE_TYPES),
    /** Required (2026-11-27): the one-way km from the HQ town; the route the place is planned by is made with it. */
    distanceKm: distanceKmSchema,
    ...routeTaSchema,
  })
  .refine(oneTaChoice, ONE_TA_CHOICE);
export const updatePlaceBodySchema = z
  .object({ name: nameSchema, type: z.enum(ROUTE_TYPES), status: z.enum(TERRITORY_STATUSES) })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update.');
export const listPlacesQuerySchema = listQuerySchema.extend({
  hqId: objectIdSchema.optional(),
  zoneId: objectIdSchema.optional(),
  type: z.enum(ROUTE_TYPES).optional(),
  /** `true`: only places with no active route to their HQ town (what still needs a km). */
  missingHqTownRoute: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const searchPlacesQuerySchema = z.object({ q: z.string().trim().min(2).max(200) });

export const assignRouteBodySchema = z.object({ userId: objectIdSchema });
export const teamHqParamsSchema = z.object({ hqId: objectIdSchema });
export const teamRoutesQuerySchema = paginationQuerySchema.omit({ sortBy: true, sortOrder: true });
export const userIdParamsSchema = z.object({ userId: objectIdSchema });
export const setUserHqBodySchema = z.object({ hqId: objectIdSchema });
export const setManagerCoverageBodySchema = z.object({ hqIds: z.array(objectIdSchema).max(200).default([]), zoneIds: z.array(objectIdSchema).max(50).default([]) });
export const extendManagerTerritoryBodySchema = z.object({
  hqIds: z.array(objectIdSchema).max(200).default([]),
  zoneIds: z.array(objectIdSchema).max(50).default([]),
  routeIds: z.array(objectIdSchema).max(2000).default([]),
});
export const managerCandidatesQuerySchema = z.object({
  /** The employee's designation level (MR 1 … NSM 5): only managers above it are listed. */
  level: z.coerce.number().int().min(1).max(5),
  hqId: objectIdSchema.optional(),
  search: z.string().trim().max(100).optional(),
  /** The employee being edited, left out of their own list. */
  excludeUserId: objectIdSchema.optional(),
});
export const routeAssignmentParamsSchema = z.object({ id: objectIdSchema, userId: objectIdSchema });
export const listRouteAssignmentsQuerySchema = z.object({ status: z.enum(TERRITORY_STATUSES).optional() });
