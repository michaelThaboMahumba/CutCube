import { isTauri } from '@tauri-apps/api/core';
import { appLogDir } from '@tauri-apps/api/path';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SettingGroupDef } from '@/features/settings/types';
import { APP_VERSION } from '@/lib/app-info';
import { openExternal } from '@/lib/links';
import { getPlatform } from '@/lib/platform';

const REPO_URL = 'https://github.com/michaelThaboMahumba/CutCube';

function LicencesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Licences</DialogTitle>
          <DialogDescription>Open-source software included in CutCube.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
          <p>
            CutCube is built with Tauri, React, Tailwind CSS, Radix UI, Phosphor Icons, Dockview,
            Supabase JS, Zustand, TanStack Query and other open-source libraries.
          </p>
          <p>
            Video processing uses an FFmpeg build licensed under the GPL. FFmpeg is distributed with
            its own licence and source availability terms.
          </p>
          <p>
            Billing screens are adapted from the Dodo Payments Billing SDK, licensed under GPL-3.0.
          </p>
          <p>Full licence texts ship with the application and its dependencies.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function useAboutSettings(): SettingGroupDef[] {
  const [licencesOpen, setLicencesOpen] = useState(false);

  const showLogFolder = async () => {
    if (!isTauri()) {
      toast('The log folder is available in the desktop app.');
      return;
    }
    try {
      await revealItemInDir(await appLogDir());
    } catch (error) {
      toast('Could not open the log folder', { description: String(error) });
    }
  };

  return [
    {
      id: 'about-app',
      title: 'CutCube',
      keywords: 'version operating system licences help log folder support',
      rows: [
        {
          id: 'version',
          name: 'Version',
          description: 'The version of CutCube you are running.',
          control: <span className="text-xs text-muted-foreground">{APP_VERSION}</span>,
        },
        {
          id: 'os',
          name: 'Operating system',
          description: 'Where CutCube is running.',
          control: (
            <span className="text-xs text-muted-foreground">
              {getPlatform() === 'macos'
                ? 'macOS'
                : getPlatform() === 'windows'
                  ? 'Windows'
                  : 'Linux'}
            </span>
          ),
        },
        {
          id: 'licences',
          name: 'Licences',
          description: 'Open-source software included in CutCube.',
          control: (
            <Button size="sm" variant="secondary" onClick={() => setLicencesOpen(true)}>
              View
            </Button>
          ),
        },
        {
          id: 'help',
          name: 'Help',
          description: 'Open the CutCube project page.',
          control: (
            <Button size="sm" variant="secondary" onClick={() => void openExternal(REPO_URL)}>
              Open
            </Button>
          ),
        },
        {
          id: 'log-folder',
          name: 'Log folder',
          description: 'Where CutCube writes its diagnostic logs.',
          control: (
            <Button size="sm" variant="secondary" onClick={() => void showLogFolder()}>
              Show
            </Button>
          ),
        },
      ],
      block: <LicencesDialog open={licencesOpen} onOpenChange={setLicencesOpen} />,
    },
  ];
}
