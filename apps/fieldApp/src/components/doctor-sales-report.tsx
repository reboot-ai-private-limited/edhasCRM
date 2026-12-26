import { View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { getDoctorSalesReport, downloadDoctorSalesSheet, type DoctorSalesReport } from '@/lib/doctor-sales';
import { STOCK_COUNT_STATUS_TEXT } from '@/lib/stock-counts';
import { useCachedFetch } from '@/offline/cached-fetch';

import { DoctorSalesCard } from './doctor-sales-card';
import { Notice } from './notice';
import { DownloadButton } from './report-kit';
import { ThemedText } from './themed-text';

/** One person's sent doctor-wise sales for a month (an MR's own; a manager's, MR by MR), with the Excel. Used by Reports and a team member's page. */
export function DoctorSalesReportView({ userId, month, personName }: { userId: string; month: string; personName: string }) {
  const report = useCachedFetch<DoctorSalesReport>(`doctor-sales-report:${userId}:${month}`, () => getDoctorSalesReport(month, userId));
  const data = report.data?.month === month ? report.data : null;
  return (
    <View style={{ gap: Spacing.three }}>
      {report.error ? <Notice tone="danger">{report.error}</Notice> : null}
      <DownloadButton run={() => downloadDoctorSalesSheet(month, { id: userId, name: personName })} disabled={!data?.people.length} />
      {!data ? <Notice tone="info">{report.loading ? 'Loading…' : 'Connect to the internet once to load this report.'}</Notice> : null}
      {data && data.people.length === 0 ? <Notice tone="info">No doctor-wise sales have been sent for this month.</Notice> : null}
      {data?.people.map((p) => (
        <View key={p.userId} style={{ gap: Spacing.two }}>
          <ThemedText type="smallBold">{`${p.userId === userId ? '' : `${p.name} · `}${STOCK_COUNT_STATUS_TEXT[p.status]}`}</ThemedText>
          <DoctorSalesCard doctors={p.doctors} totals={p.totals} />
        </View>
      ))}
    </View>
  );
}
