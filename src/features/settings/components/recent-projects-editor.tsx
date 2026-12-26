import { FileVideo, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { baseName } from '@/lib/format';
import { usePreferencesStore } from '@/stores/preferences';

export function RecentProjectsEditor() {
  const recents = usePreferencesStore((state) => state.preferences.recentProjects);
  const titles = usePreferencesStore((state) => state.preferences.projectTitles);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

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
              ref={inputRef}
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
