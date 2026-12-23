import { Check, FolderOpen } from '@phosphor-icons/react';
import { formatTimecode } from '@/lib/format';
import { pickAndOpenMovie } from '@/lib/open-movie';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore } from '@/stores/project';

function LibraryTab({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-8 items-center gap-1.5 border-b-2 px-3.5 text-[13px] outline-none',
        active
          ? 'border-accent font-medium text-ink'
          : 'border-transparent text-muted hover:text-ink',
      )}
    >
      {label}
      <span className="text-[12px] text-muted">{count}</span>
    </button>
  );
}

export function LibraryPanel() {
  const tab = useLayoutStore((state) => state.libraryTab);
  const setTab = useLayoutStore((state) => state.setLibraryTab);

  const moviePath = useProjectStore((state) => state.moviePath);
  const movieName = useProjectStore((state) => state.movieName);
  const duration = useProjectStore((state) => state.duration);
  const scenes = useProjectStore((state) => state.scenes);
  const phase = useProjectStore((state) => state.phase);
  const analysisProgress = useProjectStore((state) => state.analysisProgress);
  const loadingProgress = useProjectStore((state) => state.loadingProgress);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-stretch border-b border-line">
        <LibraryTab
          active={tab === 'videos'}
          onClick={() => {
            setTab('videos');
            setCenterMode('preview');
          }}
          label="Videos"
          count={moviePath ? 1 : 0}
        />
        <LibraryTab
          active={tab === 'scenes'}
          onClick={() => {
            setTab('scenes');
            setCenterMode('scenes');
          }}
          label="Scenes"
          count={scenes.length}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'videos' ? (
          <>
            {moviePath && (
              <div className="border-b border-line px-3 py-2">
                <div className="flex gap-2">
                  <div className="h-8 w-14 shrink-0 rounded-clip bg-gradient-to-br from-[#2f5742] to-[#0f1d17]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px]">{movieName}</div>
                    <div className="text-[12px] text-muted">
                      <span className="font-mono">{formatTimecode(duration)}</span> ·{' '}
                      {phase === 'analyzing' ? 'Finding scenes' : `${scenes.length} scenes`}
                    </div>
                  </div>
                </div>
                {(phase === 'analyzing' || phase === 'loading') && (
                  <div className="mt-1.5 h-[3px] overflow-hidden rounded-sm bg-line">
                    <div
                      className="h-full rounded-sm bg-accent transition-all"
                      style={{
                        width: `${phase === 'analyzing' ? analysisProgress : loadingProgress}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="p-3">
              <button
                type="button"
                onClick={() => void pickAndOpenMovie()}
                className="flex w-full flex-col items-center gap-1.5 rounded-control border border-dashed border-[#4a524a] px-4 py-4 text-[12px] text-muted outline-none hover:border-control hover:text-ink focus-visible:border-accent"
              >
                <FolderOpen className="size-5" />
                Open a video
                <span className="text-[11px]">MP4, MOV, MKV or WebM</span>
              </button>
            </div>
          </>
        ) : scenes.length === 0 ? (
          <div className="p-3 text-[12px] text-muted">No scenes yet. Open a video first.</div>
        ) : (
          scenes.map((scene, index) => (
            <button
              key={scene.id}
              type="button"
              onClick={() => selectScene(scene.id)}
              className={cn(
                'flex h-[30px] w-full items-center gap-2 border-b border-line px-3 text-left text-[12px] outline-none',
                scene.id === activeSceneId ? 'bg-active text-ink' : 'hover:bg-hover',
              )}
            >
              <span className="w-12 shrink-0 font-mono text-[11px] text-muted">
                {formatTimecode(scene.trimStart)}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {index + 1}. {scene.title}
              </span>
              {scene.selected && <Check className="size-3 shrink-0 text-accent" />}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
