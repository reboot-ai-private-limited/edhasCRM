'use client';

import type { AmendMonthlyPlanDto, MonthlyPlanDetailDto } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { fieldActivityApi } from '@/lib/api/endpoints/fieldActivity';
import { hrApi } from '@/lib/api/endpoints/hr';
import { planningApi } from '@/lib/api/endpoints/planning';
import { salesApi } from '@/lib/api/endpoints/sales';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

/** The leave a request is about, as it was counted when submitted. */
export function useLeave(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.leaves.detail(id),
      fetch: (token, signal) => hrApi.leave(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** The submitter's balances for the leave's own year, so the decision sees what it spends. */
export function useLeaveBalances(userId: string | undefined, year: number | undefined) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.leaves.balances(userId ?? '', year),
      fetch: (token, signal) => hrApi.balances(token, userId ?? '', year, signal),
      staleTime: staleTime.live,
      enabled: Boolean(userId) && year !== undefined,
    }),
  );
}

/** The month of expenses under review, date by date. */
export function useExpenseMonth(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.expenses.month(id),
      fetch: (token, signal) => fieldActivityApi.expenseMonth(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** The daily report under review, with every call, follow-up and expense. */
export function useDcr(id: string, enabled = true) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.dcr.detail(id),
      fetch: (token, signal) => fieldActivityApi.dcr(token, id, signal),
      staleTime: staleTime.live,
      enabled,
    }),
  );
}

/** Accepts a flagged call. The report refetches, so the call shows as accepted with who and why. */
export function useAcceptCall(dcrId: string, onDone: () => void) {
  return useApiMutation<{ callId: string; comment: string }>({
    call: (token, { callId, comment }) => fieldActivityApi.overrideGeofence(token, dcrId, callId, { comment: comment.trim() }),
    invalidates: [keys.dcr.detail(dcrId)],
    successMessage: 'The call was accepted.',
    onSuccess: onDone,
  });
}

export function useDailyPlan(id: string, enabled = true) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.plans.daily(id),
      fetch: (token, signal) => planningApi.daily(token, id, signal),
      staleTime: staleTime.live,
      enabled,
    }),
  );
}

export function useMonthlyPlan(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.plans.monthly(id),
      fetch: (token, signal) => planningApi.monthly(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

export function usePlanOwnerRoutes(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: [...keys.plans.monthly(id), 'routes'] as const,
      fetch: (token, signal) => planningApi.monthlyRoutes(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** Admin, HR or a manager replaces the whole month of a plan (waiting, or for Admin and HR approved, from tomorrow on); the approval stays where it is. */
export function useAmendMonthlyPlan(id: string, onDone: () => void) {
  return useApiMutation<AmendMonthlyPlanDto, MonthlyPlanDetailDto>({
    call: (token, body) => planningApi.amendMonthly(token, id, body),
    invalidates: [keys.plans.monthly(id), keys.approvals.all()],
    successMessage: 'The plan was changed. The employee has been told.',
    onSuccess: onDone,
  });
}

/** Admin removes a month that hasn't started, with its approval and unsent daily plans. */
export function useDeleteMonthlyPlan(id: string, onDone: () => void) {
  return useApiMutation<void, null>({
    call: (token) => planningApi.deleteMonthly(token, id),
    invalidates: [keys.plans.monthly(id), keys.approvals.all()],
    successMessage: 'The plan was deleted.',
    onSuccess: onDone,
  });
}

export function useDoctorService(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctorServices.detail(id),
      fetch: (token, signal) => fieldActivityApi.doctorService(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** One MR's month of secondary stock per distributor and product — what the manager approves under a `SECONDARY_SALES` request (2026-11-05). */
export function useSecondaryStockMonth(userId: string, month: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: [...keys.employeeMonth.month(userId, month), 'secondary-stock'] as const,
      fetch: (token, signal) => salesApi.secondaryStock(token, { userId, month }, signal),
      staleTime: staleTime.live,
      enabled: Boolean(userId && month),
    }),
  );
}

/** A manager's month of team secondary sales — what a `SECONDARY_SALES` team-report request asks their manager to approve (2026-11-05). */
export function useSecondaryRollup(userId: string, month: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: [...keys.employeeMonth.month(userId, month), 'secondary-rollup'] as const,
      fetch: (token, signal) => salesApi.secondaryRollup(token, { userId, month }, signal),
      staleTime: staleTime.live,
      enabled: Boolean(userId && month),
    }),
  );
}


/** The places a plan owner's Tour Plan can go to (2026-11-26). */
export function usePlanPlaces(userId: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: ['planPlaces', userId] as const,
      fetch: (token, signal) => planningApi.places(token, userId, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** Where a day from `fromPlaceId` can go for this owner; off until a From is chosen. */
export function usePlanDestinations(userId: string, fromPlaceId: string | null | undefined) {
  return useQuery(
    authedQueryOptions({
      queryKey: ['planDestinations', userId, fromPlaceId ?? ''] as const,
      fetch: (token, signal) => planningApi.destinations(token, fromPlaceId!, userId, signal),
      staleTime: staleTime.live,
      enabled: Boolean(fromPlaceId),
    }),
  );
}
