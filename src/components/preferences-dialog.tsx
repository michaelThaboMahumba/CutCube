import type { ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { usePreferencesStore, type ExportFormat, type LogLevelPreference, type ThemePreference } from '@/stores/preferences';
import { useUIStore } from '@/stores/ui';

const selectClass =
  'h-8 rounded-md border border-input bg-popover px-2 text-sm text-popover-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {description && <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-[11px] tracking-[0.04em] text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

export function PreferencesDialog() {
  const open = useUIStore((state) => state.preferencesOpen);
  const setOpen = useUIStore((state) => state.setPreferencesOpen);
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Preferences</DialogTitle>
          <DialogDescription>
            Saved locally to settings.json in the app data folder.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-1">
          <Section title="Appearance">
            <Row label="Theme" description="Follow the system or force a theme.">
              <select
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
            </Row>
          </Section>

          <Section title="Editing">
            <Row label="Autosave" description="Save the project as you edit.">
              <Switch
                checked={preferences.autosave}
                onCheckedChange={(checked) => void setPreference('autosave', checked)}
              />
            </Row>
            <Row label="Default export format" description="Used when a reel is created.">
              <select
                className={selectClass}
                value={preferences.exportFormat}
                onChange={(event) =>
                  void setPreference('exportFormat', event.target.value as ExportFormat)
                }
              >
                <option value="vertical">Vertical 9:16</option>
                <option value="horizontal">Horizontal 16:9</option>
              </select>
            </Row>
          </Section>

          <Section title="Notifications">
            <Row label="Native notifications" description="Show OS notifications for long jobs.">
              <Switch
                checked={preferences.nativeNotifications}
                onCheckedChange={(checked) => void setPreference('nativeNotifications', checked)}
              />
            </Row>
          </Section>

          <Section title="Logging">
            <Row label="Log level" description="Minimum level written to the log file.">
              <select
                className={selectClass}
                value={preferences.logLevel}
                onChange={(event) =>
                  void setPreference('logLevel', event.target.value as LogLevelPreference)
                }
              >
                <option value="error">Error</option>
                <option value="warn">Warning</option>
                <option value="info">Info</option>
                <option value="debug">Debug</option>
              </select>
            </Row>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
