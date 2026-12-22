import { isTauri } from '@tauri-apps/api/core';
import { appLogDir } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  CaretRight,
  Cloud,
  Desktop,
  Export,
  FileVideo,
  Gear,
  Info,
  MagnifyingGlass,
  PencilSimple,
  Receipt,
  Sparkle,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useConnection } from '@/hooks/use-connection';
import { APP_VERSION } from '@/lib/app-info';
import { baseName } from '@/lib/format';
import { openExternal } from '@/lib/links';
import { getPlatform } from '@/lib/platform';
import { isSupabaseConfigured } from '@/lib/supabase';
import { checkForUpdates } from '@/lib/updater';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import {
  preferenceDefaults,
  usePreferencesStore,
  type ExportFormat,
  type ThemePreference,
} from '@/stores/preferences';

const REPO_URL = 'https://github.com/michaelThaboMahumba/CutCube';

const NAV = [
  {
    id: 'general',
    title: 'General',
    icon: Gear,
    subsections: [
      { id: 'appearance', title: 'Appearance' },
      { id: 'projects', title: 'Projects' },
      { id: 'updates', title: 'Updates' },
    ],
  },
  {
    id: 'editing',
    title: 'Editing',
    icon: PencilSimple,
    subsections: [{ id: 'autosave', title: 'Autosave' }],
  },
  {
    id: 'export',
    title: 'Export',
    icon: Export,
    subsections: [{ id: 'export-defaults', title: 'Defaults' }],
  },
  {
    id: 'ai',
    title: 'AI',
    icon: Sparkle,
    subsections: [{ id: 'ai-mode', title: 'Mode' }],
  },
  {
    id: 'billing',
    title: 'Billing',
    icon: Receipt,
    subsections: [{ id: 'plan', title: 'Plan and usage' }],
  },
  {
    id: 'about',
    title: 'About',
    icon: Info,
    subsections: [{ id: 'about-app', title: 'CutCube' }],
  },
] as const;

const selectClass =
  'h-8 rounded-md border border-input bg-popover px-2 text-sm text-popover-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

interface RowDef {
  id: string;
  name: string;
  description: string;
  control: ReactNode;
  changed?: boolean;
  onReset?: () => void;
  keywords?: string;
}

interface SubsectionDef {
  id: string;
  title: string;
  rows: RowDef[];
  block?: ReactNode;
}

interface SectionDef {
  id: string;
  title: string;
  subsections: SubsectionDef[];
}

function SettingRow({ name, description, control, changed, onReset }: RowDef) {
  return (
    <div className="border-b border-border/60 py-3 last:border-0">
      <div className="flex items-start justify-between gap-8">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm">
            <span>{name}</span>
            {changed && onReset && (
              <button
                type="button"
                onClick={onReset}
                className="rounded text-[10px] text-muted-foreground underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                Reset
              </button>
            )}
          </div>
          <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</div>
        </div>
        <div className="shrink-0 pt-0.5">{control}</div>
      </div>
    </div>
  );
}

