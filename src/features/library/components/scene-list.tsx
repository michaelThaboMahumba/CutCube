import { Check } from '@phosphor-icons/react';
import { formatTimecode } from '@/lib/format';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { cn } from '@/lib/utils';
import { activeAsset, useProjectStore } from '@/stores/project';

export function SceneList() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeAssetId = useProjectStore((state) => state.activeAssetId);
  const asset = useProjectStore(activeAsset);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);

  const visible = scenesForAsset(scenes, activeAssetId);

  if (!activeAssetId) {
    return <div className="p-3 text-[12px] text-muted">Open a video first.</div>;
  }

  if (visible.length === 0) {
    const message =
      asset?.status === 'error'
        ? 'Could not read this video.'
        : asset?.status === 'cancelled'
          ? 'Analysis stopped. Try the video again.'
          : asset?.status === 'ready'
            ? 'No scenes found in this video.'
            : 'No scenes yet. Analysis is still running.';
    return <div className="p-3 text-[12px] text-muted">{message}</div>;
  }

  return (
    <div>
      {visible.map((scene, index) => (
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
      ))}
    </div>
  );
}
