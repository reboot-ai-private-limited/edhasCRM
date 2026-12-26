'use client';

import { AlertTriangle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { toErrorState } from '@/lib/api/toErrorState';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useHqRouteTicks, useSetRouteTicks } from '../hooks/useRouteTicks';
import { ROUTE_TYPE_LABEL } from '../lib/draft';
import { allTicked, canTick, tickAll, toggleTick } from '../lib/routeTicks';

type Draft = Record<string, string[]>;
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Who works which route (decision-log 2026-11-29): the people based in this HQ across the top, the routes touching it down the side, a tick
 * in each box. Only ticked routes reach a person's phone and plan; a manager also gets their team's. A day in the HQ town needs no route.
 */
export function RouteTicksCard({ hqId }: { hqId: string }) {
  const readOnly = useIsReadOnly();
  const grid = useHqRouteTicks(hqId);
  const save = useSetRouteTicks();
  const saved = useMemo<Draft>(() => Object.fromEntries((grid.data?.people ?? []).map((p) => [p.userId, p.routeIds])), [grid.data]);
  const [draft, setDraft] = useState<Draft>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const [saving, setSaving] = useState(false);

  const people = grid.data?.people ?? [];
  const routes = grid.data?.routes ?? [];
  const changed = people.filter((p) => !sameSet(draft[p.userId] ?? [], saved[p.userId] ?? []));
  const toggle = (userId: string, routeId: string) =>
    setDraft((d) => ({ ...d, [userId]: toggleTick(routes, d[userId] ?? [], routeId) }));
  const setAll = (userId: string, on: boolean) => setDraft((d) => ({ ...d, [userId]: on ? tickAll(routes, d[userId] ?? []) : [] }));

  const onSave = async () => {
    setSaving(true);
    try {
      for (const p of changed) await save.mutateAsync({ userId: p.userId, routeIds: draft[p.userId] ?? [] });
    } finally {
      setSaving(false);
    }
  };

  const warnings = people.filter((p) => p.unreachable.length > 0);
  const firstName = (name: string) => name.replace(/^(mr|mrs|ms|dr)\.?\s+/i, '').split(/\s+/)[0] ?? name;

  return (
    <Card
      title="Who works which route"
      description={`Tick the routes each person works. Only ticked routes show on their phone and in their plan; a manager also gets their team's. A day in ${grid.data ? (grid.data.hqName) : 'the HQ town'} itself needs no route.`}
      actions={
        <div className="flex items-center gap-2">
          {changed.length > 0 ? (
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => setDraft(saved)}>
              Undo
            </Button>
          ) : null}
          <Button size="sm" disabled={readOnly || saving || changed.length === 0} onClick={() => void onSave()}>
            {saving ? 'Saving…' : changed.length > 0 ? `Save (${changed.length})` : 'Saved'}
          </Button>
        </div>
      }
    >
      <DataState
        isLoading={grid.isLoading}
        error={grid.error ? toErrorState(grid.error, () => void grid.refetch()) : null}
        isEmpty={people.length === 0 || routes.length === 0}
        empty={{ title: people.length === 0 ? 'Nobody is based in this HQ' : 'No active routes touch this HQ yet' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="sticky left-0 z-10 bg-surface px-5 py-2 text-left font-medium text-text-muted">Route</th>
                {people.map((p) => {
                  const mine = draft[p.userId] ?? [];
                  const all = allTicked(routes, mine);
                  return (
                    <th key={p.userId} className="px-2 py-2 text-center align-bottom font-medium text-text" title={`${p.name} (${p.employeeCode})`}>
                      <div className="leading-tight">{firstName(p.name)}</div>
                      <div className="text-xs font-normal text-text-subtle">{p.employeeCode}</div>
                      {p.status === 'pending' ? <Badge tone="neutral">Pending</Badge> : null}
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => setAll(p.userId, !all)}
                        className="mt-1 text-xs font-normal text-accent hover:underline disabled:text-text-subtle"
                      >
                        {all ? 'None' : 'All'}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="sticky left-0 z-10 bg-surface px-5 py-2">
                    <div className="font-medium text-text">{r.name}</div>
                    <div className="text-xs text-text-subtle">
                      {[ROUTE_TYPE_LABEL[r.type], r.distanceKm ? `${r.distanceKm} km` : 'km not set', r.onwardFrom ? `onward from ${r.onwardFrom}` : r.otherHqName ? `into ${r.otherHqName} HQ` : null].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  {people.map((p) => {
                    const on = (draft[p.userId] ?? []).includes(r.id);
                    const was = (saved[p.userId] ?? []).includes(r.id);
                    return (
                      <td key={p.userId} className={`px-2 py-2 text-center ${on !== was ? 'bg-warning-bg' : ''}`}>
                        <input
                          type="checkbox"
                          aria-label={`${p.name} works ${r.name}`}
                          checked={on}
                          disabled={readOnly || saving || !canTick(r, draft[p.userId] ?? [])}
                          onChange={() => toggle(p.userId, r.id)}
                          className="size-4 rounded border-border-strong accent-[var(--color-accent)]"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {warnings.length > 0 ? (
          <div className="space-y-1 border-t border-border px-5 py-3">
            {warnings.map((p) => (
              <p key={p.userId} className="flex items-start gap-2 text-sm text-warning-fg">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {`${p.name} holds doctors no ticked route reaches: `}
                  {p.unreachable.map((u) => `${u.placeName} (${u.doctors})`).join(', ')}
                </span>
              </p>
            ))}
          </div>
        ) : null}
      </DataState>
    </Card>
  );
}
