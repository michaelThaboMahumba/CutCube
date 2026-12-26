import { Cloud, Desktop } from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { SettingGroupDef } from '@/features/settings/types';
import { useConnection } from '@/hooks/use-connection';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { preferenceDefaults, usePreferencesStore } from '@/stores/preferences';

export function useAiSettings(): SettingGroupDef[] {
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const connection = useConnection();
  const session = useAuthStore((state) => state.session);
  const reset = <K extends keyof typeof preferences>(key: K) =>
    void setPreference(key, preferenceDefaults[key]);

  const networkUp = connection.state === 'online' || connection.state === 'slow';
  const cloudAvailable = networkUp && isSupabaseConfigured && Boolean(session);
  const cloudReason = !networkUp
    ? 'Needs an internet connection.'
    : !isSupabaseConfigured
      ? 'Not available in this build.'
      : !session
        ? 'Sign in to use Cloud AI.'
        : null;

  return [
    {
      id: 'ai-mode',
      title: 'Mode',
      keywords: 'ai cloud local transcription voiceover',
      rows: [
        {
          id: 'ai-mode-setting',
          name: 'AI mode',
          description: cloudReason ?? 'Cloud AI is available on your account.',
          changed: preferences.aiMode !== preferenceDefaults.aiMode,
          onReset: () => reset('aiMode'),
          control: (
            <fieldset
              className="m-0 flex min-w-0 rounded-full border border-border p-0.5"
              aria-label="AI mode"
            >
              <button
                type="button"
                aria-pressed={preferences.aiMode === 'local'}
                onClick={() => void setPreference('aiMode', 'local')}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-full px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  preferences.aiMode === 'local'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Desktop className="size-3" /> Local
              </button>
              <button
                type="button"
                aria-pressed={preferences.aiMode === 'cloud'}
                aria-disabled={!cloudAvailable}
                onClick={() => {
                  if (!cloudAvailable) {
                    toast('Cloud AI unavailable', {
                      description: cloudReason ?? 'Try again later.',
                    });
                    return;
                  }
                  void setPreference('aiMode', 'cloud');
                }}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-full px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  preferences.aiMode === 'cloud'
                    ? 'bg-primary/15 text-primary'
                    : cloudAvailable
                      ? 'text-muted-foreground hover:text-foreground'
                      : 'text-muted-foreground/50',
                )}
              >
                <Cloud className="size-3" /> Cloud
              </button>
            </fieldset>
          ),
        },
      ],
    },
  ];
}
