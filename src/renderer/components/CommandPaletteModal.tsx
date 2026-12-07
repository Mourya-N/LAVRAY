import React, { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  Copy,
  Lock,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  Terminal,
  UserCheck
} from 'lucide-react';
import { useLavrayStore } from '../store/useLavrayStore';

interface CommandItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPaletteModal: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    tabs,
    activeTabId,
    activeConversationId,
    verticalTabs,
    setVerticalTabs,
    setOverlayView,
    setAgentPanelOpen,
    openLavraySearch,
    setSettings,
    pushToast
  } = useLavrayStore();
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  const fuzzyScore = (label: string, q: string): number => {
    if (!q) return 1;
    const l = label.toLowerCase();
    if (l.includes(q)) return 100 - l.indexOf(q);
    let qi = 0;
    let score = 0;
    for (let i = 0; i < l.length && qi < q.length; i++) {
      if (l[i] === q[qi]) {
        score += 2;
        qi += 1;
      }
    }
    return qi === q.length ? score : 0;
  };

  const commands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'devworkbench',
        label: 'Open Developer Workbench (JSON / JWT / Regex / UUID)',
        shortcut: 'Cmd/Ctrl+Shift+D',
        icon: <Code2 className="h-4 w-4" />,
        run: () => setOverlayView('devworkbench')
      },
      {
        id: 'devtools',
        label: 'Open Browser DevTools for Active Tab',
        shortcut: 'F12',
        icon: <Terminal className="h-4 w-4" />,
        run: () => {
          if (activeTab && activeTab.url !== 'lavray://newtab') {
            void window.lavray.openDevTools(activeTab.id);
          }
        }
      },
      {
        id: 'view-source',
        label: 'View Page Source (Active Tab)',
        icon: <Code2 className="h-4 w-4" />,
        run: () => {
          if (activeTab && activeTab.url.startsWith('http')) {
            void window.lavray.createTab({ url: `view-source:${activeTab.url}`, activate: true });
          }
        }
      },
      {
        id: 'copy-url',
        label: 'Copy Current URL',
        icon: <Copy className="h-4 w-4" />,
        run: () => {
          if (activeTab?.url) {
            void navigator.clipboard.writeText(activeTab.url);
            pushToast('URL copied', 'success');
          }
        }
      },
      {
        id: 'copy-md',
        label: 'Copy Current Page as Markdown Link',
        icon: <Copy className="h-4 w-4" />,
        run: () => {
          if (activeTab?.url) {
            void navigator.clipboard.writeText(`[${activeTab.title || activeTab.url}](${activeTab.url})`);
            pushToast('Markdown link copied', 'success');
          }
        }
      },
      {
        id: 'new-tab',
        label: 'New Tab',
        shortcut: 'Cmd/Ctrl+T',
        icon: <Plus className="h-4 w-4" />,
        run: () => void window.lavray.createTab({ url: 'lavray://newtab', activate: true })
      },
      {
        id: 'private-window',
        label: 'New Private Window',
        shortcut: 'Cmd/Ctrl+Shift+N',
        icon: <Lock className="h-4 w-4" />,
        run: () => void window.lavray.newPrivateWindow()
      },
      {
        id: 'toggle-vtabs',
        label: verticalTabs ? 'Switch to Horizontal Tabs' : 'Switch to Vertical Tabs',
        icon: <Settings className="h-4 w-4" />,
        run: () => {
          const next = !verticalTabs;
          setVerticalTabs(next);
          void window.lavray.updateSettings({ verticalTabs: next }).then(setSettings);
        }
      },
      {
        id: 'theme-dark',
        label: 'Switch Theme: Dark',
        icon: <Moon className="h-4 w-4" />,
        run: () => void window.lavray.updateSettings({ theme: 'dark' }).then(setSettings)
      },
      {
        id: 'theme-light',
        label: 'Switch Theme: Light',
        icon: <Sun className="h-4 w-4" />,
        run: () => void window.lavray.updateSettings({ theme: 'light' }).then(setSettings)
      },
      {
        id: 'account',
        label: 'Open LAVRAY Account & Sync',
        icon: <UserCheck className="h-4 w-4" />,
        run: () => setOverlayView('account')
      },
      {
        id: 'audit',
        label: 'Privacy, Rules & Shield Audit',
        icon: <Shield className="h-4 w-4" />,
        run: () => setOverlayView('audit')
      },
      {
        id: 'mcp-server',
        label: 'Open Local MCP Server Controls',
        icon: <Terminal className="h-4 w-4" />,
        run: () => setOverlayView('mcp')
      },
      {
        id: 'observability',
        label: 'Open Observability & Costs Dashboard',
        icon: <Code2 className="h-4 w-4" />,
        run: () => setOverlayView('dashboard')
      },
      {
        id: 'tech-search',
        label: 'Open LAVRAY Technical & Research Search',
        icon: <Search className="h-4 w-4" />,
        run: () => openLavraySearch('')
      },
      {
        id: 'ask-haya-tab',
        label: 'Ask HAYA to Explain Active Page / Errors',
        icon: <Search className="h-4 w-4" />,
        run: () => {
          setAgentPanelOpen(true);
          if (activeConversationId && activeTabId) {
            void window.lavray.startAgentRun({
              conversationId: activeConversationId,
              tabId: activeTabId,
              mode: 'ask',
              goal: 'Inspect the current tab, summarize its technical behavior, and highlight any errors or issues.'
            });
          }
        }
      },
      {
        id: 'settings',
        label: 'Open Settings',
        icon: <Settings className="h-4 w-4" />,
        run: () => setOverlayView('settings')
      },
      ...tabs
        .filter((t) => t.id !== activeTabId)
        .slice(0, 8)
        .map((t) => ({
          id: `switch-tab:${t.id}`,
          label: `Switch Tab: ${t.title || t.url}`,
          icon: <Search className="h-4 w-4" />,
          run: () => void window.lavray.activateTab(t.id)
        }))
    ];

    const q = query.trim().toLowerCase();
    if (!q) {
      return [...list].sort((a, b) => {
        const ai = recentIds.indexOf(a.id);
        const bi = recentIds.indexOf(b.id);
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return 0;
      });
    }
    return list
      .map((item) => ({ item, score: fuzzyScore(item.label, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }, [
    query,
    tabs,
    activeTabId,
    activeTab,
    activeConversationId,
    verticalTabs,
    recentIds,
    setOverlayView,
    setAgentPanelOpen,
    openLavraySearch,
    setVerticalTabs,
    setSettings,
    pushToast
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, commandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  const execute = (item?: CommandItem) => {
    if (!item) return;
    setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
    setCommandPaletteOpen(false);
    setQuery('');
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-20 px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="lavray-glass w-full max-w-xl rounded-2xl border border-lavray-border shadow-lavray-float overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-lavray-border px-4 py-3">
          <Search className="h-4 w-4 text-lavray-muted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCommandPaletteOpen(false);
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(commands.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(commands[selectedIdx]);
              }
            }}
            placeholder="Type a developer command or action..."
            className="flex-1 bg-transparent text-[13.5px] text-lavray-text placeholder:text-lavray-muted outline-none"
          />
          <kbd className="rounded-full bg-lavray-elevated px-2 py-0.5 text-[10.5px] text-lavray-muted">ESC</kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
          {commands.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => execute(c)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${
                idx === selectedIdx
                  ? 'bg-lavray-accent/15 text-lavray-text'
                  : 'text-lavray-secondary hover:bg-lavray-elevated/80'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <span className="text-lavray-muted">{c.icon}</span>
                <span className="truncate">{c.label}</span>
              </span>
              {c.shortcut && (
                <kbd className="shrink-0 rounded bg-lavray-elevated px-1.5 py-0.5 text-[10.5px] text-lavray-muted">
                  {c.shortcut}
                </kbd>
              )}
            </button>
          ))}
          {commands.length === 0 && (
            <div className="px-4 py-6 text-center text-[12.5px] text-lavray-muted">
              No matching commands
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
