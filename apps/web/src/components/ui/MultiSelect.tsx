'use client';

import { Check, ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from './cn';
import { fieldClass } from './Input';

export interface MultiSelectOption {
  value: string;
  label: string;
  /** Not choosable now, with the reason shown beside it ("already in another list"). A kind already chosen stays removable. */
  disabledReason?: string | undefined;
}

/**
 * Pick any number of options from a short list: the chosen ones show as chips (each removable on its own), and the list opens below with a
 * checkbox per option. For a list too long to scan use `SearchableSelect`; this one is for a handful of named choices.
 */
export function MultiSelect({
  value,
  onValueChange,
  options,
  placeholder = 'None chosen',
  'aria-label': ariaLabel,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
  disabled = false,
}: {
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  options: readonly MultiSelectOption[];
  placeholder?: string;
  'aria-label'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  // A value the list no longer offers (an older one) is still shown and can be removed, so nothing chosen is ever hidden.
  const extra = value.filter((v) => !options.some((o) => o.value === v));
  const rows: MultiSelectOption[] = [...options, ...extra.map((v) => ({ value: v, label: v }))];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (v: string) => onValueChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <div ref={root} className="relative">
      <div className={cn(fieldClass, 'flex min-h-10 flex-wrap items-center gap-1.5 py-1.5 pr-1')} aria-invalid={invalid} aria-describedby={describedBy}>
        {value.length === 0 ? <span className="text-text-subtle">{placeholder}</span> : null}
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pl-2.5 pr-1 text-xs font-medium text-accent-soft-text">
            {labelOf(v)}
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${labelOf(v)}`}
              onClick={() => toggle(v)}
              className="rounded-full p-0.5 hover:bg-black/10 focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed"
            >
              <X aria-hidden className="size-3" />
            </button>
          </span>
        ))}
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-text-muted hover:bg-surface-hover focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          Choose
          <ChevronDown aria-hidden className="size-4" />
        </button>
      </div>
      {open ? (
        <ul id={listId} role="listbox" aria-multiselectable aria-label={ariaLabel} className="absolute left-0 top-full z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-pop">
          {rows.length === 0 ? <li className="px-3 py-2 text-sm text-text-muted">Nothing to choose from.</li> : null}
          {rows.map((o) => {
            const checked = value.includes(o.value);
            const blocked = !checked && o.disabledReason !== undefined;
            return (
              <li key={o.value} role="option" aria-selected={checked} aria-disabled={blocked || undefined}>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => toggle(o.value)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-text hover:bg-surface-hover focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:text-text-subtle disabled:hover:bg-transparent"
                >
                  <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded border', checked ? 'border-accent bg-accent text-white' : 'border-border-strong')}>
                    {checked ? <Check className="size-3" /> : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {blocked ? <span className="shrink-0 text-xs text-text-subtle">{o.disabledReason}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
