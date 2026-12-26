'use client';

import type { UserDetailDto } from '@edhas/contracts';
import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import type { HqRouteTicksDto } from '@/lib/api/endpoints/territory';
import { toErrorState } from '@/lib/api/toErrorState';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useSetRouteTicks, useUserRouteTicks } from '@/features/territory/hooks/useRouteTicks';
import { useTeamHqs } from '@/features/territory/hooks/useTeamHqs';
import { ROUTE_TYPE_LABEL } from '@/features/territory/lib/draft';
import { allTicked, canTick, tickAll, toggleTick } from '@/features/territory/lib/routeTicks';

const routeLine = (r: HqRouteTicksDto['routes'][number]) =>
  [ROUTE_TYPE_LABEL[r.type], r.distanceKm ? `${r.distanceKm} km` : 'km not set', r.onwardFrom ? `onward from ${r.onwardFrom}` : r.otherHqName ? `into ${r.otherHqName} HQ` : null].filter(Boolean).join(' · ');

/**
 * The routes this employee works (decision-log 2026-11-29): Admin ticks them out of the routes touching their HQ. Only these reach their
 * phone and plan; a day in their HQ town needs none. A manager also gets the routes ticked for their team, so their team's HQs are listed
 * under "Team HQs" with who is based there (2026-11-28).
 */
export function RoutesSection({ user, readOnly: pageReadOnly }: { user: UserDetailDto; readOnly?: boolean }) {
  const yearReadOnly = useIsReadOnly();
  const readOnly = pageReadOnly || yearReadOnly;
  const ticks = useUserRouteTicks(user.id);
  const teamHqs = useTeamHqs(user.id);
  const team = (teamHqs.data ?? []).filter((h) => !h.own);
  const [editing, setEditing] = useState(false);

  const data = ticks.data ?? null;
  const me = data?.people.find((p) => p.userId === user.id);
  const mine = (data?.routes ?? []).filter((r) => me?.routeIds.includes(r.id));

  return (
    <Card
      title="Routes"
      description={data ? `The routes they work, ticked out of ${data.hqName}'s. Only these show on their phone; a day in ${data.hqName} itself needs no route.` : 'The routes they work.'}
      actions={
        data ? (
          <div className="flex items-center gap-3">
            <Link href={`/territory?hq=${data.hqId}`} className="text-sm text-accent hover:underline">
              Whole HQ
            </Link>
            <Button size="sm" variant="secondary" disabled={readOnly || data.routes.length === 0} onClick={() => setEditing(true)}>
              Choose routes
            </Button>
          </div>
        ) : null
      }
    >
      <div className="p-5">
        <DataState
          isLoading={ticks.isLoading}
          error={ticks.error ? toErrorState(ticks.error, () => void ticks.refetch()) : null}
          isEmpty={mine.length === 0}
          empty={{ title: !data ? 'No HQ set, so no routes' : data.routes.length === 0 ? 'No active routes touch their HQ yet' : 'No routes ticked yet: they can only plan days in their HQ town' }}
        >
          <ul className="divide-y divide-border rounded-md border border-border">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                <Link href={`/routes/${r.id}`} className="font-medium text-text hover:text-accent hover:underline">
                  {r.name}
                </Link>
                <span className="text-sm text-text-subtle">{routeLine(r)}</span>
              </li>
            ))}
          </ul>
        </DataState>
        {me && me.unreachable.length > 0 ? (
          <p className="mt-3 flex items-start gap-2 text-sm text-warning-fg">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{`Holds doctors no ticked route reaches: ${me.unreachable.map((u) => `${u.placeName} (${u.doctors})`).join(', ')}. Tick a route there, or move the doctors.`}</span>
          </p>
        ) : null}
        {team.length > 0 ? (
          <div className="mt-5">
            <p className="text-sm font-medium text-text">Team HQs</p>
            <p className="mb-2 text-sm text-text-subtle">Where their team is based. They also plan the routes ticked for their team.</p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {team.map((h) => (
                <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <Link href={`/territory?hq=${h.id}`} className="font-medium text-text hover:text-accent hover:underline">
                      {h.name}
                    </Link>
                    <span className="text-sm text-text-subtle">{` · ${h.zoneName}`}</span>
                    <p className="text-sm text-text-subtle">{h.people.length ? h.people.map((p) => `${p.name}${p.designation ? ` (${p.designation})` : ''}`).join(', ') : 'Nobody of theirs is based here'}</p>
                  </div>
                  <span className="text-sm text-text-subtle">{`${h.activeRoutes} route${h.activeRoutes === 1 ? '' : 's'}`}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {editing && data ? <ChooseRoutesDialog userId={user.id} data={data} ticked={me?.routeIds ?? []} onClose={() => setEditing(false)} /> : null}
    </Card>
  );
}

function ChooseRoutesDialog({ userId, data, ticked, onClose }: { userId: string; data: HqRouteTicksDto; ticked: string[]; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>(ticked);
  const save = useSetRouteTicks(onClose);
  const toggle = (id: string) => setPicked((p) => toggleTick(data.routes, p, id));
  const all = allTicked(data.routes, picked);
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = data.routes.filter((r) => `${r.name} ${routeLine(r)}`.toLowerCase().includes(term));
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Choose routes"
      description={`Routes touching ${data.hqName}, then onward routes from out-station towns. Only ticked ones show on their phone and in their plan.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={save.isPending} onClick={() => save.mutate({ userId, routeIds: picked })}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <Input type="search" placeholder="Search routes or towns" aria-label="Search routes or towns" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-3" />
      <button type="button" onClick={() => setPicked(all ? [] : tickAll(data.routes, picked))} className="mb-2 text-sm text-accent hover:underline">
        {all ? 'Untick all' : 'Tick all'}
      </button>
      {shown.length === 0 ? <p className="px-2 py-1.5 text-sm text-text-subtle">No route matches.</p> : null}
      <ul className="space-y-1">
        {shown.map((r) => (
          <li key={r.id}>
            <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 hover:bg-surface-hover">
              <input type="checkbox" aria-label={r.name} checked={picked.includes(r.id)} disabled={!canTick(r, picked)} onChange={() => toggle(r.id)} className="mt-0.5 size-4 rounded border-border-strong accent-[var(--color-accent)]" />
              <span>
                <span className="block text-sm font-medium text-text">{r.name}</span>
                <span className="block text-xs text-text-subtle">{routeLine(r)}</span>
                {canTick(r, picked) ? null : <span className="block text-xs text-warning-fg">{`Tick the Out-station route to ${r.onwardFrom} first`}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
