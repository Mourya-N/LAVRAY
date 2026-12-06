import React from 'react';
import { Check, Loader2, Mic, MicOff } from 'lucide-react';
import type { VoiceCaptureState } from '../utils/voice-recorder';

interface VoiceMicButtonProps {
  status: VoiceCaptureState;
  supported: boolean;
  permission?: 'granted' | 'denied' | 'prompt' | 'unknown';
  error?: string | null;
  onClick: () => void;
  size?: 'sm' | 'md';
  label?: string;
}

export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  status,
  supported,
  permission = 'unknown',
  error,
  onClick,
  size = 'sm',
  label = 'Voice input'
}) => {
  const isListening = status === 'listening';
  const isProcessing = status === 'processing';
  const isSuccess = status === 'success';
  const isError = status === 'error';

  const iconCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  const padCls = size === 'md' ? 'p-1.5' : 'p-1';

  const title = !supported
    ? 'Voice input unavailable in this runtime'
    : isListening
    ? 'Listening... Click to stop'
    : isProcessing
    ? 'Transcribing speech...'
    : isError && error
    ? error
    : `${label} (${permission})`;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!supported || isProcessing}
      aria-label={isListening ? `Stop ${label}` : label}
      aria-pressed={isListening}
      title={title}
      className={`relative rounded-full ${padCls} transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60 ${
        isListening
          ? 'bg-lavray-danger text-white shadow-sm ring-2 ring-lavray-danger/30 animate-pulse'
          : isProcessing
          ? 'bg-lavray-accent/15 text-lavray-accent'
          : isSuccess
          ? 'bg-lavray-success/15 text-lavray-success'
          : isError
          ? 'bg-lavray-warning/15 text-lavray-warning hover:bg-lavray-warning/25'
          : 'text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text disabled:opacity-35'
      }`}
    >
      {isProcessing ? (
        <Loader2 className={`${iconCls} animate-spin`} />
      ) : isListening ? (
        <MicOff className={iconCls} />
      ) : isSuccess ? (
        <Check className={iconCls} />
      ) : (
        <Mic className={iconCls} />
      )}
    </button>
  );
};
