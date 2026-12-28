// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { runCommand, toast } = vi.hoisted(() => ({
  runCommand: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/lib/commands', () => ({ runCommand }));
vi.mock('sonner', () => ({ toast }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { useAuthStore } from '@/stores/auth';
import { preferenceDefaults, usePreferencesStore } from '@/stores/preferences';
import { accountIdentity, ProfileMenu } from './profile-menu';

const writeText = vi.fn(async () => {});

function renderMenu() {
  return render(
    <TooltipProvider>
      <ProfileMenu />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  usePreferencesStore.setState({
    preferences: { ...preferenceDefaults, theme: 'dark' },
    loaded: true,
  });
  useAuthStore.setState({
    session: {
      access_token: 'token',
      user: {
        id: 'user-1',
        email: 'alex@example.com',
        is_anonymous: false,
        user_metadata: { full_name: 'Alex Rivera' },
      },
    } as never,
    signOut: vi.fn(async () => {
      useAuthStore.setState({ session: null });
    }),
  });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.classList.remove('dark', 'light');
});

describe('accountIdentity', () => {
  it('uses profile metadata, then email, then guest labels', () => {
    expect(accountIdentity(null)).toEqual({
      name: 'Not signed in',
      email: null,
      isSignedIn: false,
    });
    expect(
      accountIdentity({
        email: 'sam@example.com',
        user_metadata: { full_name: 'Sam Lee' },
      }),
    ).toEqual({ name: 'Sam Lee', email: 'sam@example.com', isSignedIn: true });
    expect(accountIdentity({ email: 'jo@example.com' })).toEqual({
      name: 'jo',
      email: 'jo@example.com',
      isSignedIn: true,
    });
    expect(accountIdentity({ is_anonymous: true })).toEqual({
      name: 'Guest',
      email: null,
      isSignedIn: true,
    });
  });
});

describe('ProfileMenu', () => {
  it('shows the account, copies the email, toggles theme, signs out and opens settings', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderMenu();

    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(await screen.findByText('Alex Rivera')).toBeTruthy();
    expect(screen.getByText('alex@example.com')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Copy email' }));
    expect(writeText).toHaveBeenCalledWith('alex@example.com');
    expect(toast).toHaveBeenCalledWith('Email copied', { description: 'alex@example.com' });

    const darkMode = screen.getByRole('switch', { name: 'Dark mode' });
    expect(darkMode.getAttribute('data-state')).toBe('checked');
    await user.click(darkMode);
    expect(usePreferencesStore.getState().preferences.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    await user.click(screen.getByRole('menuitem', { name: 'Advanced settings' }));
    expect(runCommand).toHaveBeenCalledWith('app.settings');

    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));
    expect(useAuthStore.getState().signOut).toHaveBeenCalledOnce();
  });

  it('shows a way to log in or sign up for anonymous users', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      session: {
        access_token: 'token',
        user: { id: 'anon-1', is_anonymous: true },
      } as never,
    });
    renderMenu();

    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(await screen.findByText('Guest')).toBeTruthy();
    expect(screen.getByText('No email added')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Copy email' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole('menuitem', { name: 'Log in or sign up' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Log out' })).toBeNull();
  });
});
