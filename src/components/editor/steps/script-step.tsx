import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { formatDuration } from '@/lib/format';
import { useProjectStore } from '@/stores/project';

export function ScriptStep() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const setSceneScript = useProjectStore((state) => state.setSceneScript);
  const saveScript = useProjectStore((state) => state.saveScript);
  const selectScene = useProjectStore((state) => state.selectScene);

  const index = Math.max(
    0,
    scenes.findIndex((scene) => scene.id === activeSceneId),
  );
  const active = scenes[index];
  if (!active) return null;

  const words = active.script.trim() ? active.script.trim().split(/\s+/).length : 0;
  const estimated = words / 2.5;
  const sceneSeconds = active.trimEnd - active.trimStart;

  return (
    <StepLayout
      aside={
        <>
          <div className="text-foreground">Narration for {active.title}</div>
          <textarea
            value={active.script}
            onChange={(event) => setSceneScript(active.id, event.target.value)}
            placeholder="Write what the narrator says over this scene"
            className="h-40 w-full resize-none rounded-lg border border-border bg-panel p-2.5 text-[13px] leading-relaxed outline-none placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          />
          <div className="text-xs text-muted-foreground">
            {words} words · about {Math.round(estimated)}s of narration. The scene is{' '}
            {formatDuration(sceneSeconds)}.
          </div>
          <Button onClick={saveScript}>Save script</Button>

          <div className="mt-auto flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={index === 0}
              onClick={() => selectScene(scenes[index - 1].id)}
            >
              <ChevronLeft />
              Previous
            </Button>
            <span className="text-[11px] text-muted-foreground">
              {index + 1} / {scenes.length}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={index === scenes.length - 1}
              onClick={() => selectScene(scenes[index + 1].id)}
            >
              Next
              <ChevronRight />
            </Button>
          </div>
        </>
      }
    >
      <Preview />
      <Timeline />
    </StepLayout>
  );
}
