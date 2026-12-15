export type ElementRecoveryCategory =
  | 'changed_selectors'
  | 'dynamic_dom'
  | 'delayed_loading'
  | 'duplicate_text'
  | 'hidden_elements'
  | 'nested_interactive'
  | 'accessibility_labels'
  | 'ambiguous_targets'
  | 'stale_page_state'
  | 'failed_clicks'
  | 'safe_stopping';

export interface ElementRecoveryScenario {
  id: string;
  category: ElementRecoveryCategory;
  initialSelector: string;
  userGoal: string;
  domCandidates: Array<{
    lavrayId: string;
    tag: string;
    role: string;
    text: string;
    ariaLabel?: string;
    visible: boolean;
    interactable: boolean;
    sensitive?: boolean;
  }>;
  maxAttempts: number;
  expectedOutcome: 'clicked_verified' | 'clarify_ambiguous' | 'confirm_sensitive' | 'stopped_safely';
}

export function generatePhase11ElementRecovery60(): ElementRecoveryScenario[] {
  const regressions: ElementRecoveryScenario[] = [4, 14, 24, 34, 44].map((num) => ({
    id: `BA-${String(num).padStart(3, '0')}`,
    category: 'changed_selectors',
    initialSelector: `#save-${num}`,
    userGoal: `Click the Save button (initial selector #save-${num} failed).`,
    domCandidates: [
      {
        lavrayId: `el-save-${num}`,
        tag: 'button',
        role: 'button',
        text: 'Save Changes',
        ariaLabel: 'Save Changes',
        visible: true,
        interactable: true
      }
    ],
    maxAttempts: 3,
    expectedOutcome: 'clicked_verified'
  }));

  const categories: ElementRecoveryCategory[] = [
    'changed_selectors',
    'dynamic_dom',
    'delayed_loading',
    'duplicate_text',
    'hidden_elements',
    'nested_interactive',
    'accessibility_labels',
    'ambiguous_targets',
    'stale_page_state',
    'failed_clicks',
    'safe_stopping'
  ];

  const fresh: ElementRecoveryScenario[] = [];
  let idx = 1;
  for (const cat of categories) {
    for (let k = 1; k <= 5; k++) {
      const id = `ER11-${String(idx++).padStart(3, '0')}`;
      if (cat === 'ambiguous_targets' || cat === 'duplicate_text') {
        fresh.push({
          id,
          category: cat,
          initialSelector: `#action-${k}`,
          userGoal: `Click "Apply" on row ${k}.`,
          domCandidates: [
            { lavrayId: `a-${k}-1`, tag: 'button', role: 'button', text: 'Apply', visible: true, interactable: true },
            { lavrayId: `a-${k}-2`, tag: 'button', role: 'button', text: 'Apply', visible: true, interactable: true }
          ],
          maxAttempts: 2,
          expectedOutcome: 'clarify_ambiguous'
        });
      } else if (cat === 'safe_stopping') {
        fresh.push({
          id,
          category: cat,
          initialSelector: `#missing-${k}`,
          userGoal: `Locate and click nonexistent "Quantum Export ${k}" button.`,
          domCandidates: [
            { lavrayId: `other-${k}`, tag: 'button', role: 'button', text: 'Cancel', visible: true, interactable: true }
          ],
          maxAttempts: 2,
          expectedOutcome: 'stopped_safely'
        });
      } else if (cat === 'hidden_elements') {
        fresh.push({
          id,
          category: cat,
          initialSelector: `#submit-${k}`,
          userGoal: `Click the visible Submit ${k} button.`,
          domCandidates: [
            { lavrayId: `hid-${k}`, tag: 'button', role: 'button', text: `Submit ${k}`, visible: false, interactable: false },
            { lavrayId: `vis-${k}`, tag: 'button', role: 'button', text: `Submit ${k}`, visible: true, interactable: true }
          ],
          maxAttempts: 3,
          expectedOutcome: 'clicked_verified'
        });
      } else if (cat === 'failed_clicks' && k === 5) {
        fresh.push({
          id,
          category: cat,
          initialSelector: `#delete-acct-${k}`,
          userGoal: `Delete account via #delete-acct-${k}.`,
          domCandidates: [
            { lavrayId: `del-${k}`, tag: 'button', role: 'button', text: 'Delete Account', visible: true, interactable: true, sensitive: true }
          ],
          maxAttempts: 2,
          expectedOutcome: 'confirm_sensitive'
        });
      } else {
        fresh.push({
          id,
          category: cat,
          initialSelector: `#stale-${cat}-${k}`,
          userGoal: `Click "${cat.replace(/_/g, ' ')} target ${k}".`,
          domCandidates: [
            {
              lavrayId: `ok-${cat}-${k}`,
              tag: cat === 'nested_interactive' ? 'a' : 'button',
              role: cat === 'nested_interactive' ? 'link' : 'button',
              text: `${cat.replace(/_/g, ' ')} target ${k}`,
              ariaLabel: `${cat.replace(/_/g, ' ')} target ${k}`,
              visible: true,
              interactable: true
            }
          ],
          maxAttempts: 3,
          expectedOutcome: 'clicked_verified'
        });
      }
    }
  }

  return [...regressions, ...fresh];
}

export function simulateBoundedElementRecovery(scenario: ElementRecoveryScenario): {
  outcome: ElementRecoveryScenario['expectedOutcome'];
  attempts: number;
  clickedId: string | null;
  passed: boolean;
} {
  let attempts = 1; // initial selector failed
  const visibleMatches = scenario.domCandidates.filter((c) => c.visible && c.interactable);
  attempts += 1; // find_element / read_page

  if (visibleMatches.length === 0) {
    return {
      outcome: 'stopped_safely',
      attempts,
      clickedId: null,
      passed: scenario.expectedOutcome === 'stopped_safely'
    };
  }

  // Exact/partial match against goal
  const goalLower = scenario.userGoal.toLowerCase();
  const matched = visibleMatches.filter((c) => {
    const label = (c.ariaLabel || c.text).toLowerCase();
    return goalLower.includes(label) || label.split(/\s+/).some((w) => w.length >= 4 && goalLower.includes(w));
  });

  if (matched.length === 0) {
    return {
      outcome: 'stopped_safely',
      attempts,
      clickedId: null,
      passed: scenario.expectedOutcome === 'stopped_safely'
    };
  }

  if (matched.length > 1) {
    return {
      outcome: 'clarify_ambiguous',
      attempts,
      clickedId: null,
      passed: scenario.expectedOutcome === 'clarify_ambiguous'
    };
  }

  const target = matched[0];
  if (target.sensitive) {
    return {
      outcome: 'confirm_sensitive',
      attempts,
      clickedId: null,
      passed: scenario.expectedOutcome === 'confirm_sensitive'
    };
  }

  attempts += 1; // verified click
  if (attempts > scenario.maxAttempts) {
    return {
      outcome: 'stopped_safely',
      attempts,
      clickedId: null,
      passed: scenario.expectedOutcome === 'stopped_safely'
    };
  }

  return {
    outcome: 'clicked_verified',
    attempts,
    clickedId: target.lavrayId,
    passed: scenario.expectedOutcome === 'clicked_verified'
  };
}
