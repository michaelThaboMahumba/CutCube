import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { Microphone, Square, UploadSimple } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { formatTimecode } from '@/lib/format';
import { notify } from '@/lib/notifications';
import { useProjectStore } from '@/stores/project';

interface VoiceoverFile {
  path: string;
  durationSeconds: number;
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
      streamRef.current?.getTracks().forEach((track) => track.stop());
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
        stream.getTracks().forEach((track) => track.stop());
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
            setVoiceover({ recorded: true, path: file.path, durationSeconds: file.durationSeconds });
            completeStep('voiceover');
          } catch (error) {
            void notify({ title: 'Could not save the recording', body: String(error), native: false });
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
      void notify({ title: 'Microphone unavailable', body: String(error), native: false });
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
      void notify({ title: 'Could not import the audio', body: String(error), native: false });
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

      {audioUrl && <audio controls src={audioUrl} className="ml-auto h-6 max-w-52" />}
    </div>
  );
}
