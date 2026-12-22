import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Hamburger, Minus, Square, X } from '@phosphor-icons/react';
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
import { formatShortcut, runCommand } from '@/lib/commands';
import { cn } from '@/lib/utils';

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
      { id: 'project.new', label: 'New Project', shortcut: 'Mod+N' },
      { id: 'movie.open', label: 'Open Movie…', shortcut: 'Mod+O' },
      { id: 'export.open', label: 'Export Reel…', shortcut: 'Mod+E' },
      { type: 'separator' },
      { id: 'app.preferences', label: 'Preferences…', shortcut: 'Mod+,' },
      { id: 'project.close', label: 'Close Project' },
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
      { id: 'app.command-palette', label: 'Command Palette…', shortcut: 'Mod+K' },
      { id: 'playback.toggle', label: 'Play / Pause', shortcut: 'Space' },
      { type: 'separator' },
      { id: 'view.toggle-left-sidebar', label: 'Toggle Workflow Sidebar', shortcut: 'Mod+B' },
      { id: 'view.toggle-right-sidebar', label: 'Toggle Step Panel', shortcut: 'Mod+Shift+B' },
      { type: 'separator' },
      { id: 'app.settings', label: 'Settings' },
    ],
  },
  {
    label: 'Help',
    items: [
      { id: 'app.check-updates', label: 'Check for Updates' },
      { id: 'app.test-notification', label: 'Send Test Notification' },
      { type: 'separator' },
      { id: 'app.about', label: 'About CutCube' },
    ],
  },
];

function WindowControls() {
  const appWindow = getCurrentWindow();
  const control =
    'flex h-full w-10 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground';

  return (
    <div className="flex h-full items-stretch">
      <button type="button" aria-label="Minimize" className={control} onClick={() => void appWindow.minimize()}>
        <Minus className="size-3.5" />
      </button>
      <button type="button" aria-label="Maximize" className={control} onClick={() => void appWindow.toggleMaximize()}>
        <Square className="size-3" />
      </button>
      <button
        type="button"
        aria-label="Close"
        className={cn(control, 'hover:bg-destructive hover:text-destructive-foreground')}
        onClick={() => void appWindow.close()}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

export function Titlebar({ showMenu = true }: { showMenu?: boolean }) {
  return (
    <header
      data-tauri-drag-region
      className="flex h-10 shrink-0 items-center border-b border-border bg-titlebar pr-0 pl-1.5 select-none"
    >
      {showMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Open menu"
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <Hamburger className="size-4" />
            </button>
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
                          <DropdownMenuShortcut>
                            {formatShortcut(item.shortcut)}
                          </DropdownMenuShortcut>
                        )}
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <div className="flex items-center gap-2 px-2" data-tauri-drag-region>
        <img src="/logo/cutcube-mark.svg" alt="" className="size-5" />
        <span className="text-[13px] font-medium">CutCube</span>
      </div>

      <div className="flex-1 self-stretch" data-tauri-drag-region />

      {isTauri() && <WindowControls />}
    </header>
  );
}
