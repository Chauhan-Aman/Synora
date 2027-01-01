import { Logger } from '@nestjs/common';
import { hasNonEnglishScript } from './json-utils';
import type { ExecutionPriority } from './llm-resilience';

export type TaskCategory =
  | 'REASONING'     // Deep thinking, agentic tool-calling chat, insights, discovery
  | 'EXTRACTION'    // Structured JSON metadata, topics, entities, flashcards
  | 'SUMMARIZATION' // Fast concise document summaries
  | 'TRANSLATION'   // Multilingual / Hindi -> English translation (GPU-resident fast path)
  | 'FORMATTING'    // Markdown cleanup and structural formatting
  | 'CODING'        // Code generation or technical refactoring
  | 'DRAFTING'      // Long-form prose, blog/LinkedIn/newsletter/paper, editor autocomplete
  | 'VISION'        // Image/diagram OCR and multimodal reasoning (vision-only chain!)
  | 'EMBEDDING';    // Dense 768-d vector embeddings

export interface TaskProfile {
  category: TaskCategory;
  /** Ordered model preference chain — first installed & healthy model wins. */
  candidates: string[];
  numCtx: number;
  numPredict?: number;
  temperature: number;
  timeoutMs: number;
  maxRetriesPerModel: number;
  keepAlive: string;
  defaultPriority: ExecutionPriority;
  cacheable: boolean;
  /** When true, only models listed in `candidates` (no generic text fallback) may run. */
  strictCapability?: boolean;
  /** When true, if a fallback candidate is already warm in VRAM it can run to avoid slow model swaps. */
  preferWarm?: boolean;
}

export const TASK_PROFILES: Record<TaskCategory, TaskProfile> = {
  REASONING: {
    category: 'REASONING',
    candidates: ['qwen2.5:14b', 'llama3.1'],
    numCtx: 8192,
    numPredict: 2048,
    temperature: 0.3,
    timeoutMs: 180_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'high',
    cacheable: false,
  },
  CODING: {
    category: 'CODING',
    candidates: ['qwen2.5-coder:14b', 'qwen2.5:14b', 'llama3.1'],
    numCtx: 8192,
    numPredict: 4096,
    temperature: 0.1,
    timeoutMs: 180_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'high',
    cacheable: false,
  },
  DRAFTING: {
    category: 'DRAFTING',
    candidates: ['qwen2.5:14b', 'llama3.1'],
    numCtx: 8192,
    numPredict: 4096,
    temperature: 0.45,
    timeoutMs: 180_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'high',
    cacheable: false,
  },
  EXTRACTION: {
    category: 'EXTRACTION',
    candidates: ['llama3.1', 'qwen2.5:14b'],
    numCtx: 6144,
    numPredict: 1536,
    temperature: 0.1,
    timeoutMs: 120_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'normal',
    cacheable: false,
    preferWarm: true,
  },
  SUMMARIZATION: {
    category: 'SUMMARIZATION',
    candidates: ['llama3.1', 'qwen2.5:14b'],
    numCtx: 6144,
    numPredict: 512,
    temperature: 0.2,
    timeoutMs: 90_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'high',
    cacheable: true,
    preferWarm: true,
  },
  TRANSLATION: {
    category: 'TRANSLATION',
    candidates: ['llama3.1', 'qwen2.5:14b'],
    numCtx: 6144,
    numPredict: 3072,
    temperature: 0.2,
    timeoutMs: 120_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'low',
    cacheable: true,
  },
  FORMATTING: {
    category: 'FORMATTING',
    candidates: ['llama3.1', 'qwen2.5:14b'],
    numCtx: 6144,
    numPredict: 3072,
    temperature: 0.1,
    timeoutMs: 120_000,
    maxRetriesPerModel: 1,
    keepAlive: '10m',
    defaultPriority: 'low',
    cacheable: true,
    preferWarm: true,
  },
  VISION: {
    category: 'VISION',
    candidates: ['llama3.2-vision', 'qwen2.5vl', 'llava', 'minicpm-v'],
    numCtx: 4096,
    numPredict: 2048,
    temperature: 0.1,
    timeoutMs: 180_000,
    maxRetriesPerModel: 1,
    keepAlive: '5m',
    defaultPriority: 'normal',
    cacheable: false,
    strictCapability: true,
  },
  EMBEDDING: {
    category: 'EMBEDDING',
    candidates: ['nomic-embed-text'],
    numCtx: 2048,
    temperature: 0,
    timeoutMs: 25_000,
    maxRetriesPerModel: 2,
    keepAlive: '15m',
    defaultPriority: 'normal',
    cacheable: true,
    strictCapability: true,
  },
};

