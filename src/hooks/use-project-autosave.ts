import { useEffect } from 'react';
import { saveProjectNow } from '@/lib/project-persistence';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';

/** Autosaves project edits with a debounce and keeps the footer save state in sync. */
export function useProjectAutosave() {
  const autosave = usePreferencesStore((state) => state.preferences.autosave);
  const interval = usePreferencesStore((state) => state.preferences.autosaveInterval);

  useEffect(() => {
    if (!autosave) return;

    let timeout = 0;
    const unsubscribe = useProjectStore.subscribe((state, previous) => {
      if (state.view !== 'editor' || !state.moviePath) return;

      const changed =
        state.moviePath !== previous.moviePath ||
        state.scenes !== previous.scenes ||
        state.mix !== previous.mix ||
        state.format !== previous.format ||
        state.voiceover !== previous.voiceover;

      if (!changed) return;

      useProjectStore.getState().setSaveState('saving');
      window.clearTimeout(timeout);
      timeout = window.setTimeout(
        () => {
          saveProjectNow();
        },
        Math.max(1, interval) * 1000,
      );
    });

    return () => {
      unsubscribe();
      window.clearTimeout(timeout);
    };
  }, [autosave, interval]);
}
