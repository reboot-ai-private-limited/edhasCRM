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
export function useEditDoctorSales(onDone: () => void) {
  return useApiMutation<EditDoctorSalesBody, { changed: number }>({
    call: (token, body) => salesApi.editDoctorSales(token, body),
    invalidates: [keys.reports.all(), keys.approvals.all()],
    successMessage: 'Figures corrected.',
    onSuccess: onDone,
  });
}
