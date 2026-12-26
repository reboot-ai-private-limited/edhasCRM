import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DoctorSalesDoctor, DoctorSalesTotals } from '@/lib/doctor-sales';
import { formatRupees } from '@/lib/money';

import { Notice } from './notice';
import { ThemedText } from './themed-text';
import { CollapsibleSection, SummaryStrip, sym } from './ui-cards';

/** What a doctor brought against what was spent on them. */
export const spentText = (d: Pick<DoctorSalesDoctor, 'cost' | 'amountPaise'>) =>
  d.cost.costPaise === 0 ? 'Nothing spent' : `Spent ${formatRupees(d.cost.costPaise)} (services ${formatRupees(d.cost.servicesPaise)}, gifts ${formatRupees(d.cost.giftsPaise)})${d.amountPaise > 0 ? ` · ${Math.round((d.cost.costPaise * 100) / d.amountPaise)}% of sales` : ''}`;

/** Doctor-wise sales, read only: three tiles, then a card a doctor (closed until tapped) with products and the money spent on them. */
export function DoctorSalesCard({ doctors, totals }: { doctors: DoctorSalesDoctor[]; totals: DoctorSalesTotals }) {
  const theme = useTheme();
  return (
    <View style={styles.stack}>
      <SummaryStrip
        items={[
          { label: 'Sales', value: formatRupees(totals.amountPaise), accent: 'green' },
          { label: 'Spent', value: formatRupees(totals.costPaise), accent: 'amber' },
          { label: 'Doctors', value: doctors.length, accent: 'teal' },
        ]}
      />
      {doctors.length === 0 ? <Notice tone="info">No doctor sales for this month.</Notice> : null}
      {doctors.map((d) => (
        <CollapsibleSection
          key={d.doctorId}
          icon={sym('stethoscope', 'medical_services')}
          accent="blue"
          title={d.name}
          count={d.lines.length}
          summary={[d.area, `${d.qty} units`, formatRupees(d.amountPaise), d.cost.costPaise ? `spent ${formatRupees(d.cost.costPaise)}` : null].filter(Boolean).join(' · ')}>
          {d.lines.map((l) => (
            <View key={l.product.id} style={[styles.product, { borderColor: theme.border }]}>
              <View style={styles.head}>
                <ThemedText type="smallBold" style={styles.grow} numberOfLines={1}>{l.product.name}</ThemedText>
                <ThemedText type="small">{`${l.qty} × ${l.ptsPaise === null ? 'no PTS' : formatRupees(l.ptsPaise)}`}</ThemedText>
                <ThemedText type="smallBold">{formatRupees(l.amountPaise)}</ThemedText>
              </View>
              {l.managerEdit ? <ThemedText type="small" themeColor="warning">{`Adjusted by ${l.managerEdit.by.name}: ${l.managerEdit.reason}. MR entered ${l.managerEdit.originalQty}.`}</ThemedText> : null}
            </View>
          ))}
          <ThemedText type="small" themeColor="textSecondary">{`This month: ${spentText(d)}`}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{`This year: sales ${formatRupees(d.year.amountPaise)} · spent ${formatRupees(d.year.costPaise)}`}</ThemedText>
        </CollapsibleSection>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1 },
  product: { gap: Spacing.one, borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two },
});
