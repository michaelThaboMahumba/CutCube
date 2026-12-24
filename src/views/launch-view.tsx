import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  Command,
  FileVideo,
  FilmSlate,
  Plus,
  WarningCircle,
  type IconProps,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { AppShell } from '@/app/app-shell';
import { StatusBar } from '@/app/shell/status-bar';
import { formatShortcut, registerCommand, runCommand } from '@/lib/commands';
import { baseName } from '@/lib/format';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';

type IconComponent = ComponentType<IconProps>;

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
        {children}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

function ActionRow({
  icon: Icon,
  label,
  shortcut,
  title,
  onClick,
}: {
  icon: IconComponent;
  label: string;
  shortcut?: string;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="group flex w-full items-center gap-2.5 rounded-control px-2 py-[7px] text-left text-[13px] text-ink outline-none transition-colors hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
    >
      <Icon className="size-4 shrink-0 text-muted group-hover:text-ink" weight="regular" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut && <span className="shrink-0 text-[11px] text-muted">{shortcut}</span>}
    </button>
  );
}

export function LaunchView() {
  const loaded = usePreferencesStore((state) => state.loaded);
  const loadError = usePreferencesStore((state) => state.loadError);
  const reload = usePreferencesStore((state) => state.reload);
  const recents = usePreferencesStore((state) => state.preferences.recentProjects);
  const titles = usePreferencesStore((state) => state.preferences.projectTitles);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const openMovie = useProjectStore((state) => state.openMovie);

  const [missing, setMissing] = useState<{ path: string; message: string } | null>(null);

  const openRecent = useCallback(
    async (path: string) => {
      setMissing(null);
      if (isTauri()) {
        try {
          await invoke('movie_info', { path });
        } catch {
          setMissing({
            path,
            message: 'This movie file is missing or could not be opened.',
          });
          return;
        }
      }
      await openMovie(path);
    },
    [openMovie],
  );

  useEffect(() => {
    const unregister = recents.slice(0, 5).map((path, index) =>
      registerCommand({
        id: `recent.open.${index + 1}`,
        title: `Open recent project ${index + 1}`,
        group: 'Recent',
        shortcut: `Mod+${index + 1}`,
        run: () => openRecent(path),
      }),
    );
    return () => unregister.forEach((fn) => fn());
  }, [recents, openRecent]);

  const removeRecent = (path: string) => {
    void setPreference(
      'recentProjects',
      recents.filter((entry) => entry !== path),
    );
    if (missing?.path === path) setMissing(null);
  };

  return (
    <AppShell title="CutCube" statusBar={<StatusBar />}>
      <div className="flex h-full items-center justify-center overflow-y-auto bg-app p-10 text-ink">
      <div className="w-full max-w-[440px] py-10">
        <div className="flex flex-col items-center gap-2 text-center">
          <img src="/logo/cutcube-mark.svg" alt="" className="size-12" />
          <h1 className="text-lg font-medium text-ink">
            {recents.length > 0 ? 'Welcome back to CutCube' : 'Welcome to CutCube'}
          </h1>
          <p className="text-sm text-muted">Turn a movie into a reel</p>
        </div>

        <div className="mt-10 space-y-8">
          <section className="space-y-1">
            <SectionHeading>Get started</SectionHeading>
            <div className="pt-1">
              <ActionRow
                icon={FilmSlate}
                label="Open movie"
                shortcut={formatShortcut('Mod+O')}
                onClick={() => runCommand('movie.open')}
              />
              <ActionRow
                icon={Plus}
                label="New project"
                shortcut={formatShortcut('Mod+N')}
                onClick={() => runCommand('project.new')}
              />
              <ActionRow
                icon={Command}
                label="Command palette"
                shortcut={formatShortcut('Mod+K')}
                onClick={() => runCommand('app.command-palette')}
              />
            </div>
          </section>

          <section className="space-y-1">
            <SectionHeading>Recent projects</SectionHeading>
            <div className="pt-1">
              {!loaded ? (
                <div className="space-y-1.5 px-2 py-2" aria-label="Loading recent projects">
                  {[0, 1].map((row) => (
                    <div key={row} className="flex items-center gap-2.5">
                      <div className="size-4 animate-pulse rounded bg-control" />
                      <div className="h-3 flex-1 animate-pulse rounded bg-control" />
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted">
                  <WarningCircle className="size-4 text-danger" />
                  <span className="flex-1">Recent projects could not be loaded.</span>
                  <button
                    type="button"
                    onClick={() => void reload()}
                    className="rounded px-1.5 py-0.5 text-ink underline underline-offset-2 hover:bg-hover"
                  >
                    Retry
                  </button>
                </div>
              ) : recents.length === 0 ? (
                <div className="px-2 py-2 text-xs text-muted">
                  No projects yet. Open a movie to start one.
                </div>
              ) : (
                recents.slice(0, 5).map((path, index) => (
                  <ActionRow
                    key={path}
                    icon={FileVideo}
                    label={titles[path] ?? baseName(path)}
                    title={path}
                    shortcut={formatShortcut(`Mod+${index + 1}`)}
                    onClick={() => void openRecent(path)}
                  />
                ))
              )}
            </div>

            {missing && (
              <div className="mt-1 flex items-start gap-2 rounded-control border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
                <WarningCircle className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="break-words">{missing.message}</div>
                  <div className="mt-1 flex gap-3">
                    <button
                      type="button"
                      className="underline underline-offset-2"
                      onClick={() => removeRecent(missing.path)}
                    >
                      Remove from list
                    </button>
                    <button type="button" onClick={() => setMissing(null)}>
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
      </div>
    </AppShell>
  );
}
