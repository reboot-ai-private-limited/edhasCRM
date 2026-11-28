'use client';

import type { ConfigSettingDto } from '@edhas/contracts';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/components/ui/cn';
import { FINANCIAL_YEAR_TAB, displayValue, searchSettings } from '../lib/settings';

/** Where choosing a result goes: a tab, and (for a setting) the row on it. */
export type SearchTarget = { tab: string; setting?: string };

const MOST_SHOWN = 30;
/** The Financial year card is not one of the server's settings, so it is findable by what it is about. */
const FINANCIAL_YEAR_WORDS = 'financial year close closed reopen payroll expense payments lock';

/**
 * Search for a setting by what you remember of it: its name, a word of its description, the value it holds, the default it came with.
 * Choosing a result opens its tab and shows the row (the screen scrolls to it and marks it for a moment).
 */
export function SettingsSearchDialog({
  open,
  onOpenChange,
  settings,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: readonly ConfigSettingDto[];
  onPick: (target: SearchTarget) => void;
}) {
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const hits = useMemo(() => searchSettings(settings, term).slice(0, MOST_SHOWN), [settings, term]);
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const showYear = words.length > 0 && words.every((w) => FINANCIAL_YEAR_WORDS.includes(w));
  const count = hits.length + (showYear ? 1 : 0);

  useEffect(() => setActive(0), [term]);
  useEffect(() => {
    if (!open) setTerm('');
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(index: number) {
    const year = showYear ? 0 : -1;
    if (index === year) onPick({ tab: FINANCIAL_YEAR_TAB });
    else {
      const hit = hits[index - (showYear ? 1 : 0)];
      if (hit) onPick({ tab: hit.setting.module, setting: hit.setting.key });
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Search settings" description="Find a setting by its name, what it does, the value it holds or its default.">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
        <input
          autoFocus
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          role="combobox"
          aria-expanded={count > 0}
          aria-controls="settings-search-results"
          aria-activedescendant={count > 0 ? `settings-search-${active}` : undefined}
          aria-label="Search settings"
          placeholder="e.g. geofence, deadline, 50 km, high impact"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, Math.max(count - 1, 0)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && count > 0) {
              e.preventDefault();
              choose(active);
            }
          }}
          className="h-10 w-full rounded-md border border-border-strong bg-surface pl-9 pr-3 text-sm text-text placeholder:text-text-subtle focus-visible:border-accent focus-visible:shadow-focus focus-visible:outline-none"
        />
      </div>
      <div className="mt-3" aria-live="polite">
        {words.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-text-muted">Type a name, a word from the description, a value or a default.</p>
        ) : count === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-text-muted">No setting matches “{term.trim()}”.</p>
        ) : (
          <ul id="settings-search-results" ref={listRef} role="listbox" aria-label="Settings found" className="max-h-[50vh] space-y-1 overflow-y-auto">
            {showYear ? (
              <Result index={0} active={active === 0} onChoose={choose} onHover={setActive}>
                <span className="text-sm font-medium text-text">Close or reopen a financial year</span>
                <span className="text-xs text-text-subtle">Financial year</span>
              </Result>
            ) : null}
            {hits.map((h, i) => {
              const index = i + (showYear ? 1 : 0);
              const s = h.setting;
              return (
                <Result key={s.key} index={index} active={active === index} onChoose={choose} onHover={setActive}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-text">{s.label}</span>
                    {s.impact === 'HIGH' ? <Badge tone="warning">High impact</Badge> : null}
                    {!s.valid ? <Badge tone="danger">Invalid value</Badge> : null}
                  </span>
                  <span className="text-xs text-text-subtle">
                    {s.moduleLabel} · now {displayValue(s, s.value)}
                    {!s.isDefault ? ` (default ${displayValue(s, s.default)})` : ''} · matched in {h.matchedIn}
                  </span>
                </Result>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function Result({ index, active, onChoose, onHover, children }: { index: number; active: boolean; onChoose: (i: number) => void; onHover: (i: number) => void; children: React.ReactNode }) {
  return (
    <li id={`settings-search-${index}`} role="option" aria-selected={active} data-index={index}>
      <button
        type="button"
        tabIndex={-1}
        onClick={() => onChoose(index)}
        onMouseMove={() => onHover(index)}
        className={cn('flex w-full flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left', active ? 'bg-accent-soft' : 'hover:bg-surface-hover')}
      >
        {children}
      </button>
    </li>
  );
}
