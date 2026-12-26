'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { PageHeader } from '@/components/ui/PageHeader';
import { monthLabel } from '@/features/payroll/lib/payroll';
import { payrollApi } from '@/lib/api/endpoints/payroll';
import { toErrorState } from '@/lib/api/toErrorState';
import { formatMoney } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';

export function MyPayslipsScreen() {
  const query = useQuery(
    authedQueryOptions({ queryKey: [...keys.payroll.all(), 'mine'], fetch: (token, signal) => payrollApi.mine(token, signal), staleTime: staleTime.live }),
  );
  return (
    <>
      <PageHeader title="My payslips" description="Finalized months of the financial year in view." />
      <DataState
        isLoading={query.isLoading}
        error={query.error ? toErrorState(query.error, () => void query.refetch()) : null}
        isEmpty={query.data?.length === 0}
        empty={{ title: 'No payslips yet', description: 'A payslip appears here once your salary for a month is finalized.' }}
      >
        <Card>
          <ul className="divide-y divide-border">
            {(query.data ?? []).map((p) => (
              <li key={p.id}>
                <Link href={`/my/payslips/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-surface-hover">
                  <span className="font-medium">{monthLabel(p.month)}</span>
                  <span className="tabular-nums">{formatMoney(p.slip.netPaise)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </DataState>
    </>
  );
}
