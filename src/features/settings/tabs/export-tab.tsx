import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { selectClass } from '@/features/settings/components/setting-row';
import type { SettingGroupDef } from '@/features/settings/types';
import { type ExportFormat, preferenceDefaults, usePreferencesStore } from '@/stores/preferences';

export function useExportSettings(): SettingGroupDef[] {
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const reset = <K extends keyof typeof preferences>(key: K) =>
    void setPreference(key, preferenceDefaults[key]);

  const chooseExportFolder = async () => {
    if (!isTauri()) {
      toast('Folder picking runs in the desktop app.');
      return;
    }
    const directory = await open({
      directory: true,
      multiple: false,
      title: 'Choose export folder',
    });
    if (typeof directory === 'string') await setPreference('exportFolder', directory);
  };

  return [
    {
      id: 'export-defaults',
      title: 'Defaults',
      keywords: 'export folder format aspect ratio vertical horizontal notification',
      rows: [
        {
          id: 'export-folder',
          name: 'Default folder',
          description: preferences.exportFolder ?? 'Ask every time a project is exported.',
          changed: preferences.exportFolder !== preferenceDefaults.exportFolder,
          onReset: () => reset('exportFolder'),
          control: (
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => void chooseExportFolder()}>
                Choose
              </Button>
              {preferences.exportFolder && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void setPreference('exportFolder', null)}
                >
                  Clear
                </Button>
              )}
            </div>
          ),
        },
        {
          id: 'export-format',
          name: 'Aspect ratio',
          description: 'The default format for a new reel.',
          changed: preferences.exportFormat !== preferenceDefaults.exportFormat,
          onReset: () => reset('exportFormat'),
          control: (
            <select
              aria-label="Default aspect ratio"
              className={selectClass}
              value={preferences.exportFormat}
              onChange={(event) =>
                void setPreference('exportFormat', event.target.value as ExportFormat)
              }
            >
              <option value="vertical">Vertical 9:16</option>
              <option value="horizontal">Horizontal 16:9</option>
            </select>
          ),
        },
        {
          id: 'notify-finished',
          name: 'Notify when finished',
          description: 'Show a system notification when an export completes.',
          changed: preferences.nativeNotifications !== preferenceDefaults.nativeNotifications,
          onReset: () => reset('nativeNotifications'),
          control: (
            <Switch
              aria-label="Notify when finished"
              checked={preferences.nativeNotifications}
              onCheckedChange={(checked) => void setPreference('nativeNotifications', checked)}
            />
          ),
        },
      ],
    },
  ];
}