function RecentProjectsEditor() {
  const recents = usePreferencesStore((state) => state.preferences.recentProjects);
  const titles = usePreferencesStore((state) => state.preferences.projectTitles);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const label = (path: string) => titles[path] ?? baseName(path);

  const commit = () => {
    if (!editing) return;
    const next = { ...titles };
    const value = draft.trim();
    if (!value || value === baseName(editing)) delete next[editing];
    else next[editing] = value;
    void setPreference('projectTitles', next);
    setEditing(null);
  };

  if (recents.length === 0) {
    return <div className="py-2 text-xs text-muted-foreground">No projects yet.</div>;
  }

  return (
    <div className="py-1">
      {recents.map((path) => (
        <div
          key={path}
          className="flex items-center gap-2 border-b border-border/50 py-2 last:border-0"
        >
          <FileVideo className="size-4 shrink-0 text-muted-foreground" />
          {editing === path ? (
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commit();
                if (event.key === 'Escape') setEditing(null);
              }}
              className="h-7 min-w-0 flex-1 rounded border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring"
            />
          ) : (
            <button
              type="button"
              title={path}
              onClick={() => {
                setEditing(path);
                setDraft(label(path));
              }}
              className="min-w-0 flex-1 truncate rounded text-left text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {label(path)}
            </button>
          )}
          <button
            type="button"
            aria-label={`Remove ${label(path)} from recent projects`}
            onClick={() =>
              void setPreference(
                'recentProjects',
                recents.filter((entry) => entry !== path),
              )
            }
            className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Trash className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function SettingsScreen() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const connection = useConnection();
  const session = useAuthStore((state) => state.session);

  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string>('general');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [licencesOpen, setLicencesOpen] = useState(false);

  const reset = <K extends keyof typeof preferences>(key: K) =>
    void setPreference(key, preferenceDefaults[key]);

  const chooseExportFolder = async () => {
    if (!isTauri()) {
      toast('Folder picking runs in the desktop app.');
      return;
    }
    const directory = await open({ directory: true, multiple: false, title: 'Choose export folder' });
    if (typeof directory === 'string') await setPreference('exportFolder', directory);
  };

  const showLogFolder = async () => {
    if (!isTauri()) {
      toast('The log folder is available in the desktop app.');
      return;
    }
    try {
      await revealItemInDir(await appLogDir());
    } catch (error) {
      toast('Could not open the log folder', { description: String(error) });
    }
  };

  const networkUp = connection.state === 'online' || connection.state === 'slow';
  const cloudAvailable = networkUp && isSupabaseConfigured && Boolean(session);
  const cloudReason = !networkUp
    ? 'Needs an internet connection.'
    : !isSupabaseConfigured
      ? 'Not available in this build.'
      : !session
        ? 'Sign in to use Cloud AI.'
        : null;

  const sections: SectionDef[] = [
    {
      id: 'general',
      title: 'General',
      subsections: [
        {
          id: 'appearance',
          title: 'Appearance',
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
      ],
    },
    {
      id: 'editing',
      title: 'Editing',
      subsections: [
        {
          id: 'autosave',
          title: 'Autosave',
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
      ],
    },
    {
      id: 'export',
      title: 'Export',
      subsections: [
        {
          id: 'export-defaults',
          title: 'Defaults',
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
                    <Button size="sm" variant="ghost" onClick={() => void setPreference('exportFolder', null)}>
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
              changed:
                preferences.nativeNotifications !== preferenceDefaults.nativeNotifications,
              onReset: () => reset('nativeNotifications'),
              control: (
                <Switch
                  aria-label="Notify when finished"
                  checked={preferences.nativeNotifications}
                  onCheckedChange={(checked) =>
                    void setPreference('nativeNotifications', checked)
                  }
                />
              ),
            },
          ],
        },
      ],
    },
    {
      id: 'ai',
      title: 'AI',
      subsections: [
        {
          id: 'ai-mode',
          title: 'Mode',
          rows: [
            {
              id: 'ai-mode-setting',
              name: 'AI mode',
              description: cloudReason ?? 'Cloud AI is available on your account.',
              changed: preferences.aiMode !== preferenceDefaults.aiMode,
              onReset: () => reset('aiMode'),
              control: (
                <div className="flex rounded-full border border-border p-0.5" role="group" aria-label="AI mode">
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
                        toast('Cloud AI unavailable', { description: cloudReason ?? 'Try again later.' });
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
                </div>
              ),
            },
          ],
        },
      ],
    },
    {
      id: 'billing',
      title: 'Billing',
      subsections: [
        {
          id: 'plan',
          title: 'Plan and usage',
          rows: [
            {
              id: 'plan-name',
              name: 'Current plan',
              description: 'One movie is included for free.',
              control: <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">Free</span>,
            },
            {
              id: 'plan-usage',
              name: 'Cloud AI usage',
              description: 'Usage isn’t available until billing is connected.',
              control: <span className="text-xs text-muted-foreground">Unavailable</span>,
            },
            {
              id: 'plan-actions',
              name: 'Manage billing',
              description: 'Upgrade, change plan or update payment details.',
              control: (
                <Button
                  size="sm"
                  onClick={() =>
                    toast('Billing isn’t connected yet', {
                      description: 'Plans and payments will be available in a later update.',
                    })
                  }
                >
                  Upgrade
                </Button>
              ),
            },
          ],
        },
      ],
    },
    {
      id: 'about',
      title: 'About',
      subsections: [
        {
          id: 'about-app',
          title: 'CutCube',
          rows: [
            {
              id: 'version',
              name: 'Version',
              description: 'The version of CutCube you are running.',
              control: <span className="text-xs text-muted-foreground">{APP_VERSION}</span>,
            },
            {
              id: 'os',
              name: 'Operating system',
              description: 'Where CutCube is running.',
              control: (
                <span className="text-xs text-muted-foreground">
                  {getPlatform() === 'macos' ? 'macOS' : getPlatform() === 'windows' ? 'Windows' : 'Linux'}
                </span>
              ),
            },
            {
              id: 'licences',
              name: 'Licences',
              description: 'Open-source software included in CutCube.',
              control: (
                <Button size="sm" variant="secondary" onClick={() => setLicencesOpen(true)}>
                  View
                </Button>
              ),
            },
            {
              id: 'help',
              name: 'Help',
              description: 'Open the CutCube project page.',
              control: (
                <Button size="sm" variant="secondary" onClick={() => void openExternal(REPO_URL)}>
                  Open
                </Button>
              ),
            },
            {
              id: 'log-folder',
              name: 'Log folder',
              description: 'Where CutCube writes its diagnostic logs.',
              control: (
                <Button size="sm" variant="secondary" onClick={() => void showLogFolder()}>
                  Show
                </Button>
              ),
            },
          ],
        },
      ],
    },
  ];

  const normalizedQuery = query.trim().toLowerCase();
  const visibleSections = sections
    .map((section) => ({
      ...section,
      subsections: section.subsections
        .map((subsection) => ({
          ...subsection,
          rows: subsection.rows.filter((row) =>
            normalizedQuery
              ? `${row.name} ${row.description} ${row.keywords ?? ''}`
                  .toLowerCase()
                  .includes(normalizedQuery)
              : true,
          ),
        }))
        .filter((subsection) => subsection.rows.length > 0 || subsection.block),
    }))
    .filter((section) => section.subsections.length > 0);

  const visibleKey = visibleSections.map((section) => section.id).join(',');

  useEffect(() => {
    const elements = NAV.flatMap((section) => [
      section.id,
      ...section.subsections.map((subsection) => subsection.id),
    ])
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => Boolean(element));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: '0px 0px -65% 0px', threshold: 0 },
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [visibleKey]);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveId(id);
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="p-3">
          <div className="flex h-8 items-center gap-2 rounded-md border border-input bg-background/40 px-2">
            <MagnifyingGlass className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
            />
          </div>
        </div>

        <nav aria-label="Settings sections" className="flex-1 overflow-y-auto px-2 pb-3">
          {NAV.map((section) => {
            const Icon = section.icon;
            const isExpanded = expanded[section.id] ?? true;
            return (
              <div key={section.id} className="mb-1">
                <div
                  className={cn(
                    'flex items-center gap-1 rounded-md pr-1',
                    activeId === section.id ? 'bg-accent text-foreground' : 'text-muted-foreground',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => scrollTo(section.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{section.title}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${section.title}`}
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpanded((current) => ({ ...current, [section.id]: !isExpanded }))
                    }
                    className="grid size-5 place-items-center rounded outline-none hover:bg-background/40 focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <CaretRight
                      className={cn('size-3 transition-transform', isExpanded && 'rotate-90')}
                    />
                  </button>
                </div>
                {isExpanded && (
                  <div className="mt-0.5 ml-4 border-l border-border pl-2">
                    {section.subsections.map((subsection) => (
                      <button
                        key={subsection.id}
                        type="button"
                        onClick={() => scrollTo(subsection.id)}
                        className={cn(
                          'block w-full truncate rounded-md px-2 py-1 text-left text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
                          activeId === subsection.id
                            ? 'text-primary'
                            : 'text-muted-foreground',
                        )}
                      >
                        {subsection.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-6">
          {visibleSections.length === 0 ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              No settings match “{query}”.
            </div>
          ) : (
            visibleSections.map((section) => (
              <section key={section.id} id={section.id} className="mb-10 scroll-mt-4">
                <h2 className="text-base font-medium">{section.title}</h2>
                {section.subsections.map((subsection) => (
                  <div key={subsection.id} id={subsection.id} className="mt-4 scroll-mt-4">
                    <h3 className="text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
                      {subsection.title}
                    </h3>
                    <div className="mt-1">
                      {subsection.rows.map((row) => (
                        <SettingRow key={row.id} {...row} />
                      ))}
                      {subsection.block}
                    </div>
                  </div>
                ))}
              </section>
            ))
          )}
        </div>
      </div>

      <Dialog open={licencesOpen} onOpenChange={setLicencesOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Licences</DialogTitle>
            <DialogDescription>Open-source software included in CutCube.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              CutCube is built with Tauri, React, Tailwind CSS, Radix UI, Phosphor Icons,
              Dockview, Supabase JS, Zustand, TanStack Query and other open-source libraries.
            </p>
            <p>
              Video processing uses an FFmpeg build licensed under the GPL. FFmpeg is
              distributed with its own licence and source availability terms.
            </p>
            <p>Full licence texts ship with the application and its dependencies.</p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
