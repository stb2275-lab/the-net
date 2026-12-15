export interface JobQueue {
  send(name: string, data: Record<string, unknown>, opts?: { startAfter?: Date; singletonKey?: string }): Promise<void>;
}
/** Used by tests and by tools that run without a worker: records jobs so a test can run them explicitly. */
export class RecordingQueue implements JobQueue {
  jobs: { name: string; data: Record<string, unknown>; opts?: unknown }[] = [];
  async send(name: string, data: Record<string, unknown>, opts?: unknown) { this.jobs.push({ name, data, opts }); }
  take(name: string) { const out = this.jobs.filter(j => j.name === name); this.jobs = this.jobs.filter(j => j.name !== name); return out; }
}
