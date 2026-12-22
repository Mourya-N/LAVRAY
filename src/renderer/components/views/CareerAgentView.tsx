import React, { useState } from 'react';
import { Briefcase, CheckCircle2, FileText, HelpCircle, Search, ShieldCheck, AlertCircle } from 'lucide-react';

interface CareerStats {
  totalJobsDiscovered: number;
  strongMatches: number;
  applicationsInProgress: number;
  pendingUserQuestions: number;
  applicationsAwaitingApproval: number;
  confirmedSubmissions: number;
  failedApplications: number;
}

export interface CareerAgentViewProps {
  stats?: CareerStats;
  onStartSearch?: (query: string) => void;
}

const DEFAULT_STATS: CareerStats = {
  totalJobsDiscovered: 0,
  strongMatches: 0,
  applicationsInProgress: 0,
  pendingUserQuestions: 0,
  applicationsAwaitingApproval: 0,
  confirmedSubmissions: 0,
  failedApplications: 0
};

type SectionKey =
  | 'resume'
  | 'discovery'
  | 'recommended'
  | 'queue'
  | 'questions'
  | 'review'
  | 'submitted'
  | 'failed'
  | 'history'
  | 'settings';

export const CareerAgentView: React.FC<CareerAgentViewProps> = ({ stats = DEFAULT_STATS, onStartSearch }) => {
  const [section, setSection] = useState<SectionKey>('discovery');
  const [query, setQuery] = useState('');

  const sections: Array<{ key: SectionKey; label: string; icon: React.ReactNode }> = [
    { key: 'resume', label: 'Resume Profile', icon: <FileText className="w-4 h-4" /> },
    { key: 'discovery', label: 'Job Discovery', icon: <Search className="w-4 h-4" /> },
    { key: 'recommended', label: 'Recommended Jobs', icon: <Briefcase className="w-4 h-4" /> },
    { key: 'queue', label: 'Application Queue', icon: <Briefcase className="w-4 h-4" /> },
    { key: 'questions', label: `Pending Questions (${stats.pendingUserQuestions})`, icon: <HelpCircle className="w-4 h-4" /> },
    { key: 'review', label: `Awaiting Approval (${stats.applicationsAwaitingApproval})`, icon: <ShieldCheck className="w-4 h-4" /> },
    { key: 'submitted', label: `Submitted (${stats.confirmedSubmissions})`, icon: <CheckCircle2 className="w-4 h-4" /> },
    { key: 'failed', label: `Failed (${stats.failedApplications})`, icon: <AlertCircle className="w-4 h-4" /> },
    { key: 'history', label: 'Search History', icon: <Search className="w-4 h-4" /> },
    { key: 'settings', label: 'Career-Agent Settings', icon: <ShieldCheck className="w-4 h-4" /> }
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim() && onStartSearch) onStartSearch(query.trim());
  };

  return (
    <div className="flex flex-col h-full w-full bg-[var(--lavray-bg)] text-[var(--lavray-fg)] p-6 gap-5 overflow-y-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">HAYA Autonomous Career Agent</h1>
          <p className="text-sm opacity-70">
            Local-first resume analysis, job discovery, interactive missing-info prompts, and explicit approval before every submission.
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 rounded-full border border-purple-500/30 text-purple-400">
          Human Approval Required Before Submit
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Jobs Discovered', value: stats.totalJobsDiscovered },
          { label: 'Strong Matches', value: stats.strongMatches },
          { label: 'In Progress', value: stats.applicationsInProgress },
          { label: 'Pending Questions', value: stats.pendingUserQuestions },
          { label: 'Awaiting Approval', value: stats.applicationsAwaitingApproval },
          { label: 'Confirmed Submits', value: stats.confirmedSubmissions },
          { label: 'Failed', value: stats.failedApplications }
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-white/10 bg-white/5 p-3 flex flex-col gap-1"
          >
            <span className="text-[11px] opacity-65">{card.label}</span>
            <span className="text-lg font-semibold tabular-nums">{card.value}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {sections.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSection(s.key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              section === s.key
                ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                : 'border border-transparent hover:bg-white/5 opacity-80'
            }`}
          >
            {s.icon}
            {s.label}
          </button>
        ))}
      </div>

      {section === 'discovery' && (
        <form onSubmit={handleSubmit} className="flex gap-2 max-w-2xl">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Find entry-level SDE jobs in Bengaluru matching my resume"
            className="flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm outline-none focus:border-purple-400"
          />
          <button
            type="submit"
            className="rounded-xl bg-purple-600 hover:bg-purple-500 px-4 py-2.5 text-sm font-medium text-white transition"
          >
            Search Jobs
          </button>
        </form>
      )}

      <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm opacity-80">
        {section === 'resume' && 'Upload a local PDF, DOCX, or TXT resume to extract structured fields with provenance and allow manual corrections.'}
        {section === 'discovery' && 'Discovers opportunities from public career pages and ATS listings while respecting login, CAPTCHA, and anti-bot boundaries.'}
        {section === 'recommended' && 'Matches discovered openings transparently by skills, experience, location, and work mode (scores are not hiring probabilities).'}
        {section === 'queue' && 'Tracks each application through a persistent, resumable state machine with duplicate-submission protection.'}
        {section === 'questions' && 'Unresolved required fields pause only the affected application and queue contextual questions here for your reply.'}
        {section === 'review' && 'Every prepared application requires your explicit employer-specific approval before final submission.'}
        {section === 'submitted' && 'Displays only applications verified from resulting confirmation pages, including confirmation IDs and timestamps.'}
        {section === 'failed' && 'Lists applications requiring retry, handoff (CAPTCHA/MFA/login), or manual review.'}
        {section === 'history' && 'Shows natural-language job searches and the exact public sources searched.'}
        {section === 'settings' && 'Local-first privacy controls: resume retention, user-controlled deletion, and safe secret-free logging.'}
      </div>
    </div>
  );
};
