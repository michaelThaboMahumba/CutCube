import type { EmailOtpType, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { getSupabase } from '@/lib/supabase';

interface AuthState {
  session: Session | null;
  ready: boolean;
  init: () => Promise<void>;
  continueAnonymously: () => Promise<void>;
  sendMagicLink: (email: string) => Promise<string>;
  verifyEmailOtp: (email: string, token: string, type?: EmailOtpType) => Promise<string>;
  signOut: () => Promise<void>;
}

export type EmailLinkOutcome =
  | { kind: 'magic_link_sent' | 'confirmation_sent' | 'linked'; message: string }
  | { kind: 'email_exists' | 'error'; message: string };

/**
 * Send a magic link, or link the email to the current anonymous account so
 * its user ID (and therefore all of its data) is preserved.
 *
 * Calling signInWithOtp while signed in anonymously would create a second
 * user and orphan the anonymous account; Supabase's documented conversion
 * path is updateUser({ email }).
 */
export async function requestEmailLink(
  client: SupabaseClient,
  email: string,
): Promise<EmailLinkOutcome> {
  const address = email.trim();
  if (!address) return { kind: 'error', message: 'Enter your email address.' };

  const { data: userData } = await client.auth.getUser();
  if (userData.user?.is_anonymous) {
    const { data, error } = await client.auth.updateUser({ email: address });
    if (error) {
      if (error.code === 'email_exists' || /already (registered|exists)/i.test(error.message)) {
        return {
          kind: 'email_exists',
          message: 'That email already has an account. Sign in to it to keep using CutCube.',
        };
      }
      return { kind: 'error', message: error.message };
    }
    // With email confirmations enabled, the user stays anonymous until they
    // confirm; refreshSession() clears the stale is_anonymous claim afterwards.
    const pendingConfirmation = Boolean(
      (data.user as (User & { new_email?: string }) | null)?.new_email,
    );
    if (!pendingConfirmation) {
      await client.auth.refreshSession();
      return { kind: 'linked', message: 'Email added to your account.' };
    }
    return {
      kind: 'confirmation_sent',
      message: `Check ${address} to confirm your email and keep your projects.`,
    };
  }

  const { error } = await client.auth.signInWithOtp({
    email: address,
    options: { shouldCreateUser: true },
  });
  if (error) return { kind: 'error', message: error.message };
  return { kind: 'magic_link_sent', message: `Magic link sent to ${address}.` };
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
    const outcome = await requestEmailLink(supabase, email);
    return outcome.message;
  },

  verifyEmailOtp: async (email, token, type = 'email') => {
    const supabase = await getSupabase();
    if (!supabase) return 'Sign-in isn’t available in this build.';
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type,
    });
    if (error) return error.message;
    await supabase.auth.refreshSession();
    set({ session: data.session });
    return 'Signed in.';
  },

  signOut: async () => {
    const supabase = await getSupabase();
    await supabase?.auth.signOut();
    set({ session: null });
  },
}));
