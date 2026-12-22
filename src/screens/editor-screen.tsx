import { useEffect } from 'react';
import {
  AnalyzingState,
  CancelledState,
  EmptyState,
  ErrorState,
  ExportDoneState,
  ExportProgressState,
  LoadingState,
} from '@/components/editor/states';
import { FormatStep } from '@/components/editor/steps/format-step';
import { MixStep } from '@/components/editor/steps/mix-step';
import { ScenesStep } from '@/components/editor/steps/scenes-step';
import { ScriptStep } from '@/components/editor/steps/script-step';
import { TrimStep } from '@/components/editor/steps/trim-step';
import { VoiceoverStep } from '@/components/editor/steps/voiceover-step';
import { usePlaybackTicker } from '@/hooks/use-playback-ticker';
import { usePlaybackStore } from '@/stores/playback';
import { useProjectStore } from '@/stores/project';

export function EditorScreen() {
  const phase = useProjectStore((state) => state.phase);
  const step = useProjectStore((state) => state.activeStep);
  const duration = useProjectStore((state) => state.duration);

  usePlaybackTicker();

  useEffect(() => {
    usePlaybackStore.getState().setDuration(duration);
  }, [duration]);

  if (phase === 'empty') return <EmptyState />;
  if (phase === 'loading') return <LoadingState />;
  if (phase === 'analyzing') return <AnalyzingState />;
  if (phase === 'cancelled') return <CancelledState />;
  if (phase === 'error') return <ErrorState />;
  if (phase === 'exporting') return <ExportProgressState />;
  if (phase === 'exported') return <ExportDoneState />;

  switch (step) {
    case 'trim':
      return <TrimStep />;
    case 'script':
      return <ScriptStep />;
    case 'voiceover':
      return <VoiceoverStep />;
    case 'mix':
      return <MixStep />;
    case 'format':
      return <FormatStep />;
    case 'scenes':
    default:
      return <ScenesStep />;
  }
}
