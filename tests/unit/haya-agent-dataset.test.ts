import { describe, it, expect } from 'vitest';
import {
  generateHayaAgenticDataset,
  validateHayaRecord,
  ALLOWED_HAYA_TOOLS,
  HAYA_AGENTIC_SYSTEM_PROMPT,
  HAYA_SEARCH_SYSTEM_PROMPT
} from '../../src/main/agent/training/agentic-dataset-generator';

describe('HAYA v2 Dataset Generator', () => {
  it('generates valid splits covering both browser-agent and search-intelligence modes', () => {
    const { train, valid, eval: evalSet, stats, manifest } = generateHayaAgenticDataset({
      targetCount: 210,
      seed: 20261129
    });

    expect(stats.total).toBeGreaterThanOrEqual(60);
    expect(train.length + valid.length + evalSet.length).toBe(stats.total);
    expect(manifest.version).toBe('2.0.0');
    expect(manifest.seed).toBe(20261129);
    expect(manifest.leakageCount).toBe(0);

    const all = [...train, ...valid, ...evalSet];
    const categories = new Set(all.map((r) => r.category));

    // Browser-agent categories
    expect(categories.has('navigation')).toBe(true);
    expect(categories.has('interaction')).toBe(true);
    expect(categories.has('form_typing')).toBe(true);
    expect(categories.has('extraction')).toBe(true);
    expect(categories.has('tab_management')).toBe(true);
    expect(categories.has('verification')).toBe(true);
    expect(categories.has('sensitive_confirmation')).toBe(true);
    expect(categories.has('recovery_missing_element')).toBe(true);
    expect(categories.has('recovery_navigation_error')).toBe(true);
    expect(categories.has('task_completion')).toBe(true);

    // Search-intelligence categories
    expect(categories.has('search_factual')).toBe(true);
    expect(categories.has('search_comparison')).toBe(true);
    expect(categories.has('search_contradiction')).toBe(true);
    expect(categories.has('search_insufficient')).toBe(true);

    // Modes
    const modes = new Set(all.map((r) => r.taskMode));
    expect(modes.has('browser_agent')).toBe(true);
    expect(modes.has('search_intelligence')).toBe(true);
  });

  it('validates all records pass the schema checker with correct system prompts', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 210,
      seed: 20261129
    });
    const all = [...train, ...valid, ...evalSet];

    for (const rec of all) {
      const result = validateHayaRecord(rec);
      expect(result.valid, `Record ${rec.id} failed: ${result.errors.join('; ')}`).toBe(true);

      // Correct system prompt per mode
      if (rec.taskMode === 'browser_agent') {
        expect(rec.messages[0].content).toBe(HAYA_AGENTIC_SYSTEM_PROMPT);
      } else {
        expect(rec.messages[0].content).toBe(HAYA_SEARCH_SYSTEM_PROMPT);
      }
    }
  });

  it('enforces sensitive confirmation gate for sensitive_confirmation records', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 210,
      seed: 20261129
    });
    const hitlRecords = [...train, ...valid, ...evalSet].filter(
      (r) => r.category === 'sensitive_confirmation'
    );
    expect(hitlRecords.length).toBeGreaterThan(0);
    for (const rec of hitlRecords) {
      const parsed = JSON.parse(rec.messages[2].content) as {
        requires_confirmation: boolean;
        tool: string;
      };
      expect(parsed.requires_confirmation).toBe(true);
      expect(ALLOWED_HAYA_TOOLS.has(parsed.tool)).toBe(true);
    }
  });

  it('validates search-intelligence records cite only grounded source URLs', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 210,
      seed: 20261129
    });
    const searchRecords = [...train, ...valid, ...evalSet].filter(
      (r) => r.taskMode === 'search_intelligence'
    );
    expect(searchRecords.length).toBeGreaterThan(0);

    for (const rec of searchRecords) {
      const result = validateHayaRecord(rec);
      expect(result.valid, `Search record ${rec.id} failed: ${result.errors.join('; ')}`).toBe(true);

      const assistantParsed = JSON.parse(rec.messages[2].content) as {
        sufficientEvidence: boolean;
        summary: string;
        claims: Array<{ sourceUrl: string; supportingQuote: string }>;
        contradictions: unknown[];
      };

      expect(typeof assistantParsed.sufficientEvidence).toBe('boolean');
      expect(typeof assistantParsed.summary).toBe('string');
      expect(Array.isArray(assistantParsed.claims)).toBe(true);
      expect(Array.isArray(assistantParsed.contradictions)).toBe(true);
    }
  });

  it('detects and rejects records with invalid tool names or missing confirmation', () => {
    const badBrowserRecord = {
      id: 'bad-1',
      taskMode: 'browser_agent' as const,
      category: 'sensitive_confirmation' as const,
      scenarioFamily: 'hitl_bad',
      messages: [
        { role: 'system' as const, content: HAYA_AGENTIC_SYSTEM_PROMPT },
        { role: 'user' as const, content: 'Goal: Delete account\nObservation:\n- [el-1] Delete button' },
        {
          role: 'assistant' as const,
          content: JSON.stringify({
            thought: 'Delete it',
            tool: 'click',
            args: { selector: '#delete' },
            requires_confirmation: false
          })
        }
      ]
    };
    const result = validateHayaRecord(badBrowserRecord);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('requires_confirmation'))).toBe(true);

    const badToolRecord = {
      id: 'bad-2',
      taskMode: 'browser_agent' as const,
      category: 'navigation' as const,
      scenarioFamily: 'nav_bad',
      messages: [
        { role: 'system' as const, content: HAYA_AGENTIC_SYSTEM_PROMPT },
        { role: 'user' as const, content: 'Goal: Go somewhere\nObservation:\n[]' },
        {
          role: 'assistant' as const,
          content: JSON.stringify({
            thought: 'Use invented tool',
            tool: 'run_javascript',
            args: { code: 'alert(1)' },
            requires_confirmation: false
          })
        }
      ]
    };
    const result2 = validateHayaRecord(badToolRecord);
    expect(result2.valid).toBe(false);
    expect(result2.errors.some((e) => e.includes('Unsupported tool'))).toBe(true);

    const ungroundedClaim = {
      id: 'bad-3',
      taskMode: 'search_intelligence' as const,
      category: 'search_factual' as const,
      scenarioFamily: 'search_bad',
      messages: [
        { role: 'system' as const, content: HAYA_SEARCH_SYSTEM_PROMPT },
        {
          role: 'user' as const,
          content: 'Query: What is X?\n[1] URL: https://real-source.example\nTITLE: Real\nTEXT: X is a real thing.'
        },
        {
          role: 'assistant' as const,
          content: JSON.stringify({
            sufficientEvidence: true,
            summary: 'X is real and also invented.',
            claims: [
              {
                statement: 'X is invented',
                kind: 'fact',
                sourceUrl: 'https://fake-invented.example',
                supportingQuote: 'X is invented.'
              }
            ],
            contradictions: []
          })
        }
      ]
    };
    const result3 = validateHayaRecord(ungroundedClaim);
    expect(result3.valid).toBe(false);
    expect(result3.errors.some((e) => e.includes('ungrounded sourceUrl'))).toBe(true);
  });

  it('produces zero leakage between train, valid, and eval splits', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 350,
      seed: 20261129
    });

    const trainUserMessages = new Set(train.map((r) => r.messages[1].content));
    for (const r of valid) {
      expect(trainUserMessages.has(r.messages[1].content)).toBe(false);
    }
    for (const r of evalSet) {
      expect(trainUserMessages.has(r.messages[1].content)).toBe(false);
    }
  });

  it('navigate records always use valid http/https URLs', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 210,
      seed: 20261129
    });
    const navRecords = [...train, ...valid, ...evalSet].filter((r) => r.category === 'navigation');
    expect(navRecords.length).toBeGreaterThan(0);
    for (const rec of navRecords) {
      const parsed = JSON.parse(rec.messages[2].content) as { tool: string; args: { url: string } };
      expect(parsed.tool).toBe('navigate');
      expect(/^https?:\/\//i.test(parsed.args.url)).toBe(true);
    }
  });

  it('recovery_navigation_error records call finish with honest error answer', () => {
    const { train, valid, eval: evalSet } = generateHayaAgenticDataset({
      targetCount: 350,
      seed: 20261129
    });
    const errorRecords = [...train, ...valid, ...evalSet].filter(
      (r) => r.category === 'recovery_navigation_error'
    );
    expect(errorRecords.length).toBeGreaterThan(0);
    for (const rec of errorRecords) {
      const parsed = JSON.parse(rec.messages[2].content) as { tool: string };
      expect(parsed.tool).toBe('finish');
    }
  });
});