export interface ModelInventorySnapshot {
  installed: string[];
  warm: string[];
  fetchedAt: number;
}

/** Normalizes Ollama tags so `llama3.1` matches `llama3.1:latest` while preserving explicit tags. */
export function normalizeModelName(name: string): string {
  return name.trim().toLowerCase().replace(/:latest$/, '');
}

/** Estimates token count using script-aware density (non-Latin scripts tokenize ~3x denser). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return hasNonEnglishScript(text)
    ? Math.ceil(text.length * 0.85)
    : Math.ceil(text.length / 3.8);
}

/**
 * Capability-, hardware-, and warmth-aware ModelRouter v2.
 * Resolves ordered failover chains against live Ollama `/api/tags` & `/api/ps` snapshots
 * with TTL caching so requests never stall on unpulled models or unnecessary VRAM swaps.
 */
export class ModelRouter {
  private static readonly logger = new Logger(ModelRouter.name);
  private static readonly FALLBACK_MODEL = 'llama3.1';
  private static readonly TAGS_TTL_MS = 30_000;
  private static readonly PS_TTL_MS = 5_000;

  private static installedCache: { models: string[]; fetchedAt: number } | null = null;
  private static warmCache: { models: string[]; fetchedAt: number } | null = null;

  static getBaseUrl(): string {
    return process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  }

  static getProfile(taskCategory: TaskCategory): TaskProfile {
    return TASK_PROFILES[taskCategory] ?? TASK_PROFILES.EXTRACTION;
  }

  /** Backward-compatible synchronous single-model selector. */
  static getBestModel(taskCategory: TaskCategory, userRequestedModel?: string): string {
    if (
      userRequestedModel &&
      userRequestedModel.toLowerCase() !== 'auto' &&
      userRequestedModel !== 'null'
    ) {
      return userRequestedModel;
    }
    const profile = this.getProfile(taskCategory);
    return profile.candidates[0] ?? this.FALLBACK_MODEL;
  }

