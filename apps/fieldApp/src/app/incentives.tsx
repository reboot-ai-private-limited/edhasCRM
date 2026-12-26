import { StyleSheet, View } from 'react-native';

import { Notice } from '@/components/notice';
import { ScreenShell } from '@/components/screen-shell';
import { ThemedText } from '@/components/themed-text';
import { InfoCard, Pill, SummaryStrip } from '@/components/ui-cards';
import { Spacing } from '@/constants/theme';
import { apiGet } from '@/lib/api';
import { formatRupees } from '@/lib/money';
import { useCachedFetch } from '@/offline/cached-fetch';
import { formatWhen, prettyDay, prettyMonth } from '@/offline/day';

/** `GET /incentives/mine` (docs/mobile/incentives.md). */
type Incentive = {
  id: string;
  fromMonth: string;
  toMonth: string;
  targetPaise: number;
  achievedPaise: number;
  percent: number;
  ratePercent: number;
  amountPaise: number;
  tdsPaise: number;
  pfPaise: number;
  otherCutPaise: number;
  otherCutNote: string | null;
  netPaise: number;
  status: 'APPROVED' | 'PAID';
  payVia: 'SALARY' | 'SEPARATE' | null;
  salaryMonth: string | null;
  paidOn: string | null;
  payMode: string | null;
  reference: string | null;
};

const periodOf = (i: Incentive) => (i.fromMonth === i.toMonth ? prettyMonth(i.fromMonth) : `${prettyMonth(i.fromMonth)} – ${prettyMonth(i.toMonth)}`);

function paymentOf(i: Incentive): string {
  if (i.status === 'PAID' && i.paidOn) return `Paid ${prettyDay(i.paidOn)} · ${i.payMode ?? ''}${i.reference ? ` · ${i.reference}` : ''}`;
  return i.salaryMonth ? `Will be paid with your ${prettyMonth(i.salaryMonth)} salary` : 'Will be paid separately';
}

/** Your own sales incentives, all years. Nobody else's, whatever your level. */
export default function IncentivesScreen() {
  const list = useCachedFetch<Incentive[]>('incentives:mine', () => apiGet<Incentive[]>('/incentives/mine', { auth: true }));
  const rows = list.data ?? [];
  const total = (status: Incentive['status']) => formatRupees(rows.filter((i) => i.status === status).reduce((n, i) => n + i.netPaise, 0));

  return (
    <ScreenShell title="Incentives" subtitle="Your sales incentives" onRefresh={list.reload} refreshing={list.refreshing}>
      {list.error ? <Notice tone="danger">{list.error}</Notice> : null}
      {list.stale && list.fetchedAt ? <Notice tone="info">{`Showing the list from ${formatWhen(list.fetchedAt)}.`}</Notice> : null}

      {list.loading && !list.data ? (
        <Notice tone="info">Loading…</Notice>
      ) : rows.length === 0 ? (
        <Notice tone="info">{list.data ? 'No incentive yet.' : 'Connect once to load your incentives.'}</Notice>
      ) : (
        <>
          <SummaryStrip
            items={[
              { label: 'Paid', value: total('PAID'), accent: 'green' },
              { label: 'To be paid', value: total('APPROVED'), accent: 'amber' },
            ]}
          />
          {rows.map((i) => {
            const cuts = [
              ['Tax (TDS)', i.tdsPaise],
              ['PF', i.pfPaise],
              [i.otherCutNote ?? 'Other cut', i.otherCutPaise],
            ] as const;
            return (
              <InfoCard key={i.id}>
                <View style={styles.head}>
                  <ThemedText type="smallBold" style={styles.grow}>{periodOf(i)}</ThemedText>
                  <Pill text={i.status === 'PAID' ? 'Paid' : 'Approved'} accent={i.status === 'PAID' ? 'green' : 'amber'} />
                </View>
                <ThemedText type="subtitle">{formatRupees(i.netPaise)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">{`${i.ratePercent}% of ${formatRupees(i.achievedPaise)} sales · target ${formatRupees(i.targetPaise)} (${i.percent}%)`}</ThemedText>
                {cuts.some(([, paise]) => paise > 0) ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {`Incentive ${formatRupees(i.amountPaise)}${cuts.filter(([, paise]) => paise > 0).map(([label, paise]) => ` · ${label} −${formatRupees(paise)}`).join('')}`}
                  </ThemedText>
                ) : null}
                <ThemedText type="small">{paymentOf(i)}</ThemedText>
              </InfoCard>
            );
          })}
        </>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1 },
});
