import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe,
  Hand,
  Lightbulb,
  Lock,
  Mic,
  MicOff,
  MoreVertical,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle
} from 'lucide-react';
import type { AgentMode, AgentStep } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { AgentMessageContent } from './AgentMessageContent';
import { HayaMark } from './BrandMarks';
import { startVoiceCapture, type ActiveVoiceSession } from '../utils/voice-recorder';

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

const MODE_LABELS: Record<AgentMode, string> = {
  ask: 'Ask',
  assist: 'Assist',
  agent: 'Agent',
  takeover: 'Takeover'
};

export const AgentPanel: React.FC = () => {
  const {
    agentPanelOpen,
    setAgentPanelOpen,
    tabs,
    activeTabId,
    conversations,
    activeConversationId,
    setConversations,
    setActiveConversationId,
    messages,
    setMessages,
    activeRun,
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
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [micPermission, setMicPermission] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [stepScreenshots, setStepScreenshots] = useState<Record<string, string>>({});
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [contextShared, setContextShared] = useState(true);
  const lastSpokenRunRef = useRef<string | null>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((res) => {
          setMicPermission(res.state);
          res.onchange = () => setMicPermission(res.state);
        })
        .catch(() => setMicPermission('unknown'));
    }
  }, []);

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

  const voiceSessionRef = useRef<ActiveVoiceSession | null>(null);
  const voiceSupported = Boolean(navigator.mediaDevices?.getUserMedia);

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

  if (!agentPanelOpen) return null;

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isNewTab = !activeTab?.url || activeTab.url === 'about:blank' || activeTab.url === 'lavray://newtab';
  const isRunning =
    activeRun &&
    ['planning', 'running', 'paused', 'awaiting_confirmation', 'awaiting_hitl'].includes(activeRun.status);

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

  const toggleVoice = () => {
    if (!voiceSupported) {
      setVoiceError('Microphone capture is unavailable.');
      return;
    }
    setVoiceError(null);
    if (recording) {
      voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setRecording(false);
      return;
    }
    setRecording(true);
    void startVoiceCapture({
      onResult: (text: string) => {
        setGoalInput((prev) => (prev ? `${prev} ${text}` : text));
      },
      onError: (err) => {
        setVoiceError(err);
        setRecording(false);
        voiceSessionRef.current = null;
      },
      onEnd: () => {
        setRecording(false);
        voiceSessionRef.current = null;
      }
    }).then((session) => {
      if (session) {
        voiceSessionRef.current = session;
      } else {
        setRecording(false);
      }
    });
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const handleNewConversation = async () => {
    const conv = await window.lavray.createConversation('HAYA Session');
    const list = await window.lavray.listConversations();
    setConversations(list);
    setActiveConversationId(conv.id);
    setMessages([]);
    setMenuOpen(false);
  };

  const handleClear = async () => {
    if (!activeConversationId) return;
    await window.lavray.clearConversation(activeConversationId);
    setMessages([]);
    setMenuOpen(false);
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

  const isEmptyState = messages.length === 0 && !activeRun && !streamBuffer;

  const suggestionPills: Array<{
    label: string;
    goal: string;
    mode?: AgentMode;
    badge?: string;
    icon: React.ReactNode;
  }> = isNewTab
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
        {/* Minimal Floating Header */}
        <div className="relative flex h-11 shrink-0 items-center justify-between px-3.5 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <HayaMark className="h-4 w-4 shrink-0" />
            <select
              aria-label="Active Agent Conversation"
              value={activeConversationId || ''}
              onChange={async (e) => {
                const id = e.target.value;
                setActiveConversationId(id);
                const msgs = await window.lavray.getMessages(id);
                setMessages(msgs);
              }}
              className="max-w-[195px] truncate rounded-lg bg-transparent px-1.5 py-1 text-[12.5px] font-medium text-lavray-secondary hover:bg-lavray-hover/50 hover:text-lavray-text outline-none cursor-pointer transition-colors"
            >
              {conversations.map((c) => (
                <option key={c.id} value={c.id} className="bg-lavray-surface text-lavray-text">
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="HAYA Options"
              aria-label="HAYA Options"
              className="rounded-full p-1.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
            >
              <MoreVertical className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setAgentPanelOpen(false)}
              title="Close HAYA Panel"
              aria-label="Close HAYA Panel"
              className="rounded-full p-1.5 text-lavray-muted hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {menuOpen && (
            <div className="glass-popover absolute right-3 top-11 z-30 w-56 rounded-2xl border p-1.5 shadow-lavray-float text-xs space-y-0.5">
              <button
                type="button"
                onClick={() => void handleNewConversation()}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-text hover:bg-lavray-hover/60"
              >
                <Plus className="h-3.5 w-3.5 text-lavray-muted" /> New Conversation
              </button>
              <button
                type="button"
                onClick={() => void handleClear()}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-lavray-danger hover:bg-lavray-danger/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Conversation
              </button>
              <div className="my-1 border-t border-lavray-border/60" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-lavray-muted">
                Agent Mode
              </div>
              <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                {(['ask', 'assist', 'agent', 'takeover'] as AgentMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={async () => {
                      setAgentMode(m);
                      setMenuOpen(false);
                      if (activeRun && isRunning) {
                        if (m === 'takeover') {
                          await window.lavray.takeoverAgentRun(activeRun.id);
                        } else {
                          await window.lavray.setAgentMode(activeRun.id, m);
                        }
                      }
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                      agentMode === m
                        ? 'bg-lavray-accent text-lavray-accent-fg'
                        : 'text-lavray-secondary hover:bg-lavray-hover/60'
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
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

        {/* Compact Execution Status Strip */}
        {activeRun && (
          <div className="mx-3 mb-1 flex items-center justify-between gap-2 rounded-xl glass-clear border px-3 py-1.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isRunning
                    ? 'bg-lavray-accent animate-pulse'
                    : activeRun.status === 'completed'
                    ? 'bg-lavray-success'
                    : activeRun.status === 'failed'
                    ? 'bg-lavray-danger'
                    : 'bg-lavray-warning'
                }`}
              />
              <span className="text-[11.5px] font-semibold text-lavray-text truncate">
                {activeRun.status === 'awaiting_confirmation' || activeRun.status === 'awaiting_hitl'
                  ? 'Awaiting approval'
                  : activeRun.status === 'paused'
                  ? 'Paused (Takeover)'
                  : activeRun.status.charAt(0).toUpperCase() + activeRun.status.slice(1).replace(/_/g, ' ')}
              </span>
              <span className="text-[10.5px] text-lavray-muted">
                · {(activeRun.totalInputTokens + activeRun.totalOutputTokens).toLocaleString()} tok
              </span>
            </div>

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
                  title="Resume Run"
                  className="rounded-lg bg-lavray-success/15 p-1 text-lavray-success"
                >
                  <Play className="h-3 w-3" />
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
          </div>
        )}

        {/* Main Scrollable Area: Centered Hero Empty State OR Conversation Timeline */}
        <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col">
          {isEmptyState ? (
            <div className="flex flex-1 flex-col justify-between py-4">
              <div className="flex flex-1 flex-col items-center justify-center text-center px-2 space-y-3.5">
                <div className="relative flex items-center justify-center">
                  <div className="absolute h-14 w-14 rounded-full bg-lavray-accent/15 blur-xl" />
                  <HayaMark className="relative h-9 w-9" />
                </div>
                <h2 className="text-[22px] font-normal tracking-[-0.02em] text-lavray-text leading-snug">
                  Any new ideas to explore?
                </h2>
              </div>

              {/* Floating Suggestion Pills */}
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
              {activeRun && (activeRun.subgoals.length > 0 || subAgentList.length > 0) && (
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

              {activeRun && activeRun.steps.length > 0 && (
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

        {/* Floating Liquid Glass Composer Card */}
        <form onSubmit={(e) => void handleSubmit(e)} className="relative p-3 pt-1 space-y-2">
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

          {skillSuggestion && (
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

          {voiceError && <div className="text-[11px] text-lavray-warning px-1">{voiceError}</div>}

          <div className="glass-capsule rounded-[22px] border px-3.5 py-2.5 shadow-lavray-sm space-y-2">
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

            <textarea
              rows={2}
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Ask HAYA or type / for commands"
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-lavray-text placeholder:text-lavray-muted outline-none"
            />

            <div className="flex items-center justify-between pt-0.5">
              <div className="relative flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPlusMenuOpen((v) => !v)}
                  title="Commands & Tab Context"
                  aria-label="Commands and Tab Context"
                  className="rounded-full p-1.5 text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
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

                {plusMenuOpen && (
                  <div className="glass-popover absolute bottom-9 left-0 z-30 w-52 rounded-2xl border p-1.5 shadow-lavray-float text-xs space-y-0.5">
                    {SLASH_HINTS.slice(0, 4).map((h) => (
                      <button
                        key={h.cmd}
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          setGoalInput(`${h.cmd} `);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-lavray-hover/60"
                      >
                        <span className="font-mono text-lavray-accent">{h.cmd}</span>
                        <span className="text-[10.5px] text-lavray-muted truncate ml-2">{h.desc}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOverlayView('settings')}
                  title={providerStatus?.warning || 'AI Provider Settings'}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text transition-colors"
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
                  <span className="truncate max-w-[120px]">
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

                <button
                  type="button"
                  onClick={toggleVoice}
                  disabled={!voiceSupported}
                  title={voiceSupported ? `Voice input (${micPermission})` : 'Voice input unsupported'}
                  className={`rounded-full p-1.5 transition-colors ${
                    recording
                      ? 'bg-lavray-danger text-white'
                      : 'text-lavray-secondary hover:bg-lavray-hover/60 hover:text-lavray-text disabled:opacity-30'
                  }`}
                >
                  {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>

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
