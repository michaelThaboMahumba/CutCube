import { Monitor, DeviceMobile } from '@phosphor-icons/react';
import { formatTimecode, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore, type ExportFormat } from '@/stores/project';

const FORMATS: Array<{ id: ExportFormat; label: string; hint: string; icon: typeof DeviceMobile }> = [
  { id: 'vertical', label: 'Vertical 9:16', hint: 'Reels and Shorts', icon: DeviceMobile },
  { id: 'horizontal', label: 'Horizontal 16:9', hint: 'YouTube', icon: Monitor },
];

export function FormatPanel() {
  const format = useProjectStore((state) => state.format);
  const setFormat = useProjectStore((state) => state.setFormat);
  const scenes = useProjectStore((state) => state.scenes);
  const openExportDialog = useProjectStore((state) => state.openExportDialog);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  const selected = scenes.filter((scene) => scene.selected);
  const total = selected.reduce((sum, scene) => sum + (scene.trimEnd - scene.trimStart), 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center px-3 text-[14px] font-semibold">Format</div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 text-[13px]">
        {FORMATS.map((option) => {
          const Icon = option.icon;
          const active = format === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setFormat(option.id)}
              aria-pressed={active}
              className={cn(
                'flex w-full items-start gap-3 rounded-control border p-3 text-left',
                active ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover',
              )}
            >
              <Icon className={cn('mt-0.5 size-4', active ? 'text-accent' : 'text-muted')} />
              <span>
                <span className="block text-ink">{option.label}</span>
                <span className="block text-xs text-muted">{option.hint}</span>
              </span>
            </button>
          );
        })}

        <div className="rounded-xl border border-line bg-panel p-3.5 leading-relaxed">
          <div className="text-ink">Export summary</div>
          <div className="mt-1 text-muted">
            {selected.length} scenes · {formatDuration(total)} · {format === 'vertical' ? '9:16' : '16:9'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            Target {formatTimecode(60)}
          </div>
        </div>

        <button
          type="button"
          onClick={openExportDialog}
          className="h-7 w-full rounded-control bg-accent text-[13px] font-semibold text-accent-ink hover:brightness-105"
        >
          Export reel
        </button>
        <button
          type="button"
          onClick={() => setCenterMode('mix')}
          className="h-7 w-full rounded-control border border-control bg-hover text-[13px] hover:bg-active"
        >
          Back to Mix
        </button>
      </div>
    </div>
  );
}
