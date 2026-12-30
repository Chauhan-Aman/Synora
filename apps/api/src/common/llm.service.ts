import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Response } from 'express';
import { ModelRouter, TaskCategory, TaskProfile, estimateTokens } from './model-router';
import {
  CircuitBreakerRegistry,
  ExecutionPriority,
  LlmTelemetryStore,
  LruTtlCache,
  PrioritySemaphore,
} from './llm-resilience';
import { ToolRegistryService } from './tools/tool-registry.service';
import { parseLlmJson } from './json-utils';
import { TaskCancelledError, isTaskCancelledError } from './document-transform';

function buildRequestSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeoutSignal, externalSignal]);
  }
  const controller = new AbortController();
  const abortWith = (sig: AbortSignal) => controller.abort(sig.reason);
  if (externalSignal.aborted) {
    abortWith(externalSignal);
    return controller.signal;
  }
  externalSignal.addEventListener('abort', () => abortWith(externalSignal), { once: true });
  timeoutSignal.addEventListener('abort', () => abortWith(timeoutSignal), { once: true });
  return controller.signal;
}

export interface OutputValidationResult {
  ok: boolean;
  reason?: string;
}

export interface OllamaRequest {
  modelType: TaskCategory;
  modelParam?: string;
  prompt: string;
  stream?: boolean;
  format?: string;
  images?: string[];
  numCtx?: number;
  numPredict?: number;
  temperature?: number;
  keepAlive?: string;
  priority?: ExecutionPriority;
  cacheable?: boolean;
  /** Optional output quality gate; failures trigger retry or model escalation. */
  validate?: (output: string) => OutputValidationResult;
  /** Optional prompt rewrite applied when retrying or escalating after validation failure. */
  buildRetryPrompt?: (originalPrompt: string, reason: string, previousOutput: string) => string;
  /** Optional post-processing cleanup (e.g., preamble stripping) before validation/caching. */
  transformOutput?: (raw: string) => string;
  /** Optional abort signal for user-initiated cancellation. */
  signal?: AbortSignal;
}

export interface EmbedOptions {
  priority?: ExecutionPriority;
  modelParam?: string;
  skipCache?: boolean;
  signal?: AbortSignal;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: any[];
}

export interface AgentLoopCallbacks {
  onToolCall?: (toolName: string, args: any) => void;
  onToolResult?: (toolName: string, result: string) => void;
  onSources?: (sources: string[]) => void;
}

