import { FolderOpen } from '@phosphor-icons/react';
import { pickAndOpenVideos } from '@/features/library/lib/open-media';
import { useVideoDrop } from '@/features/library/hooks/use-video-drop';
import { SceneList } from '@/features/library/components/scene-list';
import { VideoRow } from '@/features/library/components/video-row';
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

function DropZone({ dragging, compact }: { dragging: boolean; compact: boolean }) {
  return (
    <button
      type="button"
      onClick={() => void pickAndOpenVideos()}
      className={cn(
        'flex w-full flex-col items-center gap-1.5 rounded-control border border-dashed px-4 text-center text-[12px] outline-none',
        compact ? 'py-4' : 'py-8',
        dragging
          ? 'border-accent text-ink'
          : 'border-[#4a524a] text-muted hover:border-control hover:text-ink focus-visible:border-accent',
      )}
    >
      <FolderOpen className="size-5" />
      Drop videos or a folder here
      {!compact && <span className="text-[11px]">MP4, MOV, MKV or WebM</span>}
    </button>
  );
}

export function LibraryPanel() {
  const tab = useLayoutStore((state) => state.libraryTab);
  const setTab = useLayoutStore((state) => state.setLibraryTab);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  const assets = useProjectStore((state) => state.assets);
  const activeAssetId = useProjectStore((state) => state.activeAssetId);
  const scenes = useProjectStore((state) => state.scenes);
  const selectAsset = useProjectStore((state) => state.selectAsset);
  const retryAsset = useProjectStore((state) => state.retryAsset);

  const dragging = useVideoDrop();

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
          count={assets.length}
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
            {assets.map((asset) => (
              <VideoRow
                key={asset.id}
                asset={asset}
                active={asset.id === activeAssetId}
                onSelect={() => selectAsset(asset.id)}
                onRetry={() => void retryAsset(asset.id)}
              />
            ))}

            <div className="p-3">
              <DropZone dragging={dragging} compact={assets.length > 0} />
            </div>
          </>
        ) : (
          <SceneList />
        )}
      </div>
    </div>
  );
}
