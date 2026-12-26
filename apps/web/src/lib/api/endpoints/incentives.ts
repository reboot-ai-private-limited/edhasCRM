import type { ApproveIncentiveInput, IncentiveCuts, IncentiveDto, IncentiveEligibleDto, IncentiveSlab, IncentiveSlabsDto } from '@edhas/contracts';
import { request } from '../client';

type Months = { fromMonth: string; toMonth: string };
export type SlabSave = { scope: 'GRADE' | 'EMPLOYEE'; refId: string; slabs: IncentiveSlab[]; off: boolean };

export const incentivesApi = {
  slabs: (token: string, signal?: AbortSignal) => request<IncentiveSlabsDto>('/incentives/slabs', { token, signal }),
  saveSlabs: (token: string, body: SlabSave) => request<null>('/incentives/slabs', { method: 'PUT', token, body }),
  removeSlabs: (token: string, scope: SlabSave['scope'], refId: string) => request<null>(`/incentives/slabs/${scope}/${refId}`, { method: 'DELETE', token }),
  eligible: (token: string, query: Months, signal?: AbortSignal) => request<IncentiveEligibleDto[]>('/incentives/eligible', { token, query, signal }),
  records: (token: string, query: Months, signal?: AbortSignal) => request<IncentiveDto[]>('/incentives/records', { token, query, signal }),
  approve: (token: string, body: ApproveIncentiveInput) => request<null>('/incentives/approve', { method: 'POST', token, body }),
  reject: (token: string, body: { userId: string; fromMonth: string; toMonth: string; reason: string }) => request<null>('/incentives/reject', { method: 'POST', token, body }),
  setCuts: (token: string, id: string, body: IncentiveCuts) => request<null>(`/incentives/records/${id}/cuts`, { method: 'PATCH', token, body }),
  pay: (token: string, id: string, body: { paidOn: string; payMode: string; reference: string | null }) => request<null>(`/incentives/records/${id}/pay`, { method: 'POST', token, body }),
  cancel: (token: string, id: string) => request<null>(`/incentives/records/${id}/cancel`, { method: 'POST', token }),
};
