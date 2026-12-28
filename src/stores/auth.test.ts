import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { authenticate } from './auth';

function fakeClient(result: {
  signInWithPassword?: { error?: { message: string } };
  signUp?: { data?: { session: unknown }; error?: { message: string } };
  updateUser?: { data?: { user: unknown }; error?: { message: string } };
}) {
  const calls = {
    signInWithPassword: vi.fn(async () => result.signInWithPassword ?? { error: null }),
    signUp: vi.fn(async () => result.signUp ?? { data: { session: null }, error: null }),
    updateUser: vi.fn(async () => result.updateUser ?? { data: { user: null }, error: null }),
    refreshSession: vi.fn(async () => ({ data: { session: null }, error: null })),
  };
  const client = { auth: calls } as unknown as SupabaseClient;
  return { client, calls };
}

describe('authenticate', () => {
  it('signs in with email and password', async () => {
    const { client, calls } = fakeClient({});
    const outcome = await authenticate(client, 'sign-in', ' a@example.com ', 'secret123');
    expect(outcome).toEqual({ kind: 'signed-in', message: 'Signed in.' });
    expect(calls.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'secret123',
    });
  });

  it('returns the sign-in error message on bad credentials', async () => {
    const { client } = fakeClient({
      signInWithPassword: { error: { message: 'Invalid credentials' } },
    });
    expect(await authenticate(client, 'sign-in', 'a@example.com', 'wrong')).toEqual({
      kind: 'error',
      message: 'Invalid credentials',
    });
  });

  it('creates an account and signs in when no email confirmation is required', async () => {
    const { client, calls } = fakeClient({ signUp: { data: { session: { access_token: 't' } } } });
    expect(await authenticate(client, 'sign-up', 'a@example.com', 'secret123')).toEqual({
      kind: 'signed-in',
      message: 'Account created. You are signed in.',
    });
    expect(calls.signUp).toHaveBeenCalledWith({ email: 'a@example.com', password: 'secret123' });
  });

  it('asks to confirm the email when sign-up returns no session', async () => {
    const { client } = fakeClient({});
    expect(await authenticate(client, 'sign-up', 'a@example.com', 'secret123')).toEqual({
      kind: 'confirmation_sent',
      message: 'Check a@example.com to confirm your email, then log in.',
    });
  });

  it('upgrades the anonymous user in place so existing projects are preserved', async () => {
    const { client, calls } = fakeClient({});
    const outcome = await authenticate(client, 'sign-up', 'a@example.com', 'secret123', {
      is_anonymous: true,
    });
    expect(outcome.kind).toBe('signed-in');
    expect(calls.updateUser).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'secret123',
    });
    expect(calls.signUp).not.toHaveBeenCalled();
    expect(calls.refreshSession).toHaveBeenCalledOnce();
  });

  it('asks an anonymous user to confirm email when confirmation is enabled', async () => {
    const { client, calls } = fakeClient({
      updateUser: { data: { user: { is_anonymous: true, new_email: 'a@example.com' } } },
    });
    const outcome = await authenticate(client, 'sign-up', 'a@example.com', 'secret123', {
      is_anonymous: true,
    });
    expect(outcome).toEqual({
      kind: 'confirmation_sent',
      message: 'Check a@example.com to confirm your email and keep your projects.',
    });
    expect(calls.refreshSession).not.toHaveBeenCalled();
  });

  it('validates the email and password before calling Supabase', async () => {
    const { client, calls } = fakeClient({});
    expect((await authenticate(client, 'sign-in', ' ', 'secret123')).kind).toBe('error');
    expect((await authenticate(client, 'sign-in', 'a@example.com', '')).kind).toBe('error');
    expect((await authenticate(client, 'sign-up', 'a@example.com', '123')).kind).toBe('error');
    expect(calls.signInWithPassword).not.toHaveBeenCalled();
    expect(calls.signUp).not.toHaveBeenCalled();
    expect(calls.updateUser).not.toHaveBeenCalled();
  });
});
