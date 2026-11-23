import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useSessionUser } from '@/lib/session';

import { onReconnect, startConnectivityWatch } from './connectivity';
import { getSyncStatus, runSync, subscribeSyncStatus } from './engine';
import { countByStatus, listRecords, subscribeOutbox } from './outbox';
import type { OutboxRecord, OutboxStatus, SyncKind } from './types';

/** Live counts of the day's records by status. Refreshes whenever the outbox changes. */
export function useOutboxCounts(): Record<OutboxStatus, number> {
  const [counts, setCounts] = useState<Record<OutboxStatus, number>>({
    DRAFT: 0,
    QUEUED: 0,
    SYNCED: 0,
    FAILED: 0,
  });
  useEffect(() => {
    let alive = true;
    const refresh = () => countByStatus().then((c) => alive && setCounts(c));
    refresh();
    const unsubscribe = subscribeOutbox(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return counts;
}

export function useSyncStatus() {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus);
}

/**
 * Keeps the phone current while a user is signed in: syncs once at start, whenever the phone
 * comes back online, whenever the app returns to the foreground, and shortly after the outbox
 * changes (the draft backup, debounced). Mount once, in the root layout.
 */
export function useAutoSync() {
  const user = useSessionUser();
  // The /sync endpoints are FIELD-only; the other roles use the web portal and would get a 403.
  const signedIn = user?.role === 'FIELD';

  useEffect(() => {
    const stopWatch = startConnectivityWatch();
    return stopWatch;
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    void runSync();

    const offReconnect = onReconnect(() => void runSync());
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runSync();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offOutbox = subscribeOutbox(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void runSync(), 5000);
    });

    return () => {
      offReconnect();
      appState.remove();
      offOutbox();
      clearTimeout(timer);
    };
  }, [signedIn]);
}

/** Live list of this phone's records of one or more kinds (oldest first). Refreshes when the outbox changes. */
export function useRecords(kinds: SyncKind[]): { records: OutboxRecord[]; loaded: boolean } {
  const [state, setState] = useState<{ records: OutboxRecord[]; loaded: boolean }>({ records: [], loaded: false });
  const key = kinds.join(',');
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      listRecords().then((all) => alive && setState({ records: all.filter((r) => kinds.includes(r.kind)), loaded: true }));
    void refresh();
    const unsubscribe = subscribeOutbox(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
