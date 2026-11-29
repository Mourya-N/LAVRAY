export interface ActiveVoiceSession {
  stop: () => void;
}

/**
 * Starts microphone capture using MediaRecorder (and optional Web Speech API in parallel).
 * If Web Speech API succeeds, returns transcript immediately; otherwise falls back to
 * main-process transcription (Gemini audio or local whisper) when stopped.
 */
export async function startVoiceCapture(callbacks: {
  onInterim?: (text: string) => void;
  onResult: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): Promise<ActiveVoiceSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is unavailable in this runtime.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  let speechTranscript = '';
  let stopped = false;

  const SpeechRecCtor =
    (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;

  let rec: any = null;
  if (SpeechRecCtor) {
    try {
      rec = new SpeechRecCtor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (ev: any) => {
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

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    try {
      rec?.stop?.();
    } catch {
      // ignore
    }

    if (speechTranscript.trim()) {
      callbacks.onResult(speechTranscript.trim());
      callbacks.onEnd();
      return;
    }

    if (chunks.length === 0) {
      callbacks.onError('No audio captured.');
      callbacks.onEnd();
      return;
    }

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
      if (res.ok && res.text) {
        callbacks.onResult(res.text);
      } else {
        callbacks.onError(res.error || 'Could not transcribe voice input.');
      }
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : 'Voice transcription failed');
    } finally {
      callbacks.onEnd();
    }
  };

  recorder.start(250);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    }
  };
}
