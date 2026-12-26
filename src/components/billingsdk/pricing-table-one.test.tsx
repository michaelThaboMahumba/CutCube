// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plans } from '@/lib/billingsdk-config';
import { PricingTableOne } from './pricing-table-one';

afterEach(cleanup);

describe('PricingTableOne', () => {
  it('renders Go, Zen and Pro prices and feature lists from published config', () => {
    render(<PricingTableOne plans={plans} />);

    expect(screen.getByRole('heading', { name: 'Go' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pro' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Zen' })).toBeTruthy();

    expect(screen.getByText('$9.99')).toBeTruthy();
    expect(screen.getByText('$30')).toBeTruthy();
    expect(screen.getByText('$0')).toBeTruthy();
    expect(screen.getByText('Pay as you go')).toBeTruthy();
    expect(screen.getByText('Popular')).toBeTruthy();
    expect(screen.getByText('Everything in Go')).toBeTruthy();
  });

  it('selects a plan and disables the current plan button', async () => {
    const onPlanSelect = vi.fn();
    render(<PricingTableOne plans={plans} currentPlanId="go" onPlanSelect={onPlanSelect} />);

    const current = screen.getByRole('button', { name: 'Go is your current plan' });
    expect((current as HTMLButtonElement).disabled).toBe(true);
    expect(current.textContent).toContain('Current plan');

    await userEvent.click(screen.getByRole('button', { name: 'Select Pro' }));
    expect(onPlanSelect).toHaveBeenCalledWith('pro');
  });
});
