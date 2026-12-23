import { useProjectStore } from '@/stores/project';
import { useLayoutStore } from '@/stores/layout';
import { Switch } from '@/components/ui/switch';

function Channel({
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
      <div className="flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-mono">{value}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 w-full accent-[var(--cc-accent)]"
        aria-label={`${label} volume`}
      />
    </div>
  );
}

export function MixPanel() {
  const mix = useProjectStore((state) => state.mix);
  const setMix = useProjectStore((state) => state.setMix);
  const saveMix = useProjectStore((state) => state.saveMix);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center px-3 text-[14px] font-semibold">Mix</div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 text-[13px]">
        <div className="space-y-3 rounded-xl border border-line bg-panel p-3.5">
          <Channel
            label="Narration"
            value={mix.narration}
            onChange={(narration) => setMix({ narration })}
          />
          <Channel
            label="Movie audio"
            value={mix.movie}
            onChange={(movie) => setMix({ movie })}
          />
          <Channel label="Music" value={mix.music} onChange={(music) => setMix({ music })} />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-line bg-panel p-3.5">
          <div>
            <div className="text-xs">Duck movie under narration</div>
            <div className="text-[11px] text-muted">Lowers the movie while the voice plays.</div>
          </div>
          <Switch
            checked={mix.ducking}
            onCheckedChange={(ducking) => setMix({ ducking })}
            aria-label="Duck movie under narration"
          />
        </div>

        <div className="text-[12px] leading-relaxed text-muted">
          Levels are saved with the project and applied when you export.
        </div>

        <button
          type="button"
          onClick={() => {
            saveMix();
            setCenterMode('format');
          }}
          className="h-7 w-full rounded-control bg-accent text-[13px] font-semibold text-accent-ink hover:brightness-105"
        >
          Save mix
        </button>
        <button
          type="button"
          onClick={() => setCenterMode('narration')}
          className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
        >
          Back to Narration
        </button>
      </div>
    </div>
  );
}
