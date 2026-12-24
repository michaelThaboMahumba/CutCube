import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isTauri } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { useProjectStore } from '@/stores/project';

/**
 * Accepts videos or folders dropped on the window. Tauri reports real file
 * paths, so folders can be scanned and files added directly.
 */
export function useVideoDrop() {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;

    let unlisten: (() => void) | undefined;
    let disposed = false;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'over') {
          setDragging(true);
        } else if (event.payload.type === 'drop') {
          setDragging(false);
          if (event.payload.paths.length > 0) {
            void useProjectStore.getState().openVideos(event.payload.paths);
          }
        } else {
          setDragging(false);
        }
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return dragging;
}
