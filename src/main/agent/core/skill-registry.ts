import type { HayaSkill, TaskDomain } from './types';

export class HayaSkillRegistry {
  private skills = new Map<string, HayaSkill>();

  public register(skill: HayaSkill): void {
    this.skills.set(skill.skillId, skill);
  }

  public get(skillId: string): HayaSkill | undefined {
    return this.skills.get(skillId);
  }

  public listAll(): HayaSkill[] {
    return Array.from(this.skills.values());
  }

  public listByDomain(domain: TaskDomain): HayaSkill[] {
    return this.listAll().filter((s) => s.domain === domain && s.available);
  }
}

export function registerDefaultHayaSkills(registry: HayaSkillRegistry): void {
  const defaults: HayaSkill[] = [
    {
      skillId: 'browser_web',
      name: 'Browser & Web Interaction',
      description: 'Navigation, rendered DOM inspection, tab management, safe form filling, and page-state verification.',
      domain: 'browser',
      requiredTools: ['navigate', 'read_page', 'click', 'type', 'compare_tabs'],
      sideEffect: 'external_reversible',
      version: '1.0.0',
      available: true
    },
    {
      skillId: 'research_intel',
      name: 'Research & Evidence Intelligence',
      description: 'Multi-source discovery, citation verification, contradiction detection, and grounded report generation.',
      domain: 'research',
      requiredTools: ['search_web', 'read_page', 'compare_tabs'],
      sideEffect: 'read_only',
      version: '1.0.0',
      available: true
    },
    {
      skillId: 'developer_assist',
      name: 'Developer & Repository Assistance',
      description: 'Codebase inspection, debugging, documentation, and scoped test/build verification.',
      domain: 'developer',
      requiredTools: ['read_file', 'run_tests'],
      sideEffect: 'reversible_local',
      version: '1.0.0',
      available: true
    },
    {
      skillId: 'document_file',
      name: 'Document & File Processing',
      description: 'Safe local PDF, DOCX, TXT, and spreadsheet extraction, summarization, and structured output.',
      domain: 'document',
      requiredTools: ['extract_document'],
      sideEffect: 'reversible_local',
      version: '1.0.0',
      available: true
    },
    {
      skillId: 'career_agent',
      name: 'Career & Job Application Assistant',
      description: 'Resume parsing, public ATS discovery, job matching, interactive Q&A, and approval-gated preparation.',
      domain: 'career',
      requiredTools: ['navigate', 'read_page', 'discover_jobs'],
      sideEffect: 'external_consequential',
      version: '1.0.0',
      available: true
    },
    {
      skillId: 'productivity_workflow',
      name: 'Productivity & Task Workflows',
      description: 'Multi-step planning, checklists, progress tracking, and persistent resumable workflows.',
      domain: 'productivity',
      requiredTools: ['manage_task'],
      sideEffect: 'reversible_local',
      version: '1.0.0',
      available: true
    }
  ];

  for (const skill of defaults) registry.register(skill);
}