/**
 * Synora's Unified 7-Stage LLM Routing & Execution Pipeline:
 *  1. Request normalization & SHA-256 LRU/TTL cache lookup
 *  2. Live Ollama inventory & warm-VRAM discovery (/api/tags + /api/ps)
 *  3. ModelRouter v2 fallback chain resolution + circuit breaker filtering
 *  4. Script-aware token budgeting + priority GPU semaphore gating
 *  5. Execution with exponential backoff retry & automatic model failover
 *  6. Output quality gate (JSON parsing, translation check, custom validators) & escalation
 *  7. Bounded result caching & structured telemetry recording
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  public static get OLLAMA_URL(): string {
    return `${ModelRouter.getBaseUrl()}/api/generate`;
  }
  public static get OLLAMA_CHAT_URL(): string {
    return `${ModelRouter.getBaseUrl()}/api/chat`;
  }
  public static get EMBEDDING_URL(): string {
    return `${ModelRouter.getBaseUrl()}/api/embeddings`;
  }

  private static readonly MAX_AGENT_LOOPS = 8;

  private readonly heavySemaphore = new PrioritySemaphore(1);
  private readonly embedSemaphore = new PrioritySemaphore(2);
  private readonly circuitBreaker = new CircuitBreakerRegistry(3, 30_000);
  private readonly textCache = new LruTtlCache<string>(100, 10 * 60_000);
  private readonly embeddingCache = new LruTtlCache<number[]>(500, 30 * 60_000);
  private readonly telemetry = new LlmTelemetryStore(30);

  constructor(private readonly toolRegistry: ToolRegistryService) {}

  /** Generates validated text through the full 7-stage pipeline chain. */
  async generateText(req: OllamaRequest, timeoutMs?: number): Promise<string> {
    const startTime = Date.now();
    const profile = ModelRouter.getProfile(req.modelType);
    const priority = req.priority ?? profile.defaultPriority;
    const effectiveTimeout = timeoutMs ?? profile.timeoutMs;
    const useCache = Boolean((req.cacheable ?? profile.cacheable) && !req.images?.length);

    // Stage 1: Deterministic cache check
    const cacheKey = useCache ? this.buildTextCacheKey(req, profile) : '';
    if (useCache) {
      const cached = this.textCache.get(cacheKey);
      if (cached !== undefined) {
        this.telemetry.record({
          timestamp: new Date().toISOString(),
          taskType: req.modelType,
          model: 'cache',
          endpoint: 'generate',
          priority,
          cacheHit: true,
          attempts: 0,
          failovers: 0,
          latencyMs: Date.now() - startTime,
          ok: true,
        });
        return cached;
      }
    }

    // Stage 2 & 3: Live model registry + fallback chain + circuit breakers
    const { chain } = await this.resolveHealthyChain(req.modelType, req.modelParam);
    if (chain.length === 0) {
      const hint =
        req.modelType === 'VISION'
          ? 'No vision model installed in Ollama. Run `ollama pull llama3.2-vision` to enable image analysis.'
          : `No compatible model available for task ${req.modelType}.`;
      this.telemetry.record({
        timestamp: new Date().toISOString(),
        taskType: req.modelType,
        model: 'none',
        endpoint: 'generate',
        priority,
        cacheHit: false,
        attempts: 0,
        failovers: 0,
        latencyMs: Date.now() - startTime,
        ok: false,
        error: hint,
      });
      throw new Error(hint);
    }

    // Stage 4: Priority GPU concurrency gate & token budgeting
    const estimatedInputTokens = estimateTokens(req.prompt);
    const targetNumCtx = req.numCtx ?? Math.max(profile.numCtx, estimatedInputTokens + 1024);
    const clampedNumCtx = req.numCtx ? req.numCtx : Math.min(targetNumCtx, 12288);

    return this.heavySemaphore.run(priority, async () => {
      let totalAttempts = 0;
      let failovers = 0;
      let lastError: Error | null = null;
      let currentPrompt = req.prompt;
      let lastRawOutput = '';
      let lastModelUsed = chain[0];
      let lastPromptTokens = estimatedInputTokens;
      let lastEvalTokens = 0;

      // Stage 5 & 6: Model failover loop + backoff retries + output quality gate
      for (let mIdx = 0; mIdx < chain.length; mIdx++) {
        const model = chain[mIdx];
        lastModelUsed = model;
        if (mIdx > 0) failovers++;

        const maxAttempts = profile.maxRetriesPerModel + 1;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          if (req.signal?.aborted) {
            throw new TaskCancelledError();
          }
          totalAttempts++;
          try {
            const options: Record<string, any> = {
              num_ctx: clampedNumCtx,
              temperature: req.temperature ?? profile.temperature,
            };
            const numPredict = req.numPredict ?? profile.numPredict;
            if (numPredict !== undefined) options.num_predict = numPredict;

            const body: any = {
              model,
              prompt: currentPrompt,
              stream: false,
              keep_alive: req.keepAlive ?? profile.keepAlive,
              options,
            };
            if (req.format) body.format = req.format;
            if (req.images) body.images = req.images;

            this.logger.log(
              `[Pipeline:${req.modelType}] model=${model} priority=${priority} ctx=${clampedNumCtx} attempt=${attempt}/${maxAttempts}`,
            );

            const res = await fetch(LlmService.OLLAMA_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
              signal: buildRequestSignal(effectiveTimeout, req.signal),
            });

            if (!res.ok) {
              const errBody = await res.text().catch(() => res.statusText);
              const err = new Error(`Ollama error (${res.status}) on ${model}: ${errBody}`);
              // Don't waste retries on 404 model missing — fail over immediately
              if (res.status === 404) {
                this.circuitBreaker.recordFailure(model, err.message);
                lastError = err;
                break;
              }
              throw err;
            }

            const data = await res.json();
            lastPromptTokens = data.prompt_eval_count ?? lastPromptTokens;
            lastEvalTokens = data.eval_count ?? 0;

            let output: string = data.response ?? '';
            if (req.transformOutput) {
              output = req.transformOutput(output);
            }
            lastRawOutput = output;

            // Stage 6: Output quality gate
            if (req.validate) {
              const check = req.validate(output);
              if (!check.ok) {
                const reason = check.reason || 'Output failed quality check';
                this.logger.warn(
                  `[Pipeline:${req.modelType}] Validation failed on ${model} (attempt ${attempt}): ${reason}`,
                );
                lastError = new Error(`Validation failed: ${reason}`);
                if (req.buildRetryPrompt) {
                  currentPrompt = req.buildRetryPrompt(req.prompt, reason, output);
                }
                // On validation failure, try escalating to the next stronger model if one exists
                if (attempt < maxAttempts && mIdx === chain.length - 1) {
                  continue;
                }
                break;
              }
            }

            this.circuitBreaker.recordSuccess(model);

            // Stage 7: Cache & telemetry
            if (useCache) {
              this.textCache.set(cacheKey, output);
            }
            const latencyMs = Date.now() - startTime;
            this.telemetry.record({
              timestamp: new Date().toISOString(),
              taskType: req.modelType,
              model,
              endpoint: 'generate',
              priority,
              cacheHit: false,
              attempts: totalAttempts,
              failovers,
              latencyMs,
              promptTokens: lastPromptTokens,
              evalTokens: lastEvalTokens,
              tokensPerSec:
                lastEvalTokens > 0 && latencyMs > 0
                  ? Number(((lastEvalTokens / latencyMs) * 1000).toFixed(1))
                  : undefined,
              ok: true,
            });
            return output;
          } catch (err: any) {
            if (req.signal?.aborted || isTaskCancelledError(err)) {
              throw new TaskCancelledError();
            }
            lastError = err instanceof Error ? err : new Error(String(err));
            this.logger.warn(
              `[Pipeline:${req.modelType}] ${model} attempt ${attempt}/${maxAttempts} failed: ${lastError.message}`,
            );
            if (attempt < maxAttempts) {
              await this.backoff(attempt - 1);
            } else {
              this.circuitBreaker.recordFailure(model, lastError.message);
            }
          }
        }
      }

      const latencyMs = Date.now() - startTime;
      this.telemetry.record({
        timestamp: new Date().toISOString(),
        taskType: req.modelType,
        model: lastModelUsed,
        endpoint: 'generate',
        priority,
        cacheHit: false,
        attempts: totalAttempts,
        failovers,
        latencyMs,
        promptTokens: lastPromptTokens,
        evalTokens: lastEvalTokens,
        ok: false,
        error: lastError?.message ?? `All models failed for ${req.modelType}`,
      });

      throw lastError ?? new Error(`All models failed for ${req.modelType} (last output len=${lastRawOutput.length})`);
    });
  }

  /**
   * Generates structured JSON through the pipeline with automatic fence stripping,
   * validation, retry repair, and model failover/escalation.
   */
  async generateJson<T = any>(
    req: Omit<OllamaRequest, 'format' | 'validate'>,
    timeoutMs?: number,
  ): Promise<T> {
    const raw = await this.generateText(
      {
        ...req,
        format: 'json',
        validate: (output) => {
          try {
            parseLlmJson<T>(output);
            return { ok: true };
          } catch (e: any) {
            return { ok: false, reason: e.message || 'Invalid JSON output' };
          }
        },
        buildRetryPrompt: (original, reason) =>
          `${original}\n\nCRITICAL: Your previous output was not valid JSON (${reason}). Respond ONLY with a valid JSON object or array, with no markdown fences or extra prose.`,
      },
      timeoutMs,
    );

    return parseLlmJson<T>(raw);
  }

  /** Generates a dense vector embedding via the cached, rate-limited EMBEDDING pipeline. */
  async embedText(text: string, options: EmbedOptions = {}): Promise<number[]> {
    const cleaned = (text || '').trim();
    if (!cleaned) {
      throw new Error('Cannot embed empty text');
    }

    const startTime = Date.now();
    const profile = ModelRouter.getProfile('EMBEDDING');
    const priority = options.priority ?? profile.defaultPriority;
    const cacheKey = this.sha256(`embed::${cleaned}`);

    if (!options.skipCache) {
      const cached = this.embeddingCache.get(cacheKey);
      if (cached) {
        this.telemetry.record({
          timestamp: new Date().toISOString(),
          taskType: 'EMBEDDING',
          model: 'cache',
          endpoint: 'embeddings',
          priority,
          cacheHit: true,
          attempts: 0,
          failovers: 0,
          latencyMs: Date.now() - startTime,
          ok: true,
        });
        return cached;
      }
    }

    const { chain } = await this.resolveHealthyChain('EMBEDDING', options.modelParam);
    const model = chain[0] ?? 'nomic-embed-text';

    return this.embedSemaphore.run(priority, async () => {
      let attempts = 0;
      let lastError: Error | null = null;
      const maxAttempts = profile.maxRetriesPerModel + 1;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (options.signal?.aborted) {
          throw new TaskCancelledError();
        }
        attempts++;
        try {
          const res = await fetch(LlmService.EMBEDDING_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              prompt: cleaned,
              keep_alive: profile.keepAlive,
            }),
            signal: buildRequestSignal(profile.timeoutMs, options.signal),
          });

          if (!res.ok) {
            throw new Error(`Ollama embeddings error (${res.status}): ${res.statusText}`);
          }

          const data = await res.json();
          if (!Array.isArray(data?.embedding) || data.embedding.length === 0) {
            throw new Error('Ollama returned empty embedding vector');
          }

          this.circuitBreaker.recordSuccess(model);
          this.embeddingCache.set(cacheKey, data.embedding);
          this.telemetry.record({
            timestamp: new Date().toISOString(),
            taskType: 'EMBEDDING',
            model,
            endpoint: 'embeddings',
            priority,
            cacheHit: false,
            attempts,
            failovers: 0,
            latencyMs: Date.now() - startTime,
            ok: true,
          });
          return data.embedding;
        } catch (err: any) {
          if (options.signal?.aborted || isTaskCancelledError(err)) {
            throw new TaskCancelledError();
          }
          lastError = err instanceof Error ? err : new Error(String(err));
          if (attempt < maxAttempts) {
            await this.backoff(attempt - 1);
          } else {
            this.circuitBreaker.recordFailure(model, lastError.message);
          }
        }
      }

      this.telemetry.record({
        timestamp: new Date().toISOString(),
        taskType: 'EMBEDDING',
        model,
        endpoint: 'embeddings',
        priority,
        cacheHit: false,
        attempts,
        failovers: 0,
        latencyMs: Date.now() - startTime,
        ok: false,
        error: lastError?.message,
      });
      throw lastError ?? new Error('Failed to generate embedding');
    });
  }

  /**
   * Streams token-by-token generation to an Express SSE Response with automatic
   * model failover before the first chunk is written and GPU concurrency gating.
   */
  async streamToResponse(
    req: OllamaRequest,
    res: Response,
    timeoutMs?: number,
  ): Promise<void> {
    const startTime = Date.now();
    const profile = ModelRouter.getProfile(req.modelType);
    const priority = req.priority ?? profile.defaultPriority;
    const effectiveTimeout = timeoutMs ?? profile.timeoutMs;
    const { chain } = await this.resolveHealthyChain(req.modelType, req.modelParam);

    if (chain.length === 0) {
      res.write(`data: ${JSON.stringify({ type: 'error', text: 'No model available.' })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      return;
    }

    await this.heavySemaphore.run(priority, async () => {
      let generateResponse: globalThis.Response | null = null;
      let selectedModel = chain[0];
      let failovers = 0;

      for (let i = 0; i < chain.length; i++) {
        selectedModel = chain[i];
        if (i > 0) failovers++;
        try {
          const options: Record<string, any> = {
            num_ctx: req.numCtx ?? profile.numCtx,
            temperature: req.temperature ?? profile.temperature,
          };
          const numPredict = req.numPredict ?? profile.numPredict;
          if (numPredict !== undefined) options.num_predict = numPredict;

          this.logger.log(`[streamToResponse:${req.modelType}] model=${selectedModel} ctx=${options.num_ctx}`);
          const attemptRes = await fetch(LlmService.OLLAMA_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: selectedModel,
              prompt: req.prompt,
              stream: true,
              keep_alive: req.keepAlive ?? profile.keepAlive,
              options,
            }),
            signal: AbortSignal.timeout(effectiveTimeout),
          });

          if (!attemptRes.ok) {
            const errText = await attemptRes.text().catch(() => attemptRes.statusText);
            this.circuitBreaker.recordFailure(selectedModel, errText);
            continue;
          }

          generateResponse = attemptRes;
          break;
        } catch (err: any) {
          this.circuitBreaker.recordFailure(selectedModel, err.message);
          this.logger.warn(`[streamToResponse] ${selectedModel} failed: ${err.message}`);
        }
      }

      if (!generateResponse || !generateResponse.body) {
        this.telemetry.record({
          timestamp: new Date().toISOString(),
          taskType: req.modelType,
          model: selectedModel,
          endpoint: 'stream',
          priority,
          cacheHit: false,
          attempts: failovers + 1,
          failovers,
          latencyMs: Date.now() - startTime,
          ok: false,
          error: 'All candidate models unreachable',
        });
        res.write(`data: ${JSON.stringify({ type: 'error', text: 'Model unreachable. Please try again.' })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        return;
      }

      const reader = generateResponse.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let evalTokens = 0;

      try {
        while (true) {
          let result: ReadableStreamReadResult<Uint8Array>;
          try {
            result = await reader.read();
          } catch (streamErr: any) {
            this.logger.warn(`[streamToResponse] Stream ended unexpectedly: ${streamErr.message}`);
            break;
          }
          if (result.done) break;

          buffer += decoder.decode(result.value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const data = JSON.parse(line);
              if (data.response) {
                res.write(`data: ${JSON.stringify({ type: 'text', text: data.response })}\n\n`);
              }
              if (typeof data.eval_count === 'number') {
                evalTokens = data.eval_count;
              }
            } catch {
              // Ignore malformed JSON chunks
            }
          }
        }
        this.circuitBreaker.recordSuccess(selectedModel);
      } finally {
        reader.releaseLock();
        const latencyMs = Date.now() - startTime;
        this.telemetry.record({
          timestamp: new Date().toISOString(),
          taskType: req.modelType,
          model: selectedModel,
          endpoint: 'stream',
          priority,
          cacheHit: false,
          attempts: failovers + 1,
          failovers,
          latencyMs,
          evalTokens,
          tokensPerSec:
            evalTokens > 0 && latencyMs > 0
              ? Number(((evalTokens / latencyMs) * 1000).toFixed(1))
              : undefined,
          ok: true,
        });
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      }
    });
  }

  /**
   * Fully autonomous Agentic Loop using Ollama's /api/chat with native tool calling,
   * high-priority GPU gating (released during tool execution to prevent deadlocks),
   * automatic failover across candidate models, and source citation extraction.
   */
  async chatWithTools(
    modelType: TaskCategory,
    modelParam: string | undefined,
    messages: ChatMessage[],
    res: Response,
    userId: string,
    callbacks: AgentLoopCallbacks = {},
  ): Promise<string> {
    const startTime = Date.now();
    const { profile, chain } = await this.resolveHealthyChain(modelType, modelParam);
    const tools = this.toolRegistry.getOllamaToolsForUser(userId);

    this.logger.log(
      `[AgentLoop] Starting for user [${userId}] chain=[${chain.join(' -> ')}] tools=${tools.length}`,
    );

    let loopCount = 0;
    let totalFailovers = 0;
    let activeModel = chain[0] ?? 'llama3.1';
    const collectedSources = new Set<string>();

    while (loopCount < LlmService.MAX_AGENT_LOOPS) {
      loopCount++;
      this.logger.log(`[AgentLoop] Iteration ${loopCount}/${LlmService.MAX_AGENT_LOOPS}`);

      const { message: assistantMessage, usedModel, failovers } = await this.heavySemaphore.run(
        'high',
        async () => {
          let lastErr: Error | null = null;
          for (let i = 0; i < chain.length; i++) {
            const candidate = chain[i];
            try {
              const chatResponse = await fetch(LlmService.OLLAMA_CHAT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  model: candidate,
                  messages,
                  tools: tools.length > 0 ? tools : undefined,
                  stream: false,
                  keep_alive: profile.keepAlive,
                  options: {
                    num_ctx: profile.numCtx,
                    temperature: profile.temperature,
                  },
                }),
                signal: AbortSignal.timeout(profile.timeoutMs),
              });

              if (!chatResponse.ok) {
                throw new Error(`Ollama chat error (${chatResponse.status}): ${chatResponse.statusText}`);
              }

              const data = await chatResponse.json();
              this.circuitBreaker.recordSuccess(candidate);
              return { message: data.message, usedModel: candidate, failovers: i };
            } catch (err: any) {
              lastErr = err instanceof Error ? err : new Error(String(err));
              this.circuitBreaker.recordFailure(candidate, lastErr.message);
              this.logger.warn(`[AgentLoop] Candidate ${candidate} failed: ${lastErr.message}`);
            }
          }
          throw lastErr ?? new Error('All chat models failed');
        },
      );

      activeModel = usedModel;
      totalFailovers += failovers;
      messages.push(assistantMessage);

      const hasToolCalls =
        assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0;

      if (hasToolCalls) {
        // Execute tools outside heavySemaphore so nested LLM/embedding calls never deadlock
        for (const toolCall of assistantMessage.tool_calls) {
          const functionName: string = toolCall.function.name;
          const args: Record<string, any> = toolCall.function.arguments ?? {};

          if (callbacks.onToolCall) callbacks.onToolCall(functionName, args);

          const result = await this.toolRegistry.executeToolForUser(
            functionName,
            args,
            userId,
            this,
          );

          this.extractSourcesFromTool(functionName, args, result, collectedSources);
          if (callbacks.onToolResult) callbacks.onToolResult(functionName, result);

          messages.push({ role: 'tool', content: result });
        }
      } else {
        if (collectedSources.size > 0 && callbacks.onSources) {
          callbacks.onSources(Array.from(collectedSources));
        }

        const finalText =
          assistantMessage.content ||
          'I was unable to formulate a response. Please try rephrasing your question.';

        res.write(`data: ${JSON.stringify({ type: 'text', text: finalText })}\n\n`);
        this.telemetry.record({
          timestamp: new Date().toISOString(),
          taskType: modelType,
          model: activeModel,
          endpoint: 'chat',
          priority: 'high',
          cacheHit: false,
          attempts: loopCount,
          failovers: totalFailovers,
          latencyMs: Date.now() - startTime,
          ok: true,
        });
        this.logger.log(`[AgentLoop] Completed after ${loopCount} iteration(s) using ${activeModel}.`);
        return finalText;
      }
    }

    if (collectedSources.size > 0 && callbacks.onSources) {
      callbacks.onSources(Array.from(collectedSources));
    }

    const fallbackText =
      '\n\n[Agent reached its reasoning limit. Please try a simpler query or check tool availability.]';
    res.write(`data: ${JSON.stringify({ type: 'text', text: fallbackText })}\n\n`);
    this.telemetry.record({
      timestamp: new Date().toISOString(),
      taskType: modelType,
      model: activeModel,
      endpoint: 'chat',
      priority: 'high',
      cacheHit: false,
      attempts: loopCount,
      failovers: totalFailovers,
      latencyMs: Date.now() - startTime,
      ok: false,
      error: 'Hit max agent loop limit',
    });
    return fallbackText;
  }

  /** Returns live pipeline inventory, circuit states, concurrency queues, caches, and telemetry. */
  async getPipelineStatus() {
    const inventory = await ModelRouter.getInventorySnapshot(true);
    return {
      ollamaBaseUrl: ModelRouter.getBaseUrl(),
      ollamaReachable: inventory.installed.length > 0,
      installedModels: inventory.installed,
      warmModels: inventory.warm,
      circuits: this.circuitBreaker.getSnapshot(),
      concurrency: {
        heavy: this.heavySemaphore.getStats(),
        embedding: this.embedSemaphore.getStats(),
      },
      caches: {
        textEntries: this.textCache.size,
        embeddingEntries: this.embeddingCache.size,
      },
      routingMatrix: {
        REASONING: ModelRouter.getProfile('REASONING'),
        CODING: ModelRouter.getProfile('CODING'),
        DRAFTING: ModelRouter.getProfile('DRAFTING'),
        EXTRACTION: ModelRouter.getProfile('EXTRACTION'),
        SUMMARIZATION: ModelRouter.getProfile('SUMMARIZATION'),
        TRANSLATION: ModelRouter.getProfile('TRANSLATION'),
        FORMATTING: ModelRouter.getProfile('FORMATTING'),
        VISION: ModelRouter.getProfile('VISION'),
        EMBEDDING: ModelRouter.getProfile('EMBEDDING'),
      },
      telemetry: this.telemetry.getSnapshot(),
    };
  }

  private async resolveHealthyChain(
    taskCategory: TaskCategory,
    modelParam?: string,
  ): Promise<{ profile: TaskProfile; chain: string[]; warmMatch: string | null }> {
    const { profile, chain, warmMatch } = await ModelRouter.resolveChain(taskCategory, modelParam);
    const healthy = chain.filter((m) => this.circuitBreaker.canExecute(m));
    // If all circuits are OPEN, allow probing the primary chain to avoid permanent deadlock
    return {
      profile,
      chain: healthy.length > 0 ? healthy : chain,
      warmMatch,
    };
  }

  private buildTextCacheKey(req: OllamaRequest, profile: TaskProfile): string {
    return this.sha256(
      JSON.stringify({
        task: req.modelType,
        model: req.modelParam ?? 'auto',
        format: req.format ?? 'text',
        numCtx: req.numCtx ?? profile.numCtx,
        prompt: req.prompt,
      }),
    );
  }

  private sha256(input: string): string {
    return createHash('sha256').update(input).digest('hex');
  }

  private backoff(retryIndex: number): Promise<void> {
    const delayMs = 300 * Math.pow(2, retryIndex) + Math.floor(Math.random() * 150);
    return new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  private extractSourcesFromTool(
    toolName: string,
    args: Record<string, any>,
    result: string,
    sources: Set<string>,
  ): void {
    if (toolName === 'web_scrape' && typeof args?.url === 'string' && args.url.startsWith('http')) {
      sources.add(args.url);
    }

    if (toolName === 'web_search') {
      try {
        const parsed = JSON.parse(result);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item?.url === 'string' && item.url.startsWith('http')) {
              sources.add(item.url);
            }
          }
        }
      } catch {
        // Ignore non-JSON tool messages
      }
    }

    if (toolName === 'knowledge_graph_search') {
      const matches = result.matchAll(/Source URL:\s*(https?:\/\/[^\s\n]+)/g);
      for (const match of matches) {
        if (match[1]) sources.add(match[1]);
      }
    }
  }
}
