export interface BatchJobStatus {
  applicationId: string;
  company: string;
  status: 'queued' | 'running' | 'paused' | 'skipped' | 'cancelled' | 'needs_user_input' | 'completed' | 'failed';
  submissionAttempted: boolean;
}

export class CareerBatchOrchestrator {
  private items = new Map<string, BatchJobStatus>();
  private globalPaused = false;
  public readonly maxConcurrencyPerSource = 1;

  public enqueue(applicationId: string, company: string): void {
    if (!this.items.has(applicationId)) {
      this.items.set(applicationId, {
        applicationId,
        company,
        status: 'queued',
        submissionAttempted: false
      });
    }
  }

  public pauseAll(): void {
    this.globalPaused = true;
    for (const item of this.items.values()) {
      if (item.status === 'queued' || item.status === 'running') item.status = 'paused';
    }
  }

  public resumeAll(): void {
    this.globalPaused = false;
    for (const item of this.items.values()) {
      if (item.status === 'paused') item.status = 'queued';
    }
  }

  public pauseOne(applicationId: string): void {
    const it = this.items.get(applicationId);
    if (it && (it.status === 'queued' || it.status === 'running')) it.status = 'paused';
  }

  public skipOne(applicationId: string): void {
    const it = this.items.get(applicationId);
    if (it && it.status !== 'completed') it.status = 'skipped';
  }

  public cancelOne(applicationId: string): void {
    const it = this.items.get(applicationId);
    if (it && it.status !== 'completed') it.status = 'cancelled';
  }

  public cancelAll(): void {
    for (const it of this.items.values()) {
      if (it.status !== 'completed') it.status = 'cancelled';
    }
  }

  public markNeedsUserInput(applicationId: string): void {
    const it = this.items.get(applicationId);
    if (it) it.status = 'needs_user_input';
  }

  public markSubmissionAttempted(applicationId: string): void {
    const it = this.items.get(applicationId);
    if (it) it.submissionAttempted = true;
  }

  public canRetryApplication(applicationId: string): boolean {
    const it = this.items.get(applicationId);
    if (!it) return false;
    // Never blindly retry after a submission attempt!
    if (it.submissionAttempted) return false;
    return it.status === 'failed';
  }

  public getRunnableNext(): BatchJobStatus | null {
    if (this.globalPaused) return null;
    const activeByCompany = new Set<string>();
    for (const it of this.items.values()) {
      if (it.status === 'running') activeByCompany.add(it.company.toLowerCase());
    }
    for (const it of this.items.values()) {
      if (it.status === 'queued' && !activeByCompany.has(it.company.toLowerCase())) {
        return it;
      }
    }
    return null;
  }

  public listStatuses(): BatchJobStatus[] {
    return Array.from(this.items.values());
  }
}
