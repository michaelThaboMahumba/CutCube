import { Check } from '@phosphor-icons/react';
import { useState, type KeyboardEvent } from 'react';
import { formatTimecode } from '@/lib/format';
import { buildReelClips, reelDuration } from '@/lib/reel';
import { cn } from '@/lib/utils';
import { useProjectStore } from '@/stores/project';

const TARGET_SECONDS = 60;
type LengthFilter = 'all' | 'short' | 'long';

export function SceneGrid() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const thumbnails = useProjectStore((state) => state.thumbnails);
  const selectScene = useProjectStore((state) => state.selectScene);
  const toggleScene = useProjectStore((state) => state.toggleScene);

  const [filter, setFilter] = useState<LengthFilter>('all');

  const filtered = scenes.filter((scene) => {
    const length = scene.trimEnd - scene.trimStart;
    if (filter === 'short') return length < 10;
    if (filter === 'long') return length >= 10;
    return true;
  });

  const kept = scenes.filter((scene) => scene.selected).length;
  const reel = reelDuration(buildReelClips(scenes));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = filtered.findIndex((scene) => scene.id === activeSceneId);
    const columns = 4;
    const delta =
      event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowLeft'
          ? -1
          : event.key === 'ArrowDown'
            ? columns
            : event.key === 'ArrowUp'
              ? -columns
              : 0;

    if (delta !== 0) {
      event.preventDefault();
      const next = filtered[Math.min(filtered.length - 1, Math.max(0, index + delta))];
      if (next) {
        selectScene(next.id);
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(`[data-scene-id="${next.id}"]`)?.focus();
        });
      }
      return;
    }

    if (event.key === ' ') {
      event.preventDefault();
      const active = filtered.find((scene) => scene.id === activeSceneId);
      if (active) toggleScene(active.id);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0c0d0b]">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-[12px] text-muted">
        <span>Sequence 1</span>
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value as LengthFilter)}
          aria-label="Filter scenes by length"
          className="h-6 rounded-control border border-control bg-bar px-1.5 text-[12px] text-ink outline-none"
        >
          <option value="all">All lengths</option>
          <option value="short">Under 10s</option>
          <option value="long">10s and over</option>
        </select>

        <span className="ml-auto">
          {kept} kept · <span className="font-mono">{formatTimecode(reel)}</span> of{' '}
          <span className="font-mono">{formatTimecode(TARGET_SECONDS)}</span>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3" onKeyDown={onKeyDown}>
        {filtered.length === 0 ? (
          <div className="p-4 text-[12px] text-muted">No scenes match this filter.</div>
        ) : (
          <div className="grid grid-cols-4 content-start gap-x-3 gap-y-4">
            {filtered.map((scene, index) => {
              const selected = scene.selected;
              const active = scene.id === activeSceneId;

              return (
                <button
                  key={scene.id}
                  type="button"
                  data-scene-id={scene.id}
                  tabIndex={active ? 0 : -1}
                  onClick={() => selectScene(scene.id)}
                  className="group min-w-0 text-left outline-none"
                >
                  <div
                    className={cn(
                      'relative h-16 overflow-hidden rounded-clip border bg-bar',
                      selected ? 'border-accent/70' : 'border-[#2f362f]',
                      active && 'ring-1 ring-accent',
                    )}
                  >
                    {thumbnails[scene.id] ? (
                      <img
                        src={thumbnails[scene.id]}
                        alt=""
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-[#243d30] to-[#0f1d17]" />
                    )}

                    <span
                      aria-hidden
                      className={cn(
                        'absolute top-1 left-1 grid size-4 place-items-center rounded-[3px] border',
                        selected
                          ? 'border-accent bg-accent text-accent-ink'
                          : 'border-[#cfd6ce] bg-black/50',
                      )}
                    >
                      {selected && <Check className="size-2.5" weight="bold" />}
                    </span>

                    <span className="absolute right-1 bottom-0.5 rounded-[2px] bg-black/70 px-1 font-mono text-[10px] text-ink">
                      {formatTimecode(scene.trimStart)}
                    </span>
                  </div>

                  <div
                    className={cn(
                      'mt-1 truncate text-[12px]',
                      selected ? 'font-medium text-accent' : 'text-ink/80',
                    )}
                  >
                    {index + 1}. {scene.title}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
