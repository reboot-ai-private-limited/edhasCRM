import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useFinancialYear } from '@/lib/financial-year';
import { getTeamMemberDay, type TeamMemberDayDetail } from '@/lib/team-section';
import { useCachedFetch } from '@/offline/cached-fetch';

import { ThemedText } from '../themed-text';
import { CardSection, sym } from '../ui-cards';

/**
 * One day of one person in doctors, for their manager: planned, visited and missed that day, with the month so far. Shows nothing for
 * someone outside your team (the server refuses) or a day with no plan and no calls.
 */
export function DoctorsToday({ userId, date }: { userId: string; date: string }) {
  const fy = useFinancialYear();
  const q = useCachedFetch<TeamMemberDayDetail>(`team-member-day:${fy.year}:${userId}:${date}`, () => getTeamMemberDay(userId, date));
  const d = q.data;
  if (!d) return null;
  const nothing = d.planned.length === 0 && d.alsoVisited.length === 0;
  if (nothing) return null;
  const visited = d.planned.filter((x) => x.visited).length;
  return (
    <CardSection icon={sym('stethoscope', 'medical_services')} accent="teal" title="Doctors today">
      <ThemedText type="small">{`Planned ${d.planned.length} · Visited ${visited} · Missed ${d.missedToday.length}`}</ThemedText>
      {visited > 0 ? (
        <View style={styles.block}>
          <ThemedText type="smallBold" themeColor="primary">{`✓ Visited (${visited})`}</ThemedText>
          <ThemedText type="small">{d.planned.filter((x) => x.visited).map((x) => x.name).join(', ')}</ThemedText>
        </View>
      ) : null}
      {d.missedToday.length > 0 ? (
        <View style={styles.block}>
          <ThemedText type="smallBold" themeColor="danger">{`Missed ${d.final ? 'today' : 'so far'} (${d.missedToday.length})`}</ThemedText>
          <ThemedText type="small">{d.missedToday.map((x) => x.name).join(', ')}</ThemedText>
        </View>
      ) : null}
      {d.alsoVisited.length > 0 ? <ThemedText type="small" themeColor="textSecondary">{`Also called, not planned: ${d.alsoVisited.map((x) => x.name).join(', ')}`}</ThemedText> : null}
      <ThemedText type="small" themeColor="textSecondary">{`This month: ${d.month.doctorCalls} doctor calls · ${d.month.missedDays} missed planned visits`}</ThemedText>
    </CardSection>
  );
}

const styles = StyleSheet.create({
  block: { gap: 2, marginTop: Spacing.one },
});
