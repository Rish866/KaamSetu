import type { Session } from '@supabase/supabase-js';
import React, { createContext, PropsWithChildren, useContext, useEffect, useRef, useState } from 'react';
import { parseAccess, type Access } from '../lib/access';
import { formatErrorForLog } from '../lib/error-reporting';
import { supabase } from '../lib/supabase';

export type { AccountKind, Access } from '../lib/access';

type AuthValue = {
  access: Access | null;
  loading: boolean;
  refreshAccess: () => Promise<Access | null>;
  session: Session | null;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [loading, setLoading] = useState(true);
  // Generation guard: a slow access load for an older session must never
  // overwrite state for a newer one (e.g. sign-out while the RPC is in flight).
  const generation = useRef(0);
  // User of the most recent session applied. Duplicate loads for the SAME user
  // (refreshAccess() racing the SIGNED_IN event during login) must be allowed
  // to write state: login navigates as soon as refreshAccess() resolves, and
  // if access is still null then, the route guards bounce the user to /login
  // before the newer duplicate load lands. That bounce is what made signed-in
  // pages intermittently never render in CI.
  const latestUserId = useRef<string | null>(null);
  const inFlight = useRef<{ userId: string; promise: Promise<Access | null> } | null>(null);

  async function loadAccess(nextSession: Session | null, gen: number): Promise<Access | null> {
    if (!nextSession) {
      if (gen === generation.current) setAccess(null);
      return null;
    }
    const canWrite = () => gen === generation.current || nextSession.user.id === latestUserId.current;
    try {
      const { data, error } = await supabase.rpc('current_user_access').single();
      if (error) {
        if (canWrite()) setAccess(null);
        return null;
      }
      const nextAccess = parseAccess(data);
      if (canWrite()) setAccess(nextAccess);
      return nextAccess;
    } catch (error) {
      console.error(formatErrorForLog(error));
      if (canWrite()) setAccess(null);
      return null;
    }
  }

  async function applySession(nextSession: Session | null): Promise<Access | null> {
    const gen = ++generation.current;
    latestUserId.current = nextSession?.user.id ?? null;
    setSession(nextSession);
    if (!nextSession) return loadAccess(null, gen);
    // Dedupe concurrent loads for the same user (login refresh + auth event):
    // one RPC, and every awaiter resolves with access already in state.
    if (inFlight.current?.userId === nextSession.user.id) return inFlight.current.promise;
    const promise = loadAccess(nextSession, gen).finally(() => {
      if (inFlight.current?.promise === promise) inFlight.current = null;
    });
    inFlight.current = { userId: nextSession.user.id, promise };
    return promise;
  }

  async function refreshAccess() {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) console.error(formatErrorForLog(error));
      return applySession(data.session);
    } catch (error) {
      console.error(formatErrorForLog(error));
      return applySession(null);
    }
  }

  async function signOut() {
    generation.current += 1;
    latestUserId.current = null;
    inFlight.current = null;
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.error(formatErrorForLog(error));
    } finally {
      setSession(null);
      setAccess(null);
    }
  }

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) console.error(formatErrorForLog(error));
        if (mounted) await applySession(data.session);
      } catch (error) {
        console.error(formatErrorForLog(error));
        if (mounted) await applySession(null);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      void applySession(nextSession).finally(() => mounted && setLoading(false));
    });
    return () => {
      mounted = false;
      generation.current += 1;
      subscription.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <AuthContext.Provider value={{ access, loading, refreshAccess, session, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
