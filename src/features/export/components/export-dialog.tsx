import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useProjectStore, type ExportFormat } from '@/stores/project';
import { usePreferencesStore } from '@/stores/preferences';

const FORMATS: Array<{ id: ExportFormat; label: string; hint: string }> = [
  { id: 'vertical', label: 'Vertical 9:16', hint: 'Reels and Shorts' },
  { id: 'horizontal', label: 'Horizontal 16:9', hint: 'YouTube' },
];

export function ExportDialog() {
  const open = useProjectStore((state) => state.exportDialogOpen);
  const close = useProjectStore((state) => state.closeExportDialog);
  const startExport = useProjectStore((state) => state.startExport);
  const movieName = useProjectStore((state) => state.movieName);
  const scenes = useProjectStore((state) => state.scenes);
  const preferred = usePreferencesStore((state) => state.preferences.exportFormat);

  const [format, setFormat] = useState<ExportFormat>('vertical');

  useEffect(() => {
    if (open) setFormat(preferred);
  }, [open, preferred]);

  const title = movieName?.replace(/\.[^.]+$/, '') ?? 'Untitled reel';
  const selected = scenes.filter((scene) => scene.selected).length;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <DialogContent className="max-w-[520px] gap-0 overflow-hidden p-0" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Export {title}</DialogTitle>
          <DialogDescription>Choose a format for the reel.</DialogDescription>
        </DialogHeader>

        <div className="flex h-[200px] items-center justify-center bg-[#0b110c] text-[13px] text-muted-foreground">
          Background image: movie still
        </div>

        <div className="flex flex-col gap-3.5 p-[22px]">
          <div className="text-base text-foreground">Export {title}</div>
          <div className="leading-relaxed text-muted-foreground">
            Choose a format for your reel. The project folder is saved with the result.
          </div>

          <div className="flex gap-2.5">
            {FORMATS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setFormat(option.id)}
                className={cn(
                  'flex-1 rounded-xl border-[1.5px] p-3 text-left transition-colors',
                  format === option.id
                    ? 'border-primary bg-primary/10'
                    : 'border-input hover:bg-accent',
                )}
              >
                <div className="text-foreground">{option.label}</div>
                <div className="text-xs text-muted-foreground">{option.hint}</div>
              </button>
            ))}
          </div>

          <div className="text-[11px] text-muted-foreground">{selected} scenes selected.</div>

          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button onClick={() => void startExport(format)}>Export</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
