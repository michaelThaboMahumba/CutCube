import { ArrowLeft } from '@phosphor-icons/react';
import { TimeField } from '@/components/shared/time-field';
import { formatDuration } from '@/lib/format';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore } from '@/stores/project';

export function TrimPanel() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const setSceneTrim = useProjectStore((state) => state.setSceneTrim);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  const active = scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0];

  if (!active) {
    return <div className="p-3 text-[13px] text-muted">Select a scene to trim.</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-[14px] font-semibold">
        <button
          type="button"
          aria-label="Back to scenes"
          onClick={() => setCenterMode('scenes')}
          className="grid size-6 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink"
        >
          <ArrowLeft className="size-4" />
        </button>
        <span className="truncate">Trim</span>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 text-[13px]">
        <div className="truncate text-muted">{active.title}</div>

        <TimeField
          label="Start"
          value={active.trimStart}
          onChange={(value) => setSceneTrim(active.id, value, active.trimEnd)}
        />
        <TimeField
          label="End"
          value={active.trimEnd}
          onChange={(value) => setSceneTrim(active.id, active.trimStart, value)}
        />

        <div className="text-[12px] text-muted">
          {formatDuration(active.trimEnd - active.trimStart)} selected of{' '}
          {formatDuration(active.end - active.start)} detected.
        </div>

        <button
          type="button"
          onClick={() => setCenterMode('scenes')}
          className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
        >
          Done
        </button>
        <button
          type="button"
          onClick={() => setCenterMode('narration')}
          className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
        >
          Continue to Narration
        </button>
        <button
          type="button"
          onClick={() => setSceneTrim(active.id, active.start, active.end)}
          className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
        >
          Reset to detected
        </button>

        <div className="text-[12px] leading-relaxed text-muted">
          Drag the handles on the timeline for a rough cut, then nudge here for precision.
        </div>
      </div>
    </div>
  );
}
