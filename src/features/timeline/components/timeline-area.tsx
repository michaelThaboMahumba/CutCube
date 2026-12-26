import { FilmStrip, Microphone, MusicNote } from '@phosphor-icons/react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { formatTimecode } from '@/lib/format';
import { buildReelClips, reelDuration, sourceTimeAt } from '@/lib/reel';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useLayoutStore } from '@/stores/layout';
import { usePlaybackStore } from '@/stores/playback';
import { activeAsset, useProjectStore } from '@/stores/project';

const TICKS = 20;
const EMPTY_WAVEFORM: number[] = [];

interface TimelineClip {
  id: string;
  title: string;
  start: number;
  end: number;
  selected: boolean;
}

export function TimelineArea() {
  const allScenes = useProjectStore((state) => state.scenes);
  const activeAssetId = useProjectStore((state) => state.activeAssetId);
  const asset = useProjectStore(activeAsset);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);
  const setSceneTrim = useProjectStore((state) => state.setSceneTrim);
  const voiceover = useProjectStore((state) => state.voiceover);
  const thumbnails = useProjectStore((state) => state.thumbnails);
  const loadThumbnails = useProjectStore((state) => state.loadThumbnails);
  const waveform = useProjectStore((state) => state.waveform ?? EMPTY_WAVEFORM);
  const loadWaveform = useProjectStore((state) => state.loadWaveform);

  const seek = usePlaybackStore((state) => state.seek);

  const zoom = useLayoutStore((state) => state.zoom);
  const timelineMode = useLayoutStore((state) => state.timelineMode);
  const centerMode = useLayoutStore((state) => state.centerMode);

  const dragEdge = useRef<'start' | 'end' | null>(null);

  const scenes = useMemo(
    () => (timelineMode === 'reel' ? allScenes : scenesForAsset(allScenes, activeAssetId)),
    [timelineMode, allScenes, activeAssetId],
  );
  const duration = asset?.durationSeconds ?? 0;
  const reelClips = useMemo(() => buildReelClips(allScenes), [allScenes]);
  const reel = useMemo(() => reelDuration(reelClips), [reelClips]);
  const total = timelineMode === 'reel' ? reel : duration;

  const clips: TimelineClip[] = useMemo(
    () =>
      timelineMode === 'reel'
        ? reelClips.map((clip) => ({
            id: clip.sceneId,
            title: clip.title,
            start: clip.reelStart,
            end: clip.reelEnd,
            selected: true,
          }))
        : scenes.map((scene) => ({
            id: scene.id,
            title: scene.title,
            start: scene.start,
            end: scene.end,
            selected: scene.selected,
          })),
    [timelineMode, reelClips, scenes],
  );

  useEffect(() => {
    if (!isTauri() || timelineMode !== 'source') return;
    const missing = clips.filter((clip) => !thumbnails[clip.id]).map((clip) => clip.id);
    if (missing.length > 0) void loadThumbnails(missing);
  }, [clips, loadThumbnails, thumbnails, timelineMode]);

  useEffect(() => {
    if (isTauri() && asset && waveform.length === 0) void loadWaveform();
  }, [asset, loadWaveform, waveform.length]);

  const percent = useCallback(
    (value: number) => (total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0),
    [total],
  );

  // The playhead moves every frame: drive the marker through a ref instead of
  // re-rendering the whole timeline on each tick.
  const playheadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const render = (time: number) => {
      const element = playheadRef.current;
      if (element) element.style.left = `${percent(time)}%`;
    };
    render(usePlaybackStore.getState().time);
    return usePlaybackStore.subscribe((state, previous) => {
      if (state.time !== previous.time) render(state.time);
    });
  }, [percent]);

  const activeClip = clips.find((clip) => clip.id === activeSceneId);

  const startHandleDrag = (edge: 'start' | 'end') => (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    dragEdge.current = edge;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveHandle = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragEdge.current) return;
    const track = event.currentTarget.parentElement;
    if (!track) return;

    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const timelineTime = ratio * total;
    const sourceTime =
      timelineMode === 'reel' ? sourceTimeAt(reelClips, timelineTime) : timelineTime;
    const active = scenes.find((scene) => scene.id === activeSceneId);

    if (sourceTime === null || !active) return;
    if (dragEdge.current === 'start') setSceneTrim(active.id, sourceTime, active.trimEnd);
    else setSceneTrim(active.id, active.trimStart, sourceTime);
  };

  const stopHandleDrag = () => {
    dragEdge.current = null;
  };

  const nudgeHandle = (edge: 'start' | 'end') => (event: KeyboardEvent<HTMLDivElement>) => {
    const active = scenes.find((scene) => scene.id === activeSceneId);
    if (!active) return;

    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();

    if (edge === 'start') setSceneTrim(active.id, active.trimStart + delta, active.trimEnd);
    else setSceneTrim(active.id, active.trimStart, active.trimEnd + delta);
  };

  const seekFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (total <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    seek(((event.clientX - rect.left) / rect.width) * total);
  };

  const trackLabels = [
    { label: 'Video', icon: FilmStrip },
    { label: 'Narration', icon: Microphone },
    { label: 'Music', icon: MusicNote },
  ];

  return (
    <div className="flex h-[216px] shrink-0 flex-col border-t border-line bg-[#141613]">
      <div className="flex min-h-0 flex-1">
        <div className="flex w-[136px] shrink-0 flex-col border-r border-line bg-track text-[12px] text-ink/80">
          <div className="flex h-6 items-center px-2 text-muted">Timeline</div>
          {trackLabels.map(({ label, icon: Icon }) => (
            <div key={label} className="flex h-14 items-center gap-1.5 border-b border-line px-2">
              <Icon className="size-3.5 text-muted" />
              {label}
            </div>
          ))}
          <div className="h-6" />
        </div>

        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative min-w-full" style={{ width: `${zoom * 100}%` }}>
            <div
              className="flex h-6 cursor-pointer items-stretch border-b border-line"
              onPointerDown={seekFromPointer}
            >
              {Array.from({ length: TICKS }, (_, index) => index).map((tick) => (
                <div key={tick} className="relative flex-1 border-l border-[#3a423a] pl-1">
                  {tick % 5 === 0 && (
                    <span className="font-mono text-[11px] leading-6 text-muted">
                      {formatTimecode((total / TICKS) * tick)}
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="relative h-14 border-b border-line" onPointerDown={seekFromPointer}>
              {clips.map((clip) => (
                <Tooltip key={`${clip.id}-${clip.start}`}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => selectScene(clip.id)}
                      className={cn(
                        'absolute top-1 bottom-1 overflow-hidden rounded-clip border px-1.5 text-left text-[11px] relative',
                        clip.selected
                          ? 'border-[#4f8a6a] bg-clip text-[#e6f4ea]'
                          : 'border-[#363d35] bg-hover text-muted',
                        clip.id === activeSceneId && 'outline outline-1 outline-accent',
                      )}
                      style={{
                        left: `${percent(clip.start)}%`,
                        width: `${Math.max(0.5, percent(clip.end) - percent(clip.start))}%`,
                      }}
                    >
                      {isTauri() && thumbnails[clip.id] && (
                        <img
                          src={convertFileSrc(thumbnails[clip.id])}
                          alt={`Frame from ${clip.title}`}
                          className="absolute inset-0 size-full object-cover opacity-70"
                        />
                      )}
                      <span className="relative z-10 rounded bg-black/50 px-1">{clip.title}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {clip.title} · {formatTimecode(clip.start)}–{formatTimecode(clip.end)}
                  </TooltipContent>
                </Tooltip>
              ))}

              {centerMode === 'trim' && activeClip && (
                <>
                  <div
                    role="slider"
                    aria-label="Trim start"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(total)}
                    aria-valuenow={Math.round(activeClip.start)}
                    tabIndex={0}
                    onPointerDown={startHandleDrag('start')}
                    onPointerMove={moveHandle}
                    onPointerUp={stopHandleDrag}
                    onPointerCancel={stopHandleDrag}
                    onKeyDown={nudgeHandle('start')}
                    className="absolute top-1 bottom-1 z-20 w-2 cursor-ew-resize rounded-sm bg-bar ring-1 ring-accent"
                    style={{ left: `calc(${percent(activeClip.start)}% - 4px)` }}
                  />
                  <div
                    role="slider"
                    aria-label="Trim end"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(total)}
                    aria-valuenow={Math.round(activeClip.end)}
                    tabIndex={0}
                    onPointerDown={startHandleDrag('end')}
                    onPointerMove={moveHandle}
                    onPointerUp={stopHandleDrag}
                    onPointerCancel={stopHandleDrag}
                    onKeyDown={nudgeHandle('end')}
                    className="absolute top-1 bottom-1 z-20 w-2 cursor-ew-resize rounded-sm bg-bar ring-1 ring-accent"
                    style={{ left: `calc(${percent(activeClip.end)}% - 4px)` }}
                  />
                </>
              )}
            </div>

            <div className="relative h-14 border-b border-line">
              {waveform.length > 0 && (
                <svg
                  aria-label="Audio waveform"
                  viewBox={`0 0 ${waveform.length} 56`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-full w-full text-[#82c99f] opacity-90"
                >
                  {waveform.map((peak, index) => {
                    const height = Math.max(2, peak * 48);
                    return (
                      <rect
                        key={`${index}-${peak.toFixed(3)}`}
                        x={index}
                        y={(56 - height) / 2}
                        width="0.55"
                        height={height}
                        fill="currentColor"
                      />
                    );
                  })}
                </svg>
              )}
              {voiceover.path ? (
                <div
                  className="absolute top-1 bottom-1 left-0 flex items-center rounded-clip border border-narration bg-narration px-1.5 text-[11px] text-wave"
                  style={{
                    width: `${Math.min(100, (voiceover.durationSeconds / (total || 1)) * 100)}%`,
                    minWidth: 24,
                  }}
                >
                  <Microphone className="mr-1 size-3" />
                  Voiceover
                </div>
              ) : (
                <span className="flex h-full items-center px-3 text-[12px] text-muted">
                  No narration yet
                </span>
              )}
            </div>

            <div className="relative h-14">
              <span className="flex h-full items-center px-3 text-[12px] text-muted">
                No music yet
              </span>
            </div>

            <div className="h-6" />

            <div
              ref={playheadRef}
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent"
              style={{ left: `${percent(usePlaybackStore.getState().time)}%` }}
            >
              <div className="absolute top-0 left-1/2 size-2 -translate-x-1/2 rotate-45 bg-accent" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
