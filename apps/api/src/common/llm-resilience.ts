/**
 * Pure, dependency-free resilience and observability primitives used by Synora's
 * unified LLM pipeline chain:
 * - Bounded LRU + TTL cache (embeddings & deterministic text results)
 * - Per-model Circuit Breaker (CLOSED -> OPEN -> HALF_OPEN)
 * - Priority Semaphore (prevents 12 GB VRAM thrashing while prioritizing interactive traffic)
 * - In-memory Telemetry Store (per-model, per-task, and recent trace snapshots)
 */

export class LruTtlCache<V> {
  private readonly store = new Map<string, { value: V; expiresAt: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number,
  ) {}

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency (Map preserves insertion order)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  get size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }
}

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface ModelCircuit {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number;
  lastError?: string;
}

export class CircuitBreakerRegistry {
  private readonly circuits = new Map<string, ModelCircuit>();

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 30_000,
  ) {}

  canExecute(model: string): boolean {
    const circuit = this.circuits.get(model);
    if (!circuit || circuit.state === 'CLOSED') return true;

    if (circuit.state === 'OPEN') {
      if (Date.now() - circuit.openedAt >= this.cooldownMs) {
        circuit.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }

    // HALF_OPEN allows a probe request
    return true;
  }

  recordSuccess(model: string): void {
    this.circuits.set(model, {
      state: 'CLOSED',
      consecutiveFailures: 0,
      openedAt: 0,
    });
  }

  recordFailure(model: string, errorMessage?: string): void {
    const current = this.circuits.get(model) ?? {
      state: 'CLOSED' as CircuitState,
      consecutiveFailures: 0,
      openedAt: 0,
    };

    const nextFailures = current.consecutiveFailures + 1;
    if (current.state === 'HALF_OPEN' || nextFailures >= this.failureThreshold) {
      this.circuits.set(model, {
        state: 'OPEN',
        consecutiveFailures: nextFailures,
        openedAt: Date.now(),
        lastError: errorMessage,
      });
    } else {
      this.circuits.set(model, {
        state: 'CLOSED',
        consecutiveFailures: nextFailures,
        openedAt: 0,
        lastError: errorMessage,
      });
    }
  }

  getSnapshot(): Record<string, { state: CircuitState; consecutiveFailures: number; lastError?: string }> {
    const snapshot: Record<string, { state: CircuitState; consecutiveFailures: number; lastError?: string }> = {};
    for (const [model, circuit] of this.circuits.entries()) {
      // Reflect cooldown elapsed as HALF_OPEN in readouts without mutating
      const effectiveState: CircuitState =
        circuit.state === 'OPEN' && Date.now() - circuit.openedAt >= this.cooldownMs
          ? 'HALF_OPEN'
          : circuit.state;
      snapshot[model] = {
        state: effectiveState,
        consecutiveFailures: circuit.consecutiveFailures,
        lastError: circuit.lastError,
      };
    }
    return snapshot;
  }
}

export type ExecutionPriority = 'high' | 'normal' | 'low';

const PRIORITY_WEIGHT: Record<ExecutionPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

interface Waiter {
  priority: number;
  seq: number;
  resolve: () => void;
}

/**
 * Priority-ordered semaphore ensuring interactive tasks (chat, editor autocomplete,
 * summaries) execute ahead of queued background jobs without oversubscribing GPU VRAM.
 */
export class PrioritySemaphore {
  private active = 0;
  private seqCounter = 0;
  private readonly queue: Waiter[] = [];

  constructor(private readonly maxConcurrency: number) {}

  async run<T>(priority: ExecutionPriority, task: () => Promise<T>): Promise<T> {
    await this.acquire(priority);
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(priority: ExecutionPriority): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active++;
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      this.queue.push({
        priority: PRIORITY_WEIGHT[priority],
        seq: this.seqCounter++,
        resolve,
      });
      this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next.resolve();
    } else {
      this.active = Math.max(0, this.active - 1);
    }
  }

  getStats(): { active: number; queued: number; maxConcurrency: number } {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrency: this.maxConcurrency,
    };
  }
}

export interface PipelineTraceEvent {
  timestamp: string;
  taskType: string;
  model: string;
  endpoint: 'generate' | 'chat' | 'embeddings' | 'stream';
  priority: ExecutionPriority;
  cacheHit: boolean;
  attempts: number;
  failovers: number;
  latencyMs: number;
  promptTokens?: number;
  evalTokens?: number;
  tokensPerSec?: number;
  ok: boolean;
  error?: string;
}

interface AggregateStats {
  calls: number;
  failures: number;
  cacheHits: number;
  retries: number;
  failovers: number;
  totalLatencyMs: number;
  totalEvalTokens: number;
  totalEvalDurationMs: number;
}

export class LlmTelemetryStore {
  private readonly traces: PipelineTraceEvent[] = [];
  private readonly byTask = new Map<string, AggregateStats>();
  private readonly byModel = new Map<string, AggregateStats>();
  private readonly totals: AggregateStats = this.emptyStats();

  constructor(private readonly maxTraces = 30) {}

  record(event: PipelineTraceEvent): void {
    this.traces.unshift(event);
    if (this.traces.length > this.maxTraces) {
      this.traces.pop();
    }

    this.apply(this.totals, event);

    const taskStats = this.byTask.get(event.taskType) ?? this.emptyStats();
    this.apply(taskStats, event);
    this.byTask.set(event.taskType, taskStats);

    const modelStats = this.byModel.get(event.model) ?? this.emptyStats();
    this.apply(modelStats, event);
    this.byModel.set(event.model, modelStats);
  }

  getSnapshot() {
    const format = (s: AggregateStats) => ({
      calls: s.calls,
      failures: s.failures,
      cacheHits: s.cacheHits,
      retries: s.retries,
      failovers: s.failovers,
      avgLatencyMs: s.calls > 0 ? Math.round(s.totalLatencyMs / s.calls) : 0,
      avgTokensPerSec:
        s.totalEvalDurationMs > 0
          ? Number(((s.totalEvalTokens / s.totalEvalDurationMs) * 1000).toFixed(1))
          : 0,
    });

    const tasks: Record<string, ReturnType<typeof format>> = {};
    for (const [k, v] of this.byTask.entries()) tasks[k] = format(v);

    const models: Record<string, ReturnType<typeof format>> = {};
    for (const [k, v] of this.byModel.entries()) models[k] = format(v);

    return {
      totals: format(this.totals),
      byTask: tasks,
      byModel: models,
      recentTraces: this.traces.slice(0, 20),
    };
  }

  private emptyStats(): AggregateStats {
    return {
      calls: 0,
      failures: 0,
      cacheHits: 0,
      retries: 0,
      failovers: 0,
      totalLatencyMs: 0,
      totalEvalTokens: 0,
      totalEvalDurationMs: 0,
    };
  }

  private apply(stats: AggregateStats, event: PipelineTraceEvent): void {
    stats.calls++;
    if (!event.ok) stats.failures++;
    if (event.cacheHit) stats.cacheHits++;
    if (event.attempts > 1) stats.retries += event.attempts - 1;
    stats.failovers += event.failovers;
    stats.totalLatencyMs += event.latencyMs;
    if (event.evalTokens && event.latencyMs > 0 && !event.cacheHit) {
      stats.totalEvalTokens += event.evalTokens;
      stats.totalEvalDurationMs += event.latencyMs;
    }
  }
}

