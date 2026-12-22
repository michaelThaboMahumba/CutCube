import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { AsideCard, StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useProjectStore } from '@/stores/project';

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
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{value}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 w-full accent-primary"
      />
    </div>
  );
}

export function MixStep() {
  const mix = useProjectStore((state) => state.mix);
  const setMix = useProjectStore((state) => state.setMix);
  const saveMix = useProjectStore((state) => state.saveMix);

  return (
    <StepLayout
      aside={
        <>
          <div className="text-sm text-foreground">Mix</div>
          <AsideCard>
            <div className="space-y-3">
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
              <Channel
                label="Music"
                value={mix.music}
                onChange={(music) => setMix({ music })}
              />
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
              <div>
                <div className="text-xs">Duck movie under narration</div>
                <div className="text-[11px] text-muted-foreground">Lowers the movie while the voice plays.</div>
              </div>
              <Switch
                checked={mix.ducking}
                onCheckedChange={(ducking) => setMix({ ducking })}
              />
            </div>
          </AsideCard>
          <Button onClick={saveMix}>Save mix</Button>
          <div className="text-muted-foreground">
            Levels are saved with the project and applied when you export.
          </div>
        </>
      }
    >
      <Preview />
      <Timeline />
    </StepLayout>
  );
}
