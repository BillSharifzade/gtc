'use client';
// Loaded data, kept between screens: opening a section again shows what was there at once and
// refreshes it in the background.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { ApiFail, get } from './api';

type Entry = { data?: unknown; error?: ApiFail; loading: boolean };
const entries = new Map<string, Entry>();
const subs = new Map<string, Set<() => void>>();
const EMPTY: Entry = { loading: true };

function set(path: string, next: Entry) {
  entries.set(path, next);
  subs.get(path)?.forEach(f => f());
}

/** Fetches a path into the store. Screens that show it re-render when it arrives. */
export async function load(path: string): Promise<void> {
  const cur = entries.get(path);
  set(path, { data: cur?.data, loading: true });
  try {
    set(path, { data: await get(path), loading: false });
  } catch (e) {
    set(path, { data: cur?.data, error: e instanceof ApiFail ? e : new ApiFail(0, 'error'), loading: false });
  }
}

/** Re-fetches everything on screen whose path starts with one of the prefixes (after a save). */
export function refresh(...prefixes: string[]) {
  for (const path of entries.keys()) {
    if (!prefixes.some(p => path.startsWith(p))) continue;
    if (subs.get(path)?.size) void load(path);
    else entries.delete(path);
  }
}

/** Puts a fresh value in without a request (the API returned it from a save). */
export const remember = (path: string, data: unknown) => set(path, { data, loading: false });

/** Drops one path without asking for it again: the thing it showed was just deleted. */
export const forget = (path: string) => { entries.delete(path); };

/** Forgets everything: on sign-out, so the next person starts clean. */
export function forgetAll() {
  for (const path of [...entries.keys()]) entries.delete(path);
}

export function useLoad<T>(path: string | null): { data: T | undefined; error: ApiFail | undefined; loading: boolean; reload: () => Promise<void> } {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!path) return () => {};
      let set = subs.get(path);
      if (!set) subs.set(path, (set = new Set()));
      set.add(cb);
      return () => { set.delete(cb); };
    },
    [path],
  );
  const entry = useSyncExternalStore(subscribe, () => (path ? (entries.get(path) ?? EMPTY) : EMPTY), () => EMPTY);
  useEffect(() => { if (path) void load(path); }, [path]);
  const reload = useCallback(() => (path ? load(path) : Promise.resolve()), [path]);
  return { data: entry.data as T | undefined, error: entry.error, loading: entry.loading, reload };
}
