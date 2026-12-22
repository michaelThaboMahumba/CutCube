import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect } from 'react';
import { runCommand } from '@/lib/commands';
import { logger } from '@/lib/logger';

/**
 * Bridges native menu clicks (emitted from Rust as a `menu` event carrying the
 * menu item id) to the command registry.
 */
export function useMenuEvents() {
  useEffect(() => {
    if (!isTauri()) return;

    let unlisten: (() => void) | undefined;
    let disposed = false;

    void listen<string>('menu', (event) => {
      runCommand(event.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((error: unknown) => {
        logger.warn('Menu listener failed', { error: String(error) });
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
