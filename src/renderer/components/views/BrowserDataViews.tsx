import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  History,
  Laptop,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type {
  BookmarkEntry,
  BookmarkFolder,
  HistoryEntry,
  LocalSearchHistoryEntry,
  SyncedDeviceSession
} from '@shared/types';
import { useLavrayStore } from '../../store/useLavrayStore';

const ViewShell: React.FC<{
  title: string;
  icon: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, icon, actions, children }) => {
  const { setOverlayView } = useLavrayStore();
  return (
    <div className="flex h-full flex-col bg-lavray-bg text-lavray-text select-text">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-lavray-border bg-lavray-surface px-6">
        <div className="flex items-center gap-2.5">
          <span className="text-lavray-accent">{icon}</span>
          <h1 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <button
            type="button"
            onClick={() => setOverlayView(null)}
            className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
            aria-label="Close view"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-6">{children}</div>
    </div>
  );
};

export const HistoryView: React.FC = () => {
  const { activeTabId, setOverlayView, profileContext, pushToast } = useLavrayStore();
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<'all' | '1h' | '24h' | '7d' | '30d'>('all');
  const [domainFilter, setDomainFilter] = useState('');
  const [activeTab, setActiveTab] = useState<'browsing' | 'searches' | 'devices'>('browsing');
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [topSites, setTopSites] = useState<HistoryEntry[]>([]);
  const [searchEntries, setSearchEntries] = useState<LocalSearchHistoryEntry[]>([]);
  const [deviceSessions, setDeviceSessions] = useState<SyncedDeviceSession[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearScope, setClearScope] = useState<'active' | 'local' | 'account' | 'both'>('active');

  const sinceMsForRange = (r: typeof range): number | undefined => {
    const now = Date.now();
    if (r === '1h') return now - 3_600_000;
    if (r === '24h') return now - 86_400_000;
    if (r === '7d') return now - 7 * 86_400_000;
    if (r === '30d') return now - 30 * 86_400_000;
    return undefined;
  };

  const load = async (q = query, r = range, dom = domainFilter) => {
    const sinceMs = sinceMsForRange(r);
    const [list, top, searches, devices] = await Promise.all([
      window.lavray.listHistory(q, { limit: 250, sinceMs, domain: dom || undefined }),
      window.lavray.getTopSites(),
      window.lavray.listLocalSearchHistory(q, 80),
      window.lavray.listSyncedDeviceTabs().catch(() => [])
    ]);
    setEntries(list);
    setTopSites(top);
    setSearchEntries(searches);
    setDeviceSessions(devices);
    setSelectedIds(new Set());
  };

  useEffect(() => {
    void load('', range, domainFilter);
  }, [profileContext?.scope]);

  const openUrl = async (url: string) => {
    setOverlayView(null);
    if (activeTabId) await window.lavray.navigate(activeTabId, url);
    else await window.lavray.createTab({ url, activate: true });
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmClear = async () => {
    await window.lavray.clearHistoryRange({
      sinceMs: sinceMsForRange(range),
      scope: clearScope
    });
    setClearModalOpen(false);
    pushToast('History cleared', 'success');
    void load();
  };

  const scopeBadge = profileContext?.authenticated
    ? `Account (${profileContext.userEmail || 'Signed in'})`
    : 'Local Profile';

  return (
    <ViewShell
      title={`Browsing History — ${scopeBadge}`}
      icon={<History className="h-5 w-5" />}
      actions={
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={async () => {
                await window.lavray.deleteHistoryBatch(Array.from(selectedIds));
                void load();
              }}
              className="rounded-lg border border-lavray-danger/40 bg-lavray-danger/10 px-3 py-1.5 text-xs font-semibold text-lavray-danger hover:bg-lavray-danger/20"
            >
              Delete Selected ({selectedIds.size})
            </button>
          )}
          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            className="rounded-lg border border-lavray-danger/40 bg-lavray-danger/10 px-3 py-1.5 text-xs font-semibold text-lavray-danger hover:bg-lavray-danger/20"
          >
            Clear History...
          </button>
        </div>
      }
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-lavray-border bg-lavray-surface p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('browsing')}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                activeTab === 'browsing' ? 'bg-lavray-accent text-lavray-accent-fg' : 'text-lavray-secondary'
              }`}
            >
              Visited Pages ({entries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('searches')}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                activeTab === 'searches' ? 'bg-lavray-accent text-lavray-accent-fg' : 'text-lavray-secondary'
              }`}
            >
              Search History ({searchEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                activeTab === 'devices' ? 'bg-lavray-accent text-lavray-accent-fg' : 'text-lavray-secondary'
              }`}
            >
              Tabs from Other Devices ({deviceSessions.reduce((a, d) => a + d.tabs.length, 0)})
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <select
              value={range}
              onChange={(e) => {
                const next = e.target.value as typeof range;
                setRange(next);
                void load(query, next, domainFilter);
              }}
              className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 outline-none"
            >
              <option value="all">All time</option>
              <option value="1h">Last hour</option>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
            <input
              value={domainFilter}
              onChange={(e) => {
                setDomainFilter(e.target.value);
                void load(query, range, e.target.value);
              }}
              placeholder="Filter domain..."
              className="w-36 rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-lavray-border bg-lavray-surface px-3 py-2">
          <Search className="h-4 w-4 text-lavray-muted" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              void load(e.target.value, range, domainFilter);
            }}
            placeholder="Search visited pages or queries..."
            className="flex-1 bg-transparent text-sm outline-none"
          />
        </div>

        {activeTab === 'browsing' && (
          <>
            {topSites.length > 0 && !query && (
              <div>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-lavray-muted">
                  Most Visited Sites ({profileContext?.authenticated ? 'Account' : 'Local'})
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {topSites.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void openUrl(s.url)}
                      className="rounded-xl border border-lavray-border bg-lavray-surface p-3 text-left hover:border-lavray-accent"
                    >
                      <div className="truncate text-xs font-semibold">{s.title}</div>
                      <div className="truncate text-[11px] text-lavray-muted">{s.url}</div>
                      <div className="mt-1 text-[10px] text-lavray-accent">{s.visitCount} visits</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {entries.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-lavray-border bg-lavray-surface px-4 py-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(item.id)}
                    onChange={() => toggleSelected(item.id)}
                    aria-label={`Select ${item.title}`}
                    className="h-3.5 w-3.5 accent-lavray-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void openUrl(item.url)}
                    className="min-w-0 flex-1 text-left hover:text-lavray-accent"
                  >
                    <div className="truncate font-semibold">{item.title}</div>
                    <div className="truncate text-[11px] text-lavray-muted">{item.url}</div>
                  </button>
                  <span className="shrink-0 text-[11px] text-lavray-muted">
                    {new Date(item.lastVisitedAt).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.lavray.deleteHistory(item.id);
                      void load();
                    }}
                    className="rounded p-1 text-lavray-muted hover:text-lavray-danger"
                    aria-label="Delete history item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {entries.length === 0 && (
                <div className="py-12 text-center text-sm text-lavray-muted">No history records found.</div>
              )}
            </div>
          </>
        )}

        {activeTab === 'searches' && (
          <div className="space-y-2">
            {searchEntries.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await window.lavray.clearLocalSearchHistory();
                    void load();
                  }}
                  className="text-xs text-lavray-danger hover:underline"
                >
                  Clear Search History
                </button>
              </div>
            )}
            {searchEntries.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-lavray-border bg-lavray-surface px-4 py-2.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => void openUrl(`lavray://search?q=${encodeURIComponent(s.query)}`)}
                  className="min-w-0 flex-1 text-left hover:text-lavray-accent"
                >
                  <div className="truncate font-semibold">{s.query}</div>
                  <div className="text-[11px] text-lavray-muted">
                    Mode: {s.mode} • {s.resultCount} results
                  </div>
                </button>
                <span className="shrink-0 text-[11px] text-lavray-muted">
                  {new Date(s.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
            {searchEntries.length === 0 && (
              <div className="py-12 text-center text-sm text-lavray-muted">No search history recorded.</div>
            )}
          </div>
        )}

        {activeTab === 'devices' && (
          <div className="space-y-4">
            {!profileContext?.authenticated ? (
              <div className="rounded-xl border border-lavray-border bg-lavray-surface p-6 text-center text-xs text-lavray-muted">
                Sign in to a LAVRAY Account and enable Tab Sync to view open tabs from your other devices.
              </div>
            ) : deviceSessions.length === 0 ? (
              <div className="rounded-xl border border-lavray-border bg-lavray-surface p-6 text-center text-xs text-lavray-muted">
                No synced tabs from other signed-in devices yet.
              </div>
            ) : (
              deviceSessions.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="rounded-2xl border border-lavray-border bg-lavray-surface p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 font-semibold">
                      <Laptop className="h-4 w-4 text-lavray-accent" />
                      <span>{dev.deviceName}</span>
                      <span className="text-[11px] font-normal text-lavray-muted">({dev.platform})</span>
                    </div>
                    <span className="text-[11px] text-lavray-muted">
                      Last active {new Date(dev.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dev.tabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={async () => {
                          await window.lavray.createTab({ url: t.url, activate: true });
                          setOverlayView(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-lavray-border/60 bg-lavray-bg/60 px-3 py-2 text-left text-xs hover:border-lavray-accent"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{t.title}</div>
                          <div className="truncate text-[11px] text-lavray-muted">{t.url}</div>
                        </div>
                        {t.groupTitle && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-medium text-white"
                            style={{ backgroundColor: t.groupColor || '#6366f1' }}
                          >
                            {t.groupTitle}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {clearModalOpen && (
        <div className="lavray-overlay-scrim fixed inset-0 z-[70] flex items-center justify-center bg-black/35 p-4">
          <div className="glass-popover lavray-popover-enter w-full max-w-md rounded-2xl border p-5 text-lavray-text shadow-lavray-float">
            <h3 className="text-[14px] font-semibold">Clear Browsing History</h3>
            <p className="mt-1 text-xs text-lavray-secondary">
              Choose which history scope to clear for range: <strong>{range}</strong>.
            </p>
            <div className="mt-3 space-y-2 text-xs">
              {(
                [
                  ['active', `Current active profile (${scopeBadge})`],
                  ['local', 'Local browser profile only'],
                  ...(profileContext?.authenticated
                    ? [
                        ['account', 'Signed-in LAVRAY account history only'],
                        ['both', 'Both Local profile and Signed-in account history']
                      ]
                    : [])
                ] as Array<[typeof clearScope, string]>
              ).map(([val, label]) => (
                <label
                  key={val}
                  className="flex items-center gap-2.5 rounded-xl border border-lavray-border bg-lavray-surface/70 px-3 py-2 cursor-pointer"
                >
                  <input
                    type="radio"
                    name="clear-scope"
                    checked={clearScope === val}
                    onChange={() => setClearScope(val)}
                    className="accent-lavray-accent"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="rounded-xl border border-lavray-border px-3 py-1.5 text-xs font-medium hover:bg-lavray-elevated"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmClear()}
                className="rounded-xl bg-lavray-danger px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                Clear History
              </button>
            </div>
          </div>
        </div>
      )}
    </ViewShell>
  );
};

export const BookmarksView: React.FC = () => {
  const { activeTabId, tabs, setOverlayView, profileContext, pushToast } = useLavrayStore();
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const [folders, setFolders] = useState<BookmarkFolder[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editFolderId, setEditFolderId] = useState<string | null>(null);

  const load = async (q = query) => {
    const res = await window.lavray.listBookmarks(q);
    setBookmarks(res.bookmarks);
    setFolders(res.folders);
  };

  useEffect(() => {
    void load('');
  }, [profileContext?.scope]);

  const visible = selectedFolder
    ? bookmarks.filter((b) => b.folderId === selectedFolder)
    : bookmarks;

  const moveBookmark = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= visible.length) return;
    const copy = [...visible];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    await window.lavray.reorderBookmarks(copy.map((b) => b.id));
    void load();
  };

  const scopeBadge = profileContext?.authenticated
    ? `Account (${profileContext.userEmail || 'Signed in'})`
    : 'Local Profile';

  return (
    <ViewShell
      title={`Bookmarks — ${scopeBadge}`}
      icon={<Bookmark className="h-5 w-5" />}
      actions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              const res = await window.lavray.importBookmarksHtml();
              if (res.imported > 0) {
                pushToast(`Imported ${res.imported} bookmarks`, 'success');
                void load();
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-elevated px-2.5 py-1.5 text-xs font-medium hover:border-lavray-accent"
          >
            <Upload className="h-3.5 w-3.5" /> Import HTML
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.lavray.exportBookmarksHtml();
              if (res.exported) {
                pushToast(`Exported ${res.count} bookmarks`, 'success');
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-elevated px-2.5 py-1.5 text-xs font-medium hover:border-lavray-accent"
          >
            <Download className="h-3.5 w-3.5" /> Export HTML
          </button>
        </div>
      }
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap gap-2">
          <div className="flex flex-1 min-w-[220px] items-center gap-2 rounded-xl border border-lavray-border bg-lavray-surface px-3 py-2">
            <Search className="h-4 w-4 text-lavray-muted" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                void load(e.target.value);
              }}
              placeholder="Search bookmarks..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name"
              className="rounded-xl border border-lavray-border bg-lavray-surface px-3 py-2 text-xs outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                if (!newFolderName.trim()) return;
                await window.lavray.createBookmarkFolder(newFolderName.trim(), selectedFolder);
                setNewFolderName('');
                void load();
              }}
              className="flex items-center gap-1 rounded-xl bg-lavray-elevated px-3 py-2 text-xs font-semibold hover:bg-lavray-border"
            >
              <FolderPlus className="h-3.5 w-3.5" /> Folder
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedFolder(null)}
            className={`rounded-lg px-3 py-1 text-xs font-medium ${
              selectedFolder === null ? 'bg-lavray-accent text-lavray-accent-fg' : 'bg-lavray-surface border border-lavray-border'
            }`}
          >
            All ({bookmarks.length})
          </button>
          {folders.map((f) => (
            <div key={f.id} className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedFolder(f.id)}
                className={`rounded-lg px-3 py-1 text-xs font-medium ${
                  selectedFolder === f.id ? 'bg-lavray-accent text-lavray-accent-fg' : 'bg-lavray-surface border border-lavray-border'
                }`}
              >
                {f.name}
              </button>
              {selectedFolder === f.id && (
                <button
                  type="button"
                  title="Delete folder"
                  onClick={async () => {
                    await window.lavray.deleteBookmarkFolder(f.id);
                    setSelectedFolder(null);
                    void load();
                  }}
                  className="rounded p-1 text-lavray-muted hover:text-lavray-danger"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newUrl.trim()) return;
            await window.lavray.addBookmark(newUrl.trim(), newTitle.trim() || newUrl.trim(), selectedFolder);
            setNewTitle('');
            setNewUrl('');
            void load();
          }}
          className="flex flex-wrap gap-2 rounded-xl border border-lavray-border bg-lavray-surface p-3"
        >
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title"
            className="flex-1 min-w-[160px] rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-xs outline-none"
          />
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://..."
            className="flex-1 min-w-[220px] rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-xs outline-none"
          />
          <button
            type="submit"
            className="flex items-center gap-1 rounded-lg bg-lavray-accent px-3 py-1.5 text-xs font-semibold text-lavray-accent-fg"
          >
            <Plus className="h-3.5 w-3.5" /> Add Bookmark
          </button>
          {activeTabId && (
            <button
              type="button"
              onClick={async () => {
                const t = tabs.find((x) => x.id === activeTabId);
                if (!t) return;
                await window.lavray.addBookmark(t.url, t.title, selectedFolder);
                void load();
              }}
              className="rounded-lg bg-lavray-elevated px-3 py-1.5 text-xs font-semibold"
            >
              Bookmark Active Tab
            </button>
          )}
        </form>

        <div className="space-y-1.5">
          {visible.map((bm, idx) => (
            <div
              key={bm.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-lavray-border bg-lavray-surface px-4 py-2.5 text-xs"
            >
              {editingId === bm.id ? (
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="flex-1 min-w-[140px] rounded-lg border border-lavray-border bg-lavray-bg px-2 py-1 text-xs outline-none"
                  />
                  <input
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    className="flex-1 min-w-[180px] rounded-lg border border-lavray-border bg-lavray-bg px-2 py-1 text-xs outline-none"
                  />
                  <select
                    value={editFolderId ?? ''}
                    onChange={(e) => setEditFolderId(e.target.value || null)}
                    className="rounded-lg border border-lavray-border bg-lavray-bg px-2 py-1 text-xs outline-none"
                  >
                    <option value="">No Folder</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.lavray.updateBookmark(bm.id, {
                        title: editTitle,
                        url: editUrl,
                        folderId: editFolderId
                      });
                      setEditingId(null);
                      void load();
                    }}
                    className="rounded-lg bg-lavray-accent px-2.5 py-1 text-xs font-semibold text-lavray-accent-fg"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    setOverlayView(null);
                    if (activeTabId) await window.lavray.navigate(activeTabId, bm.url);
                  }}
                  className="min-w-0 flex-1 text-left hover:text-lavray-accent"
                >
                  <div className="truncate font-semibold">{bm.title}</div>
                  <div className="truncate text-[11px] text-lavray-muted">{bm.url}</div>
                </button>
              )}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void moveBookmark(idx, -1)}
                  disabled={idx === 0}
                  className="rounded p-1 text-lavray-muted hover:text-lavray-text disabled:opacity-30"
                  title="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void moveBookmark(idx, 1)}
                  disabled={idx === visible.length - 1}
                  className="rounded p-1 text-lavray-muted hover:text-lavray-text disabled:opacity-30"
                  title="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(bm.id);
                    setEditTitle(bm.title);
                    setEditUrl(bm.url);
                    setEditFolderId(bm.folderId ?? null);
                  }}
                  className="rounded p-1 text-lavray-muted hover:text-lavray-text"
                  title="Edit bookmark"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.lavray.deleteBookmark(bm.id);
                    void load();
                  }}
                  className="rounded p-1 text-lavray-muted hover:text-lavray-danger"
                  title="Delete bookmark"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ViewShell>
  );
};

export const DownloadsView: React.FC = () => {
  const { downloads, setDownloads } = useLavrayStore();

  useEffect(() => {
    void window.lavray.listDownloads().then(setDownloads);
  }, []);

  return (
    <ViewShell title="Downloads" icon={<Download className="h-5 w-5" />}>
      <div className="mx-auto max-w-4xl space-y-2.5">
        {downloads.map((d) => {
          const pct = d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) : 0;
          return (
            <div
              key={d.id}
              className="rounded-xl border border-lavray-border bg-lavray-surface p-4 text-xs space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">
                    {d.filename}{' '}
                    {d.isDangerous && (
                      <span className="ml-1 rounded bg-lavray-warning/15 px-1.5 py-0.5 text-[10px] text-lavray-warning">
                        Executable/Sensitive
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-lavray-muted">{d.url}</div>
                </div>
                <span className="rounded bg-lavray-elevated px-2 py-0.5 text-[10px] font-bold uppercase">
                  {d.state}
                </span>
              </div>

              {(d.state === 'progressing' || d.state === 'paused') && (
                <div className="h-1.5 w-full rounded-full bg-lavray-elevated overflow-hidden">
                  <div className="h-full bg-lavray-accent" style={{ width: `${pct}%` }} />
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-lavray-muted">
                <span>
                  {(d.receivedBytes / 1024).toFixed(1)} KB
                  {d.totalBytes > 0 ? ` / ${(d.totalBytes / 1024).toFixed(1)} KB (${pct}%)` : ''}
                </span>
                <div className="flex items-center gap-1.5">
                  {d.state === 'progressing' && (
                    <button
                      type="button"
                      onClick={() => void window.lavray.downloadAction(d.id, 'pause')}
                      className="flex items-center gap-1 rounded bg-lavray-elevated px-2 py-1 hover:bg-lavray-border"
                    >
                      <Pause className="h-3 w-3" /> Pause
                    </button>
                  )}
                  {d.state === 'paused' && (
                    <button
                      type="button"
                      onClick={() => void window.lavray.downloadAction(d.id, 'resume')}
                      className="flex items-center gap-1 rounded bg-lavray-elevated px-2 py-1 hover:bg-lavray-border"
                    >
                      <Play className="h-3 w-3" /> Resume
                    </button>
                  )}
                  {(d.state === 'progressing' || d.state === 'paused') && (
                    <button
                      type="button"
                      onClick={() => void window.lavray.downloadAction(d.id, 'cancel')}
                      className="rounded bg-lavray-danger/15 px-2 py-1 text-lavray-danger"
                    >
                      Cancel
                    </button>
                  )}
                  {d.state === 'completed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void window.lavray.downloadAction(d.id, 'open')}
                        className="flex items-center gap-1 rounded bg-lavray-accent/15 px-2 py-1 text-lavray-accent"
                      >
                        <ExternalLink className="h-3 w-3" /> Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.lavray.downloadAction(d.id, 'reveal')}
                        className="flex items-center gap-1 rounded bg-lavray-elevated px-2 py-1"
                      >
                        <FolderOpen className="h-3 w-3" /> Reveal
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {downloads.length === 0 && (
          <div className="py-12 text-center text-sm text-lavray-muted">No downloads yet.</div>
        )}
      </div>
    </ViewShell>
  );
};
