import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, setUnauthorizedHandler } from './api';
import { getToken, setToken, clearUserData } from './storage';
import type { Me } from './types';

type Ctx = {
  ready: boolean; me: Me | null; mfaPending: boolean;
  signIn: (email: string, password: string) => Promise<{ mfaRequired: boolean }>;
  register: (email: string, password: string, displayName: string, locale: 'en' | 'es') => Promise<void>;
  verifyMfa: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  business: Me['businesses'][number] | null;
  setBusinessId: (id: string) => void;
};
const Session = createContext<Ctx>(null as unknown as Ctx);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [mfaPending, setMfaPending] = useState(false);
  const [bizId, setBizId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!(await getToken())) { setMe(null); return; }
    try { setMe(await api<Me>('/v1/auth/me')); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { await setToken(null); setMe(null); } }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { setToken(null); setMe(null); });
    load().finally(() => setReady(true));
    return () => setUnauthorizedHandler(null);
  }, [load]);

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await api<{ token: string; mfaRequired: boolean }>('/v1/auth/login', { body: { email, password, client: 'mobile' }, auth: false });
    await setToken(r.token);
    setMfaPending(r.mfaRequired);
    await load();
    return { mfaRequired: r.mfaRequired };
  }, [load]);

  const register = useCallback(async (email: string, password: string, displayName: string, locale: 'en' | 'es') => {
    const r = await api<{ token: string }>('/v1/auth/register', { body: { email, password, displayName, locale, client: 'mobile', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago' }, auth: false });
    await setToken(r.token);
    await load();
  }, [load]);

  const verifyMfa = useCallback(async (code: string) => {
    await api('/v1/auth/mfa/verify', { body: { code } });
    setMfaPending(false);
    await load();
  }, [load]);

  const signOut = useCallback(async () => {
    try { await api('/v1/auth/logout', { method: 'POST' }); } catch { /* the token is dropped below either way */ }
    await setToken(null); await clearUserData();
    setMe(null); setMfaPending(false); setBizId(null);
  }, []);

  const business = useMemo(() => me?.businesses.find(b => b.id === bizId) ?? me?.businesses[0] ?? null, [me, bizId]);
  const value = useMemo(() => ({ ready, me, mfaPending, signIn, register, verifyMfa, signOut, refresh: load, business, setBusinessId: setBizId }),
    [ready, me, mfaPending, signIn, register, verifyMfa, signOut, load, business]);
  return <Session.Provider value={value}>{children}</Session.Provider>;
}
export const useSession = () => useContext(Session);
