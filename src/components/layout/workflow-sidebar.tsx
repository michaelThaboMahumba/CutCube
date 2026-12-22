import {
  Clapperboard,
  FileText,
  Mic,
  RectangleVertical,
  Scissors,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useProjectStore, type WorkflowStep } from '@/stores/project';

interface Step {
  id: WorkflowStep;
  label: string;
  description: string;
  icon: LucideIcon;
}

const STEPS: Step[] = [
  { id: 'scenes', label: 'Scenes', description: 'Find the best moments', icon: Clapperboard },
  { id: 'trim', label: 'Trim', description: 'Set start and end', icon: Scissors },
  { id: 'script', label: 'Script', description: 'Write the narration', icon: FileText },
  { id: 'voiceover', label: 'Voiceover', description: 'Record or generate', icon: Mic },
  { id: 'mix', label: 'Mix', description: 'Balance the audio', icon: SlidersHorizontal },
  { id: 'format', label: 'Format', description: 'Crop to 9:16', icon: RectangleVertical },
];

export function WorkflowSidebar() {
  const activeStep = useProjectStore((state) => state.activeStep);
  const setStep = useProjectStore((state) => state.setStep);
  const completed = useProjectStore((state) => state.completed);
  const phase = useProjectStore((state) => state.phase);
  const scenes = useProjectStore((state) => state.scenes);
  const analysisProgress = useProjectStore((state) => state.analysisProgress);
  const voiceover = useProjectStore((state) => state.voiceover);
  const movieName = useProjectStore((state) => state.movieName);

  const scripted = scenes.filter((scene) => scene.script.trim().length > 0).length;

  const progressFor = (step: WorkflowStep) => {
    if (completed[step]) return 100;
    if (step !== activeStep) return 0;
    switch (step) {
      case 'scenes':
        return phase === 'analyzing' ? analysisProgress : scenes.length > 0 ? 40 : 0;
      case 'trim':
        return scenes.length > 0 ? 50 : 0;
      case 'script':
        return scenes.length > 0 ? Math.round((scripted / scenes.length) * 100) : 0;
      case 'voiceover':
        return voiceover.recorded || voiceover.generated ? 100 : 0;
      default:
        return 30;
    }
  };

  return (
    <aside className="flex w-[236px] shrink-0 flex-col border-r border-border bg-sidebar">
      <div className="flex h-10 items-center px-4 text-[11px] tracking-[0.04em] text-muted-foreground uppercase">
        Workflow
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2.5 pb-3">
        {STEPS.map((step, index) => {
          const active = step.id === activeStep;
          const done = Boolean(completed[step.id]);
          const progress = progressFor(step.id);
          const Icon = step.icon;
          const disabled = scenes.length === 0 && step.id !== 'scenes';

          return (
            <button
              key={step.id}
              type="button"
              disabled={disabled}
              onClick={() => setStep(step.id)}
              className={cn(
                'flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                active && 'bg-primary/10',
                !active && 'hover:bg-accent',
                disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
              )}
            >
              <span
                className={cn(
                  'mt-0.5 grid size-[22px] shrink-0 place-items-center rounded-full border text-[11px] font-semibold',
                  done && 'border-primary bg-primary text-primary-foreground',
                  !done && active && 'border-2 border-primary bg-primary/15 text-primary',
                  !done && !active && 'border-dashed border-input text-muted-foreground',
                )}
              >
                {done ? '✓' : active ? <span className="size-2 rounded-full bg-primary" /> : index + 1}
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm">
                    {step.label}
                    {active && <Icon className="size-3 text-muted-foreground" />}
                  </span>
                  <span
                    className={cn(
                      'text-[11px]',
                      done || active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    {done ? 'Done' : active ? 'In progress' : 'Not started'}
                  </span>
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {step.description}
                </span>
                <span className="mt-1.5 block h-[3px] overflow-hidden rounded-full bg-border">
                  <span
                    className="block h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-border px-4 py-3 text-[11px] text-muted-foreground">
        <div className="truncate">{movieName ?? 'No movie open'}</div>
        <div className="mt-0.5 text-muted-foreground/70">Local project</div>
      </div>
    </aside>
  );
}
