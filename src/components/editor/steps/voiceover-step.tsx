import { isTauri } from '@tauri-apps/api/core';
import { appDataDir } from '@tauri-apps/api/path';
import { mkdir, writeFile } from '@tauri-apps/plugin-fs';
import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Preview } from '@/components/editor/preview';
import { Timeline } from '@/components/editor/timeline';
import { AsideCard, StepLayout } from '@/components/editor/step-layout';
import { Button } from '@/components/ui/button';
import { formatTimecode } from '@/lib/format';
import { logger } from '@/lib/logger';
import { useProjectStore } from '@/stores/project';

export function VoiceoverStep() {
  const voiceover = useProjectStore((state) => state.voiceover);
  const setVoiceover = useProjectStore((state) => state.setVoiceover);
  const completeStep = useProjectStore((state) => state.completeStep);
  const setStep = useProjectStore((state) => state.setStep);

  const [mode, setMode] = useState<'record' | 'generate'>('record');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioUrl(URL.createObjectURL(blob));

        let savedPath: string | null = null;
        if (isTauri()) {
          try {
            const voiceoversDir = `${await appDataDir()}/voiceovers`;
            await mkdir(voiceoversDir, { recursive: true });
            const filename = `${voiceoversDir}/voiceover-${Date.now()}.webm`;
            await writeFile(filename, new Uint8Array(await blob.arrayBuffer()));
            savedPath = filename;
          } catch (saveError) {
            logger.warn('Could not save voiceover', { error: String(saveError) });
            setError(`Recorded, but could not save the file: ${String(saveError)}`);
          }
        }

        setVoiceover({ recorded: true, path: savedPath });
        completeStep('voiceover');
      };

      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
    } catch (recordError) {
      logger.warn('Microphone unavailable', { error: String(recordError) });
      setError(`Microphone unavailable: ${String(recordError)}`);
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  return (
    <StepLayout
      aside={
        <>
          <div className="text-sm text-foreground">Voiceover</div>

          <div className="flex rounded-full border border-border p-1 text-xs">
            {(['record', 'generate'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setMode(option)}
                className={
                  mode === option
                    ? 'flex-1 rounded-full bg-primary px-3 py-1 font-medium text-primary-foreground'
                    : 'flex-1 rounded-full px-3 py-1 text-muted-foreground hover:text-foreground'
                }
              >
                {option === 'record' ? 'Record' : 'Generate'}
              </button>
            ))}
          </div>

          {mode === 'record' ? (
            <AsideCard>
              <div className="flex items-center justify-between">
                <div className="text-foreground">
                  {recording ? 'Recording…' : voiceover.recorded ? 'Voiceover recorded' : 'Record your voice'}
                </div>
                <span className="font-mono text-muted-foreground">{formatTimecode(seconds)}</span>
              </div>

              <div className="mt-3 flex items-center gap-2">
                {recording ? (
                  <Button size="sm" variant="secondary" onClick={stopRecording}>
                    <Square />
                    Stop
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => void startRecording()}>
                    <Mic />
                    {voiceover.recorded ? 'Record again' : 'Start recording'}
                  </Button>
                )}
                {recording && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 animate-pulse rounded-full bg-red-400" />
                    live
                  </span>
                )}
              </div>

              {audioUrl && <audio controls src={audioUrl} className="mt-3 w-full" />}
              {voiceover.path && (
                <div className="mt-2 truncate font-mono text-[11px] text-muted-foreground">
                  Saved: {voiceover.path}
                </div>
              )}
              {error && <div className="mt-2 text-xs text-destructive">{error}</div>}
            </AsideCard>
          ) : (
            <AsideCard>
              <div className="text-foreground">Generate voiceover</div>
              <div className="mt-1 text-muted-foreground">
                Voiceover generation needs a paid plan.
              </div>
              <Button size="sm" className="mt-3" disabled>
                Generate
              </Button>
            </AsideCard>
          )}

          <Button variant="secondary" onClick={() => setStep('mix')}>
            Continue to Mix
          </Button>
        </>
      }
    >
      <Preview />
      <Timeline />
    </StepLayout>
  );
}
