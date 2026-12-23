import { formatTimecode } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore } from '@/stores/project';
import { VoiceoverBar } from '@/features/narration/components/voiceover-bar';

const WORDS_PER_SECOND = 2.5;

export function NarrationView() {
  const scenes = useProjectStore((state) => state.scenes);
  const activeSceneId = useProjectStore((state) => state.activeSceneId);
  const selectScene = useProjectStore((state) => state.selectScene);
  const setSceneScript = useProjectStore((state) => state.setSceneScript);
  const setCenterMode = useLayoutStore((state) => state.setCenterMode);

  const kept = scenes.filter((scene) => scene.selected);
  const totalNarration = kept.reduce((sum, scene) => {
    const words = scene.script.trim() ? scene.script.trim().split(/\s+/).length : 0;
    return sum + words / WORDS_PER_SECOND;
  }, 0);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0c0d0b]">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-[12px] text-muted">
        <span>Narration</span>
        <span>{kept.length} scenes</span>
        <span className="ml-auto">
          About <span className="font-mono">{formatTimecode(totalNarration)}</span> of narration
        </span>
        <button
          type="button"
          onClick={() => setCenterMode('mix')}
          className="h-6 rounded-control border border-control bg-hover px-2 text-[11px] text-ink hover:bg-active"
        >
          Mix
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {kept.length === 0 ? (
          <div className="p-4 text-[12px] text-muted">
            Keep at least one scene to write narration.
          </div>
        ) : (
          kept.map((scene, index) => {
            const active = scene.id === activeSceneId;
            const words = scene.script.trim() ? scene.script.trim().split(/\s+/).length : 0;
            const estimate = words / WORDS_PER_SECOND;
            const tooLong = estimate > scene.trimEnd - scene.trimStart;
            const status = tooLong ? 'Too long' : scene.script.trim() ? 'Needs voice' : 'No script';

            return (
              <div
                key={scene.id}
                className={cn(
                  'border-b border-line px-3 py-2',
                  active && 'bg-active/40',
                )}
              >
                <div className="flex items-center gap-2 text-[12px]">
                  <button
                    type="button"
                    onClick={() => selectScene(scene.id)}
                    className="w-6 shrink-0 text-left font-mono text-muted hover:text-ink"
                  >
                    {index + 1}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectScene(scene.id)}
                    className="min-w-0 flex-1 truncate text-left text-ink/90 hover:text-ink"
                  >
                    {scene.title}
                  </button>
                  <span className="shrink-0 font-mono text-muted">
                    {formatTimecode(scene.trimStart)}–{formatTimecode(scene.trimEnd)}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-1.5 py-0.5 text-[10px]',
                      tooLong
                        ? 'bg-warning/15 text-warning'
                        : scene.script.trim()
                          ? 'bg-accent/15 text-accent'
                          : 'bg-hover text-muted',
                    )}
                  >
                    {status}
                  </span>
                </div>

                <textarea
                  value={scene.script}
                  onFocus={() => selectScene(scene.id)}
                  onChange={(event) => setSceneScript(scene.id, event.target.value)}
                  placeholder="Write the narration for this scene…"
                  className="mt-1.5 ml-8 h-14 w-[calc(100%-2rem)] resize-none rounded-control border border-control bg-bar p-2 text-[13px] outline-none placeholder:text-muted/60 focus-visible:border-accent"
                />
              </div>
            );
          })
        )}
      </div>

      <VoiceoverBar />
    </div>
  );
}
