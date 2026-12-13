import React, { useEffect, useState } from 'react';
import { Check, CloudUpload, Layers, ListChecks, X } from 'lucide-react';
import type { MigrationSelection } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { LavrayWordmark } from './BrandMarks';

export const SignInMigrationBanner: React.FC = () => {
  const {
    pendingMigration,
    setPendingMigration,
    migrationModalOpen,
    setMigrationModalOpen,
    profilePopoverOpen,
    pushToast
  } = useLavrayStore();

  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<MigrationSelection>({
    history: true,
    searchHistory: true,
    openTabs: true,
    bookmarks: true,
    tabGroups: true,
    closedTabs: true
  });

  useEffect(() => {
    if (!pendingMigration?.pending) return;
    setSelection({
      history: pendingMigration.counts.history > 0,
      searchHistory: pendingMigration.counts.searchHistory > 0,
      openTabs: pendingMigration.counts.openTabs > 0,
      bookmarks: pendingMigration.counts.bookmarks + pendingMigration.counts.bookmarkFolders > 0,
      tabGroups: pendingMigration.counts.tabGroups > 0,
      closedTabs: pendingMigration.counts.closedTabs > 0
    });
  }, [pendingMigration]);

  if (!pendingMigration?.pending || profilePopoverOpen) {
    return null;
  }

  const counts = pendingMigration.counts;

  const runMigration = async (sel: MigrationSelection) => {
    setBusy(true);
    try {
      const res = await window.lavray.executeMigration(sel);
      const next = await window.lavray.checkPendingMigration();
      setPendingMigration(next);
      setMigrationModalOpen(false);
      const total = Object.values(res.migrated).reduce((a, b) => a + b, 0);
      pushToast(`Synced ${total} local item${total === 1 ? '' : 's'} to your LAVRAY account`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to sync local data', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async (permanently: boolean) => {
    await window.lavray.dismissMigration(permanently);
    setPendingMigration(await window.lavray.checkPendingMigration());
    setMigrationModalOpen(false);
  };

  const categories: Array<{
    key: keyof MigrationSelection;
    label: string;
    detail: string;
    count: number;
  }> = [
    {
      key: 'history',
      label: 'Browsing history',
      detail: `${counts.history} visited page${counts.history === 1 ? '' : 's'}`,
      count: counts.history
    },
    {
      key: 'searchHistory',
      label: 'Search history',
      detail: `${counts.searchHistory} saved search${counts.searchHistory === 1 ? '' : 'es'}`,
      count: counts.searchHistory
    },
    {
      key: 'openTabs',
      label: 'Open tabs',
      detail: `${counts.openTabs} open tab${counts.openTabs === 1 ? '' : 's'}`,
      count: counts.openTabs
    },
    {
      key: 'bookmarks',
      label: 'Bookmarks',
      detail: `${counts.bookmarks} bookmark${counts.bookmarks === 1 ? '' : 's'} & ${counts.bookmarkFolders} folder${counts.bookmarkFolders === 1 ? '' : 's'}`,
      count: counts.bookmarks + counts.bookmarkFolders
    },
    {
      key: 'tabGroups',
      label: 'Tab groups',
      detail: `${counts.tabGroups} group${counts.tabGroups === 1 ? '' : 's'}`,
      count: counts.tabGroups
    },
    {
      key: 'closedTabs',
      label: 'Recently closed tabs',
      detail: `${counts.closedTabs} recent tab${counts.closedTabs === 1 ? '' : 's'}`,
      count: counts.closedTabs
    }
  ];

  return (
    <>
      {!migrationModalOpen && (
        <div
          data-testid="signin-migration-banner"
          role="dialog"
          aria-label="Bring your browsing data to LAVRAY"
          className="glass-popover lavray-popover-enter fixed right-3 top-[86px] z-50 w-[340px] rounded-2xl border p-4 text-lavray-text shadow-lavray-float"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-lavray-accent/15 text-lavray-accent">
                <CloudUpload className="h-4 w-4" />
              </span>
              <h3 className="text-[13px] font-semibold leading-snug">
                Bring your browsing data to <LavrayWordmark />
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleDismiss(true)}
              aria-label="Dismiss sync prompt"
              className="rounded-md p-1 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="mt-2 text-[11.5px] leading-relaxed text-lavray-secondary">
            Your history, open tabs, and bookmarks are saved in this browser profile. Would you like to sync them
            with your LAVRAY account{pendingMigration.userEmail ? ` (${pendingMigration.userEmail})` : ''} so they
            are available across your signed-in devices?
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runMigration(selection)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-lavray-accent px-3 py-1.5 text-[11.5px] font-semibold text-lavray-accent-fg hover:opacity-90 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {busy ? 'Syncing...' : 'Sync My Data'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setMigrationModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[11.5px] font-medium hover:bg-lavray-elevated"
            >
              <ListChecks className="h-3.5 w-3.5" />
              Choose What to Sync
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDismiss(false)}
              className="rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
            >
              Not Now
            </button>
          </div>
        </div>
      )}

      {migrationModalOpen && (
        <div className="lavray-overlay-scrim fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4">
          <div
            data-testid="choose-sync-modal"
            className="glass-popover lavray-popover-enter w-full max-w-md rounded-2xl border p-5 text-lavray-text shadow-lavray-float"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-lavray-accent" />
                <h3 className="text-[14px] font-semibold">Choose What to Sync</h3>
              </div>
              <button
                type="button"
                onClick={() => setMigrationModalOpen(false)}
                className="rounded-md p-1 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-[12px] text-lavray-secondary">
              Select which local browser data categories to copy into your LAVRAY account. Local data remains safely
              preserved on this device.
            </p>

            <div className="mt-4 space-y-2">
              {categories.map((cat) => (
                <label
                  key={cat.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-lavray-border bg-lavray-surface/70 px-3 py-2.5 cursor-pointer hover:border-lavray-accent/60"
                >
                  <div>
                    <div className="text-[12.5px] font-medium">{cat.label}</div>
                    <div className="text-[11px] text-lavray-muted">{cat.detail}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={selection[cat.key]}
                    disabled={cat.count === 0}
                    onChange={(e) =>
                      setSelection((prev) => ({
                        ...prev,
                        [cat.key]: e.target.checked
                      }))
                    }
                    className="h-4 w-4 accent-lavray-accent"
                  />
                </label>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleDismiss(true)}
                className="text-[11.5px] font-medium text-lavray-muted hover:text-lavray-text"
              >
                Don&apos;t ask again
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMigrationModalOpen(false)}
                  className="rounded-xl border border-lavray-border px-3 py-1.5 text-[12px] font-medium hover:bg-lavray-elevated"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !Object.values(selection).some(Boolean)}
                  onClick={() => void runMigration(selection)}
                  className="rounded-xl bg-lavray-accent px-3.5 py-1.5 text-[12px] font-semibold text-lavray-accent-fg hover:opacity-90 disabled:opacity-50"
                >
                  {busy ? 'Syncing...' : 'Sync Selected Data'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
