import { Button } from '@/components/ui/button';
import { pickAndOpenMovie } from '@/lib/open-movie';
import { useProjectStore } from '@/stores/project';

export function EditorToolbar() {
  const movieName = useProjectStore((state) => state.movieName);
  const phase = useProjectStore((state) => state.phase);
  const openExportDialog = useProjectStore((state) => state.openExportDialog);

  const canExport = phase === 'ready' || phase === 'exported';

  return (
    <div className="flex h-[50px] shrink-0 items-center gap-2.5 border-b border-border bg-card px-3.5">
      <Button variant="secondary" onClick={() => void pickAndOpenMovie()}>
        Open movie
      </Button>
      <span className="ml-2 truncate text-[13px] text-muted-foreground">
        {movieName ?? 'No movie open'}
      </span>
      <div className="flex-1" />
      <Button onClick={openExportDialog} disabled={!canExport}>
        Export
      </Button>
    </div>
  );
}
