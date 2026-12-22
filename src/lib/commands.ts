import { create } from 'zustand';
import { getPlatform } from '@/lib/platform';

export interface Command {
  id: string;
  title: string;
  group: string;
  keywords?: string;
  /** Shortcut string such as `Mod+Shift+P`. `Mod` is Cmd on macOS, Ctrl elsewhere. */
  shortcut?: string;
  run: () => void | Promise<void>;
}

interface CommandState {
  commands: Record<string, Command>;
  register: (command: Command) => () => void;
}

export const useCommandStore = create<CommandState>((set) => ({
  commands: {},
  register: (command) => {
    set((state) => ({ commands: { ...state.commands, [command.id]: command } }));
    return () =>
      set((state) => {
        const commands = { ...state.commands };
        delete commands[command.id];
        return { commands };
      });
  },
}));

export function registerCommand(command: Command) {
  return useCommandStore.getState().register(command);
}

export function getCommands() {
  return Object.values(useCommandStore.getState().commands);
}

// Native menu accelerators and the webview keydown handler can both fire for the
// same key press. Ignore rapid duplicates so a command never runs twice.
const lastRun = new Map<string, number>();

export function runCommand(id: string) {
  const command = useCommandStore.getState().commands[id];
  if (!command) return;

  const now = performance.now();
  if (now - (lastRun.get(id) ?? -Infinity) < 250) return;
  lastRun.set(id, now);

  void command.run();
}

export function formatShortcut(shortcut: string) {
  const mac = getPlatform() === 'macos';
  return shortcut
    .split('+')
    .map((part) => {
      switch (part) {
        case 'Mod':
          return mac ? '⌘' : 'Ctrl';
        case 'Shift':
          return mac ? '⇧' : 'Shift';
        case 'Alt':
          return mac ? '⌥' : 'Alt';
        default:
          return part;
      }
    })
    .join(mac ? '' : '+');
}

export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts.pop();
  if (!key) return false;

  const needsMod = parts.includes('mod');
  const needsShift = parts.includes('shift');
  const needsAlt = parts.includes('alt');
  const mod = getPlatform() === 'macos' ? event.metaKey : event.ctrlKey;

  if (needsMod !== mod) return false;
  if (needsShift !== event.shiftKey) return false;
  if (needsAlt !== event.altKey) return false;

  const pressed = event.key === ' ' ? 'space' : event.key.toLowerCase();
  return pressed === key;
}
