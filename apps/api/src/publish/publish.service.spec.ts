import { PublishService } from './publish.service';

describe('PublishService', () => {
  let service: PublishService;
  let prisma: any;
  let llmService: any;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ preferences: 'Prefer concrete engineering trade-offs.' }),
      },
      artifact: { findMany: jest.fn().mockResolvedValue([]) },
      topic: { findMany: jest.fn().mockResolvedValue([]) },
    };
    llmService = {
      streamToResponse: jest.fn().mockResolvedValue(undefined),
    };
    service = new PublishService(prisma, llmService);
  });

  it('deduplicates artifacts across topics and includes both summary and key details', async () => {
    const sharedArtifact = {
      id: 'art-shared',
      title: 'System Design for Beginners',
      sourceUrl: 'https://youtube.com/watch?v=abc',
      summary: { text: 'Covers load balancers, caching, and queues.' },
      content: 'Application load balancers operate at Layer 7 while network load balancers operate at Layer 4.',
    };

    prisma.topic.findMany.mockResolvedValue([
      { id: 't1', name: 'Scalability', artifacts: [sharedArtifact] },
      { id: 't2', name: 'Distributed Systems', artifacts: [sharedArtifact] },
    ]);

    const context = await service.getKnowledgeContext('user-1', ['t1', 't2'], []);

    expect(context.match(/System Design for Beginners/g)).toHaveLength(1);
    expect(context).toContain('Covers load balancers, caching, and queues.');
    expect(context).toContain('Layer 7');
  });

  it('passes user preferences and larger context/predict budget into streamToResponse', async () => {
    const res = { writableEnded: true } as any;
    await service.streamPublish(
      'user-1',
      [],
      [],
      (ctx, prefs) => `CTX=${ctx.length}|PREFS=${prefs}`,
      res,
    );

    const callArg = llmService.streamToResponse.mock.calls[0][0];
    expect(callArg.prompt).toContain('Prefer concrete engineering trade-offs.');
    expect(callArg.numCtx).toBe(10240);
    expect(callArg.numPredict).toBe(2560);
  });
});

