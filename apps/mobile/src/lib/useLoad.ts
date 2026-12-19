import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';
import { cacheGet, cacheSet } from './storage';

/**
 * Loads live data for a screen. When cacheKey is given, the last good copy is kept on the phone and shown,
 * marked offline, if THE NET service cannot be reached. Without a connection nothing is invented.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], cacheKey?: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const fnRef = useRef(fn); fnRef.current = fn;
  const run = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fnRef.current();
      setData(d); setError(null); setOffline(false);
      if (cacheKey) cacheSet(cacheKey, d);
    } catch (e) {
      if (cacheKey && e instanceof ApiError && e.status === 0) {
        const c = await cacheGet<T>(cacheKey);
        if (c) { setData(c); setOffline(true); setError(null); setLoading(false); return; }
      }
      setError(e);
    } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, ...deps]);
  useEffect(() => { run(); }, [run]);
  return { data, error, loading, offline, reload: run, setData };
}
