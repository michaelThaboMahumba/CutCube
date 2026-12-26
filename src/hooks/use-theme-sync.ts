import { useEffect } from 'react';
import { applyTheme, watchSystemTheme } from '@/lib/theme';
import { usePreferencesStore } from '@/stores/preferences';

/** Keeps the document theme attribute in sync with the stored preference. */
export function useThemeSync() {
  const theme = usePreferencesStore((state) => state.preferences.theme);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    return watchSystemTheme((prefersDark) => {
      applyTheme('system', prefersDark);
    });
  }, [theme]);
}
