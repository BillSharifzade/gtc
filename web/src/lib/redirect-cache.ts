// The redirects from the old site's addresses, as the proxy keeps them in memory.
//
// The state lives on globalThis because the proxy and the route handlers are separate bundles
// inside one server process: the cache-refresh hook has to reach the very object the proxy reads.

type State = { map: Map<string, string>; loadedAt: number; loading: Promise<void> | null; changes: number };

const g = globalThis as typeof globalThis & { __gtcRedirects?: State };
export const redirectCache: State = (g.__gtcRedirects ??= { map: new Map(), loadedAt: 0, loading: null, changes: 0 });

/** The list was edited in the admin panel: the next visitor waits for a fresh copy. */
export function forgetRedirects() {
  redirectCache.changes++;
  redirectCache.loadedAt = 0;
}