  /** Queries Ollama `/api/tags` (cached 30s) to discover locally pulled models. */
  static async getInstalledModels(forceRefresh = false): Promise<string[]> {
    const now = Date.now();
    if (!forceRefresh && this.installedCache && now - this.installedCache.fetchedAt < this.TAGS_TTL_MS) {
      return this.installedCache.models;
    }

    try {
      const res = await fetch(`${this.getBaseUrl()}/api/tags`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (!res.ok) return this.installedCache?.models ?? [];
      const data = await res.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m: any) => String(m.name)).filter(Boolean)
        : [];
      this.installedCache = { models, fetchedAt: now };
      return models;
    } catch {
      return this.installedCache?.models ?? [];
    }
  }

  /** Queries Ollama `/api/ps` (cached 5s) to identify models currently hot in GPU VRAM. */
  static async getWarmModels(forceRefresh = false): Promise<string[]> {
    const now = Date.now();
    if (!forceRefresh && this.warmCache && now - this.warmCache.fetchedAt < this.PS_TTL_MS) {
      return this.warmCache.models;
    }

    try {
      const res = await fetch(`${this.getBaseUrl()}/api/ps`, {
        signal: AbortSignal.timeout(2_500),
      });
      if (!res.ok) return this.warmCache?.models ?? [];
      const data = await res.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m: any) => String(m.name)).filter(Boolean)
        : [];
      this.warmCache = { models, fetchedAt: now };
      return models;
    } catch {
      return this.warmCache?.models ?? [];
    }
  }

  static async getInventorySnapshot(forceRefresh = false): Promise<ModelInventorySnapshot> {
    const [installed, warm] = await Promise.all([
      this.getInstalledModels(forceRefresh),
      this.getWarmModels(forceRefresh),
    ]);
    return { installed, warm, fetchedAt: Date.now() };
  }

  static clearCaches(): void {
    this.installedCache = null;
    this.warmCache = null;
  }

  /**
   * Builds the ordered failover model chain for a task, filtering out unpulled models
   * when Ollama inventory is available and optionally preferring an already-warm model
   * in the same capability tier to eliminate slow GPU VRAM swaps.
   */
  static async resolveChain(
    taskCategory: TaskCategory,
    userRequestedModel?: string,
    inventoryOverride?: ModelInventorySnapshot,
  ): Promise<{ profile: TaskProfile; chain: string[]; warmMatch: string | null }> {
    const profile = this.getProfile(taskCategory);
    const inventory = inventoryOverride ?? (await this.getInventorySnapshot());
    const installed = inventory.installed;
    const warm = inventory.warm;

    const findInstalledMatch = (candidate: string): string | null => {
      if (installed.length === 0) return candidate;
      const targetNorm = normalizeModelName(candidate);
      const exact = installed.find((m) => normalizeModelName(m) === targetNorm);
      if (exact) return exact;
      // Allow family prefix match for vision variants like `llava:13b`
      if (profile.strictCapability) {
        const prefix = installed.find((m) => normalizeModelName(m).startsWith(`${targetNorm}:`));
        if (prefix) return prefix;
      }
      return null;
    };

    const candidates: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (model: string | null) => {
      if (!model) return;
      const key = normalizeModelName(model);
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(model);
      }
    };

    // 1. Honor explicit user override if valid & installed
    const hasExplicitOverride =
      Boolean(userRequestedModel) &&
      userRequestedModel!.toLowerCase() !== 'auto' &&
      userRequestedModel !== 'null';

    if (hasExplicitOverride) {
      const matched = findInstalledMatch(userRequestedModel!);
      if (matched) {
        addCandidate(matched);
      } else {
        this.logger.warn(
          `[ModelRouter] Requested model "${userRequestedModel}" not found locally; falling back to ${taskCategory} chain.`,
        );
      }
    }

    // 2. Append profile candidates that are actually installed
    for (const candidate of profile.candidates) {
      addCandidate(findInstalledMatch(candidate));
    }

    // 3. For strict-capability tasks (VISION, EMBEDDING), never silently substitute a wrong model family
    if (profile.strictCapability && installed.length > 0 && candidates.length === 0) {
      return { profile, chain: [], warmMatch: null };
    }

    // 4. Last-resort fallback: include any installed text model (not embedding/vision) if chain is still empty
    if (!profile.strictCapability && candidates.length === 0 && installed.length > 0) {
      const anyText = installed.find(
        (m) => !/embed|vision|llava|minicpm/i.test(m),
      );
      addCandidate(anyText ?? this.FALLBACK_MODEL);
    }

    // 5. Warm-model affinity: if allowed and user didn't override, promote an already-warm model in chain
    let warmMatch: string | null = null;
    if (!hasExplicitOverride && warm.length > 0 && candidates.length > 1) {
      const warmSet = new Set(warm.map(normalizeModelName));
      const foundWarm = candidates.find((c) => warmSet.has(normalizeModelName(c)));
      if (foundWarm) {
        warmMatch = foundWarm;
        if (profile.preferWarm && normalizeModelName(candidates[0]) !== normalizeModelName(foundWarm)) {
          const idx = candidates.indexOf(foundWarm);
          candidates.splice(idx, 1);
          candidates.unshift(foundWarm);
          this.logger.debug(
            `[ModelRouter] Warm-model affinity promoted "${foundWarm}" for ${taskCategory} (avoids VRAM swap).`,
          );
        }
      }
    }

    return { profile, chain: candidates, warmMatch };
  }
}
