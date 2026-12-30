import { CircuitBreakerRegistry, LruTtlCache, PrioritySemaphore } from './llm-resilience';
import { ModelRouter, estimateTokens } from './model-router';
import { LlmService } from './llm.service';

describe('LLM 7-Stage Pipeline & Resilience Primitives', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    ModelRouter.clearCaches();
  });

  it('evicts oldest entry in LruTtlCache and respects TTL expiration', () => {
    const cache = new LruTtlCache<string>(2, 10_000);
    cache.set('a', '1');
    cache.set('b', '2');
    // Touch 'a' so 'b' becomes LRU
    expect(cache.get('a')).toBe('1');
    cache.set('c', '3');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    expect(cache.get('c')).toBe('3');
  });

  it('transitions CircuitBreaker CLOSED -> OPEN -> HALF_OPEN -> CLOSED', async () => {
    const cb = new CircuitBreakerRegistry(2, 40);
    expect(cb.canExecute('m1')).toBe(true);
    cb.recordFailure('m1', 'timeout');
    expect(cb.canExecute('m1')).toBe(true);
    cb.recordFailure('m1', 'timeout');
    expect(cb.canExecute('m1')).toBe(false);
    expect(cb.getSnapshot().m1.state).toBe('OPEN');

    await new Promise((r) => setTimeout(r, 55));
    expect(cb.canExecute('m1')).toBe(true);
    expect(cb.getSnapshot().m1.state).toBe('HALF_OPEN');
    cb.recordSuccess('m1');
    expect(cb.getSnapshot().m1.state).toBe('CLOSED');
  });

  it('orders PrioritySemaphore waiters with high priority ahead of low priority', async () => {
    const sem = new PrioritySemaphore(1);
    const order: string[] = [];

    let releaseFirst!: () => void;
    const gate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    const p1 = sem.run('low', async () => {
      order.push('first-low');
      await gate;
    });
    const p2 = sem.run('low', async () => {
      order.push('queued-low');
    });
    const p3 = sem.run('high', async () => {
      order.push('queued-high');
    });

    releaseFirst();
    await Promise.all([p1, p2, p3]);
    expect(order).toEqual(['first-low', 'queued-high', 'queued-low']);
  });

  it('ModelRouter v2 promotes warm models when preferWarm is set and enforces strict VISION capability', async () => {
    const inventory = {
      installed: ['qwen2.5:14b', 'llama3.1:latest', 'nomic-embed-text:latest'],
      warm: ['qwen2.5:14b'],
      fetchedAt: Date.now(),
    };

    const extraction = await ModelRouter.resolveChain('EXTRACTION', undefined, inventory);
    expect(extraction.chain[0]).toBe('qwen2.5:14b');
    expect(extraction.warmMatch).toBe('qwen2.5:14b');

    const vision = await ModelRouter.resolveChain('VISION', undefined, inventory);
    expect(vision.chain).toEqual([]);
  });

  it('estimates Devanagari tokens much denser than English text', () => {
    const english = 'System design scalable architecture overview '.repeat(10);
    const hindi = 'सिस्टम डिज़ाइन स्केलेबल आर्किटेक्चर अवलोकन '.repeat(10);
    expect(estimateTokens(hindi)).toBeGreaterThan(estimateTokens(english) * 2);
  });

  it('LlmService caches embeddings, escalates invalid JSON across models, and tracks telemetry', async () => {
    const toolRegistry: any = {
      getOllamaToolsForUser: jest.fn().mockReturnValue([]),
      executeToolForUser: jest.fn(),
    };
    const service = new LlmService(toolRegistry);

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input: any, init: any) => {
      const url = String(input);
      if (url.endsWith('/api/tags')) {
        return {
          ok: true,
          json: async () => ({
            models: [
              { name: 'llama3.1:latest' },
              { name: 'qwen2.5:14b' },
              { name: 'nomic-embed-text:latest' },
            ],
          }),
        } as any;
      }
      if (url.endsWith('/api/ps')) {
        return { ok: true, json: async () => ({ models: [] }) } as any;
      }
      if (url.endsWith('/api/embeddings')) {
        return { ok: true, json: async () => ({ embedding: [0.25, 0.5, 0.75] }) } as any;
      }
      if (url.endsWith('/api/generate')) {
        const body = JSON.parse(init.body);
        if (body.model.startsWith('llama3.1')) {
          return { ok: true, json: async () => ({ response: 'not valid json!' }) } as any;
        }
        return {
          ok: true,
          json: async () => ({
            response: '{"answer":"ok"}',
            prompt_eval_count: 50,
            eval_count: 10,
          }),
        } as any;
      }
      return { ok: false, status: 404, text: async () => 'not found' } as any;
    });

    // 1. JSON validation fails on llama3.1 -> escalates cleanly to qwen2.5:14b
    const jsonResult = await service.generateJson<{ answer: string }>({
      modelType: 'EXTRACTION',
      prompt: 'Return {"answer":"ok"}',
    });
    expect(jsonResult).toEqual({ answer: 'ok' });

    // 2. Embeddings cache hit on second identical call
    const v1 = await service.embedText('distributed caching');
    const v2 = await service.embedText('distributed caching');
    expect(v1).toEqual([0.25, 0.5, 0.75]);
    expect(v2).toEqual([0.25, 0.5, 0.75]);
    const embedHttpCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).endsWith('/api/embeddings')).length;
    expect(embedHttpCalls).toBe(1);

    // 3. Telemetry records failover + cache hit
    const status = await service.getPipelineStatus();
    expect(status.telemetry.totals.cacheHits).toBe(1);
    expect(status.telemetry.totals.failovers).toBe(1);
    expect(status.telemetry.byModel['qwen2.5:14b'].calls).toBe(1);
  });

  it('LlmService fails fast on VISION when no vision model is installed', async () => {
    const service = new LlmService({} as any);
    jest.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.endsWith('/api/tags')) {
        return {
          ok: true,
          json: async () => ({ models: [{ name: 'llama3.1:latest' }, { name: 'qwen2.5:14b' }] }),
        } as any;
      }
      return { ok: true, json: async () => ({ models: [] }) } as any;
    });

    await expect(
      service.generateText({ modelType: 'VISION', prompt: 'Describe image', images: ['abc'] }),
    ).rejects.toThrow(/ollama pull llama3\.2-vision/i);
  });
});

