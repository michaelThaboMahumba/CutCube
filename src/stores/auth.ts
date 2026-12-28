import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { getSupabase } from '@/lib/supabase';

export type AuthMode = 'sign-in' | 'sign-up';

export type AuthOutcome =
  | { kind: 'signed-in'; message: string }
  | { kind: 'confirmation_sent'; message: string }
  | { kind: 'error'; message: string };

/** One typed result for both auth modes, so the dialog never guesses state. */
export async function authenticate(
  client: SupabaseClient,
  mode: AuthMode,
  email: string,
  password: string,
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

  const { data, error } = await client.auth.signUp({ email: address, password });
  if (error) return { kind: 'error', message: error.message };
  if (data.session) return { kind: 'signed-in', message: 'Account created. You are signed in.' };
  return {
    kind: 'confirmation_sent',
    message: `Check ${address} to confirm your email, then sign in.`,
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
    set({ session: data.session, ready: true });
    supabase.auth.onAuthStateChange((_event, session) => set({ session }));
  },

  submitAuth: async (mode, email, password) => {
    const supabase = await getSupabase();
    if (!supabase) return { kind: 'error', message: 'Sign in is not available in this build.' };
    const outcome = await authenticate(supabase, mode, email, password);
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
