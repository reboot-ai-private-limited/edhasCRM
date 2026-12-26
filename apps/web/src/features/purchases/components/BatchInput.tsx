'use client';

import { batchKey } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Input } from '@/components/ui/Input';
import { financeApi } from '@/lib/api/endpoints/finance';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';

const monthYear = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * The batch on a sales line: a searchable list of the batches bought of this product (expiry and units left), and any other batch can be typed.
 * Picking a listed one also gives its expiry (`MM/YYYY`).
 */
export function BatchInput({ productId, value, onChange, label, maxLength, invalid }: { productId: string; value: string; onChange: (batchNo: string, expiry: string | null) => void; label: string; maxLength: number; invalid?: boolean }) {
  const listId = useId();
  const batches = useQuery(authedQueryOptions({ queryKey: keys.purchases.batches(), fetch: financeApi.batches, staleTime: staleTime.live }));
  const mine = (batches.data ?? []).filter((b) => b.productId === productId);
  const known = mine.find((b) => batchKey(b.batchNo) === batchKey(value));
  return (
    <div>
      <Input
        aria-label={label}
        placeholder="Batch no."
        list={listId}
        autoComplete="off"
        maxLength={maxLength}
        value={value}
        aria-invalid={invalid}
        onChange={(e) => {
          const picked = mine.find((b) => b.batchNo === e.target.value);
          onChange(e.target.value, picked ? monthYear(picked.expiry) : null);
        }}
      />
      <datalist id={listId}>
        {mine.map((b) => (
          <option key={b.batchNo} value={b.batchNo}>{`Expiry ${monthYear(b.expiry)} · ${b.left} left`}</option>
        ))}
      </datalist>
      {batches.data && value.trim() ? (
        <p className={`mt-1 text-xs ${known ? 'text-text-subtle' : 'text-warning-fg'}`}>{known ? `Expiry ${monthYear(known.expiry)} · ${known.left} left` : 'Not in purchases yet'}</p>
      ) : null}
    </div>
  );
}
