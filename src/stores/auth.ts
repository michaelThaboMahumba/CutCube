import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { getSupabase } from '@/lib/supabase';

interface AuthState {
  session: Session | null;
  ready: boolean;
  init: () => Promise<void>;
  continueAnonymously: () => Promise<void>;
  sendMagicLink: (email: string) => Promise<string>;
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

  continueAnonymously: async () => {
    const supabase = await getSupabase();
    if (!supabase) return;
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    set({ session: data.session });
  },

  sendMagicLink: async (email) => {
    const supabase = await getSupabase();
    if (!supabase) return 'Sign-in isn’t available in this build.';
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    return error ? error.message : `Magic link sent to ${email}.`;
  },

  signOut: async () => {
    const supabase = await getSupabase();
    await supabase?.auth.signOut();
    set({ session: null });
  },
}));
