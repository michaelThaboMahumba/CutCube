import { Switch } from '@/components/ui/switch';
import type { SettingGroupDef } from '@/features/settings/types';
import { preferenceDefaults, usePreferencesStore } from '@/stores/preferences';

export function useEditingSettings(): SettingGroupDef[] {
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const reset = <K extends keyof typeof preferences>(key: K) =>
    void setPreference(key, preferenceDefaults[key]);

  return [
    {
      id: 'autosave',
      title: 'Autosave',
      keywords: 'save backup interval automatic',
      rows: [
        {
          id: 'autosave-toggle',
          name: 'Autosave',
          description: 'Save the project as you edit.',
          changed: preferences.autosave !== preferenceDefaults.autosave,
          onReset: () => reset('autosave'),
          control: (
            <Switch
              aria-label="Autosave"
              checked={preferences.autosave}
              onCheckedChange={(checked) => void setPreference('autosave', checked)}
            />
          ),
        },
        {
          id: 'autosave-interval',
          name: 'Autosave interval',
          description: 'How long to wait after an edit before saving, in seconds.',
          changed: preferences.autosaveInterval !== preferenceDefaults.autosaveInterval,
          onReset: () => reset('autosaveInterval'),
          control: (
            <input
              type="number"
              min={1}
              max={60}
              aria-label="Autosave interval in seconds"
              value={preferences.autosaveInterval}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value) && value >= 1 && value <= 60) {
                  void setPreference('autosaveInterval', value);
                }
              }}
              className="h-8 w-20 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          ),
        },
      ],
    },
  ];
}
