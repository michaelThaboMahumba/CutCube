import { useEffect } from 'react';
import { getCommands, matchesShortcut, runCommand } from '@/lib/commands';

/**
 * Runs registered commands from keyboard shortcuts. Skips while the user is
 * typing in a field so editor shortcuts never eat keystrokes.
 */
export function useHotkeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"]'),
      );

      for (const command of getCommands()) {
        if (!command.shortcut) continue;
        if (!matchesShortcut(event, command.shortcut)) continue;
        if (typing) continue;

        event.preventDefault();
        runCommand(command.id);
        break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
