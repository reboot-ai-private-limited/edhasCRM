import { z } from 'zod';
import { DEFAULT_LATE_GRANT_DURATION, LATE_GRANT_DURATIONS } from '@/shared/time/lateGrantDuration.js';
import { calendarDateSchema, calendarMonthSchema } from '@/shared/time/calendarSchemas.js';
import { DAY_KINDS, PLAN_KINDS, WORKING_TYPES, WORK_AT } from '../domain/plan.js';

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id.');

export const planDateSchema = calendarDateSchema;
export const planMonthSchema = calendarMonthSchema;

export const planIdParamsSchema = z.object({ id: objectIdSchema });

/** One employee's plan for one month, when the caller knows who and when but not the plan's id. */
export const userMonthParamsSchema = z.object({ userId: objectIdSchema, month: planMonthSchema });

export const planDaySchema = z.object({
  workingType: z.enum(WORKING_TYPES),
  workWith: z.array(objectIdSchema).max(20).default([]),
  /** Sent by an older client (the phone) instead of From and To; a single route there means its two places. */
  routeIds: z.array(objectIdSchema).max(20).default([]),
  /** Where a field day starts and ends (2026-11-26); the server finds the typed route between them. */
  fromPlaceId: objectIdSchema.nullish().transform((v) => v ?? null),
  toPlaceId: objectIdSchema.nullish().transform((v) => v ?? null),
  /** Which end the person works at (2026-12-04); absent or null means the To place. */
  workAt: z.enum(WORK_AT).nullish().transform((v) => v ?? null),
  returnDay: z.boolean().nullish().transform((v) => v ?? null),
  remarks: z.string().trim().max(1000).nullish().transform((v) => v || null),
});


/** The doctors to call on a day (the route stays the Monthly Plan's). */
export const setDailyPlanDoctorsBodySchema = z.object({
  planDate: planDateSchema,
  doctorIds: z.array(objectIdSchema).max(500),
});

/**
 * The owner's own change to their day: working type, who they work with and the doctors. Routes and remarks are not sent: the routes
 * follow the type (and, for a manager, the people they work with) and the remarks are the Monthly Plan's. A day that isn't field work
 * or a doctor campaign sends no doctors.
 */
export const setDailyPlanBodySchema = z.object({
  planDate: planDateSchema,
  workingType: z.enum(WORKING_TYPES),
  workWith: z.array(objectIdSchema).max(20).default([]),
  doctorIds: z.array(objectIdSchema).max(500).default([]),
  /** A manager's: which of the day's approved routes it covers; omitted = all of them. An MR's are fixed and this is ignored. */
  routeIds: z.array(objectIdSchema).max(50).optional(),
});

/** `userIds` is a comma-separated list of team members' ids. */
export const teamSuggestQuerySchema = z.object({
  date: planDateSchema,
  userIds: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(objectIdSchema).min(1).max(20)),
});

/** A manager's route picker: the routes held by anyone below them, HQ first. */
export const teamRoutesQuerySchema = z.object({
  hqId: z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id.').optional(),
  search: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

/** `routeIds` is a comma-separated list of the day's chosen routes. */
export const routeOptionsQuerySchema = z.object({
  date: planDateSchema,
  routeIds: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(objectIdSchema).min(1).max(50)),
});


/** Whose plan the pickers are for: left out, the caller's own (2026-11-26). */
/** `GET /planning/daily/work-with-options`. */
export const workWithOptionsQuerySchema = z.object({ date: planDateSchema });

export const planPlacesQuerySchema = z.object({ userId: objectIdSchema.optional() });
export const planDestinationsQuerySchema = planPlacesQuerySchema.extend({ fromPlaceId: objectIdSchema });

/** Both ends inclusive. The unrefined object is what the OpenAPI doc shows. */
export const dateRangeQuerySchema = z.object({ from: planDateSchema, to: planDateSchema });
export const listDailyPlansQuerySchema = dateRangeQuerySchema
  .refine((q) => q.from <= q.to, { message: '`from` must not be after `to`.', path: ['from'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 92, {
    message: 'At most 93 days at a time.',
    path: ['to'],
  });

export const saveMonthlyPlanBodySchema = z.object({
  planMonth: planMonthSchema,
  entries: z
    .array(
      planDaySchema.extend({
        planDate: planDateSchema,
        // Stay and transit days come back with the plan and may be sent as they are; the server rebuilds them from the trip.
        dayKind: z.enum(DAY_KINDS).default('NORMAL'),
        returnDate: planDateSchema.nullish().transform((v) => v ?? null),
      }),
    )
    .max(31),
});

/** Both ends inclusive. The unrefined object is what the OpenAPI doc shows. */
export const monthRangeQuerySchema = z.object({ from: planMonthSchema, to: planMonthSchema });
export const listMonthlyPlansQuerySchema = monthRangeQuerySchema
  .refine((q) => q.from <= q.to, { message: '`from` must not be after `to`.', path: ['from'] })
  .refine((q) => Number(q.to.slice(0, 4)) * 12 + Number(q.to.slice(5)) - (Number(q.from.slice(0, 4)) * 12 + Number(q.from.slice(5))) < 12, {
    message: 'At most 12 months at a time.',
    path: ['to'],
  });

export const grantLateSubmitBodySchema = z.object({
  userId: objectIdSchema,
  kind: z.enum(PLAN_KINDS),
  /** `YYYY-MM-DD` for `DAILY_PLAN`, `YYYY-MM` for `MONTHLY_PLAN`. */
  planKey: z.string().trim().min(1),
  reason: z.string().trim().min(1, 'A reason is required.').max(1000),
  /** How long it lasts from now: 30 minutes, 1 hour (default) or 12 hours (decision-log 2026-11-19). An older client's `expiresAt` is ignored. */
  duration: z.enum(LATE_GRANT_DURATIONS).default(DEFAULT_LATE_GRANT_DURATION),
});

export const listLateSubmitGrantsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  userId: objectIdSchema.optional(),
  kind: z.enum(PLAN_KINDS).optional(),
});

/** A manager's or Admin's amendment of an employee's waiting Monthly Plan: the whole month as it should be, and why (optional). */
export const amendMonthlyPlanBodySchema = z.object({
  entries: saveMonthlyPlanBodySchema.shape.entries,
  reason: z.string().trim().max(500).default(''),
});

/** A manager's or Admin's amendment of an employee's Daily Plan: the whole day as it should be, and why (optional). */
export const amendDailyPlanBodySchema = planDaySchema.extend({
  reason: z.string().trim().max(500).default(''),
});
