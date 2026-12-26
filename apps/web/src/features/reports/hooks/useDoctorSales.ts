import { useQuery } from '@tanstack/react-query';
import type { EditDoctorSalesBody } from '@/lib/api/endpoints/sales';
import { reportsApi } from '@/lib/api/endpoints/reports';
import { salesApi } from '@/lib/api/endpoints/sales';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

const key = (...parts: string[]) => [...keys.reports.all(), 'doctorSales', ...parts] as const;

export function useDoctorSalesReport(month: string) {
  return useQuery(authedQueryOptions({ queryKey: key('report', month), fetch: (token, signal) => reportsApi.doctorSales(token, { month }, signal), staleTime: staleTime.live, enabled: month !== '' }));
}
export function useDoctorSalesFile() {
  return useApiMutation<{ month: string; userId?: string | undefined }, Blob>({ call: (token, query) => reportsApi.doctorSalesSheet(token, query), invalidates: [] });
}
export function useDoctorSalesHistory(doctorId: string, month: string) {
  return useQuery(authedQueryOptions({ queryKey: key('history', doctorId, month), fetch: (token, signal) => reportsApi.doctorSalesHistory(token, doctorId, { month }, signal), staleTime: staleTime.live }));
}
/** One MR's month, as their manager is asked to approve it. */
export function useDoctorSalesMonth(userId: string, month: string) {
  return useQuery(authedQueryOptions({ queryKey: key('month', userId, month), fetch: (token, signal) => salesApi.doctorSales(token, { userId, month }, signal), staleTime: staleTime.live, enabled: Boolean(userId && month) }));
}
export function useDoctorSalesTeam(userId: string, month: string) {
  return useQuery(authedQueryOptions({ queryKey: key('team', userId, month), fetch: (token, signal) => salesApi.doctorSalesTeam(token, { userId, month }, signal), staleTime: staleTime.live, enabled: Boolean(userId && month) }));
}
/** Admin's correction grid: every doctor and product for an MR's month. Always fetched fresh when the dialog opens. */
export function useDoctorSalesSheet(userId: string, month: string) {
  return useQuery(authedQueryOptions({ queryKey: key('sheet', userId, month), fetch: (token, signal) => salesApi.doctorSalesSheet(token, { userId, month }, signal), staleTime: 0, enabled: Boolean(userId && month) }));
}
export function useEditDoctorSales(onDone: () => void) {
  return useApiMutation<EditDoctorSalesBody, { changed: number }>({
    call: (token, body) => salesApi.editDoctorSales(token, body),
    invalidates: [keys.reports.all(), keys.approvals.all()],
    successMessage: 'Figures corrected.',
    onSuccess: onDone,
  });
}
/** Admin deletes an employee's month of doctor-wise sales and its approval request, so the reports and approvals lists change too. */
export function useDeleteDoctorSalesMonth(onDone: () => void) {
  return useApiMutation<{ userId: string; month: string }, { doctors: number; lines: number; files: number; requestRemoved: boolean }>({
    call: (token, body) => salesApi.deleteDoctorSalesMonth(token, body),
    invalidates: [keys.reports.all(), keys.approvals.all()],
    successMessage: 'Month deleted.',
    onSuccess: onDone,
  });
}
