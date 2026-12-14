import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  FolderPlus,
  Layers,
  Lock,
  Pin,
  Plus,
  RotateCcw,
  Rows3,
  Search,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { TabGroup, TabInfo } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { LavrayMark } from './BrandMarks';

const TAB_GROUP_COLORS = [
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#ec4899', // Pink
  '#8b5cf6'  // Violet
];

interface TabBarProps {
  vertical: boolean;
}

export const TabBar: React.FC<TabBarProps> = ({ vertical }) => {
  const { tabs, activeTabId, groups, isPrivateWindow, setTabSearchOpen, setVerticalTabs, setFloatingMenuOpen } =
    useLavrayStore();
  const [contextMenu, setContextMenu] = useState<{ tab: TabInfo; x: number; y: number } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ group: TabGroup; x: number; y: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameGroupText, setRenameGroupText] = useState('');
  const [dragTabId, setDragTabId] = useState<string | null>(null);

  React.useEffect(() => {
    setFloatingMenuOpen(Boolean(contextMenu || groupMenu));
  }, [contextMenu, groupMenu, setFloatingMenuOpen]);

  const startRename = (tab: TabInfo) => {
    setRenamingId(tab.id);
    setRenameText(tab.customTitle || tab.title);
    setContextMenu(null);
  };

  const commitRename = async (tabId: string) => {
    await window.lavray.renameTab(tabId, renameText.trim() || null);
    setRenamingId(null);
  };

  const getTabTitle = (tab: TabInfo) => {
    if (tab.customTitle) return tab.customTitle;
    if (tab.url === 'lavray://newtab' || tab.url === 'about:blank') return 'New Tab';
    return tab.title || tab.url;
  };

  const renderTab = (tab: TabInfo, index: number) => {
    const active = tab.id === activeTabId;
    const nextTab = tabs[index + 1];
    const prevTab = tabs[index - 1];
    const showDivider = !vertical && !active && nextTab && nextTab.id !== activeTabId;
    const group = groups.find((g) => g.id === tab.groupId);
    const isFirstInGroup = Boolean(group && prevTab?.groupId !== group.id);
    const groupTabCount = group ? tabs.filter((t) => t.groupId === group.id).length : 0;

    const groupHeaderChip =
      group && isFirstInGroup ? (
        <div
          key={`grp-${group.id}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (dragTabId) {
              void window.lavray.assignTabGroup(dragTabId, group.id);
            }
            setDragTabId(null);
          }}
          onClick={() => void window.lavray.updateTabGroup(group.id, { collapsed: !group.collapsed })}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu(null);
            setGroupMenu({ group, x: e.clientX, y: e.clientY });
          }}
          className={`app-no-drag flex items-center gap-1.5 shrink-0 cursor-pointer select-none rounded-lg px-2 py-1 text-[11px] font-semibold text-white shadow-sm transition-opacity hover:opacity-90 ${
            vertical ? 'w-full justify-between my-0.5' : 'my-auto mx-1'
          }`}
          style={{ backgroundColor: group.color }}
          title={`${group.title} (${groupTabCount} tab${groupTabCount === 1 ? '' : 's'}) — Click to ${group.collapsed ? 'expand' : 'collapse'}, right-click for options`}
        >
          {renamingGroupId === group.id ? (
            <input
              autoFocus
              value={renameGroupText}
              onChange={(e) => setRenameGroupText(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onBlur={async () => {
                if (renameGroupText.trim()) {
                  await window.lavray.updateTabGroup(group.id, { title: renameGroupText.trim() });
                }
                setRenamingGroupId(null);
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  if (renameGroupText.trim()) {
                    await window.lavray.updateTabGroup(group.id, { title: renameGroupText.trim() });
                  }
                  setRenamingGroupId(null);
                } else if (e.key === 'Escape') {
                  setRenamingGroupId(null);
                }
              }}
              className="w-20 bg-black/25 rounded px-1 text-[11px] text-white outline-none"
            />
          ) : (
            <span className="flex items-center gap-1 truncate max-w-[110px]">
              {group.collapsed ? <ChevronRight className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
              <span className="truncate">{group.title}</span>
              {group.collapsed && <span className="opacity-80">({groupTabCount})</span>}
            </span>
          )}
        </div>
      ) : null;

    if (group?.collapsed && !active) {
      return groupHeaderChip;
    }

    const displayTitle = getTabTitle(tab);

    const activeTabSurface =
      'bg-lavray-accent text-lavray-accent-fg border-lavray-accent shadow-lavray-tab';

    const inactiveTabSurface =
      'text-lavray-secondary hover:bg-lavray-hover/40 hover:text-lavray-text';

    return (
      <React.Fragment key={tab.id}>
        {groupHeaderChip}
        <div
          className={`relative flex items-center shrink-0 ${vertical ? 'w-full' : 'h-full'}`}
        >
          <div
            draggable
            onDragStart={() => setDragTabId(tab.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragTabId && dragTabId !== tab.id) {
                if (tab.groupId) {
                  void window.lavray.assignTabGroup(dragTabId, tab.groupId);
                }
                void window.lavray.reorderTab(dragTabId, index);
              }
              setDragTabId(null);
            }}
          onClick={() => void window.lavray.activateTab(tab.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ tab, x: e.clientX, y: e.clientY });
          }}
          title={displayTitle}
          className={`group app-no-drag relative flex items-center gap-2 select-none cursor-pointer transition-all duration-150 ease-lavray ${
            vertical
              ? `w-full rounded-xl px-2.5 h-8 ${
                  active ? `${activeTabSurface} border` : inactiveTabSurface
                }`
              : tab.isPinned
              ? `h-[32px] mt-auto px-2.5 ${
                  active
                    ? `${activeTabSurface} rounded-t-[10px] border-x border-t -mb-[1px] pb-[1px] z-10`
                    : `my-auto rounded-lg ${inactiveTabSurface}`
                }`
              : `h-[32px] w-44 min-w-[116px] max-w-[208px] px-2.5 ${
                  active
                    ? `${activeTabSurface} mt-auto rounded-t-[10px] border-x border-t -mb-[1px] pb-[1px] z-10`
                    : `my-auto rounded-lg ${inactiveTabSurface}`
                }`
          }`}
          style={
            group
              ? { boxShadow: `inset 0 2px 0 0 ${group.color}` }
              : undefined
          }
        >
          {/* Favicon / Loader / Monogram */}
          <div className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
            {tab.isLoading ? (
              <span
                className={`h-3 w-3 rounded-full border-[1.5px] border-t-transparent animate-spin ${
                  active ? 'border-lavray-accent-fg' : 'border-lavray-accent'
                }`}
              />
            ) : tab.favicon ? (
              <img src={tab.favicon} alt="" className="h-3.5 w-3.5 rounded-[3px] object-contain" />
            ) : (
              <LavrayMark className="h-[18px] w-[18px] shrink-0" />
            )}
          </div>

          {!tab.isPinned && (
            renamingId === tab.id ? (
              <input
                autoFocus
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                onBlur={() => void commitRename(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitRename(tab.id);
                  if (e.key === 'Escape') setRenamingId(null);
                }}
                onClick={(e) => e.stopPropagation()}
                className="w-full min-w-0 bg-transparent text-[12px] text-lavray-text outline-none border-b border-lavray-accent"
              />
            ) : (
              <span className="flex-1 truncate text-[12px] font-medium leading-none tracking-[-0.005em]">
                {displayTitle}
              </span>
            )
          )}

          {/* Audio Indicator */}
          {tab.isMuted && !tab.isPinned && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void window.lavray.muteTab(tab.id);
              }}
              className="shrink-0 rounded p-0.5 text-lavray-muted hover:text-lavray-text"
              title="Unmute tab"
            >
              <VolumeX className="h-3 w-3" />
            </button>
          )}

          {/* Reserved Close Button */}
          {!tab.isPinned && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void window.lavray.closeTab(tab.id);
              }}
              aria-label="Close tab"
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] transition-opacity duration-150 ${
                active
                  ? 'opacity-80 hover:opacity-100 hover:bg-white/20 text-lavray-accent-fg'
                  : 'opacity-0 group-hover:opacity-75 hover:!opacity-100 hover:bg-lavray-hover text-lavray-muted hover:text-lavray-text'
              }`}
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* Hairline separator between inactive tabs */}
        {showDivider && <span className="mx-0.5 h-3.5 w-px bg-lavray-border shrink-0" />}
        </div>
      </React.Fragment>
    );
  };

  return (
    <>
      <div
        className={
          vertical
            ? 'glass-frosted relative z-20 flex flex-col h-full w-56 border-r p-2 gap-1.5 select-none'
            : 'app-drag-region glass-frosted relative z-30 flex items-end h-[38px] border-b pr-2.5 gap-1 select-none pl-20'
        }
      >
        {/* Private indicator (typographic pill, zero neon) */}
        {!vertical && isPrivateWindow && (
          <div className="app-no-drag flex items-center h-full mr-1 shrink-0">
            <span className="inline-flex items-center gap-1 rounded-md border border-lavray-border bg-lavray-surface px-2 py-0.5 text-[11px] font-medium text-lavray-secondary">
              <Lock className="h-3 w-3 text-lavray-muted" strokeWidth={1.75} />
              Private
            </span>
          </div>
        )}

        {vertical && (
          <div className="flex items-center justify-between px-1 pb-1 text-[11px] font-medium text-lavray-muted">
            <span className="flex items-center gap-1.5">
              {isPrivateWindow && <Lock className="h-3 w-3" />}
              {isPrivateWindow ? 'Private Tabs' : `Tabs (${tabs.length})`}
            </span>
            <button
              type="button"
              onClick={() => void window.lavray.createTab({ url: 'lavray://newtab', activate: true })}
              title="New Tab"
              className="rounded-md p-1 text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {vertical && groups.length > 0 && (
          <div className="flex flex-wrap gap-1 pb-1.5 border-b border-lavray-border">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => window.lavray.updateTabGroup(g.id, { collapsed: !g.collapsed })}
                className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium bg-lavray-surface border border-lavray-border text-lavray-secondary hover:text-lavray-text"
                style={{ borderColor: g.color }}
              >
                {g.collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {g.title}
              </button>
            ))}
          </div>
        )}

        {/* Tab Strip */}
        <div
          className={
            vertical
              ? 'flex-1 overflow-y-auto flex flex-col gap-0.5'
              : 'no-scrollbar flex-1 overflow-x-auto flex items-end h-full min-w-0'
          }
        >
          {tabs.map((tab, idx) => renderTab(tab, idx))}

          {!vertical && (
            <button
              type="button"
              onClick={() => void window.lavray.createTab({ url: 'lavray://newtab', activate: true })}
              title="New Tab (Cmd/Ctrl+T)"
              aria-label="New Tab"
              className="app-no-drag ml-1 mb-1 flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[7px] text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* Right / Vertical Footer Actions */}
        <div
          className={`app-no-drag flex items-center gap-0.5 ${
            vertical ? 'pt-2 border-t border-lavray-border justify-between' : 'h-full shrink-0 pl-1'
          }`}
        >
          {vertical && (
            <button
              type="button"
              onClick={() => {
                setVerticalTabs(false);
                void window.lavray.updateSettings({ verticalTabs: false });
              }}
              title="Switch to Horizontal Tabs"
              className="rounded-md p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
            >
              <Rows3 className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setTabSearchOpen(true)}
              title="Search Open Tabs (Cmd/Ctrl+Shift+A)"
              aria-label="Search Open Tabs"
              className="rounded-[7px] p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => void window.lavray.restoreClosedTab()}
              title="Reopen Closed Tab (Cmd/Ctrl+Shift+T)"
              aria-label="Reopen Closed Tab"
              className="rounded-[7px] p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {/* Selective Liquid Glass Tab Context Menu */}
      {contextMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="lavray-overlay-scrim fixed inset-0 z-[55]"
              onClick={() => setContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu(null);
              }}
            />
            <div
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="glass-popover lavray-popover-enter fixed z-[60] w-52 rounded-xl border p-1.5 text-xs text-lavray-text"
              onClick={(e) => e.stopPropagation()}
            >
            <CtxItem
              icon={<Copy className="h-3.5 w-3.5" />}
              label="Duplicate Tab"
              onClick={() => {
                void window.lavray.duplicateTab(contextMenu.tab.id);
                setContextMenu(null);
              }}
            />
            <CtxItem
              icon={<Pin className="h-3.5 w-3.5" />}
              label={contextMenu.tab.isPinned ? 'Unpin Tab' : 'Pin Tab'}
              onClick={() => {
                void window.lavray.pinTab(contextMenu.tab.id);
                setContextMenu(null);
              }}
            />
            <CtxItem
              icon={contextMenu.tab.isMuted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              label={contextMenu.tab.isMuted ? 'Unmute Tab' : 'Mute Tab'}
              onClick={() => {
                void window.lavray.muteTab(contextMenu.tab.id);
                setContextMenu(null);
              }}
            />
            <CtxItem
              icon={<Layers className="h-3.5 w-3.5" />}
              label="Rename Tab"
              onClick={() => startRename(contextMenu.tab)}
            />
            <CtxItem
              icon={<FolderPlus className="h-3.5 w-3.5" />}
              label="Add to New Group"
              onClick={async () => {
                const grp = await window.lavray.createTabGroup('Workspace');
                await window.lavray.assignTabGroup(contextMenu.tab.id, grp.id);
                setContextMenu(null);
              }}
            />
            {groups
              .filter((g) => g.id !== contextMenu.tab.groupId)
              .slice(0, 5)
              .map((g) => (
                <CtxItem
                  key={g.id}
                  icon={<span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: g.color }} />}
                  label={`Move to "${g.title}"`}
                  onClick={async () => {
                    await window.lavray.assignTabGroup(contextMenu.tab.id, g.id);
                    setContextMenu(null);
                  }}
                />
              ))}
            {contextMenu.tab.groupId && (
              <CtxItem
                icon={<Layers className="h-3.5 w-3.5" />}
                label="Remove from Group"
                onClick={async () => {
                  await window.lavray.assignTabGroup(contextMenu.tab.id, null);
                  setContextMenu(null);
                }}
              />
            )}
            <CtxItem
              icon={<ExternalLinkIcon />}
              label="Move Tab to New Window"
              onClick={async () => {
                await window.lavray.moveTabToWindow(contextMenu.tab.id);
                setContextMenu(null);
              }}
            />
            <CtxItem
              icon={<Columns2 className="h-3.5 w-3.5" />}
              label={vertical ? 'Use Horizontal Tabs' : 'Use Vertical Tabs'}
              onClick={() => {
                const next = !vertical;
                setVerticalTabs(next);
                void window.lavray.updateSettings({ verticalTabs: next });
                setContextMenu(null);
              }}
            />
            <div className="my-1 border-t border-lavray-border" />
            <CtxItem
              icon={<X className="h-3.5 w-3.5" />}
              label="Close Tab"
              danger
              onClick={() => {
                void window.lavray.closeTab(contextMenu.tab.id);
                setContextMenu(null);
              }}
            />
            </div>
          </>,
          document.body
        )}

      {/* Tab Group Context Menu */}
      {groupMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="lavray-overlay-scrim fixed inset-0 z-[55]"
              onClick={() => setGroupMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setGroupMenu(null);
              }}
            />
            <div
              style={{ left: groupMenu.x, top: groupMenu.y }}
              className="glass-popover lavray-popover-enter fixed z-[60] w-56 rounded-xl border p-2 text-xs text-lavray-text"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-lavray-muted">
                Group Color
              </div>
              <div className="flex flex-wrap gap-1.5 px-2 pb-2">
                {TAB_GROUP_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={async () => {
                      await window.lavray.updateTabGroup(groupMenu.group.id, { color: c });
                      setGroupMenu(null);
                    }}
                    className={`h-4 w-4 rounded-full border ${
                      groupMenu.group.color === c ? 'border-white ring-2 ring-lavray-accent' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Set group color ${c}`}
                  />
                ))}
              </div>
              <div className="my-1 border-t border-lavray-border" />
              <CtxItem
                icon={<Layers className="h-3.5 w-3.5" />}
                label="Rename Group"
                onClick={() => {
                  setRenamingGroupId(groupMenu.group.id);
                  setRenameGroupText(groupMenu.group.title);
                  setGroupMenu(null);
                }}
              />
              <CtxItem
                icon={<Plus className="h-3.5 w-3.5" />}
                label="New Tab in Group"
                onClick={async () => {
                  await window.lavray.createTab({ url: 'lavray://newtab', activate: true, groupId: groupMenu.group.id });
                  setGroupMenu(null);
                }}
              />
              <CtxItem
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                label="Ungroup Tabs"
                onClick={async () => {
                  await window.lavray.deleteTabGroup(groupMenu.group.id);
                  setGroupMenu(null);
                }}
              />
              <CtxItem
                icon={<X className="h-3.5 w-3.5" />}
                label="Close Group"
                danger
                onClick={async () => {
                  await window.lavray.closeTabGroup(groupMenu.group.id);
                  setGroupMenu(null);
                }}
              />
            </div>
          </>,
          document.body
        )}
    </>
  );
};

const ExternalLinkIcon: React.FC = () => <Columns2 className="h-3.5 w-3.5" />;

const CtxItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}> = ({ icon, label, danger, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
      danger ? 'text-lavray-danger hover:bg-lavray-danger/10' : 'text-lavray-text hover:bg-lavray-elevated/80'
    }`}
  >
    <span className="text-lavray-muted">{icon}</span>
    <span>{label}</span>
  </button>
);
