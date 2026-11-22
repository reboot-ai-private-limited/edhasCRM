'use client';

import type { ApprovalDetailDto, ApprovalInboxItemDto, BulkResultDto } from '@edhas/contracts';
import { useQueries, useQuery } from '@tanstack/react-query';
import { approvalsApi, type InboxQuery } from '@/lib/api/endpoints/approvals';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { runBulk } from '../lib/approvals';

export type ApprovalView = 'waiting' | 'history';

/** The open queue, or the History. Both are live data other people change, so neither is held fresh. */
export function useApprovals(view: ApprovalView, query: InboxQuery, enabled = true) {
  return useQuery(
    authedQueryOptions({
      queryKey: view === 'waiting' ? keys.approvals.inbox(query) : keys.approvals.history(query),
      fetch: (token, signal) => (view === 'waiting' ? approvalsApi.inbox(token, query, signal) : approvalsApi.all(token, query, signal)),
      staleTime: staleTime.live,
      enabled,
    }),
  );
}

/**
 * How many requests are waiting on the caller in each tab, one small query per tab (a page of one; only the total is read). The
 * result is keyed by tab value, with the empty string for everything. Waits for `enabled`, and stays quiet for tabs it has no answer for.
 */
export function useWaitingCounts(tabs: readonly { value: string }[], enabled: boolean, search = ''): Record<string, number | undefined> {
  const results = useQueries({
    queries: tabs.map((tab) => {
      const query: InboxQuery = { pageSize: 1, ...(tab.value ? { kind: tab.value } : {}), ...(search ? { search } : {}) };
      return authedQueryOptions({
        queryKey: keys.approvals.inbox(query),
        fetch: (token, signal) => approvalsApi.inbox(token, query, signal),
        staleTime: staleTime.live,
        enabled,
      });
    }),
  });
  return Object.fromEntries(tabs.map((tab, i) => [tab.value, results[i]?.data?.total]));
}

export function useApproval(id: string) {
  return useQuery<ApprovalDetailDto>(
    authedQueryOptions({
      queryKey: keys.approvals.detail(id),
      fetch: (token, signal) => approvalsApi.detail(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

export type DecisionAction = 'approve' | 'reject' | 'reopen';

export interface DecisionInput {
  /** The round the person was looking at: a request resubmitted since is a 409 that says to reload. */
  cycle: number;
  comment: string;
  /** A reopen of a plan: how long the employee has to send it again. */
  duration?: '30m' | '1h' | '12h';
}

const DONE: Record<DecisionAction, string> = { approve: 'Approved.', reject: 'Rejected.', reopen: 'Reopened for changes.' };

/**
 * Approve, reject or reopen one request. Everything under `approvals` refetches, even on a refusal,
 * so a lost race (409) leaves the screen showing what is actually there.
 */
export function useDecision(requestId: string, action: DecisionAction, onDone: () => void) {
  return useApiMutation<DecisionInput>({
    call: (token, { cycle, comment, duration }) => {
      const text = comment.trim();
      switch (action) {
        case 'approve':
          return approvalsApi.approve(token, requestId, { cycle, ...(text !== '' && { comment: text }) });
        case 'reject':
          return approvalsApi.reject(token, requestId, { cycle, comment: text });
        case 'reopen':
          return approvalsApi.reopen(token, requestId, { comment: text, ...(duration && { duration }) });
      }
    },
    invalidates: [keys.approvals.all()],
    successMessage: DONE[action],
    onSuccess: onDone,
  });
}

export interface BulkInput {
  decision: 'APPROVE' | 'REJECT';
  rows: Pick<ApprovalInboxItemDto, 'id' | 'cycle'>[];
  comment: string;
}

/**
 * Approve or reject many at once. It never rejects on a partial failure: the caller gets a result per row,
 * and decides what to show. The queue refetches either way, since some rows are decided.
 */
export function useBulkDecision(onResults: (results: BulkResultDto[]) => void) {
  return useApiMutation<BulkInput, BulkResultDto[]>({
    call: (token, { decision, rows, comment }) => runBulk((body) => approvalsApi.bulk(token, body), decision, rows, comment),
    invalidates: [keys.approvals.all()],
    onSuccess: onResults,
  });
}
