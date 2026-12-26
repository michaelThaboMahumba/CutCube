import { Microphone, Square, UploadSimple } from '@phosphor-icons/react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState } from 'react';
import { errorLogContext, microphoneStartError, reportUserError } from '@/lib/errors';
import { formatTimecode } from '@/lib/format';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import { useProjectStore } from '@/stores/project';

interface VoiceoverFile {
  path: string;
  durationSeconds: number;
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch (error) {
      logger.warn('Could not release microphone track', { error: errorLogContext(error) });
    }
  }
}

/** Record or upload a voiceover; the file is written by the Rust backend. */
export function VoiceoverBar() {
  const voiceover = useProjectStore((state) => state.voiceover);
  const setVoiceover = useProjectStore((state) => state.setVoiceover);
  const completeStep = useProjectStore((state) => state.completeStep);

  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      if (streamRef.current) stopTracks(streamRef.current);
    },
    [],
  );

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stopTracks(stream);
        if (streamRef.current === stream) streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioUrl(URL.createObjectURL(blob));

        if (isTauri()) {
          setBusy(true);
          try {
            const data = Array.from(new Uint8Array(await blob.arrayBuffer()));
            const file = await invoke<VoiceoverFile>('save_voiceover', {
              data,
              extension: 'webm',
              root: useProjectStore.getState().projectRoot,
            });
            setVoiceover({
              recorded: true,
              path: file.path,
              durationSeconds: file.durationSeconds,
            });
            completeStep('voiceover');
          } catch (error) {
            await reportUserError(error, {
              code: 'RECORDING_SAVE_FAILED',
              operation: 'Could not save voiceover recording',
              title: 'Could not save the recording',
              userMessage:
                'The recording could not be saved. Check available storage and try again.',
            });
          } finally {
            setBusy(false);
          }
        } else {
          setVoiceover({ recorded: true, durationSeconds: seconds });
          completeStep('voiceover');
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
    } catch (error) {
      if (streamRef.current) {
        stopTracks(streamRef.current);
        streamRef.current = null;
      }
      recorderRef.current = null;
      const failure = microphoneStartError(error);
      void reportUserError(failure, {
        code: failure.code,
        operation: 'Could not start voiceover recording',
        title: 'Microphone unavailable',
        userMessage: failure.userMessage,
      });
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const upload = async () => {
    if (!isTauri()) {
      void notify({
        title: 'Desktop only',
        body: 'Uploading runs in the desktop app.',
        native: false,
      });
      return;
    }

    const selected = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'webm'] }],
    });
    if (typeof selected !== 'string') return;

    setBusy(true);
    try {
      const file = await invoke<VoiceoverFile>('import_voiceover', {
        path: selected,
        root: useProjectStore.getState().projectRoot,
      });
      setVoiceover({ recorded: true, path: file.path, durationSeconds: file.durationSeconds });
      completeStep('voiceover');
    } catch (error) {
      await reportUserError(error, {
        code: 'VOICEOVER_IMPORT_FAILED',
        operation: 'Could not import voiceover audio',
        title: 'Could not import the audio',
        userMessage:
          'The audio could not be imported. Choose a supported audio file and try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-t border-line bg-panel px-3 text-[12px]">
      {recording ? (
        <button
          type="button"
          onClick={stopRecording}
          className="flex h-6 items-center gap-1.5 rounded-control bg-danger/15 px-2 text-danger hover:bg-danger/25"
        >
          <Square className="size-3" /> Stop {formatTimecode(seconds)}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void startRecording()}
          disabled={busy}
          className="flex h-6 items-center gap-1.5 rounded-control border border-control bg-hover px-2 hover:bg-active disabled:opacity-50"
        >
          <Microphone className="size-3.5" /> Record
        </button>
      )}

      <button
        type="button"
        onClick={() => void upload()}
        disabled={busy || recording}
        className="flex h-6 items-center gap-1.5 rounded-control border border-control bg-hover px-2 hover:bg-active disabled:opacity-50"
      >
        <UploadSimple className="size-3.5" /> Upload
      </button>

      <span className="truncate text-muted">
        {voiceover.durationSeconds > 0
          ? `Voiceover · ${formatTimecode(voiceover.durationSeconds)}`
          : 'No voiceover yet'}
      </span>

      {audioUrl && (
        // biome-ignore lint/a11y/useMediaCaption: Audio-only local recording preview; the transcript is edited in the script step.
        <audio controls src={audioUrl} className="ml-auto h-6 max-w-52" />
      )}
    </div>
  );
}
