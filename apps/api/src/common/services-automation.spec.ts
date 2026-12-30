import { DiscoveryService } from '../discovery/discovery.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { LearnCronService } from '../learn/learn.cron.service';
import { VisualsService } from '../visuals/visuals.service';
import { CreateService } from '../create/create.service';

describe('Automated Services & Pipelines', () => {
  it('DiscoveryService orders summaries chronologically, excludes prior titles, uses generateJson, and avoids dead Unsplash URLs', async () => {
    const prisma: any = {
      recommendation: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ title: 'Old Topic' }]),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'rec-1', ...data })),
      },
      topic: {
        findMany: jest.fn().mockResolvedValue([{ name: 'System Design', _count: { artifacts: 3 } }]),
      },
      summary: {
        findMany: jest.fn().mockResolvedValue([{ text: 'Recent summary on load balancers.' }]),
      },
    };
    const queue: any = { add: jest.fn() };
    const webSearch: any = { search: jest.fn() };
    const llmService: any = {
      generateJson: jest.fn().mockResolvedValue({
        recommendations: [
          {
            title: 'Consistent Hashing',
            description: 'Distribute cache keys cleanly.',
            reasoning: 'Connects load balancers and caching.',
            type: 'CONCEPT',
          },
        ],
      }),
    };

    const service = new DiscoveryService(prisma, queue, webSearch, llmService);
    const recs = await service.getFeed('user-1');

    expect(prisma.summary.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { artifact: { createdAt: 'desc' } },
      }),
    );
    expect(llmService.generateJson).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('Old Topic'),
        numCtx: 8192,
        priority: 'high',
      }),
    );
    expect(recs).toHaveLength(1);
    expect(recs[0].imageUrl).toBeNull();
  });

  it('DiscoveryService.exploreRecommendation falls back cleanly to TEXT artifact when search yields no scrapable page', async () => {
    const prisma: any = {
      recommendation: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rec-1',
          userId: 'user-1',
          title: 'Consistent Hashing',
          description: 'A hashing scheme for distributed caches.',
          reasoning: 'Important for distributed caching.',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      artifact: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'art-1', ...data })),
      },
    };
    const queue: any = { add: jest.fn() };
    const webSearch: any = { search: jest.fn().mockRejectedValue(new Error('DDG timeout')) };
    const llmService: any = { generateText: jest.fn() };

    const service = new DiscoveryService(prisma, queue, webSearch, llmService);
    const artifact = await service.exploreRecommendation('user-1', 'rec-1');

    expect(artifact.type).toBe('TEXT');
    expect(artifact.content).toContain('A hashing scheme for distributed caches.');
    expect(queue.add).toHaveBeenCalledWith(
      'process-artifact',
      expect.objectContaining({
        artifactId: 'art-1',
        userId: 'user-1',
        artifactTitle: 'Consistent Hashing',
      }),
      expect.any(Object),
    );
  });

  it('LearnCronService picks topics with indexed chunks, uses generateJson low priority, avoids duplicate questions', async () => {
    const prisma: any = {
      flashcard: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'fc-1' }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 'user-1' }]),
      },
      topic: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'top-1',
            name: 'System Design',
            artifacts: [
              {
                id: 'art-1',
                title: 'System Design for Beginners',
                chunks: [{ text: 'API gateways handle authentication, rate limiting, and routing.' }],
                flashcards: [{ question: 'What is horizontal scaling?' }],
              },
            ],
          },
        ]),
      },
    };
    const llmService: any = {
      generateJson: jest.fn().mockResolvedValue({
        question: 'What responsibilities does an API gateway handle?',
        answer: 'Authentication, rate limiting, and request routing.',
      }),
    };

    const cron = new LearnCronService(prisma, llmService);
    await cron.handleDailySpacedRepetition();

    expect(llmService.generateJson).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('What is horizontal scaling?'),
        numCtx: 6144,
        priority: 'low',
      }),
    );
    expect(prisma.flashcard.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        artifactId: 'art-1',
        userId: 'user-1',
      }),
    });
  });

  it('KnowledgeService.generateInsights skips empty graphs cleanly', async () => {
    const prisma: any = {
      artifact: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const llmService: any = { generateJson: jest.fn() };

    const service = new KnowledgeService(prisma, llmService);
    const res = await service.generateInsights('user-1');

    expect(res).toEqual([]);
    expect(llmService.generateJson).not.toHaveBeenCalled();
  });

  it('VisualsService uses full excerpt and GPU-tuned context for diagrams', async () => {
    const llmService: any = {
      generateText: jest.fn().mockResolvedValue('```mermaid\nmindmap\n  root((System Design))\n    Scaling\n```'),
    };
    const visuals = new VisualsService(llmService);
    const longText = 'BEGIN '.repeat(1000) + 'MIDDLE '.repeat(1000) + 'END_MARKER '.repeat(500);

    const diagram = await visuals.generateDiagram(longText, 'mindmap');

    expect(llmService.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        numCtx: 8192,
        priority: 'high',
        prompt: expect.stringContaining('END_MARKER'),
      }),
    );
    expect(diagram.startsWith('mindmap')).toBe(true);
  });

  it('CreateService routes proofreading through LlmService with high priority and GPU-tuned context', async () => {
    const prisma: any = {};
    const llmService: any = {
      generateText: jest.fn().mockResolvedValue('<p>Polished draft.</p>'),
    };
    const createService = new CreateService(prisma, llmService);

    const proofread = await createService.proofreadDocument('<p>Polished drft.</p>');
    expect(proofread).toBe('<p>Polished draft.</p>');
    expect(llmService.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        modelType: 'DRAFTING',
        numCtx: 10240,
        numPredict: 4096,
        priority: 'high',
      }),
    );
  });
});
