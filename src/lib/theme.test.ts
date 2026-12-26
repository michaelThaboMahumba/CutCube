// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, resolveTheme, watchSystemTheme } from './theme';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.classList.remove('dark', 'light');
  vi.restoreAllMocks();
});

describe('theme helpers', () => {
  it('resolves explicit preferences without consulting the system', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('follows the system colour scheme for the system preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('applies the resolved theme to the document root', () => {
    expect(applyTheme('light')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');

    expect(applyTheme('dark')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('notifies when the system colour scheme changes', () => {
    const listeners: ((event: MediaQueryListEvent) => void)[] = [];
    const removeEventListener = vi.fn();
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: (_name: string, listener: (event: MediaQueryListEvent) => void) =>
          listeners.push(listener),
        removeEventListener,
      })),
    );

    const onChange = vi.fn();
    const stop = watchSystemTheme(onChange);
    for (const listener of listeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    expect(onChange).toHaveBeenCalledWith(true);

    stop();
    expect(removeEventListener).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
