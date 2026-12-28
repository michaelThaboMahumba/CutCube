// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preferenceDefaults, usePreferencesStore } from '@/stores/preferences';
import { SettingsScreen } from './settings-screen';

vi.mock('@/lib/supabase', () => ({ isSupabaseConfigured: false }));

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SettingsScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  usePreferencesStore.setState({
    preferences: { ...preferenceDefaults },
    loaded: true,
  });
});

afterEach(cleanup);

describe('SettingsScreen tabs', () => {
  it('switches between dedicated settings pages', async () => {
    const user = userEvent.setup();
    renderSettings();

    expect(screen.getByRole('heading', { name: 'General' })).toBeTruthy();
    expect(screen.getByText('Open the last project on launch')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Billing & Subscription' }));
    expect(screen.getByRole('heading', { name: 'Billing & Subscription' })).toBeTruthy();
    expect(screen.getByText('Billing is not available in this build.')).toBeTruthy();
    expect(screen.queryByText('Open the last project on launch')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'About' }));
    expect(screen.getByRole('heading', { name: 'About' })).toBeTruthy();
    expect(screen.getByText('Version')).toBeTruthy();
    expect(screen.getByText('Licences')).toBeTruthy();
  });

  it('searches across tabs and returns to the selected page', async () => {
    const user = userEvent.setup();
    renderSettings();

    const search = screen.getByLabelText('Search settings');
    await user.type(search, 'licences');
    expect(screen.getByRole('heading', { name: 'About' })).toBeTruthy();
    expect(screen.getByText('Licences')).toBeTruthy();
    expect(screen.queryByText('Open the last project on launch')).toBeNull();

    await user.clear(search);
    await user.click(screen.getByRole('tab', { name: 'Editing' }));
    expect(screen.getByRole('heading', { name: 'Editing' })).toBeTruthy();
    expect(screen.getByText('Autosave interval')).toBeTruthy();
  });
});
