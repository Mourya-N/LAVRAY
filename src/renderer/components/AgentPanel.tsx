import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  FolderOpen,
  Globe,
  Hand,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Lock,
  MoreVertical,
  Paperclip,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle
} from 'lucide-react';
import type { AgentAttachment, AgentConversation, AgentMode, AgentStep } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { AgentMessageContent } from './AgentMessageContent';
import { HayaMark } from './BrandMarks';
import { VoiceMicButton } from './VoiceMicButton';
import { useVoiceInput } from '../hooks/useVoiceInput';

const SLASH_HINTS = [
  { cmd: '/summarize', desc: 'Summarize active page' },
  { cmd: '/extract', desc: 'Extract structured data' },
  { cmd: '/compare', desc: 'Compare open tabs' },
  { cmd: '/research', desc: 'Multi-source research' },
  { cmd: '/pause', desc: 'Pause active run' },
  { cmd: '/resume', desc: 'Resume paused run' },
  { cmd: '/stop', desc: 'Stop active run' },
  { cmd: '/help', desc: 'Show commands' }
];

const MODES: Array<{ id: AgentMode; label: string; desc: string }> = [
  { id: 'ask', label: 'ASK', desc: 'Direct conversational answers like ChatGPT & Gemini' },
  { id: 'agent', label: 'AGENT', desc: 'Autonomous multi-step browser execution' }
];

