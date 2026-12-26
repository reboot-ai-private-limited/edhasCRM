'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { PageHeader } from '@/components/ui/PageHeader';
import { inboxApi } from '@/lib/api/endpoints/inbox';
import { toErrorState } from '@/lib/api/toErrorState';
import { formatDateTime } from '@/lib/format';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

/** The signed-in person's own messages. Opening one marks it read. */
export function MyMessagesScreen() {
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery(
    authedQueryOptions({ queryKey: [...keys.inbox.all(), 'mine'], fetch: (token, signal) => inboxApi.mine(token, signal), staleTime: staleTime.live }),
  );
  const markRead = useApiMutation<string>({ call: (token, id) => inboxApi.markRead(token, id), invalidates: [keys.inbox.all()] });
  return (
    <>
      <PageHeader title="My messages" />
      <DataState
        isLoading={query.isLoading}
        error={query.error ? toErrorState(query.error, () => void query.refetch()) : null}
        isEmpty={query.data?.items.length === 0}
        empty={{ title: 'No messages' }}
      >
        <Card>
          <ul className="divide-y divide-border">
            {(query.data?.items ?? []).map((m) => (
              <li key={m.id} className="px-5 py-3 text-sm">
                <button
                  type="button"
                  aria-expanded={open === m.id}
                  className="flex w-full items-center justify-between gap-3 text-left"
                  onClick={() => {
                    setOpen(open === m.id ? null : m.id);
                    if (!m.read) markRead.mutate(m.id);
                  }}
                >
                  <span className="flex items-center gap-2">
                    <span className={m.read ? '' : 'font-semibold'}>{m.title}</span>
                    {m.read ? null : <Badge tone="accent">New</Badge>}
                  </span>
                  <span className="shrink-0 text-text-muted">{formatDateTime(m.sentAt)}</span>
                </button>
                {open === m.id ? (
                  <div className="mt-2 space-y-2 text-text-muted">
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    {m.attachments.map((a) => (
                      <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="block text-accent hover:underline">
                        {a.name}
                      </a>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      </DataState>
    </>
  );
}
