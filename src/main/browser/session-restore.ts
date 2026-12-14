import type { TabGroup, TabInfo } from '@shared/types';
import type { BrowserRepository, SavedTabRow } from '@main/db/repositories/browser-repo';

export class SessionRestoreService {
  private saveTimer: NodeJS.Timeout | null = null;
  private scopeResolver: () => string = () => 'local';

  constructor(private readonly repo: BrowserRepository) {}

  public setScopeResolver(resolver: () => string): void {
    this.scopeResolver = resolver;
  }

  public scheduleSave(getState: () => { tabs: TabInfo[]; activeTabId: string | null; groups: TabGroup[] }): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow(getState());
    }, 350);
  }

  public saveNow(state: { tabs: TabInfo[]; activeTabId: string | null; groups: TabGroup[] }): void {
    try {
      // Only persist non-private tabs
      const safeTabs = state.tabs.filter((t) => !t.isPrivate);
      this.repo.saveSessionSnapshot(safeTabs, state.activeTabId, state.groups, this.scopeResolver());
    } catch (err) {
      if (err instanceof Error && /not open/i.test(err.message)) return;
      console.error('[SessionRestore] Failed to save snapshot:', err);
    }
  }

  public dispose(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  public loadPreviousSession(scope?: string): { tabs: SavedTabRow[]; groups: TabGroup[] } {
    return this.repo.loadSessionSnapshot(scope ?? this.scopeResolver());
  }
}
