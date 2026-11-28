'use client';

import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { DataState } from '@/components/ui/DataState';
import { PageHeader } from '@/components/ui/PageHeader';
import { TopProgressBar } from '@/components/ui/TopProgressBar';
import { cn } from '@/components/ui/cn';
import { toErrorState } from '@/lib/api/toErrorState';
import { useSession } from '@/lib/auth/SessionProvider';
import { useFilterParams } from '@/lib/hooks/useFilterParams';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useSettings } from '../hooks/useSettings';
import { FINANCIAL_YEAR_TAB, groupSettings, invalidSettings, resolveTab, sectionTone } from '../lib/settings';
import { FinancialYearCard } from './FinancialYearCard';
import { SettingRow } from './SettingRow';
import { SettingsSearchDialog, type SearchTarget } from './SettingsSearchDialog';
import { SettingsTabs } from './SettingsTabs';

/** How long a row found by search stays marked. */
const MARK_MS = 2500;
const MARK = ['ring-2', 'ring-inset', 'ring-accent', 'bg-accent-soft'];

/** The system-wide settings every module reads: deadlines, limits, switches. Admin only. */
export function SettingsScreen() {
  const role = useSession().user?.role;
  const readOnly = useIsReadOnly();
  const { values, update } = useFilterParams(['tab', 'setting']);
  const query = useSettings();
  const all = query.data ?? [];
  const groups = groupSettings(all);
  const broken = invalidSettings(all);
  const tab = resolveTab(values.tab, groups);
  const [searching, setSearching] = useState(false);

  // Ctrl/Cmd+K, or "/" outside a field, opens the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName));
      if ((e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        setSearching(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // A setting found by search: once its tab is showing, scroll to the row and mark it for a moment.
  const wanted = values.setting;
  useEffect(() => {
    if (!wanted || all.length === 0) return;
    let timer: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      const row = document.getElementById(`setting-${wanted}`);
      if (!row) return;
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row.classList.add(...MARK);
      timer = window.setTimeout(() => row.classList.remove(...MARK), MARK_MS);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [wanted, tab, all.length]);

  const go = (target: SearchTarget) => update({ tab: target.tab, setting: target.setting });
  const firstBroken = groups.find((g) => g.items.some((s) => !s.valid));

  if (role !== 'ADMIN') {
    return (
      <>
        <PageHeader title="System settings" />
        <p className="rounded-lg border border-border bg-surface-subtle p-6 text-sm text-text-muted">Only an Admin can see or change the system settings.</p>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="System settings"
        description="Deadlines, limits and switches every part of the system reads. A change applies from the next time it is read; nothing already recorded is rewritten."
        actions={
          <Button variant="secondary" size="sm" onClick={() => setSearching(true)} aria-keyshortcuts="Control+K">
            <Search aria-hidden className="size-4" />
            Search settings
            <kbd className="ml-1 hidden rounded border border-border px-1.5 text-xs text-text-subtle sm:inline">Ctrl K</kbd>
          </Button>
        }
      />
      {readOnly ? (
        <p role="status" className="mb-6 rounded-lg border border-border bg-surface-subtle p-4 text-sm text-text-muted">
          A past financial year is open, so settings are read-only. Switch the financial year back to Current to change them.
        </p>
      ) : null}
      {broken > 0 ? (
        <p role="alert" className="mb-6 rounded-lg border border-danger bg-danger-bg p-4 text-sm text-danger-fg">
          {broken} {broken === 1 ? 'setting holds' : 'settings hold'} a value that breaks {broken === 1 ? 'its' : 'their'} rules, so the system fails whenever it reads {broken === 1 ? 'it' : 'them'}. They are marked in the tabs: save a valid value for each.
          {firstBroken ? (
            <>
              {' '}
              <button type="button" className="font-medium underline" onClick={() => go({ tab: firstBroken.module })}>
                Go to {firstBroken.label}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      <TopProgressBar active={query.isFetching && !query.isLoading} />
      <DataState
        isLoading={query.isLoading}
        error={query.error ? toErrorState(query.error, () => void query.refetch()) : null}
        isEmpty={groups.length === 0}
        empty={{ title: 'No settings found', description: 'No settings were found.' }}
      >
        <SettingsTabs
          groups={groups}
          value={tab}
          onValueChange={(next) => go({ tab: next })}
          panel={(id) => {
            if (id === FINANCIAL_YEAR_TAB) return <FinancialYearCard readOnly={readOnly} />;
            const g = groups.find((x) => x.module === id);
            if (!g) return null;
            const tone = sectionTone(g.module);
            const high = g.items.filter((s) => s.impact === 'HIGH').length;
            return (
              <section className="overflow-hidden rounded-lg border border-border bg-surface">
                <h2 className={cn('flex flex-wrap items-center gap-3 border-l-4 px-5 py-3.5 text-[15px] font-semibold', tone.header)}>
                  <span className="min-w-0 flex-1">{g.label}</span>
                  {high > 0 ? <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', tone.chip)}>{high} high impact</span> : null}
                  <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', tone.chip)}>{g.items.length} {g.items.length === 1 ? 'setting' : 'settings'}</span>
                </h2>
                <div className={tone.body}>
                  <ul className={cn('divide-y', tone.divide)}>
                    {g.items.map((s) => (
                      // Keyed by the stored value too, so a save (or a change made elsewhere) restarts the row's draft from what is now stored.
                      <SettingRow key={`${s.key}:${s.value}`} setting={s} all={all} readOnly={readOnly} />
                    ))}
                  </ul>
                </div>
              </section>
            );
          }}
        />
      </DataState>
      <SettingsSearchDialog open={searching} onOpenChange={setSearching} settings={all} onPick={go} />
    </>
  );
}
