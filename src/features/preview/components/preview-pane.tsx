import { FilmStrip } from '@phosphor-icons/react';
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { errorLogContext, reportUserError } from '@/lib/errors';
import { formatTimecode } from '@/lib/format';
import { logger } from '@/lib/logger';
import { buildReelClips, reelDuration, reelTimeAt, sourceTimeAt } from '@/lib/reel';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/stores/layout';
import { usePlaybackStore } from '@/stores/playback';
import { activeAsset, useProjectStore } from '@/stores/project';
import { PreviewControls } from './preview-controls';

export function PreviewPane() {
  const asset = useProjectStore(activeAsset);
  const projectRoot = useProjectStore((state) => state.projectRoot);
  const scenes = useProjectStore((state) => state.scenes);
  const format = useProjectStore((state) => state.format);
  const setFormat = useProjectStore((state) => state.setFormat);
  const playing = usePlaybackStore((state) => state.playing);
  const toggle = usePlaybackStore((state) => state.toggle);
  const seek = usePlaybackStore((state) => state.seek);
  const timelineMode = useLayoutStore((state) => state.timelineMode);
  const setTimelineMode = useLayoutStore((state) => state.setTimelineMode);

  const [proxy, setProxy] = useState<{ assetId: string; url: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const syncingFromVideo = useRef(false);
  const shownRef = useRef<HTMLSpanElement>(null);

  const clips = useMemo(() => buildReelClips(scenes), [scenes]);
  const reel = useMemo(() => reelDuration(clips), [clips]);
  const total = timelineMode === 'reel' ? reel : (asset?.durationSeconds ?? 0);
  const assetId = asset?.id ?? null;
  const assetPath = asset?.path ?? null;
  const proxyUrl = proxy?.assetId === assetId ? proxy.url : null;

  useEffect(() => {
    if (!assetId || !assetPath || !isTauri()) {
      setProxy(null);
      setLoading(false);
      setPreviewError(false);
      usePlaybackStore.getState().setMediaDriven(false);
      return;
    }

    let current = true;
    setProxy(null);
    setLoading(true);
    setPreviewError(false);
    void invoke<string>('create_preview_proxy', { path: assetPath, root: projectRoot })
      .then((path) => {
        if (current) setProxy({ assetId, url: convertFileSrc(path) });
      })
      .catch((error: unknown) => {
        if (!current) return;
        setPreviewError(true);
        void reportUserError(error, {
          code: 'PREVIEW_PROXY_FAILED',
          operation: 'Could not prepare video preview',
          title: 'Preview unavailable',
          userMessage:
            'The preview could not be prepared. Check that the video is available, then try again.',
          context: { assetId },
        });
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
      usePlaybackStore.getState().setMediaDriven(false);
    };
  }, [assetId, assetPath, projectRoot]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !proxyUrl) return;
    if (!playing) {
      video.pause();
      return;
    }

    void video.play().catch((error: unknown) => {
      logger.warn('Video playback could not start', { cause: errorLogContext(error) });
      usePlaybackStore.getState().pause();
    });
  }, [playing, proxyUrl]);

  useEffect(() => {
    const renderTime = (time: number) => {
      const label = shownRef.current;
      if (label) label.textContent = formatTimecode(Math.min(time, total || time));

      const video = videoRef.current;
      if (!video || !proxyUrl || syncingFromVideo.current) return;
      const sourceTime = timelineMode === 'reel' ? sourceTimeAt(clips, time) : time;
      if (sourceTime !== null && Math.abs(video.currentTime - sourceTime) > 0.5) {
        video.currentTime = sourceTime;
      }
    };

    renderTime(usePlaybackStore.getState().time);
    return usePlaybackStore.subscribe((state, previous) => {
      if (state.time !== previous.time) renderTime(state.time);
    });
  }, [clips, proxyUrl, timelineMode, total]);

  useEffect(() => () => usePlaybackStore.getState().setMediaDriven(false), []);

  const updateFromVideo = () => {
    const video = videoRef.current;
    if (!video) return;

    syncingFromVideo.current = true;
    if (timelineMode === 'source') {
      seek(video.currentTime);
    } else {
      const reelTime = reelTimeAt(clips, video.currentTime);
      if (reelTime === null) return;
      seek(reelTime);
      const nextSourceTime = sourceTimeAt(clips, reelTime);
      if (nextSourceTime !== null && Math.abs(nextSourceTime - video.currentTime) > 0.05) {
        video.currentTime = nextSourceTime;
      }
      if (reelTime >= reel) usePlaybackStore.getState().pause();
    }
    requestAnimationFrame(() => {
      syncingFromVideo.current = false;
    });
  };

  const renderError = () => {
    setPreviewError(true);
    usePlaybackStore.getState().setMediaDriven(false);
    void reportUserError(new Error('The preview media could not be loaded.'), {
      code: 'PREVIEW_PROXY_FAILED',
      operation: 'Could not load generated video preview',
      title: 'Preview unavailable',
      userMessage: 'The preview could not be loaded. Try reopening the video.',
      context: { assetId },
    });
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0c0d0b]">
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        {asset ? (
          <div
            data-format={format}
            className={cn(
              'relative max-h-full overflow-hidden rounded-clip border border-[#2f362f]',
              format === 'vertical'
                ? 'aspect-[9/16] h-full max-h-[366px]'
                : 'aspect-video w-full max-w-[652px]',
            )}
          >
            {proxyUrl ? (
              // biome-ignore lint/a11y/useMediaCaption: The preview mirrors source audio; caption tracks are not generated by this editor yet.
              <video
                ref={videoRef}
                aria-label="Video preview"
                src={proxyUrl}
                preload="metadata"
                playsInline
                className="absolute inset-0 size-full object-cover"
                onLoadedMetadata={() => usePlaybackStore.getState().setMediaDriven(true)}
                onTimeUpdate={updateFromVideo}
                onEnded={() => usePlaybackStore.getState().pause()}
                onError={renderError}
              />
            ) : (
              <div className="absolute inset-0 grid place-items-center px-4 text-center text-[12px] text-white/60">
                {loading
                  ? 'Preparing video preview…'
                  : previewError
                    ? 'Preview unavailable. Try reopening the video.'
                    : isTauri()
                      ? 'Preparing video preview…'
                      : 'Open this project in the desktop app to preview video.'}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center text-[12px] text-muted">
            <FilmStrip className="size-6" />
            Open a video to start.
          </div>
        )}
      </div>

      <PreviewControls
        timeRef={shownRef}
        playing={playing}
        total={total}
        timelineMode={timelineMode}
        format={format}
        onSeek={(delta) => seek(usePlaybackStore.getState().time + delta)}
        onTogglePlayback={toggle}
        onTimelineModeChange={setTimelineMode}
        onFormatToggle={() => setFormat(format === 'vertical' ? 'horizontal' : 'vertical')}
      />
    </div>
  );
}
