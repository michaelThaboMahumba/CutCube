import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { requestEmailLink } from './auth';

function fakeClient(opts: {
  anonymous?: boolean;
  email?: string;
  updateResult?: { data?: { user: User }; error?: { message: string; code?: string } };
}) {
  const calls = {
    updateUser: vi.fn(async () => opts.updateResult ?? { data: { user: null }, error: null }),
    signInWithOtp: vi.fn(async () => ({ error: null })),
    refreshSession: vi.fn(async () => ({ data: { session: null }, error: null })),
  };
  const client = {
    auth: {
      getUser: vi.fn(async () => ({
        data: {
          user: opts.anonymous
            ? { id: 'anon-1', is_anonymous: true }
            : { id: 'perm-1', is_anonymous: false, email: opts.email ?? 'a@example.com' },
        },
      })),
      ...calls,
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe('requestEmailLink', () => {
  it('links an email to an anonymous user instead of creating a second account', async () => {
    const { client, calls } = fakeClient({
      anonymous: true,
      updateResult: {
        data: { user: { id: 'anon-1', is_anonymous: true, new_email: 'new@example.com' } as User },
      },
    });
    const outcome = await requestEmailLink(client, ' new@example.com ');
    expect(outcome.kind).toBe('confirmation_sent');
    expect(calls.updateUser).toHaveBeenCalledWith({ email: 'new@example.com' });
    expect(calls.signInWithOtp).not.toHaveBeenCalled();
    expect(calls.refreshSession).not.toHaveBeenCalled();
  });

  it('refreshes the session when email confirmation is not required', async () => {
    const { client, calls } = fakeClient({
      anonymous: true,
      updateResult: { data: { user: { id: 'anon-1', is_anonymous: false } as User } },
    });
    const outcome = await requestEmailLink(client, 'new@example.com');
    expect(outcome.kind).toBe('linked');
    expect(calls.refreshSession).toHaveBeenCalledOnce();
    expect(calls.signInWithOtp).not.toHaveBeenCalled();
  });

  it('explains an email conflict without creating a duplicate user', async () => {
    const { client, calls } = fakeClient({
      anonymous: true,
      updateResult: { error: { message: 'Email exists', code: 'email_exists' } },
    });
    const outcome = await requestEmailLink(client, 'taken@example.com');
    expect(outcome.kind).toBe('email_exists');
    expect(outcome.message).toMatch(/already has an account/i);
    expect(calls.signInWithOtp).not.toHaveBeenCalled();
  });

  it('sends a magic link for users who are not anonymous', async () => {
    const { client, calls } = fakeClient({ anonymous: false });
    const outcome = await requestEmailLink(client, 'a@example.com');
    expect(outcome.kind).toBe('magic_link_sent');
    expect(calls.signInWithOtp).toHaveBeenCalledWith({
      email: 'a@example.com',
      options: { shouldCreateUser: true },
    });
    expect(calls.updateUser).not.toHaveBeenCalled();
  });

  it('rejects an empty address', async () => {
    const { client, calls } = fakeClient({ anonymous: true });
    const outcome = await requestEmailLink(client, '  ');
    expect(outcome.kind).toBe('error');
    expect(calls.updateUser).not.toHaveBeenCalled();
    expect(calls.signInWithOtp).not.toHaveBeenCalled();
  });
});
