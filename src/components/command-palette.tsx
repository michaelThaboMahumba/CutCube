import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import { formatShortcut, runCommand, useCommandStore } from '@/lib/commands';
import { useUIStore } from '@/stores/ui';

const GROUP_ORDER = ['File', 'Edit', 'View', 'General'];

export function CommandPalette() {
  const open = useUIStore((state) => state.paletteOpen);
  const setOpen = useUIStore((state) => state.setPaletteOpen);
  const commands = Object.values(useCommandStore((state) => state.commands));

  const groups = Object.entries(
    commands.reduce<Record<string, typeof commands>>((acc, command) => {
      (acc[command.group] ??= []).push(command);
      return acc;
    }, {}),
  ).sort(([a], [b]) => {
    const ai = GROUP_ORDER.indexOf(a);
    const bi = GROUP_ORDER.indexOf(b);
    return (ai === -1 ? GROUP_ORDER.length : ai) - (bi === -1 ? GROUP_ORDER.length : bi);
  });

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command…" />
      <CommandList>
        <CommandEmpty>No commands found.</CommandEmpty>
        {groups.map(([group, items]) => (
          <CommandGroup key={group} heading={group}>
            {items.map((command) => (
              <CommandItem
                key={command.id}
                value={`${command.title} ${command.keywords ?? ''} ${command.id}`}
                onSelect={() => {
                  setOpen(false);
                  void runCommand(command.id);
                }}
              >
                {command.title}
                {command.shortcut && (
                  <CommandShortcut>{formatShortcut(command.shortcut)}</CommandShortcut>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
