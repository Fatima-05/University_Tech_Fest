import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';

/**
 * Fetch JSON from the API for the current path. Changing `path` cancels the
 * previous request, so stale responses can never overwrite newer ones.
 */
export function useApiResource(path) {
  const [reloadCount, setReloadCount] = useState(0);
  const [state, setState] = useState({ path: null, data: null, loading: true, error: null });

  useEffect(() => {
    if (!path) {
      setState({ path: null, data: null, loading: false, error: null });
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    // Keep already-loaded data visible while the same path refreshes, so a
    // reload never swaps the page back to a full-screen loader. A different
    // path always starts fresh, which also prevents stale data flashing.
    setState((previous) =>
      previous.path === path && previous.data
        ? { ...previous, loading: true, error: null }
        : { path, data: null, loading: true, error: null },
    );

    apiFetch(path, { signal: controller.signal })
      .then((data) => {
        if (active) setState({ path, data, loading: false, error: null });
      })
      .catch((error) => {
        if (!active || error?.name === 'AbortError') return;
        setState({ path, data: null, loading: false, error });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [path, reloadCount]);

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  const current =
    state.path === path ? state : { path, data: null, loading: Boolean(path), error: null };

  return { ...current, reload };
}
