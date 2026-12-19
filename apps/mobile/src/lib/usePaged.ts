import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads a long list one page at a time. fetchPage gets the cursor of the next page (null for the first)
 * and returns the rows plus the cursor after them, or null when there are no more.
 */
export function usePaged<T, C = number>(fetchPage: (cursor: C | null) => Promise<{ rows: T[]; next: C | null }>, deps: unknown[]) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [next, setNext] = useState<C | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const fn = useRef(fetchPage); fn.current = fetchPage;
  const gen = useRef(0);
  const reload = useCallback(async () => {
    const g = ++gen.current;
    setLoading(true);
    try { const r = await fn.current(null); if (g !== gen.current) return; setRows(r.rows); setNext(r.next); setError(null); }
    catch (e) { if (g === gen.current) setError(e); }
    finally { if (g === gen.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  const loadMore = useCallback(async () => {
    if (next == null || more) return;
    const g = gen.current;
    setMore(true);
    try { const r = await fn.current(next); if (g !== gen.current) return; setRows(x => [...(x ?? []), ...r.rows]); setNext(r.next); }
    catch (e) { if (g === gen.current) setError(e); }
    finally { setMore(false); }
  }, [next, more]);
  return { rows, error, loading, reload, loadMore, hasMore: next != null, loadingMore: more, setRows };
}

/** Offset paging: asks for one row more than the page size to know whether another page exists. */
export async function offsetPage<T>(get: (limit: number, offset: number) => Promise<T[]>, offset: number | null, size: number) {
  const o = offset ?? 0;
  const r = await get(size + 1, o);
  return { rows: r.slice(0, size), next: r.length > size ? o + size : null };
}
