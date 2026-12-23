import { invoke, isTauri } from '@tauri-apps/api/core';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { APP_NEW_ISSUE_URL, APP_VERSION } from '@/lib/app-info';
import { copyText } from '@/lib/clipboard';
import { openExternal } from '@/lib/links';
import { platformLabel } from '@/lib/platform';
import { useUIStore } from '@/stores/ui';

export function BugReportDialog() {
  const open = useUIStore((state) => state.bugReportOpen);
  const setOpen = useUIStore((state) => state.setBugReportOpen);

  const [description, setDescription] = useState('');
  const [includeSystem, setIncludeSystem] = useState(true);
  const [logsCopied, setLogsCopied] = useState(false);

  const systemInfo = `CutCube ${APP_VERSION}\nOS: ${platformLabel()}\nWebview: ${navigator.userAgent}`;

  const copyLogs = async () => {
    try {
      const logs = isTauri()
        ? await invoke<string>('recent_logs')
        : 'Logs are only available in the desktop app.';
      await copyText(`${systemInfo}\n\n${logs}`);
      setLogsCopied(true);
    } catch (error) {
      toast('Could not copy the logs', { description: String(error) });
    }
  };

  const openIssue = async () => {
    const body = [
      description.trim() || 'Describe what happened and what you expected.',
      includeSystem ? `---\n${systemInfo}` : '',
      '---\nLogs: use "Copy logs" in CutCube, then paste them here.',
    ]
      .filter(Boolean)
      .join('\n\n');

    await openExternal(
      `${APP_NEW_ISSUE_URL}?title=${encodeURIComponent('[Bug] ')}&body=${encodeURIComponent(body)}`,
    );
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Report a bug</DialogTitle>
          <DialogDescription>
            Describe the problem, then open an issue with your system details attached.
          </DialogDescription>
        </DialogHeader>

        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What happened? What did you expect?"
          className="h-28 w-full resize-none rounded-control border border-control bg-bar p-2.5 text-[13px] outline-none placeholder:text-muted/60 focus-visible:border-accent"
        />

        <label className="flex items-center justify-between text-sm">
          <span>
            Include system information
            <span className="block text-xs text-muted">{platformLabel()} · CutCube {APP_VERSION}</span>
          </span>
          <input
            type="checkbox"
            checked={includeSystem}
            onChange={(event) => setIncludeSystem(event.target.checked)}
            className="size-4 accent-[var(--cc-accent)]"
          />
        </label>

        <div className="flex items-center justify-between rounded-control border border-line bg-bar px-2.5 py-2 text-xs text-muted">
          <span>{logsCopied ? 'Logs copied to the clipboard.' : 'Attach your recent logs.'}</span>
          <Button size="sm" variant="secondary" onClick={() => void copyLogs()}>
            {logsCopied ? 'Copied' : 'Copy logs'}
          </Button>
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => void openIssue()}>Open issue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
