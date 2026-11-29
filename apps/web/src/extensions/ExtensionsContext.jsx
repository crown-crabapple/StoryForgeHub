// The contributions of approved extensions, from GET /api/extensions/active: fetched once when the app loads and again after an approval or a revoke.
// It only ever talks to the local StoryForge server. Without a provider (a part rendered alone, tests) nothing is contributed.
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useApi } from '../api.js';
import { NO_ACTIVE, normalizeActive } from './extensions-model.js';

const ExtensionsContext = createContext({ active: NO_ACTIVE, reload: () => {} });

/** @param {{ children: import('react').ReactNode, initial?: any }} props `initial`: a GET /api/extensions/active answer to start from (no request is made; tests) */
export function ExtensionsProvider({ children, initial = null }) {
  const [rev, setRev] = useState(0);
  const fetched = useApi(initial ? null : '/api/extensions/active', String(rev));
  const raw = initial ?? fetched.data;
  const active = useMemo(() => normalizeActive(raw), [raw]);
  const reload = useCallback(() => setRev((n) => n + 1), []);
  const value = useMemo(() => ({ active, reload }), [active, reload]);
  return <ExtensionsContext.Provider value={value}>{children}</ExtensionsContext.Provider>;
}

/** @returns {{ active: ReturnType<typeof normalizeActive>, reload: () => void }} */
export const useExtensions = () => useContext(ExtensionsContext);
