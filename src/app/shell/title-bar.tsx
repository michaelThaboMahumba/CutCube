import {
  ArrowsClockwise,
  Bug,
  ChatCircle,
  DotsThreeCircle,
  Gear,
  Info,
  Lifebuoy,
  Minus,
  SlidersHorizontal,
  Sparkle,
  Square,
  X,
} from '@phosphor-icons/react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ReactNode } from 'react';
import { ProfileMenu } from '@/app/shell/profile-menu';
import { IconButton } from '@/components/shared/controls';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { runCommand } from '@/lib/commands';

interface AppMenuEntry {
  type?: 'separator';
  id: string;
  label?: string;
  icon?: ReactNode;
}

const APP_MENU: AppMenuEntry[] = [
  {
    id: 'app.check-updates',
    label: 'Check for updates',
    icon: <ArrowsClockwise className="size-4" />,
  },
  {
    id: 'app.whats-new',
    label: 'Release notes',
    icon: <Sparkle className="size-4" />,
  },
  { id: 'app.about', label: 'About us', icon: <Info className="size-4" /> },
  { id: 'separator-top', type: 'separator' },
  {
    id: 'app.send-feedback',
    label: 'Send feedback',
    icon: <ChatCircle className="size-4" />,
  },
  { id: 'app.report-bug', label: 'Report a bug…', icon: <Bug className="size-4" /> },
  {
    id: 'app.contact-support',
    label: 'Contact support',
    icon: <Lifebuoy className="size-4" />,
  },
  { id: 'separator-bottom', type: 'separator' },
  { id: 'app.settings', label: 'Settings', icon: <Gear className="size-4" /> },
  {
    id: 'app.preferences',
    label: 'Preferences…',
    icon: <SlidersHorizontal className="size-4" />,
  },
];

export function AppMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Menu">
          <DotsThreeCircle className="size-4" weight="bold" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {APP_MENU.map((item) =>
          item.type === 'separator' ? (
            <DropdownMenuSeparator key={item.id} />
          ) : (
            <DropdownMenuItem key={item.id} onSelect={() => runCommand(item.id)}>
              {item.icon}
              {item.label}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WindowControls() {
  if (!isTauri()) return null;
  const appWindow = getCurrentWindow();

  return (
    <div className="flex h-full items-center">
      <IconButton
        label="Minimize"
        className="rounded-none"
        onClick={() => void appWindow.minimize()}
      >
        <Minus className="size-3.5" />
      </IconButton>
      <IconButton
        label="Maximize"
        className="rounded-none"
        onClick={() => void appWindow.toggleMaximize()}
      >
        <Square className="size-3" />
      </IconButton>
      <IconButton label="Close" className="rounded-none" onClick={() => void appWindow.close()}>
        <X className="size-3.5" />
      </IconButton>
    </div>
  );
}

interface TitleBarProps {
  title: string;
  subtitle?: string;
  primaryAction?: ReactNode;
}

export function TitleBar({ title, subtitle, primaryAction }: TitleBarProps) {
  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-bar px-1"
    >
      <AppMenu />

      <div className="flex min-w-0 items-baseline gap-2" data-tauri-drag-region>
        <span className="truncate text-[13px] font-semibold">{title}</span>
        {subtitle && <span className="shrink-0 text-[13px] text-muted">{subtitle}</span>}
      </div>

      <div className="flex-1 self-stretch" data-tauri-drag-region />

      {primaryAction}
      <ProfileMenu />
      <div className="w-1" />
      <WindowControls />
    </header>
  );
}
