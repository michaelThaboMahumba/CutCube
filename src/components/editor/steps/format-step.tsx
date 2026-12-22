import { Monitor, Smartphone } from 'lucide-react';
import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { AsideCard, StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useProjectStore, type ExportFormat } from '@/stores/project';

const FORMATS: Array<{
  id: ExportFormat;
  label: string;
  hint: string;
  icon: typeof Smartphone;
}> = [
  { id: 'vertical', label: 'Vertical 9:16', hint: 'Reels and Shorts', icon: Smartphone },
  { id: 'horizontal', label: 'Horizontal 16:9', hint: 'YouTube', icon: Monitor },
];

export function FormatStep() {
  const format = useProjectStore((state) => state.format);
  const setFormat = useProjectStore((state) => state.setFormat);
  const scenes = useProjectStore((state) => state.scenes);
  const openExportDialog = useProjectStore((state) => state.openExportDialog);
  const setStep = useProjectStore((state) => state.setStep);

  const selected = scenes.filter((scene) => scene.selected);
  const total = selected.reduce((sum, scene) => sum + (scene.trimEnd - scene.trimStart), 0);

  return (
    <StepLayout
      aside={
        <>
          <div className="text-sm text-foreground">Format</div>

          {FORMATS.map((option) => {
            const Icon = option.icon;
            const active = format === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setFormat(option.id)}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                  active
                    ? 'border-primary bg-primary/10'
                    : 'border-border hover:bg-accent',
                )}
              >
                <Icon className={cn('mt-0.5 size-4', active ? 'text-primary' : 'text-muted-foreground')} />
                <span>
                  <span className="block text-foreground">{option.label}</span>
                  <span className="block text-xs text-muted-foreground">{option.hint}</span>
                </span>
              </button>
            );
          })}

          <AsideCard>
            <div className="text-foreground">Export summary</div>
            <div className="mt-1 text-muted-foreground">
              {selected.length} scenes · {formatDuration(total)} ·{' '}
              {format === 'vertical' ? '9:16' : '16:9'}
            </div>
          </AsideCard>

          <Button onClick={openExportDialog}>Export reel</Button>
          <Button variant="secondary" onClick={() => setStep('mix')}>
            Back to Mix
          </Button>
        </>
      }
    >
      <Preview />
      <Timeline />
    </StepLayout>
  );
}
