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

  async function loadAccess(nextSession: Session | null, gen: number): Promise<Access | null> {
    if (!nextSession) {
      if (gen === generation.current) setAccess(null);
      return null;
    }
    try {
      const { data, error } = await supabase.rpc('current_user_access').single();
      if (error) {
        if (gen === generation.current) setAccess(null);
        return null;
      }
      const nextAccess = parseAccess(data);
      // Only the latest generation may write state, but a superseded load must
      // still return its result: during sign-in, onAuthStateChange (SIGNED_IN)
      // routinely starts a newer load while login is awaiting refreshAccess(),
      // and returning null there made login treat a valid account as
      // unavailable and sign the user straight back out.
      if (gen === generation.current) setAccess(nextAccess);
      return nextAccess;
    } catch (error) {
      console.error(formatErrorForLog(error));
      if (gen === generation.current) setAccess(null);
      return null;
    }
  }

  async function applySession(nextSession: Session | null): Promise<Access | null> {
    const gen = ++generation.current;
    setSession(nextSession);
    return loadAccess(nextSession, gen);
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