function normalizeUiMode(mode?: AgentMode): AgentMode {
  return mode === 'agent' ? 'agent' : 'ask';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export const AgentPanel: React.FC = () => {
  const {
    agentPanelOpen,
    setAgentPanelOpen,
    tabs,
    activeTabId,
    conversations,
    activeConversationId,
    setConversations,
    upsertConversation,
    setActiveConversationId,
    messages,
    setMessages,
    attachments,
    setAttachments,
    activeRun,
    setActiveRun,
    clearStreamBuffer,
    agentMode,
    setAgentMode,
    streamBuffer,
    subAgents,
    providerStatus,
    settings,
    selectedContextTabIds,
    skillSuggestion,
    setSkillSuggestion,
    proactiveSuggestions,
    setProactiveSuggestions,
    pushToast,
    setOverlayView
  } = useLavrayStore();

  const [goalInput, setGoalInput] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [stepScreenshots, setStepScreenshots] = useState<Record<string, string>>({});
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [contextShared, setContextShared] = useState(true);

  // Conversation title rename state
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  // Conversation history & search drawer state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyItems, setHistoryItems] = useState<AgentConversation[]>([]);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const creatingConvRef = useRef(false);
  const lastSpokenRunRef = useRef<string | null>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);

  const voice = useVoiceInput({
    resetKey: activeConversationId,
    onInterim: (txt) => setGoalInput(txt),
    onTranscript: (txt) => {
      setGoalInput(txt);
      promptInputRef.current?.focus();
    }
  });

  useEffect(() => {
    if (
      settings?.voiceSpokenResponsesEnabled &&
      activeRun?.status === 'completed' &&
      activeRun.finalAnswer &&
      lastSpokenRunRef.current !== activeRun.id &&
      typeof window.speechSynthesis !== 'undefined'
    ) {
      lastSpokenRunRef.current = activeRun.id;
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(activeRun.finalAnswer.slice(0, 600));
      utt.onstart = () => setSpeaking(true);
      utt.onend = () => setSpeaking(false);
      utt.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utt);
    }
  }, [activeRun?.status, activeRun?.id, settings?.voiceSpokenResponsesEnabled]);

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRun?.steps.length, streamBuffer]);

  useEffect(() => {
    if (!activeRun) return;
    for (const step of activeRun.steps) {
      if (step.screenshotPath && !stepScreenshots[step.id]) {
        void window.lavray.readScreenshotDataUrl(step.screenshotPath).then((url) => {
          if (url) setStepScreenshots((prev) => ({ ...prev, [step.id]: url }));
        });
      }
    }
  }, [activeRun?.steps.length]);

  useEffect(() => {
    setContextShared(true);
  }, [activeTabId]);

  const loadHistory = useCallback(async (query: string, offset = 0, append = false) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await window.lavray.searchConversations(query, 20, offset);
      setHistoryItems((prev) => (append ? [...prev, ...res.items] : res.items));
      setHistoryHasMore(res.hasMore);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to load conversation history.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const timer = setTimeout(() => {
      void loadHistory(historyQuery, 0, false);
    }, 150);
    return () => clearTimeout(timer);
  }, [historyOpen, historyQuery, loadHistory]);

  if (!agentPanelOpen) return null;

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;
  const displayTitle =
    activeConversation?.title && activeConversation.title !== 'HAYA Session'
      ? activeConversation.title
      : activeConversation?.title || 'New Conversation';

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isNewTab = !activeTab?.url || activeTab.url === 'about:blank' || activeTab.url === 'lavray://newtab';
  const isRunning = Boolean(
    activeRun &&
      ['planning', 'running', 'paused', 'awaiting_confirmation', 'awaiting_hitl'].includes(activeRun.status)
  );

  const selectConversation = async (conv: AgentConversation) => {
    if (conv.id === activeConversationId) {
      setHistoryOpen(false);
      return;
    }
    voice.cancel();
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setRenamingTitle(false);
    setAttachError(null);
    clearStreamBuffer();
    setActiveRun(null);
    setActiveConversationId(conv.id);
    setAgentMode(normalizeUiMode(conv.mode));
    setHistoryOpen(false);

    const [msgs, atts, runs] = await Promise.all([
      window.lavray.getMessages(conv.id),
      window.lavray.listAttachments(conv.id),
      window.lavray.listRuns()
    ]);
    // Guard against rapid switch race
    if (useLavrayStore.getState().activeConversationId === conv.id) {
      setMessages(msgs);
      setAttachments(atts);
      const runningForConv = runs.find(
        (r) =>
          r.conversationId === conv.id &&
          ['planning', 'running', 'paused', 'awaiting_confirmation', 'awaiting_hitl'].includes(r.status)
      );
      setActiveRun(runningForConv ?? null);
    }
  };

  const handleNewConversation = async () => {
    if (creatingConvRef.current) return;
    creatingConvRef.current = true;
    try {
      voice.cancel();
      window.speechSynthesis?.cancel();
      setSpeaking(false);
      setMenuOpen(false);
      setHistoryOpen(false);
      setRenamingTitle(false);
      setAttachError(null);
      setGoalInput('');
      clearStreamBuffer();
      setActiveRun(null);

      const conv = await window.lavray.createConversation('New Conversation');
      const list = await window.lavray.listConversations();
      setConversations(list);
      setActiveConversationId(conv.id);
      setMessages([]);
      setAttachments([]);
      setAgentMode(normalizeUiMode(conv.mode));
      requestAnimationFrame(() => promptInputRef.current?.focus());
    } finally {
      creatingConvRef.current = false;
    }
  };

  const handleClear = async () => {
    if (!activeConversationId) return;
    await window.lavray.clearConversation(activeConversationId);
    setMessages([]);
    setAttachments([]);
    setMenuOpen(false);
  };

  const commitRename = async () => {
    const clean = titleDraft.trim();
    setRenamingTitle(false);
    if (!activeConversationId || !clean || clean === displayTitle) return;
    const updated = await window.lavray.renameConversation(activeConversationId, clean);
    if (updated) upsertConversation(updated);
  };

  const handleModeChange = async (mode: AgentMode) => {
    setAgentMode(mode);
    if (activeConversationId) {
      void window.lavray.setConversationMode(activeConversationId, mode);
    }
    if (activeRun && isRunning) {
      await window.lavray.setAgentMode(activeRun.id, mode);
    }
  };

  const handlePickAttachment = async (kind: 'image' | 'file' | 'folder') => {
    setAttachMenuOpen(false);
    const targetConvId = activeConversationId;
    if (!targetConvId) return;
    setAttachBusy(true);
    setAttachError(null);
    try {
      const report = await window.lavray.pickAttachments(targetConvId, kind);
      if (report.added.length > 0 && useLavrayStore.getState().activeConversationId === targetConvId) {
        const latest = await window.lavray.listAttachments(targetConvId);
        if (useLavrayStore.getState().activeConversationId === targetConvId) {
          setAttachments(latest);
        }
      }
      if (report.errors.length > 0) {
        setAttachError(report.errors.map((e) => `${e.name}: ${e.reason}`).join(' • '));
      }
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Failed to attach file(s).');
    } finally {
      setAttachBusy(false);
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const targetConvId = activeConversationId;
    if (!targetConvId) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length === 0) return;

    setAttachBusy(true);
    setAttachError(null);
    try {
      const paths: string[] = [];
      const buffers: File[] = [];
      for (const f of dropped) {
        const p = window.lavray.getPathForFile(f);
        if (p) paths.push(p);
        else buffers.push(f);
      }
      const errors: string[] = [];
      if (paths.length > 0) {
        const res = await window.lavray.ingestAttachmentPaths(targetConvId, paths);
        for (const err of res.errors) errors.push(`${err.name}: ${err.reason}`);
      }
      for (const file of buffers) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const res = await window.lavray.ingestAttachmentBuffer(targetConvId, {
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64: btoa(bin)
        });
        for (const err of res.errors) errors.push(`${err.name}: ${err.reason}`);
      }
      if (useLavrayStore.getState().activeConversationId === targetConvId) {
        const latest = await window.lavray.listAttachments(targetConvId);
        if (useLavrayStore.getState().activeConversationId === targetConvId) {
          setAttachments(latest);
        }
      }
      if (errors.length > 0) setAttachError(errors.join(' • '));
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Drag-and-drop failed.');
    } finally {
      setAttachBusy(false);
    }
  };

  const handleRemoveAttachment = async (attachmentId: string) => {
    if (!activeConversationId) return;
    await window.lavray.removeAttachment(activeConversationId, attachmentId);
    setAttachments(attachments.filter((a) => a.id !== attachmentId));
  };

  const runGoal = async (goalText: string, overrideMode?: AgentMode) => {
    const goal = goalText.trim();
    if (!goal || !activeConversationId) return;
    window.speechSynthesis?.cancel();
    setSpeaking(false);

    if (goal === '/stop' && activeRun) {
      await window.lavray.stopAgentRun(activeRun.id);
      return;
    }
    if (goal === '/pause' && activeRun) {
      await window.lavray.pauseAgentRun(activeRun.id);
      return;
    }
    if (goal === '/resume' && activeRun) {
      await window.lavray.resumeAgentRun(activeRun.id);
      return;
    }
    if (goal === '/help') {
      pushToast('Commands: /summarize, /extract, /compare, /research, /pause, /resume, /stop', 'info');
      return;
    }

    await window.lavray.startAgentRun({
      conversationId: activeConversationId,
      tabId: contextShared ? activeTabId ?? undefined : undefined,
      goal,
      mode: overrideMode ?? agentMode,
      selectedTabIds: selectedContextTabIds.length > 0 ? selectedContextTabIds : undefined
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = goalInput.trim();
    if (!goal || !activeConversationId) return;
    setGoalInput('');
    await runGoal(goal);
  };

  const handleSaveSkill = async () => {
    if (!activeRun) return;
    const saved = await window.lavray.recordSkillFromRun(
      activeRun.id,
      `Workflow: ${activeRun.goal.slice(0, 32)}`,
      activeRun.goal
    );
    pushToast(`Saved reusable skill "${saved.name}"`, 'success');
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const subAgentList = Object.values(subAgents).filter(
    (s) => activeRun && s.parentRunId === activeRun.id
  );
  const nonPrivateCount = tabs.filter((t) => !t.isPrivate).length;
  const scopeCount = selectedContextTabIds.length || nonPrivateCount;
  const providerConfigured = Boolean(
    providerStatus && (!providerStatus.isLive || !providerStatus.warning)
  );
  const sharedTabLabel = activeTab?.isPrivate
    ? 'Private tab (isolated)'
    : isNewTab
    ? 'New Tab'
    : activeTab?.title || 'Current tab';

  const isAskMode = agentMode === 'ask';
  const isEmptyState = messages.length === 0 && !activeRun && !streamBuffer;

  const suggestionPills: Array<{
    label: string;
    goal: string;
    mode?: AgentMode;
    badge?: string;
    icon: React.ReactNode;
  }> = attachments.length > 0
    ? [
        {
          label: `Analyze attached ${attachments[0].kind === 'folder' ? 'folder' : attachments[0].kind}`,
          goal:
            attachments[0].kind === 'image'
              ? 'Explain what is shown in the attached image and highlight any key details.'
              : attachments[0].kind === 'folder'
              ? 'Inspect the attached folder structure, explain its purpose, and identify any issues.'
              : 'Summarize the attached file and highlight the most important details.',
          mode: 'ask',
          icon: <Sparkles className="h-3.5 w-3.5 text-lavray-accent" />
        }
      ]
    : isNewTab
    ? [
        {
          label: 'What can you do?',
          goal: 'What can you do as HAYA inside LAVRAY Browser?',
          mode: 'ask',
          icon: <Sparkles className="h-3.5 w-3.5 text-lavray-accent" />
        },
        {
          label: 'Help me think through a problem',
          goal: 'Help me think through a problem step by step.',
          mode: 'ask',
          icon: <Lightbulb className="h-3.5 w-3.5 text-lavray-secondary" />
        },
        {
          label: 'Research & compare open tabs',
          goal: nonPrivateCount >= 2 ? '/compare' : '/research',
          mode: 'ask',
          badge: 'New',
          icon: <Globe className="h-3.5 w-3.5 text-lavray-accent" />
        }
      ]
    : [
        {
          label: 'Summarize this page',
          goal: '/summarize',
          mode: 'ask',
          icon: <Sparkles className="h-3.5 w-3.5 text-lavray-accent" />
        },
        {
          label: 'Extract key details',
          goal: '/extract',
          mode: 'ask',
          icon: <Lightbulb className="h-3.5 w-3.5 text-lavray-secondary" />
        },
        {
          label: nonPrivateCount >= 2 ? 'Compare open tabs' : 'Deep research on this topic',
          goal: nonPrivateCount >= 2 ? '/compare' : '/research',
          mode: 'ask',
          badge: 'New',
          icon: <Globe className="h-3.5 w-3.5 text-lavray-accent" />
        }
      ];

  return (
    <aside className="flex h-full w-[372px] shrink-0 flex-col p-2.5 bg-transparent text-lavray-text select-text">
      <div className="glass-floating glass-ambient-canvas relative flex h-full w-full flex-col overflow-hidden rounded-[22px] border shadow-lavray-float">
        {/* Header: [ HAYA LOGO ] [ Conversation Title ] [ Search/History ] [ New Chat Pencil ] [ Options ] [ Close ] */}
        <div className="relative flex h-11 shrink-0 items-center justify-between gap-1 px-3 pt-1">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <HayaMark className="h-7 w-7 shrink-0" animated />
            {renamingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void commitRename();
                }}
                className="flex items-center gap-1 flex-1 min-w-0"
              >
                <input
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void commitRename()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setRenamingTitle(false);
                  }}
                  aria-label="Rename conversation"
                  className="w-full min-w-0 rounded-md border border-lavray-accent/50 bg-lavray-surface px-1.5 py-0.5 text-[12.5px] font-medium text-lavray-text outline-none"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(displayTitle);
                  setRenamingTitle(true);
                }}
                title={`${displayTitle} (Click to rename)`}
                className="group flex items-center gap-1 min-w-0 rounded-lg px-1.5 py-1 text-left hover:bg-lavray-hover/50 transition-colors"
              >
                <span className="truncate text-[13px] font-medium text-lavray-text">{displayTitle}</span>
                <Pencil className="h-2.5 w-2.5 shrink-0 text-lavray-muted opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setHistoryOpen((v) => !v);
              }}
              title="Search Conversation History"
              aria-label="Search Conversation History"
              aria-expanded={historyOpen}
              className={`rounded-full p-1.5 transition-colors ${
                historyOpen
                  ? 'bg-lavray-accent/15 text-lavray-accent'
                  : 'text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text'
              }`}
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
            <button
              type="button"
              onClick={() => void handleNewConversation()}
              title="New Conversation"
              aria-label="New Conversation"
              className="rounded-full p-1.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
            >
              <SquarePen className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(false);
                setMenuOpen((v) => !v);
              }}
              title="HAYA Options"
              aria-label="HAYA Options"
              className="rounded-full p-1.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
            >
              <MoreVertical className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
            <button
              type="button"
              onClick={() => setAgentPanelOpen(false)}
              title="Close HAYA Panel"
              aria-label="Close HAYA Panel"
              className="rounded-full p-1.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </div>

          {menuOpen && (
            <div className="glass-popover absolute right-3 top-11 z-40 w-52 rounded-2xl border p-1.5 shadow-lavray-float text-xs space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setTitleDraft(displayTitle);
                  setRenamingTitle(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
              >
                <Pencil className="h-3.5 w-3.5 text-lavray-muted" /> Rename Conversation
              </button>
              <button
                type="button"
                onClick={() => void handleClear()}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-danger hover:bg-lavray-danger/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Conversation
              </button>
              <div className="my-1 border-t border-lavray-border/60" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setOverlayView('intelligence');
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
              >
                <span>Research Workspace</span>
                <span className="text-[10.5px] text-lavray-accent font-medium">{scopeCount} tabs</span>
              </button>
            </div>
          )}
        </div>

        {/* Conversation History & Search Drawer */}
        {historyOpen && (
          <div className="glass-popover absolute inset-x-2.5 top-12 bottom-2.5 z-30 flex flex-col rounded-2xl border p-3 shadow-lavray-float">
            <div className="flex items-center gap-2 pb-2 border-b border-lavray-border/60">
              <Search className="h-3.5 w-3.5 text-lavray-muted shrink-0" />
              <input
                autoFocus
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search conversations or messages..."
                aria-label="Search conversations"
                className="flex-1 bg-transparent text-xs text-lavray-text placeholder:text-lavray-muted outline-none"
              />
              {historyQuery && (
                <button
                  type="button"
                  onClick={() => setHistoryQuery('')}
                  aria-label="Clear history search"
                  className="rounded-full p-0.5 text-lavray-muted hover:text-lavray-text"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
                className="rounded-full p-1 text-lavray-muted hover:bg-lavray-hover/60"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-2 space-y-1">
              {historyLoading && historyItems.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-xs text-lavray-muted gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching conversations...
                </div>
              ) : historyError ? (
                <div className="p-3 text-xs text-lavray-danger">{historyError}</div>
              ) : historyItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-lavray-muted">
                  {historyQuery.trim()
                    ? `No conversations matching "${historyQuery.trim()}".`
                    : 'No conversations yet.'}
                </div>
              ) : (
                historyItems.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => void selectConversation(conv)}
                      className={`w-full rounded-xl px-2.5 py-2 text-left transition-colors border ${
                        isActive
                          ? 'border-lavray-accent/40 bg-lavray-accent/10'
                          : 'border-transparent hover:bg-lavray-hover/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-lavray-text flex items-center gap-1.5">
                          {isActive && <Check className="h-3 w-3 text-lavray-accent shrink-0" />}
                          {conv.title}
                        </span>
                        <span className="shrink-0 text-[10px] text-lavray-muted">
                          {formatRelativeTime(conv.updatedAt)}
                        </span>
                      </div>
                      {conv.lastMessagePreview && (
                        <div className="mt-0.5 truncate text-[11px] text-lavray-secondary">
                          {conv.lastMessagePreview}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-lavray-muted">
                        <span className="uppercase font-medium text-lavray-accent">
                          {conv.mode || 'ask'}
                        </span>
                        {typeof conv.messageCount === 'number' && (
                          <span>{conv.messageCount} msg{conv.messageCount === 1 ? '' : 's'}</span>
                        )}
                        {typeof conv.attachmentCount === 'number' && conv.attachmentCount > 0 && (
                          <span>{conv.attachmentCount} file{conv.attachmentCount === 1 ? '' : 's'}</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}

              {historyHasMore && (
                <button
                  type="button"
                  disabled={historyLoading}
                  onClick={() => void loadHistory(historyQuery, historyItems.length, true)}
                  className="w-full rounded-xl py-1.5 text-center text-[11px] font-medium text-lavray-accent hover:bg-lavray-accent/10 disabled:opacity-50"
                >
                  {historyLoading ? 'Loading...' : 'Load older conversations'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Execution Status Strip (AGENT mode only; hidden in clean ASK chat mode) */}
        {!isAskMode && activeRun && (activeRun || isRunning) && (
          <div className="mx-3 mb-1 flex items-center justify-between gap-2 rounded-xl glass-clear border px-3 py-1.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  activeRun?.status === 'paused' || activeRun?.status === 'awaiting_hitl'
                    ? 'bg-lavray-warning animate-pulse'
                    : isRunning
                    ? 'bg-lavray-accent animate-pulse'
                    : activeRun?.status === 'completed'
                    ? 'bg-lavray-success'
                    : activeRun?.status === 'failed'
                    ? 'bg-lavray-danger'
                    : 'bg-lavray-warning'
                }`}
              />
              <span className="text-[11.5px] font-semibold text-lavray-text truncate">
                {activeRun?.status === 'awaiting_confirmation' || activeRun?.status === 'awaiting_hitl'
                  ? 'Waiting for approval'
                  : activeRun?.status === 'paused'
                  ? 'Manual Takeover Active'
                  : activeRun?.verificationStatus === 'outcome_unknown'
                  ? 'Outcome unknown'
                  : activeRun?.verificationStatus === 'partially_verified'
                  ? 'Partially completed'
                  : activeRun?.status === 'completed' && activeRun?.verificationStatus === 'verified'
                  ? 'Completed and verified'
                  : isRunning
                  ? 'Working'
                  : activeRun?.status === 'failed'
                  ? 'Failed'
                  : activeRun
                  ? activeRun.status.charAt(0).toUpperCase() + activeRun.status.slice(1).replace(/_/g, ' ')
                  : 'Ready'}
              </span>
              {activeRun?.selectedSkills && activeRun.selectedSkills.length > 0 && (
                <span className="hidden sm:inline rounded bg-lavray-surface px-1.5 py-0.5 text-[10px] font-medium text-lavray-muted truncate max-w-[110px]">
                  {activeRun.selectedSkills[0].replace(/_/g, ' ')}
                </span>
              )}
              {typeof activeRun?.progressPct === 'number' && activeRun.progressPct > 0 && (
                <span className="text-[10.5px] font-medium text-lavray-accent">
                  {activeRun.progressPct}%
                </span>
              )}
              {activeRun && (
                <span className="text-[10.5px] text-lavray-muted">
                  · {(activeRun.totalInputTokens + activeRun.totalOutputTokens).toLocaleString()} tok
                </span>
              )}
            </div>

            {activeRun && (
              <div className="flex items-center gap-1 shrink-0">
                {isRunning && activeRun.status !== 'paused' && activeRun.status !== 'awaiting_hitl' && (
                  <button
                    type="button"
                    onClick={() => void window.lavray.pauseAgentRun(activeRun.id)}
                    title="Pause Run"
                    className="rounded-lg p-1 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text"
                  >
                    <Pause className="h-3 w-3" />
                  </button>
                )}
                {(activeRun.status === 'paused' || activeRun.status === 'awaiting_hitl') && (
                  <button
                    type="button"
                    onClick={() => void window.lavray.resumeAgentRun(activeRun.id)}
                    title="Return Control to HAYA"
                    className="rounded-lg bg-lavray-success/15 px-1.5 py-0.5 text-[10.5px] font-medium text-lavray-success flex items-center gap-1"
                  >
                    <Play className="h-3 w-3" /> Resume
                  </button>
                )}
                {isRunning && (
                  <>
                    <button
                      type="button"
                      onClick={() => void window.lavray.takeoverAgentRun(activeRun.id)}
                      title="Take Manual Control"
                      className="rounded-lg bg-lavray-warning/15 p-1 text-lavray-warning"
                    >
                      <Hand className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.lavray.stopAgentRun(activeRun.id)}
                      title="Stop Agent"
                      className="rounded-lg bg-lavray-danger/15 p-1 text-lavray-danger"
                    >
                      <Square className="h-3 w-3" />
                    </button>
                  </>
                )}
                {!isRunning && activeRun.status === 'completed' && activeRun.steps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleSaveSkill()}
                    title="Save as Skill"
                    className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-lavray-accent hover:bg-lavray-accent/10"
                  >
                    <Save className="h-3 w-3" /> Save Skill
                  </button>
                )}
                {!isRunning && activeRun.status === 'failed' && activeConversationId && (
                  <button
                    type="button"
                    onClick={() => void runGoal(activeRun.goal)}
                    title="Retry Task"
                    className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-lavray-text hover:bg-lavray-hover/60"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Area: Centered Hero Empty State OR Conversation Timeline */}
        <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col">
          {isEmptyState ? (
            <div className="flex flex-1 flex-col justify-between py-3">
              <div className="flex flex-1 flex-col items-center justify-center text-center px-2 space-y-3">
                <div className="relative flex items-center justify-center">
                  <div className="haya-halo-breathe absolute h-36 w-36 rounded-full bg-lavray-accent/25 blur-2xl" />
                  <HayaMark className="relative h-[112px] w-[112px]" animated />
                </div>
                <h2 className="text-[21px] font-normal tracking-[-0.02em] text-lavray-text leading-snug">
                  Any new ideas to explore?
                </h2>
              </div>

              <div className="flex flex-col items-start gap-2 pb-1">
                {suggestionPills.map((pill) => (
                  <button
                    key={pill.label}
                    type="button"
                    onClick={() => void runGoal(pill.goal, pill.mode)}
                    className="glass-capsule inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-2 text-left text-[12.5px] font-medium text-lavray-text shadow-lavray-sm hover:scale-[1.01] transition-transform"
                  >
                    <span className="shrink-0">{pill.icon}</span>
                    <span className="truncate">{pill.label}</span>
                    {pill.badge && (
                      <span className="shrink-0 rounded-full bg-lavray-accent/15 px-2 py-0.5 text-[10px] font-semibold text-lavray-accent">
                        {pill.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              {!isAskMode && activeRun && (activeRun.subgoals.length > 0 || subAgentList.length > 0) && (
                <div className="space-y-1.5 border-b border-lavray-border/60 pb-3">
                  {activeRun.subgoals.map((sg) => (
                    <div key={sg.id} className="flex items-start gap-1.5 text-[11.5px]">
                      {sg.status === 'completed' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-lavray-success mt-0.5" />
                      ) : sg.status === 'failed' ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-lavray-danger mt-0.5" />
                      ) : (
                        <span
                          className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                            sg.status === 'in_progress' ? 'bg-lavray-accent animate-pulse' : 'bg-lavray-border-strong'
                          }`}
                        />
                      )}
                      <span className={sg.status === 'completed' ? 'text-lavray-muted line-through' : 'text-lavray-text'}>
                        {sg.description}
                      </span>
                    </div>
                  ))}

                  {subAgentList.length > 0 && (
                    <div className="pt-1.5 space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-lavray-muted">
                        Parallel Sub-Tasks
                      </div>
                      {subAgentList.map((sa) => (
                        <div key={sa.subAgentId} className="flex items-center justify-between text-[11px]">
                          <span className="truncate flex-1 text-lavray-secondary">{sa.task}</span>
                          <span className="ml-2 shrink-0 font-mono text-[10px] text-lavray-muted uppercase">
                            {sa.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {messages.map((m) =>
                m.role === 'user' ? (
                  <div key={m.id} className="flex justify-end">
                    <div className="glass-capsule max-w-[88%] rounded-2xl border px-3.5 py-2 text-[13px] leading-relaxed text-lavray-text whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="space-y-1 border-l-2 border-lavray-accent/40 pl-3">
                    <div
                      title="HAYAGRIVA AI Agent"
                      className="text-[10.5px] font-semibold uppercase tracking-wider text-lavray-muted"
                    >
                      HAYA
                    </div>
                    <AgentMessageContent content={m.content} />
                  </div>
                )
              )}

              {!isAskMode && activeRun && activeRun.steps.length > 0 && (
                <div className="border-t border-lavray-border/60 pt-2.5">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setTimelineCollapsed((c) => !c)}
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-lavray-secondary hover:text-lavray-text"
                    >
                      {timelineCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      Execution Timeline ({activeRun.steps.length})
                    </button>
                  </div>
                  {!timelineCollapsed && (
                    <div className="mt-2 space-y-2 border-l border-lavray-border/60 pl-2.5">
                      {activeRun.steps.map((step: AgentStep) => (
                        <div key={step.id} className="text-[11.5px] space-y-0.5">
                          <div className="flex items-center gap-1.5 font-medium text-lavray-text">
                            <span className="font-mono text-[10px] text-lavray-muted">#{step.stepIndex}</span>
                            <span>{step.toolExecution?.toolName || step.phase}</span>
                          </div>
                          <div className="text-lavray-secondary [overflow-wrap:anywhere]">{step.summary}</div>
                          {stepScreenshots[step.id] && (
                            <img
                              src={stepScreenshots[step.id]}
                              alt={`Step ${step.stepIndex}`}
                              className="mt-1 max-h-24 w-full rounded-lg border border-lavray-border object-cover"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isAskMode && isRunning && !streamBuffer && (
                <div className="flex items-center gap-2 pl-3 border-l-2 border-lavray-accent/40 text-[12px] text-lavray-muted">
                  <span className="h-2 w-2 rounded-full bg-lavray-accent animate-pulse" />
                  Thinking…
                </div>
              )}

              {streamBuffer && (
                <div className="space-y-1 border-l-2 border-lavray-accent pl-3">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-lavray-accent">
                    HAYA · Writing
                  </div>
                  <AgentMessageContent content={streamBuffer} />
                </div>
              )}

              {activeRun?.failureReason && activeRun.status !== 'completed' && (
                <div className="flex items-start gap-2 rounded-xl border border-lavray-danger/35 bg-lavray-danger/8 p-2.5 text-[12px] text-lavray-danger [overflow-wrap:anywhere]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{activeRun.failureReason}</span>
                </div>
              )}

              <div ref={timelineEndRef} />
            </div>
          )}
        </div>

        {/* Floating Mode Pills + Liquid Glass Composer Card */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void handleDropFiles(e)}
          className="relative p-3 pt-1 space-y-2"
        >
          {/* Floating Mode Selector: ASK | AGENT */}
          <div
            role="radiogroup"
            aria-label="HAYA Execution Mode"
            className="glass-clear flex items-center justify-between gap-1 rounded-full border p-1 shadow-lavray-sm"
          >
            {MODES.map((m) => {
              const active = agentMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={m.desc}
                  onClick={() => void handleModeChange(m.id)}
                  className={`flex-1 rounded-full px-3 py-1.5 text-[11px] font-semibold tracking-wide transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60 ${
                    active
                      ? 'bg-lavray-accent text-lavray-accent-fg shadow-sm'
                      : 'text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {goalInput.startsWith('/') && (
            <div className="flex flex-wrap gap-1">
              {SLASH_HINTS.filter((h) => h.cmd.startsWith(goalInput.split(' ')[0])).map((h) => (
                <button
                  key={h.cmd}
                  type="button"
                  onClick={() => setGoalInput(`${h.cmd} `)}
                  className="glass-capsule rounded-full border px-2.5 py-0.5 text-[11px] text-lavray-accent"
                >
                  {h.cmd}
                </button>
              ))}
            </div>
          )}

          {!isAskMode && skillSuggestion && (
            <div className="glass-clear rounded-xl border p-2.5 text-xs space-y-1.5">
              <div className="font-medium text-lavray-text">
                Save &ldquo;{skillSuggestion.suggestedName}&rdquo; as reusable skill?
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const saved = await window.lavray.recordSkillFromRun(
                      skillSuggestion.runId,
                      skillSuggestion.suggestedName,
                      skillSuggestion.description
                    );
                    setSkillSuggestion(null);
                    pushToast(`Saved skill "${saved.name}"`, 'success');
                  }}
                  className="rounded-lg bg-lavray-accent px-2.5 py-1 text-[11px] font-medium text-lavray-accent-fg"
                >
                  Save Skill
                </button>
                <button
                  type="button"
                  onClick={() => setSkillSuggestion(null)}
                  className="rounded-lg border border-lavray-border px-2.5 py-1 text-[11px] text-lavray-secondary"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {proactiveSuggestions.length > 0 && (
            <div className="space-y-1">
              {proactiveSuggestions.map((ps) => (
                <div
                  key={ps.id}
                  className="glass-clear flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px]"
                >
                  <span className="truncate font-medium text-lavray-text">{ps.title}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      setProactiveSuggestions(proactiveSuggestions.filter((x) => x.id !== ps.id));
                      if (ps.payload.command && activeConversationId) {
                        await runGoal(String(ps.payload.command), 'ask');
                      } else if (ps.payload.runId) {
                        await window.lavray.resumeCheckpoint(String(ps.payload.runId));
                      }
                    }}
                    className="shrink-0 font-medium text-lavray-accent hover:underline"
                  >
                    {ps.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}

          {(voice.error || attachError) && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-lavray-warning/40 bg-lavray-warning/10 px-2.5 py-1.5 text-[11px] text-lavray-warning">
              <span className="truncate">{voice.error || attachError}</span>
              <button
                type="button"
                onClick={() => {
                  voice.clearError();
                  setAttachError(null);
                }}
                aria-label="Dismiss error"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <div
            className={`glass-capsule rounded-[22px] border px-3.5 py-2.5 shadow-lavray-sm space-y-2 transition-colors ${
              dragOver ? 'border-lavray-accent ring-2 ring-lavray-accent/30' : ''
            }`}
          >
            {/* Shared Tab Context Row */}
            {contextShared && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-lavray-secondary">
                <button
                  type="button"
                  onClick={() => setOverlayView('intelligence')}
                  className="flex items-center gap-1.5 min-w-0 hover:text-lavray-text transition-colors"
                  title="Manage shared tab context"
                >
                  {activeTab?.isPrivate ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-lavray-muted" />
                  ) : activeTab?.favicon ? (
                    <img src={activeTab.favicon} alt="" className="h-3.5 w-3.5 shrink-0 rounded-[3px]" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 shrink-0 text-lavray-muted" />
                  )}
                  <span className="truncate">Sharing &lsquo;{sharedTabLabel}&rsquo;</span>
                </button>
                <button
                  type="button"
                  onClick={() => setContextShared(false)}
                  aria-label="Detach shared tab context"
                  className="rounded-full p-0.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Selected Attachments Preview Chips */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-0.5">
                {attachments.map((att: AgentAttachment) => (
                  <div
                    key={att.id}
                    title={att.summary}
                    className="glass-clear flex items-center gap-1.5 rounded-xl border px-2 py-1 text-[11px] max-w-full"
                  >
                    {att.kind === 'image' && att.inlineDataB64 ? (
                      <img
                        src={`data:${att.mimeType};base64,${att.inlineDataB64}`}
                        alt={att.name}
                        className="h-5 w-5 rounded object-cover shrink-0"
                      />
                    ) : att.kind === 'folder' ? (
                      <FolderOpen className="h-3.5 w-3.5 text-lavray-accent shrink-0" />
                    ) : att.mimeType === 'application/pdf' ? (
                      <FileText className="h-3.5 w-3.5 text-lavray-warning shrink-0" />
                    ) : (
                      <FileCode2 className="h-3.5 w-3.5 text-lavray-secondary shrink-0" />
                    )}
                    <span className="truncate max-w-[130px] font-medium text-lavray-text">{att.name}</span>
                    <span className="text-[10px] text-lavray-muted shrink-0">
                      {att.kind === 'folder' ? `${att.fileCount} files` : formatBytes(att.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveAttachment(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className="rounded-full p-0.5 text-lavray-muted hover:text-lavray-danger"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              ref={promptInputRef}
              rows={2}
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder={`Ask HAYA (${agentMode.toUpperCase()}) or drop files...`}
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-lavray-text placeholder:text-lavray-muted outline-none"
            />

            <div className="flex items-center justify-between pt-0.5">
              <div className="relative flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAttachMenuOpen((v) => !v)}
                  disabled={attachBusy}
                  title="Attach images, files, or folders"
                  aria-label="Attach images, files, or folders"
                  aria-expanded={attachMenuOpen}
                  className="rounded-full p-1.5 text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors disabled:opacity-40"
                >
                  {attachBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-lavray-accent" />
                  ) : (
                    <Paperclip className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
                {!contextShared && (
                  <button
                    type="button"
                    onClick={() => setContextShared(true)}
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium text-lavray-accent hover:bg-lavray-accent/10"
                  >
                    + Share tab
                  </button>
                )}

                {attachMenuOpen && (
                  <div className="glass-popover absolute bottom-9 left-0 z-40 w-48 rounded-2xl border p-1.5 shadow-lavray-float text-xs space-y-0.5">
                    <button
                      type="button"
                      onClick={() => void handlePickAttachment('image')}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-lavray-accent" />
                      <span>Upload Image(s)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickAttachment('file')}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
                    >
                      <FileText className="h-3.5 w-3.5 text-lavray-secondary" />
                      <span>Upload File / PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickAttachment('folder')}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-lavray-warning" />
                      <span>Select Folder</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOverlayView('settings')}
                  title={providerStatus?.warning || 'AI Provider Settings'}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      providerConfigured
                        ? providerStatus?.isLive
                          ? 'bg-lavray-success'
                          : 'bg-lavray-muted'
                        : 'bg-lavray-warning'
                    }`}
                  />
                  <span className="truncate max-w-[105px]">
                    {providerConfigured ? providerStatus?.model || 'qwen2.5:3b' : 'Configure Model'}
                  </span>
                  <ChevronDown className="h-3 w-3 text-lavray-muted" />
                </button>

                {speaking && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    title="Stop speaking"
                    className="rounded-full p-1.5 text-lavray-warning hover:bg-lavray-hover/60"
                  >
                    <VolumeX className="h-3.5 w-3.5" />
                  </button>
                )}
                {!speaking && settings?.voiceSpokenResponsesEnabled && (
                  <Volume2 className="h-3.5 w-3.5 text-lavray-muted" aria-label="Voice output active" />
                )}

                <VoiceMicButton
                  status={voice.status}
                  supported={voice.supported}
                  permission={voice.permission}
                  error={voice.error}
                  onClick={() => void voice.toggle()}
                  size="md"
                  label="Voice input for HAYA"
                />

                {goalInput.trim() && (
                  <button
                    type="submit"
                    className="rounded-full bg-lavray-accent p-1.5 text-lavray-accent-fg hover:opacity-90 transition-opacity"
                    aria-label="Send goal to HAYA"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>
    </aside>
  );
};
