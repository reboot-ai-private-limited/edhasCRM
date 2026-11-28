'use client';

import * as RadixTabs from '@radix-ui/react-tabs';
import type { ConfigSettingDto } from '@edhas/contracts';
import type { ReactNode } from 'react';
import { cn } from '@/components/ui/cn';
import { FINANCIAL_YEAR_TAB, sectionTone, type SettingGroup } from '../lib/settings';

/**
 * The settings groups as tabs: a rail down the left on a wide screen, a scrollable row on a phone. Each tab says in words how many
 * of its settings are invalid or high impact (colour alone is not enough). The active tab lives in the address, so a reload or a shared
 * link opens the same one.
 */
export function SettingsTabs({ groups, value, onValueChange, panel }: { groups: readonly SettingGroup[]; value: string; onValueChange: (tab: string) => void; panel: (tab: string) => ReactNode }) {
  return (
    <RadixTabs.Root value={value} onValueChange={onValueChange} orientation="vertical" className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
      <RadixTabs.List aria-label="Setting groups" className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        <Trigger id={FINANCIAL_YEAR_TAB} active={value === FINANCIAL_YEAR_TAB} label="Financial year" />
        {groups.map((g) => (
          <Trigger key={g.module} id={g.module} active={value === g.module} label={g.label} items={g.items} module={g.module} />
        ))}
      </RadixTabs.List>
      <div className="min-w-0">
        <RadixTabs.Content value={FINANCIAL_YEAR_TAB} className="focus-visible:outline-none">
          {panel(FINANCIAL_YEAR_TAB)}
        </RadixTabs.Content>
        {groups.map((g) => (
          <RadixTabs.Content key={g.module} value={g.module} className="focus-visible:outline-none">
            {panel(g.module)}
          </RadixTabs.Content>
        ))}
      </div>
    </RadixTabs.Root>
  );
}

function Trigger({ id, active, label, items, module }: { id: string; active: boolean; label: string; items?: readonly ConfigSettingDto[]; module?: string }) {
  const tone = module ? sectionTone(module) : null;
  const broken = items?.filter((s) => !s.valid).length ?? 0;
  const high = items?.filter((s) => s.impact === 'HIGH').length ?? 0;
  return (
    <RadixTabs.Trigger
      value={id}
      className={cn(
        'flex shrink-0 items-center gap-2 rounded-md border-l-4 px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:shadow-focus focus-visible:outline-none lg:w-full',
        active ? (tone?.header ?? 'border-accent bg-accent-soft text-accent-soft-text') : 'border-transparent text-text-muted hover:bg-surface-hover hover:text-text',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {items ? (
          <span className="block text-xs font-normal opacity-80">
            {items.length} {items.length === 1 ? 'setting' : 'settings'}
            {high > 0 ? ` · ${high} high impact` : ''}
          </span>
        ) : null}
      </span>
      {broken > 0 ? <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{broken} invalid</span> : null}
    </RadixTabs.Trigger>
  );
}
