import { Check } from 'lucide-react';
import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { AsideCard, StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { formatDuration, formatTimecode } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useProjectStore } from '@/stores/project';

export function ScenesStep() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);
  const toggleScene = useProjectStore((state) => state.toggleScene);
  const setStep = useProjectStore((state) => state.setStep);

  const active = scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0];
  const kept = scenes.filter((scene) => scene.selected).length;

  return (
    <StepLayout
      aside={
        <>
          <div className="flex items-baseline justify-between">
            <span>Pick the scenes to keep</span>
            <span className="text-[11px] text-muted-foreground">{kept} of {scenes.length}</span>
          </div>

          <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
            {scenes.map((scene, index) => (
              <div
                key={scene.id}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs',
                  scene.id === active?.id ? 'border-primary/60 bg-primary/10' : 'border-transparent',
                )}
              >
                <button
                  type="button"
                  aria-label={scene.selected ? 'Remove scene' : 'Keep scene'}
                  onClick={() => toggleScene(scene.id)}
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded border',
                    scene.selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input',
                  )}
                >
                  {scene.selected && <Check className="size-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => selectScene(scene.id)}
                  className="min-w-0 flex-1 truncate text-left"
                >
                  {index + 1}. {scene.title}
                </button>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {formatTimecode(scene.start)}
                </span>
              </div>
            ))}
          </div>

          {active && (
            <AsideCard>
              <div className="text-foreground">{active.title}</div>
              <div className="mt-1 text-muted-foreground">
                Start {formatTimecode(active.trimStart)} · End {formatTimecode(active.trimEnd)} ·{' '}
                {formatDuration(active.trimEnd - active.trimStart)}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {active.selected ? 'Kept in the reel' : 'Excluded'}
                </span>
                <Button size="sm" variant="ghost" onClick={() => toggleScene(active.id)}>
                  {active.selected ? 'Remove' : 'Keep'}
                </Button>
              </div>
            </AsideCard>
          )}

          <div className="leading-relaxed text-muted-foreground">
            Next step: Trim, to fine-tune the start and end.
          </div>
          <Button onClick={() => setStep('trim')} disabled={!active}>
            Trim this scene
          </Button>
        </>
      }
    >
      <Preview />
      <Timeline />
    </StepLayout>
  );
}
