import { Minus, Plus } from 'lucide-react';
import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { AsideCard, StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { formatDuration, formatPrecise } from '@/lib/format';
import { useProjectStore } from '@/stores/project';

export function TrimStep() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const setSceneTrim = useProjectStore((state) => state.setSceneTrim);
  const saveTrim = useProjectStore((state) => state.saveTrim);
  const selectScene = useProjectStore((state) => state.selectScene);

  const active = scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0];
  if (!active) return null;

  const adjust = (edge: 'start' | 'end', delta: number) => {
    if (edge === 'start') {
      setSceneTrim(active.id, active.trimStart + delta, active.trimEnd);
    } else {
      setSceneTrim(active.id, active.trimStart, active.trimEnd + delta);
    }
  };

  const edgeRow = (label: string, value: number, edge: 'start' | 'end') => (
    <AsideCard>
      <div className="text-foreground">{label}</div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="font-mono text-muted-foreground">{formatPrecise(value)}</span>
        <div className="flex gap-1">
          <Button size="icon" variant="secondary" onClick={() => adjust(edge, -1)} aria-label={`${label} minus one second`}>
            <Minus />
          </Button>
          <Button size="icon" variant="secondary" onClick={() => adjust(edge, 1)} aria-label={`${label} plus one second`}>
            <Plus />
          </Button>
        </div>
      </div>
    </AsideCard>
  );

  return (
    <StepLayout
      aside={
        <>
          <div className="text-sm text-foreground">Trim: {active.title}</div>
          {edgeRow('Start', active.trimStart, 'start')}
          {edgeRow('End', active.trimEnd, 'end')}
          <div className="text-muted-foreground">
            {formatDuration(active.trimEnd - active.trimStart)} selected of{' '}
            {formatDuration(active.end - active.start)} detected.
          </div>
          <Button onClick={saveTrim}>Save trim</Button>
          <Button
            variant="secondary"
            onClick={() => setSceneTrim(active.id, active.start, active.end)}
          >
            Reset
          </Button>
          <div className="flex flex-wrap gap-1">
            {scenes.map((scene) => (
              <button
                key={scene.id}
                type="button"
                onClick={() => selectScene(scene.id)}
                className={
                  scene.id === active.id
                    ? 'rounded-full bg-primary px-2 py-1 text-[11px] text-primary-foreground'
                    : 'rounded-full border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent'
                }
              >
                {scene.title}
              </button>
            ))}
          </div>
        </>
      }
    >
      <Preview />
      <Timeline showTrimHandles />
    </StepLayout>
  );
}
