import { KnowledgeGraphTool } from './knowledge-graph.tool';

describe('KnowledgeGraphTool', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs hybrid RRF query and includes formatted Source URLs', async () => {
    const queryRaw = jest.fn().mockResolvedValue([
      {
        id: 'chunk-1',
        title: 'System Design for Beginners',
        sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
        content: 'Load balancers distribute incoming traffic evenly across backend server pools.',
        rrf_score: 0.032,
      },
    ]);

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
    } as any);

    const tool = new KnowledgeGraphTool({ $queryRaw: queryRaw }, 'user-1');
    const output = await tool.execute({ query: 'load balancer' });

    expect(queryRaw).toHaveBeenCalledTimes(1);
    const sqlStrings = queryRaw.mock.calls[0][0].join(' ');
    expect(sqlStrings).toContain('vector_ranked');
    expect(sqlStrings).toContain('keyword_ranked');
    expect(sqlStrings).toContain('c_inner."userId"');
    expect(output).toContain('System Design for Beginners');
    expect(output).toContain('Source URL: https://www.youtube.com/watch?v=lFeYU31TnQ8');
  });

  it('falls back to keyword search when embedding service is unreachable', async () => {
    const queryRaw = jest.fn().mockResolvedValue([
      {
        id: 'chunk-2',
        title: 'Redis Caching Notes',
        sourceUrl: null,
        content: 'Redis provides sub-millisecond in-memory caching for hot queries.',
      },
    ]);

    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Ollama offline'));

    const tool = new KnowledgeGraphTool({ $queryRaw: queryRaw }, 'user-1');
    const output = await tool.execute({ query: 'Redis caching' });

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(output).toContain('Redis Caching Notes');
  });
});

