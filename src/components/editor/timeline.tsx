import { useMemo, useRef, type PointerEvent } from 'react';
import { formatTimecode } from '@/lib/format';
import { cn } from '@/lib/utils';
import { usePlaybackStore } from '@/stores/playback';
import { useProjectStore } from '@/stores/project';

type DragMode = 'seek' | 'start' | 'end' | null;

interface TimelineProps {
  showTrimHandles?: boolean;
}

export function Timeline({ showTrimHandles = false }: TimelineProps) {
  const scenes = useProjectStore((state) => state.scenes);
  const duration = useProjectStore((state) => state.duration) || 1;
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);
  const setSceneTrim = useProjectStore((state) => state.setSceneTrim);

  const time = usePlaybackStore((state) => state.time);
  const seek = usePlaybackStore((state) => state.seek);

  const trackRef = useRef<HTMLDivElement>(null);
  const dragMode = useRef<DragMode>(null);

  const bars = useMemo(
    () =>
      Array.from({ length: 120 }, (_, index) => ({
        key: index,
        height: 18 + Math.abs(Math.sin(index * 0.73) * Math.cos(index * 0.21)) * 58,
      })),
    [],
  );

  const timeFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return ((clientX - rect.left) / rect.width) * duration;
  };

  const activeScene = scenes.find((scene) => scene.id === activeSceneId);

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!dragMode.current) return;
    const value = timeFromClientX(event.clientX);

    if (dragMode.current === 'seek') {
      seek(value);
      return;
    }

    if (!activeScene) return;
    if (dragMode.current === 'start') {
      setSceneTrim(activeScene.id, value, activeScene.trimEnd);
    } else {
      setSceneTrim(activeScene.id, activeScene.trimStart, value);
    }
  };

  const handlePointerUp = () => {
    dragMode.current = null;
  };

  const startHandleDrag = (mode: 'start' | 'end') => (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    dragMode.current = mode;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const playheadPercent = Math.min(100, Math.max(0, (time / duration) * 100));

  return (
    <div className="rounded-xl border border-border bg-panel px-3 py-2.5">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>Timeline</span>
        <span>Zoom 1x</span>
      </div>

      <div className="relative mt-2 h-7">
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className="absolute top-0 h-2 border-l border-input"
            style={{ left: `${index * 10}%` }}
          >
            <span className="absolute top-2.5 left-0.5 font-mono text-[10px] text-muted-foreground">
              {formatTimecode((duration / 10) * index)}
            </span>
          </div>
        ))}
      </div>

      <div
        ref={trackRef}
        className="relative mt-1 h-24 cursor-crosshair touch-none overflow-hidden rounded-lg bg-[#0f120f] select-none"
        onPointerDown={(event) => {
          dragMode.current = 'seek';
          event.currentTarget.setPointerCapture(event.pointerId);
          seek(timeFromClientX(event.clientX));
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="absolute inset-x-1.5 bottom-1.5 flex h-[70%] items-end gap-[2px]">
          {bars.map((bar) => (
            <span
              key={bar.key}
              className="flex-1 rounded-[2px] bg-primary/30"
              style={{ height: `${bar.height}%` }}
            />
          ))}
        </div>

        {scenes.map((scene) => {
          const left = (scene.start / duration) * 100;
          const width = Math.max(((scene.end - scene.start) / duration) * 100, 0.5);
          const active = scene.id === activeSceneId;

          return (
            <button
              key={scene.id}
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => selectScene(scene.id)}
              className={cn(
                'absolute top-6 bottom-1.5 overflow-hidden rounded-md border px-1.5 text-left text-[10px] font-medium',
                scene.selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-primary/50 bg-primary/15 text-primary',
                active && 'ring-2 ring-white/70',
              )}
              style={{ left: `${left}%`, width: `${width}%` }}
            >
              <span className="block truncate">{scene.title}</span>
            </button>
          );
        })}

        {showTrimHandles && activeScene && (
          <>
            <div
              className="absolute top-6 bottom-1.5 z-10 w-2 cursor-ew-resize rounded-sm bg-[#0d2418] ring-1 ring-primary"
              style={{ left: `calc(${(activeScene.trimStart / duration) * 100}% - 4px)` }}
              onPointerDown={startHandleDrag('start')}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />
            <div
              className="absolute top-6 bottom-1.5 z-10 w-2 cursor-ew-resize rounded-sm bg-[#0d2418] ring-1 ring-primary"
              style={{ left: `calc(${(activeScene.trimEnd / duration) * 100}% - 4px)` }}
              onPointerDown={startHandleDrag('end')}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />
          </>
        )}

        <div
          className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-white"
          style={{ left: `${playheadPercent}%` }}
        >
          <div className="absolute -top-1 left-1/2 size-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-white" />
        </div>
      </div>
    </div>
  );
}
