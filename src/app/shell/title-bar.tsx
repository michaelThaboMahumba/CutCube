import { List, Minus, Square, X } from '@phosphor-icons/react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from '@tauri-apps/api/core';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconButton } from '@/components/shared/controls';
import { formatShortcut, runCommand } from '@/lib/commands';

interface MenuEntry {
  type?: 'separator';
  id?: string;
  label?: string;
  shortcut?: string;
}

interface MenuDefinition {
  label: string;
  items: MenuEntry[];
}

const MENUS: MenuDefinition[] = [
  {
    label: 'File',
    items: [
      { id: 'movie.open', label: 'Open movie…', shortcut: 'Mod+O' },
      { id: 'export.open', label: 'Export reel…', shortcut: 'Mod+E' },
      { type: 'separator' },
      { id: 'project.new', label: 'New project', shortcut: 'Mod+N' },
      { id: 'app.preferences', label: 'Preferences…', shortcut: 'Mod+,' },
    ],
  },
  {
    label: 'Edit',
    items: [
      { id: 'edit.undo', label: 'Undo', shortcut: 'Mod+Z' },
      { id: 'edit.redo', label: 'Redo', shortcut: 'Mod+Shift+Z' },
    ],
  },
  {
    label: 'View',
    items: [
      { id: 'app.command-palette', label: 'Command palette…', shortcut: 'Mod+K' },
      { id: 'playback.toggle', label: 'Play / pause', shortcut: 'Space' },
      { type: 'separator' },
      { id: 'app.settings', label: 'Settings' },
    ],
  },
  {
    label: 'Help',
    items: [
      { id: 'app.check-updates', label: 'Check for updates' },
      { id: 'app.test-notification', label: 'Send test notification' },
      { type: 'separator' },
      { id: 'app.about', label: 'About CutCube' },
    ],
  },
];

export function AppMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Menu">
          <List className="size-4" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        {MENUS.map((menu) => (
          <DropdownMenuSub key={menu.label}>
            <DropdownMenuSubTrigger>{menu.label}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-56">
              {menu.items.map((item, index) =>
                item.type === 'separator' ? (
                  <DropdownMenuSeparator key={`separator-${index}`} />
                ) : (
                  <DropdownMenuItem key={item.id} onSelect={() => item.id && runCommand(item.id)}>
                    {item.label}
                    {item.shortcut && (
                      <DropdownMenuShortcut>{formatShortcut(item.shortcut)}</DropdownMenuShortcut>
                    )}
                  </DropdownMenuItem>
                ),
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WindowControls() {
  if (!isTauri()) return null;
  const appWindow = getCurrentWindow();

  return (
    <div className="flex h-full items-center">
      <IconButton label="Minimize" className="rounded-none" onClick={() => void appWindow.minimize()}>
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
  primaryAction?: React.ReactNode;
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
      <div className="w-3" />
      <WindowControls />
    </header>
  );
}
