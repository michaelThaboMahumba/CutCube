import { useEffect } from 'react';
import { usePreferencesStore } from '@/stores/preferences';

export function useTheme() {
  const theme = usePreferencesStore((state) => state.preferences.theme);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => root.classList.toggle('dark', dark);

    if (theme === 'system') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      apply(media.matches);
      const onChange = (event: MediaQueryListEvent) => apply(event.matches);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }

    apply(theme === 'dark');
  }, [theme]);
}
