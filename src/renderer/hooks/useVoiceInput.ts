import { useCallback, useEffect, useRef, useState } from 'react';
import { useLavrayStore } from '../store/useLavrayStore';
import {
  startVoiceCapture,
  type ActiveVoiceSession,
  type VoiceCaptureState
} from '../utils/voice-recorder';

export interface UseVoiceInputOptions {
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
  resetKey?: string | number | null;
}

export function useVoiceInput({ onTranscript, onInterim, resetKey }: UseVoiceInputOptions) {
  const [status, setStatus] = useState<VoiceCaptureState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const sessionRef = useRef<ActiveVoiceSession | null>(null);
  const mountedRef = useRef(true);
  const onTranscriptRef = useRef(onTranscript);
  const onInterimRef = useRef(onInterim);
  onTranscriptRef.current = onTranscript;
  onInterimRef.current = onInterim;

  const supported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  useEffect(() => {
    mountedRef.current = true;
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((res) => {
          if (!mountedRef.current) return;
          setPermission(res.state);
          res.onchange = () => {
            if (mountedRef.current) setPermission(res.state);
          };
        })
        .catch(() => {
          if (mountedRef.current) setPermission('unknown');
        });
    }
    return () => {
      mountedRef.current = false;
      sessionRef.current?.cancel();
      sessionRef.current = null;
    };
  }, []);

  const cancel = useCallback(() => {
    sessionRef.current?.cancel();
    sessionRef.current = null;
    if (mountedRef.current) {
      setStatus('idle');
    }
  }, []);

  // Cancel active capture if tab/conversation/view changes
  useEffect(() => {
    if (sessionRef.current) {
      cancel();
    }
  }, [resetKey, cancel]);

  const toggle = useCallback(async () => {
    if (!supported) {
      setError('Microphone capture is unsupported in this runtime.');
      setStatus('error');
      return;
    }

    if (status === 'listening' && sessionRef.current) {
      sessionRef.current.stop();
      return;
    }
    if (status === 'processing') {
      return;
    }

    setError(null);
    setStatus('listening');
    try {
      const session = await startVoiceCapture({
        onInterim: (txt) => {
          if (mountedRef.current) onInterimRef.current?.(txt);
        },
        onProcessing: () => {
          if (mountedRef.current) setStatus('processing');
        },
        onResult: (txt) => {
          if (!mountedRef.current) return;
          onTranscriptRef.current(txt);
          setStatus('success');
          setTimeout(() => {
            if (mountedRef.current) setStatus((prev) => (prev === 'success' ? 'idle' : prev));
          }, 1200);
        },
        onError: (msg) => {
          if (!mountedRef.current) return;
          setError(msg);
          setStatus('error');
          useLavrayStore.getState().pushToast(msg, 'warning');
        },
        onEnd: () => {
          sessionRef.current = null;
          if (!mountedRef.current) return;
          setStatus((prev) => (prev === 'listening' || prev === 'processing' ? 'idle' : prev));
        }
      });
      if (mountedRef.current) {
        sessionRef.current = session;
      } else {
        session.cancel();
      }
    } catch (err) {
      sessionRef.current = null;
      if (mountedRef.current) {
        const msg = err instanceof Error ? err.message : 'Unable to start voice capture.';
        setError(msg);
        setStatus('error');
        useLavrayStore.getState().pushToast(msg, 'warning');
      }
    }
  }, [supported, status]);

  return {
    status,
    error,
    permission,
    supported,
    isListening: status === 'listening',
    isProcessing: status === 'processing',
    toggle,
    cancel,
    clearError: () => {
      setError(null);
      if (status === 'error') setStatus('idle');
    }
  };
}
