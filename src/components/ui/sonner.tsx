import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { resolveTheme } from '@/lib/theme';
import { usePreferencesStore } from '@/stores/preferences';

function Toaster(props: ToasterProps) {
  const preference = usePreferencesStore((state) => state.preferences.theme);
  const theme = resolveTheme(preference);
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={
        {
          '--normal-bg': 'var(--cc-panel)',
          '--normal-text': 'var(--cc-ink)',
          '--normal-border': 'var(--cc-line)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { Toaster };
