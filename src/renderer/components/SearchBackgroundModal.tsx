import React, { useEffect, useRef } from 'react';
import { Palette, Settings, X } from 'lucide-react';
import type { SearchBackgroundPosition } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { SearchBackgroundCustomizer } from './SearchBackgroundCustomizer';

export interface SearchBackgroundModalProps {
  open: boolean;
  onClose: () => void;
  onPreviewChange?: (
    preview: {
      url: string;
      position: SearchBackgroundPosition;
      dimming: number;
      blurPx: number;
    } | null
  ) => void;
}

export const SearchBackgroundModal: React.FC<SearchBackgroundModalProps> = ({
  open,
  onClose,
  onPreviewChange
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { setOverlayView, setSettingsSection } = useLavrayStore();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      data-testid="search-bg-modal"
      aria-labelledby="search-bg-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      className="glass-popover lavray-popover-enter backdrop:bg-black/30 backdrop:backdrop-blur-sm m-auto w-[92vw] max-w-[520px] rounded-2xl border p-0 text-lavray-text shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-lavray-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-lavray-accent" />
          <h2 id="search-bg-modal-title" className="text-[13.5px] font-semibold">
            Customize Page Background
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              setSettingsSection('appearance');
              setOverlayView('settings');
            }}
            title="Open Appearance Settings"
            aria-label="Open Appearance Settings"
            className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="search-bg-modal-close"
            onClick={onClose}
            aria-label="Close customization panel"
            className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="max-h-[82vh] overflow-y-auto p-4">
        <SearchBackgroundCustomizer compact onPreviewChange={onPreviewChange} onClose={onClose} />
      </div>
    </dialog>
  );
};
