import { APP_ISSUES_URL, APP_RELEASES_URL, APP_VERSION } from '@/lib/app-info';
import { openExternal } from '@/lib/links';
import { platformLabel } from '@/lib/platform';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUIStore } from '@/stores/ui';

export function AboutDialog() {
  const open = useUIStore((state) => state.aboutOpen);
  const setOpen = useUIStore((state) => state.setAboutOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="items-center text-center">
          <img src="/logo/cutcube-mark.svg" alt="" className="mx-auto size-12" />
          <DialogTitle>CutCube</DialogTitle>
          <DialogDescription>
            Version {APP_VERSION} · {platformLabel()}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1 text-sm">
          <button
            type="button"
            onClick={() => void openExternal(APP_RELEASES_URL)}
            className="flex items-center justify-between rounded-control px-2 py-1.5 text-left text-muted hover:bg-hover hover:text-ink"
          >
            Release notes <span className="text-xs">↗</span>
          </button>
          <button
            type="button"
            onClick={() => void openExternal(APP_ISSUES_URL)}
            className="flex items-center justify-between rounded-control px-2 py-1.5 text-left text-muted hover:bg-hover hover:text-ink"
          >
            Help and support <span className="text-xs">↗</span>
          </button>
        </div>

        <div className="text-center text-[11px] text-muted">
          Turn movies into narrated reels. Your movie stays on your computer.
        </div>
      </DialogContent>
    </Dialog>
  );
}
