import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { getSupabase } from '@/lib/supabase';

export type AuthMode = 'sign-in' | 'sign-up';

export type AuthOutcome =
  | { kind: 'signed-in'; message: string }
  | { kind: 'confirmation_sent'; message: string }
  | { kind: 'error'; message: string };

interface AuthUserLike {
  is_anonymous?: boolean;
  new_email?: string;
}

/** One typed result for both auth modes, so the dialog never guesses state. */
export async function authenticate(
  client: SupabaseClient,
  mode: AuthMode,
  email: string,
  password: string,
  currentUser?: AuthUserLike | null,
): Promise<AuthOutcome> {
  const address = email.trim();
  if (!address) return { kind: 'error', message: 'Enter your email address.' };
  if (!password) return { kind: 'error', message: 'Enter your password.' };
  if (mode === 'sign-up' && password.length < 6) {
    return { kind: 'error', message: 'Use at least 6 characters for your password.' };
  }

  if (mode === 'sign-in') {
    const { error } = await client.auth.signInWithPassword({ email: address, password });
    if (error) return { kind: 'error', message: error.message };
    return { kind: 'signed-in', message: 'Signed in.' };
  }

  // Adding credentials to an anonymous account keeps its user ID, so every
  // project and credit earned before signing up stays with the same account.
  if (currentUser?.is_anonymous) {
    const { data, error } = await client.auth.updateUser({ email: address, password });
    if (error) return { kind: 'error', message: error.message };
    if ((data.user as AuthUserLike | null)?.new_email) {
      return {
        kind: 'confirmation_sent',
        message: `Check ${address} to confirm your email and keep your projects.`,
      };
    }
    await client.auth.refreshSession();
    return { kind: 'signed-in', message: 'Account created. Your projects are saved.' };
  }

  const { data, error } = await client.auth.signUp({ email: address, password });
  if (error) return { kind: 'error', message: error.message };
  if (data.session) return { kind: 'signed-in', message: 'Account created. You are signed in.' };
  return {
    kind: 'confirmation_sent',
    message: `Check ${address} to confirm your email, then log in.`,
  };
}

interface AuthState {
  session: Session | null;
  ready: boolean;
  init: () => Promise<void>;
  submitAuth: (mode: AuthMode, email: string, password: string) => Promise<AuthOutcome>;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  ready: false,

  init: async () => {
    if (get().ready) return;
    const supabase = await getSupabase();
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    // Give first-time users an anonymous account right away, without a popup.
    if (!data.session) {
      const { data: anon, error } = await supabase.auth.signInAnonymously();
      if (!error && anon.session) {
        set({ session: anon.session, ready: true });
        supabase.auth.onAuthStateChange((_event, session) => set({ session }));
        return;
      }
    }
    set({ session: data.session, ready: true });
    supabase.auth.onAuthStateChange((_event, session) => set({ session }));
  },

  submitAuth: async (mode, email, password) => {
    const supabase = await getSupabase();
    if (!supabase) return { kind: 'error', message: 'Sign in is not available in this build.' };
    const outcome = await authenticate(
      supabase,
      mode,
      email,
      password,
      get().session?.user ?? null,
    );
    if (outcome.kind === 'signed-in') {
      const { data } = await supabase.auth.getSession();
      set({ session: data.session });
    }
    return outcome;
  },

  signOut: async () => {
    const supabase = await getSupabase();
    await supabase?.auth.signOut();
    set({ session: null });
  },
}));
