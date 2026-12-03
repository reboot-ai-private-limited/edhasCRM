import { useMemo } from 'react';

import { useCurrentUser } from '@/hooks/use-current-user';
import { listAllTeamDoctors, type TeamDoctor } from '@/lib/added-doctors';
import { useCachedSource } from '@/offline/cache';
import { useCachedFetch } from '@/offline/cached-fetch';
import type { FieldMasterDataSnapshot, GeoPoint, PlanningSnapshot } from '@/types/sync';

/** A doctor this employee can plan or call on: their own, or for a manager one assigned to anyone below them. */
export type CallDoctor = {
  id: string;
  routeId: string;
  /** Where the doctor sits (2026-11-26). Absent from older servers. */
  placeId?: string;
  name: string;
  address: string;
  specialty: string;
  clinicName?: string | null;
  phone?: string | null;
  location: GeoPoint | null;
  photoUrl?: string | null;
  visitFrequency?: number | null;
  /** Who a team doctor is assigned to, "Name (code)". Not set on the employee's own doctors. */
  mrLabel?: string | null;
};

const noTeam = async (): Promise<TeamDoctor[]> => [];

/**
 * The doctors for the plan picker and the call screens (docs/mobile/dailyplan.md M4, dcr.md rule 1). The snapshot holds the employee's
 * own; a manager's planned doctors come with the plan pull (`planDoctors`, 2026-12-01); the rest of a manager's team is read from
 * `doctors/team` and a copy kept on the phone, which lets a manager record a call on them offline once the list has loaded. Each screen
 * re-reads it when it opens online, so a doctor moved off the team drops out (doctors.md D1).
 *
 * `needIds`: the doctors this screen has to show (Dr Call: today's plan). When the own and planned lists already hold them all, the whole
 * team's list (many pages for a big team) is not read at all. Left out, a manager's team list is always read, as before.
 */
export function useCallDoctors(options: { needIds?: Iterable<string> } = {}) {
  const { isManager } = useCurrentUser();
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData');
  const planning = useCachedSource<PlanningSnapshot>('planning');

  const own = useMemo<CallDoctor[]>(() => master.data?.doctors ?? [], [master.data]);
  const planned = useMemo<CallDoctor[]>(
    () => (planning.data?.planDoctors ?? []).map(({ assignedTo, ...d }) => ({ ...d, mrLabel: `${assignedTo.name} (${assignedTo.employeeCode})` })),
    [planning.data],
  );
  const needKey = options.needIds === undefined ? null : [...options.needIds].sort().join(',');
  const needTeam = useMemo(() => {
    if (!isManager) return false;
    if (needKey === null) return true;
    const held = new Set([...own, ...planned].map((d) => d.id));
    return needKey !== '' && needKey.split(',').some((id) => !held.has(id));
  }, [isManager, needKey, own, planned]);
  const team = useCachedFetch<TeamDoctor[]>(needTeam ? 'team-doctors' : 'team-doctors:none', needTeam ? listAllTeamDoctors : noTeam);
  const teamData = team.data;

  const doctors = useMemo<CallDoctor[]>(() => {
    const seen = new Set(own.map((d) => d.id));
    const fromPlan = planned.filter((d) => !seen.has(d.id));
    for (const d of fromPlan) seen.add(d.id);
    const below = (needTeam ? (teamData ?? []) : [])
      .filter((t) => !seen.has(t.id))
      .map<CallDoctor>((t) => ({ ...t, mrLabel: t.assignedTo ? `${t.assignedTo.name} (${t.assignedTo.employeeCode})` : null }));
    return [...own, ...fromPlan, ...below];
  }, [own, planned, needTeam, teamData]);
  const byId = useMemo(() => new Map(doctors.map((d) => [d.id, d])), [doctors]);

  return {
    isManager,
    doctors,
    byId,
    /** Still reading what this screen needs: the phone's copies, or a team list it has to wait for. */
    loading: !master.loaded || (isManager && !planning.loaded) || (needTeam && team.loading && team.data === null),
    /** A manager's team list is needed but has never reached this phone, so their team's doctors can't be shown yet. */
    teamMissing: needTeam && !team.loading && team.data === null,
  };
}
