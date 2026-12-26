import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { RecentProjectsEditor } from '@/features/settings/components/recent-projects-editor';
import { selectClass } from '@/features/settings/components/setting-row';
import type { SettingGroupDef } from '@/features/settings/types';
import { checkForUpdates } from '@/lib/updater';
import {
  preferenceDefaults,
  type ThemePreference,
  usePreferencesStore,
} from '@/stores/preferences';

export function useGeneralSettings(): SettingGroupDef[] {
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const reset = <K extends keyof typeof preferences>(key: K) =>
    void setPreference(key, preferenceDefaults[key]);

  return [
    {
      id: 'appearance',
      title: 'Appearance',
      keywords: 'theme dark light mode color',
      rows: [
        {
          id: 'theme',
          name: 'Theme',
          description: 'Follow the system or force a theme.',
          changed: preferences.theme !== preferenceDefaults.theme,
          onReset: () => reset('theme'),
          control: (
            <select
              aria-label="Theme"
              className={selectClass}
              value={preferences.theme}
              onChange={(event) =>
                void setPreference('theme', event.target.value as ThemePreference)
              }
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">System</option>
            </select>
          ),
        },
      ],
    },
    {
      id: 'projects',
      title: 'Projects',
      keywords: 'recent rename remove project',
      rows: [
        {
          id: 'open-last-project',
          name: 'Open the last project on launch',
          description: 'Restore the project you were editing when CutCube starts.',
          changed: preferences.openLastProject !== preferenceDefaults.openLastProject,
          onReset: () => reset('openLastProject'),
          control: (
            <Switch
              aria-label="Open the last project on launch"
              checked={preferences.openLastProject}
              onCheckedChange={(checked) => void setPreference('openLastProject', checked)}
            />
          ),
        },
      ],
      block: (
        <div>
          <div className="pt-3 text-sm">Recent projects</div>
          <div className="text-xs text-muted-foreground">
            Rename a project by clicking its name, or remove it from the list.
          </div>
          <RecentProjectsEditor />
        </div>
      ),
    },
    {
      id: 'updates',
      title: 'Updates',
      keywords: 'update version upgrade',
      rows: [
        {
          id: 'auto-check-updates',
          name: 'Check for updates automatically',
          description: 'Look for a new version when CutCube starts.',
          changed: preferences.autoCheckUpdates !== preferenceDefaults.autoCheckUpdates,
          onReset: () => reset('autoCheckUpdates'),
          control: (
            <Switch
              aria-label="Check for updates automatically"
              checked={preferences.autoCheckUpdates}
              onCheckedChange={(checked) => void setPreference('autoCheckUpdates', checked)}
            />
          ),
        },
        {
          id: 'check-updates',
          name: 'Check for updates',
          description: 'Look for a newer version of CutCube now.',
          control: (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void checkForUpdates();
              }}
            >
              Check now
            </Button>
          ),
        },
      ],
    },
  ];
}
