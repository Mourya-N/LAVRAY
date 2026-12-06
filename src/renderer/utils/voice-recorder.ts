export interface ActiveVoiceSession {
  stop: () => void;
  cancel: () => void;
}

export type VoiceCaptureState = 'idle' | 'listening' | 'processing' | 'success' | 'error';

let currentActiveSession: ActiveVoiceSession | null = null;
let startInFlight = false;

export function cancelActiveVoiceCapture(): void {
  if (currentActiveSession) {
    try {
      currentActiveSession.cancel();
    } catch {
      // ignore
    }
    currentActiveSession = null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    cancelActiveVoiceCapture();
  });
}

function formatMicError(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /denied|permission/i.test(msg)) {
    return 'Microphone permission denied. Allow microphone access in System Settings.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /no.*device|not found/i.test(msg)) {
    return 'No microphone device found.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone is busy or unavailable.';
  }
  return msg || 'Unable to access microphone.';
}

/**
 * Starts microphone capture using MediaRecorder (and optional Web Speech API in parallel).
 * Enforces a single active capture session browser-wide and guarantees track cleanup.
 */
export async function startVoiceCapture(callbacks: {
  onInterim?: (text: string) => void;
  onProcessing?: () => void;
  onResult: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
  maxDurationMs?: number;
}): Promise<ActiveVoiceSession> {
  if (startInFlight) {
    throw new Error('Voice capture is already starting.');
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is unavailable in this runtime.');
  }

  // Cancel any stale session before starting a new one
  cancelActiveVoiceCapture();
  startInFlight = true;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    startInFlight = false;
    throw new Error(formatMicError(err));
  }

  startInFlight = false;

  const mimeType =
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  let speechTranscript = '';
  let stopped = false;
  let cancelled = false;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const SpeechRecCtor =
    (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;

  let rec: any = null;
  if (SpeechRecCtor) {
    try {
      rec = new SpeechRecCtor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      rec.onresult = (ev: any) => {
        if (cancelled) return;
        const text = Array.from(ev.results || [])
          .map((r: any) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        if (text) {
          speechTranscript = text;
          callbacks.onInterim?.(text);
        }
      };
      rec.onerror = () => {
        // Ignore Chromium WebSpeech network errors; MediaRecorder fallback handles transcription
      };
      rec.start();
    } catch {
      rec = null;
    }
  }

  const cleanupTracks = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    try {
      rec?.stop?.();
    } catch {
      // ignore
    }
    if (currentActiveSession === session) {
      currentActiveSession = null;
    }
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0 && !cancelled) chunks.push(ev.data);
  };

  recorder.onstop = async () => {
    cleanupTracks();
    if (cancelled) {
      callbacks.onEnd();
      return;
    }

    if (speechTranscript.trim()) {
      callbacks.onResult(speechTranscript.trim());
      callbacks.onEnd();
      return;
    }

    if (chunks.length === 0) {
      callbacks.onError('No speech detected. Please try again.');
      callbacks.onEnd();
      return;
    }

    callbacks.onProcessing?.();
    try {
      const blob = new Blob(chunks, { type: mimeType });
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64 = btoa(binary);
      const res = await window.lavray.transcribeVoice(b64, mimeType.split(';')[0]);
      if (cancelled) {
        callbacks.onEnd();
        return;
      }
      if (res.ok && res.text?.trim()) {
        callbacks.onResult(res.text.trim());
      } else {
        callbacks.onError(res.error || 'Could not transcribe voice input.');
      }
    } catch (err) {
      if (!cancelled) {
        callbacks.onError(err instanceof Error ? err.message : 'Voice transcription failed.');
      }
    } finally {
      callbacks.onEnd();
    }
  };

  const session: ActiveVoiceSession = {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanupTracks();
        callbacks.onEnd();
      }
    },
    cancel: () => {
      if (stopped && cancelled) return;
      stopped = true;
      cancelled = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanupTracks();
        callbacks.onEnd();
      }
    }
  };

  currentActiveSession = session;
  const maxMs = callbacks.maxDurationMs ?? 45_000;
  timeoutId = setTimeout(() => {
    if (!stopped) session.stop();
  }, maxMs);

  recorder.start(250);
  return session;
}
