import { formatPrecise, formatTimecode } from '@/lib/format';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore } from '@/stores/project';

function NudgeRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="text-muted">{label}</div>
      <div className="mt-1 flex items-center gap-1">
        <span className="flex h-7 flex-1 items-center rounded-control border border-control bg-bar px-2 font-mono text-[12px]">
          {formatPrecise(value)}
        </span>
        <button
          type="button"
          onClick={() => onChange(value - 1)}
          aria-label={`${label} minus one second`}
          className="h-7 rounded-control border border-control bg-hover px-2 text-[13px] hover:bg-active"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => onChange(value + 1)}
          aria-label={`${label} plus one second`}
          className="h-7 rounded-control border border-control bg-hover px-2 text-[13px] hover:bg-active"
        >
          +
        </button>
      </div>
    </div>
  );
}

export function DecisionPanel() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const toggleScene = useProjectStore((state) => state.toggleScene);
  const setSceneTrim = useProjectStore((state) => state.setSceneTrim);
  const setSceneScript = useProjectStore((state) => state.setSceneScript);
  const setLibraryTab = useLayoutStore((state) => state.setLibraryTab);

  const active = scenes.find((scene) => scene.id === activeSceneId);

  if (!active) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-9 items-center px-3 text-[14px] font-semibold">Select a scene</div>
        <div className="px-3 text-[13px] text-muted">
          Pick a scene on the Scenes tab to edit its narration, trim and audio.
        </div>
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => setLibraryTab('scenes')}
            className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
          >
            Open Scenes
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-[14px] font-semibold">
        <span className="truncate">{active.title}</span>
        <span className="shrink-0 font-mono text-[12px] font-normal text-muted">
          {formatTimecode(active.trimStart)}–{formatTimecode(active.trimEnd)}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 text-[13px]">
        <label className="flex items-center justify-between">
          <span className="text-muted">Keep in reel</span>
          <input
            type="checkbox"
            checked={active.selected}
            onChange={() => toggleScene(active.id)}
            className="size-4 accent-[var(--cc-accent)]"
          />
        </label>

        <NudgeRow
          label="Start"
          value={active.trimStart}
          onChange={(value) => setSceneTrim(active.id, value, active.trimEnd)}
        />
        <NudgeRow
          label="End"
          value={active.trimEnd}
          onChange={(value) => setSceneTrim(active.id, active.trimStart, value)}
        />

        <div>
          <div className="mb-1 text-muted">Narration</div>
          <textarea
            value={active.script}
            onChange={(event) => setSceneScript(active.id, event.target.value)}
            placeholder="What does the narrator say over this scene?"
            className="h-24 w-full resize-none rounded-control border border-control bg-bar p-2 text-[13px] outline-none placeholder:text-muted/60 focus-visible:border-accent"
          />
        </div>

        <div className="text-[12px] leading-relaxed text-muted">
          {active.selected ? 'This scene is in the reel.' : 'This scene is excluded from the reel.'}{' '}
          Spoken length updates as you type in the Narration screen.
        </div>
      </div>
    </div>
  );
}
