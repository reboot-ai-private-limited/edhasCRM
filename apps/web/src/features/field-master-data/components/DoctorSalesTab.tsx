'use client';

import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { monthLabel } from '@/features/payroll/lib/payroll';
import { useDoctorSalesHistory } from '@/features/reports/hooks/useDoctorSales';
import { istDate } from '@/lib/dates';
import { financialYearOf } from '@/lib/financial-year';
import { formatMoney } from '@/lib/format';
import { useFinancialYear } from '@/lib/useFinancialYear';

/** One doctor's approved sales against services and gifts, month by month, for the financial year in the top bar. */
export function DoctorSalesTab({ doctorId }: { doctorId: string }) {
  const { year } = useFinancialYear();
  const today = istDate();
  const fy = year ?? financialYearOf(today);
  // The server shows the whole financial year holding this month; December of the start year is always inside it.
  const query = useDoctorSalesHistory(doctorId, `${fy}-12`);
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  const months = query.data.months;
  const sum = (f: (m: (typeof months)[number]) => number) => months.reduce((n, m) => n + f(m), 0);
  const row = (label: string, sales: number, services: number, gifts: number, bold = false) => (
    <tr key={label} className={`border-b border-border ${bold ? 'font-semibold' : ''}`}>
      <td className="px-3 py-2">{label}</td>
      {Object.entries({ sales, services, gifts, net: sales - services - gifts }).map(([k, v]) => (
        <td key={k} className="px-3 py-2 text-right tabular-nums">{formatMoney(v)}</td>
      ))}
    </tr>
  );
  return (
    <Card title="Sales against spend" description="Approved doctor-wise sales, services and gifts.">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-text-muted">
            <th className="px-3 py-2 font-medium">Month</th>
            {['Sales', 'Services', 'Gifts', 'Sales − cost'].map((h) => (
              <th key={h} className="px-3 py-2 text-right font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((m) => row(monthLabel(m.month), m.amountPaise, m.servicesPaise, m.giftsPaise))}
          {row('Year', sum((m) => m.amountPaise), sum((m) => m.servicesPaise), sum((m) => m.giftsPaise), true)}
        </tbody>
      </table>
    </Card>
  );
}
