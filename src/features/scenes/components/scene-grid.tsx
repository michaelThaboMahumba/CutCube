import { Check } from '@phosphor-icons/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatTimecode } from '@/lib/format';
import { buildReelClips, reelDuration } from '@/lib/reel';
import { cn } from '@/lib/utils';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { useProjectStore } from '@/stores/project';

const TARGET_SECONDS = 60;
const COLUMNS = 4;
const ROW_HEIGHT = 102;
type LengthFilter = 'all' | 'short' | 'long';

function thumbnailUrl(path: string | undefined): string | undefined {
  if (!path || !isTauri()) return undefined;
  return convertFileSrc(path);
}

export function SceneGrid() {
  const allScenes = useProjectStore((state) => state.scenes);
  const activeAssetId = useProjectStore((state) => state.activeAssetId);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const thumbnails = useProjectStore((state) => state.thumbnails);
  const selectScene = useProjectStore((state) => state.selectScene);
  const toggleScene = useProjectStore((state) => state.toggleScene);
  const loadThumbnails = useProjectStore((state) => state.loadThumbnails);

  const [filter, setFilter] = useState<LengthFilter>('all');

  const assetScenes = useMemo(
    () => scenesForAsset(allScenes, activeAssetId),
    [allScenes, activeAssetId],
  );
  const filtered = useMemo(
    () =>
      assetScenes.filter((scene) => {
        const length = scene.trimEnd - scene.trimStart;
        if (filter === 'short') return length < 10;
        if (filter === 'long') return length >= 10;
        return true;
      }),
    [assetScenes, filter],
  );

  const kept = useMemo(() => assetScenes.filter((scene) => scene.selected).length, [assetScenes]);
  const reel = useMemo(() => reelDuration(buildReelClips(allScenes)), [allScenes]);

  // Only rows in (or near) view are mounted; hundreds of scenes no longer mean
  // hundreds of DOM nodes.
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: Math.ceil(filtered.length / COLUMNS),
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 4,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [filter]);

  // Generate thumbnails for the scenes that are actually on screen, in small
  // batches, instead of requesting every missing scene at once.
  const visibleIds = useMemo(() => {
    const ids: string[] = [];
    for (const row of virtualRows) {
      for (let column = 0; column < COLUMNS; column += 1) {
        const scene = filtered[row.index * COLUMNS + column];
        if (scene) ids.push(scene.id);
      }
    }
    return ids;
  }, [virtualRows, filtered]);
  const visibleKey = visibleIds.join(',');

  useEffect(() => {
    if (visibleIds.length === 0) return;
    const missing = visibleIds.filter((id) => !useProjectStore.getState().thumbnails[id]);
    if (missing.length > 0) void loadThumbnails(missing);
    // Re-runs only when the visible set changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey, loadThumbnails]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = filtered.findIndex((scene) => scene.id === activeSceneId);
    const delta =
      event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowLeft'
          ? -1
          : event.key === 'ArrowDown'
            ? COLUMNS
            : event.key === 'ArrowUp'
              ? -COLUMNS
              : 0;

    if (delta !== 0) {
      event.preventDefault();
      const nextIndex = Math.min(filtered.length - 1, Math.max(0, index + delta));
      const next = filtered[nextIndex];
      if (next) {
        selectScene(next.id);
        rowVirtualizer.scrollToIndex(Math.floor(nextIndex / COLUMNS), { align: 'auto' });
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            document.querySelector<HTMLElement>(`[data-scene-id="${next.id}"]`)?.focus();
          });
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

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3" onKeyDown={onKeyDown}>
        {filtered.length === 0 ? (
          <div className="p-4 text-[12px] text-muted">No scenes match this filter.</div>
        ) : (
          <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
            {virtualRows.map((row) => (
              <div
                key={row.key}
                className="absolute top-0 left-0 grid w-full grid-cols-4 gap-x-3"
                style={{ height: row.size, transform: `translateY(${row.start}px)` }}
              >
                {Array.from({ length: COLUMNS }, (_, column) => {
                  const index = row.index * COLUMNS + column;
                  const scene = filtered[index];
                  if (!scene) return <div key={column} />;

                  const selected = scene.selected;
                  const active = scene.id === activeSceneId;
                  const src = thumbnailUrl(thumbnails[scene.id]);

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
                        <div className="absolute inset-0 bg-gradient-to-br from-[#243d30] to-[#0f1d17]" />
                        {src && (
                          <img
                            src={src}
                            alt=""
                            draggable={false}
                            onError={(event) => {
                              event.currentTarget.style.display = 'none';
                            }}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
