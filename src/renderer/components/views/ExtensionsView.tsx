import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  PackagePlus,
  Puzzle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import type { ExtensionInstallPreview } from '@shared/types';
import { useLavrayStore } from '../../store/useLavrayStore';

export const ExtensionsView: React.FC = () => {
  const { extensions, setExtensions, setOverlayView, pushToast } = useLavrayStore();
  const [preview, setPreview] = useState<ExtensionInstallPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const list = await window.lavray.listExtensions();
    setExtensions(list);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handlePickUnpacked = async () => {
    try {
      const staged = await window.lavray.pickUnpackedExtension();
      if (staged) setPreview(staged);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load unpacked extension', 'danger');
    }
  };

  const handlePickPackage = async () => {
    try {
      const staged = await window.lavray.pickExtensionPackage();
      if (staged) setPreview(staged);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to open extension package', 'danger');
    }
  };

  const handleConfirmInstall = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await window.lavray.confirmExtensionInstall(preview.stageId);
      setPreview(null);
      await refresh();
      pushToast('Extension installed and loaded', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to install extension', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPreview = async () => {
    if (preview) {
      await window.lavray.discardExtensionStage(preview.stageId).catch(() => {});
      setPreview(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-lavray-bg text-lavray-text select-text">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-lavray-border bg-lavray-surface px-6">
        <div className="flex items-center gap-2.5">
          <Puzzle className="h-5 w-5 text-lavray-accent" />
          <h1 className="text-[14px] font-semibold tracking-[-0.01em]">Extensions</h1>
          <span className="rounded-full border border-lavray-border bg-lavray-elevated px-2 py-0.5 text-[10.5px] font-medium text-lavray-secondary">
            Chromium MV3 / MV2
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePickUnpacked()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-lavray-border bg-lavray-elevated px-3 py-1.5 text-xs font-medium hover:border-lavray-accent"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Load Unpacked
          </button>
          <button
            type="button"
            onClick={() => void handlePickPackage()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavray-accent px-3 py-1.5 text-xs font-semibold text-lavray-accent-fg hover:opacity-90"
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Install .zip / .crx
          </button>
          <button
            type="button"
            onClick={() => setOverlayView(null)}
            className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
            aria-label="Close extensions"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 text-xs text-lavray-secondary">
            <div className="flex items-center gap-2 font-semibold text-lavray-text">
              <ShieldCheck className="h-4 w-4 text-lavray-accent" />
              Electron Extension Runtime & Security Policy
            </div>
            <p className="mt-1 leading-relaxed">
              LAVRAY loads Chromium Manifest V3 and compatible Manifest V2 extensions directly into the browser
              session with sandboxed origin isolation and explicit permission review prior to installation. Extensions
              requiring unsupported Chrome-only UI APIs (such as <code>chrome.sidePanel</code> or{' '}
              <code>chrome.bookmarks</code>) are flagged before install.
            </p>
          </div>

          {extensions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-lavray-border bg-lavray-surface/50 py-14 text-center">
              <Puzzle className="mx-auto h-8 w-8 text-lavray-muted" />
              <div className="mt-2 text-sm font-medium">No extensions installed</div>
              <p className="mt-1 text-xs text-lavray-muted">
                Load an unpacked extension folder or install a validated <code>.zip</code> / <code>.crx</code> package.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {extensions.map((ext) => (
                <div
                  key={ext.id}
                  data-testid={`extension-card-${ext.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-lavray-border bg-lavray-surface p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {ext.actionIconDataUrl ? (
                          <img
                            src={ext.actionIconDataUrl}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-lg border border-lavray-border object-contain bg-lavray-elevated p-1"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-lavray-accent/15 text-lavray-accent">
                            <Puzzle className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate text-[13px] font-semibold">{ext.name}</h3>
                            <span className="text-[11px] text-lavray-muted">v{ext.version}</span>
                          </div>
                          <div className="text-[11px] text-lavray-muted truncate">
                            MV{ext.manifestVersion} • {ext.installSource} • {ext.loaded ? 'Active' : 'Inactive'}
                          </div>
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={ext.enabled}
                          onChange={async (e) => {
                            try {
                              const next = await window.lavray.setExtensionEnabled(ext.id, e.target.checked);
                              setExtensions(next);
                            } catch (err) {
                              pushToast(
                                err instanceof Error ? err.message : 'Failed to toggle extension',
                                'danger'
                              );
                            }
                          }}
                          className="h-4 w-4 accent-lavray-accent"
                        />
                      </label>
                    </div>

                    {ext.description && (
                      <p className="mt-2.5 text-xs text-lavray-secondary line-clamp-2">{ext.description}</p>
                    )}

                    {(ext.permissions.length > 0 || ext.hostPermissions.length > 0) && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {[...ext.permissions, ...ext.hostPermissions].slice(0, 6).map((perm) => (
                          <span
                            key={perm}
                            className="rounded-md border border-lavray-border bg-lavray-elevated px-1.5 py-0.5 text-[10px] text-lavray-secondary"
                          >
                            {perm}
                          </span>
                        ))}
                      </div>
                    )}

                    {ext.unsupportedApis && ext.unsupportedApis.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-lavray-warning">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Limited APIs: {ext.unsupportedApis.join(', ')}</span>
                      </div>
                    )}

                    {ext.errorMessage && (
                      <div className="mt-2 text-[11px] text-lavray-danger">{ext.errorMessage}</div>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-lavray-border/70 pt-2.5 text-[11.5px]">
                    <div className="flex items-center gap-1.5">
                      {ext.loaded && ext.actionPopup && (
                        <button
                          type="button"
                          onClick={async () => {
                            await window.lavray.openExtensionPopup(ext.id);
                            setOverlayView(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-lavray-border px-2 py-1 hover:bg-lavray-elevated"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Popup
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await window.lavray.reloadExtension(ext.id);
                          setExtensions(next);
                          pushToast(`Reloaded ${ext.name}`, 'info');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-lavray-border px-2 py-1 hover:bg-lavray-elevated"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Reload
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await window.lavray.removeExtension(ext.id);
                        setExtensions(next);
                        pushToast(`Removed ${ext.name}`, 'info');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-lavray-danger hover:bg-lavray-danger/10"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {preview && (
        <div className="lavray-overlay-scrim fixed inset-0 z-[70] flex items-center justify-center bg-black/35 p-4">
          <div
            data-testid="extension-permission-modal"
            className="glass-popover lavray-popover-enter w-full max-w-md rounded-2xl border p-5 text-lavray-text shadow-lavray-float"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">Review Extension Permissions</h3>
              <button
                type="button"
                onClick={() => void handleCancelPreview()}
                className="rounded-md p-1 text-lavray-muted hover:bg-lavray-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 rounded-xl border border-lavray-border bg-lavray-surface/70 p-3 text-xs">
              <div className="font-semibold">
                {preview.name} <span className="font-normal text-lavray-muted">v{preview.version}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-lavray-muted">
                Manifest V{preview.manifestVersion} • Source: {preview.installSource} • By {preview.author}
              </div>
              {preview.description && <p className="mt-1.5 text-lavray-secondary">{preview.description}</p>}
            </div>

            <div className="mt-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-lavray-muted">
                Requested Permissions
              </div>
              {preview.permissions.length === 0 && preview.hostPermissions.length === 0 ? (
                <p className="mt-1 text-xs text-lavray-secondary">No special permissions requested.</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[...preview.permissions, ...preview.hostPermissions].map((p) => (
                    <span
                      key={p}
                      className="rounded-md border border-lavray-border bg-lavray-elevated px-2 py-0.5 text-[11px]"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {preview.warnings.length > 0 && (
              <div className="mt-3 space-y-1 rounded-xl border border-lavray-warning/40 bg-lavray-warning/10 p-2.5 text-[11px] text-lavray-warning">
                {preview.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleCancelPreview()}
                className="rounded-xl border border-lavray-border px-3 py-1.5 text-xs font-medium hover:bg-lavray-elevated"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmInstall()}
                className="rounded-xl bg-lavray-accent px-3.5 py-1.5 text-xs font-semibold text-lavray-accent-fg hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Installing...' : 'Add Extension'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
