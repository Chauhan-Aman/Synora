import { KnowledgeService } from './knowledge.service';

describe('KnowledgeService graph & cleanup', () => {
  let service: KnowledgeService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      artifact: {
        findMany: jest.fn(),
        count: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      collection: {
        findFirst: jest.fn(),
        delete: jest.fn().mockResolvedValue({}),
      },
      insight: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      topic: {
        findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(4),
        delete: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
        update: jest.fn().mockResolvedValue({}),
      },
      entity: {
        findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(3),
        delete: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      $queryRaw: jest.fn(),
    };
    service = new KnowledgeService(prisma, {} as any);
  });

  it('returns graph nodes with degrees, semantic links, and filters sharedOnly when requested', async () => {
    prisma.artifact.findMany.mockResolvedValue([
      {
        id: 'doc-1',
        title: 'Quantum Computing',
        sourceUrl: null,
        summary: { text: 'Quantum summary' },
        topics: [
          { id: 't-shared', name: 'Quantum Algorithms' },
          { id: 't-leaf', name: 'Unique Leaf Topic' },
        ],
        entities: [{ id: 'e-shared', name: 'IBM', type: 'ORGANIZATION' }],
      },
      {
        id: 'doc-2',
        title: 'Quantum Graph Coloring',
        sourceUrl: null,
        summary: { text: 'Graph summary' },
        topics: [{ id: 't-shared', name: 'Quantum Algorithms' }],
        entities: [
          { id: 'e-shared', name: 'IBM', type: 'ORGANIZATION' },
          { id: 'e-leaf', name: 'AlexNet', type: 'TECHNOLOGY' },
        ],
      },
    ]);
    prisma.$queryRaw.mockResolvedValue([
      { source: 'doc-1', target: 'doc-2', similarity: 0.8612 },
    ]);

    const full = await service.getGraph('user-1');
    expect(full.meta).toMatchObject({
      totalArtifacts: 2,
      totalTopics: 2,
      totalEntities: 2,
      sharedTopics: 1,
      sharedEntities: 1,
      semanticLinks: 1,
      orphanTopics: 4,
      orphanEntities: 3,
    });
    expect(full.links).toContainEqual({
      source: 'doc-1',
      target: 'doc-2',
      kind: 'semantic',
      similarity: 0.861,
    });

    const shared = await service.getGraph('user-1', { sharedOnly: true });
    expect(shared.nodes.map((n) => n.id)).toEqual(
      expect.arrayContaining(['doc-1', 'doc-2', 't-shared', 'e-shared']),
    );
    expect(shared.nodes.map((n) => n.id)).not.toContain('t-leaf');
    expect(shared.nodes.map((n) => n.id)).not.toContain('e-leaf');
  });

  it('cleans noise nodes, merges duplicates/aliases within user, and prunes orphans', async () => {
    prisma.topic.findMany.mockResolvedValue([
      { id: 't-bad', name: 'Captcha Challenge', artifacts: [{ id: 'doc-1' }] },
      { id: 't-1', name: 'Machine Learning', artifacts: [{ id: 'doc-1' }, { id: 'doc-2' }] },
      { id: 't-2', name: 'machine   learning', artifacts: [{ id: 'doc-3' }] },
    ]);
    prisma.entity.findMany.mockResolvedValue([
      { id: 'e-bad-type', name: 'Bigg Boss', type: 'TV SHOW', artifacts: [{ id: 'doc-1' }] },
      { id: 'e-bad-name', name: 'K', type: 'CONCEPT', artifacts: [{ id: 'doc-1' }] },
      { id: 'e-aws-1', name: 'AWS', type: 'TECHNOLOGY', artifacts: [{ id: 'doc-1' }] },
      { id: 'e-aws-2', name: 'Amazon Web Services', type: 'ORGANIZATION', artifacts: [{ id: 'doc-2' }] },
    ]);
    prisma.topic.count.mockResolvedValue(1);
    prisma.entity.count.mockResolvedValue(1);

    const summary = await service.cleanupGraph('user-1');

    expect(summary).toEqual({
      deletedOrphanTopics: 2,
      deletedOrphanEntities: 1,
      deletedNoiseTopics: 1,
      deletedNoiseEntities: 2,
      mergedTopics: 1,
      mergedEntities: 1,
      remainingTopics: 1,
      remainingEntities: 1,
    });
    expect(prisma.topic.delete).toHaveBeenCalledWith({ where: { id: 't-bad' } });
    expect(prisma.topic.delete).toHaveBeenCalledWith({ where: { id: 't-2' } });
    expect(prisma.topic.update).toHaveBeenCalledWith({
      where: { id: 't-1' },
      data: { artifacts: { connect: [{ id: 'doc-3' }] } },
    });
    expect(prisma.entity.delete).toHaveBeenCalledWith({ where: { id: 'e-bad-type' } });
    expect(prisma.entity.delete).toHaveBeenCalledWith({ where: { id: 'e-bad-name' } });
    expect(prisma.entity.delete).toHaveBeenCalledWith({ where: { id: 'e-aws-2' } });
    expect(prisma.entity.update).toHaveBeenCalledWith({
      where: { id: 'e-aws-1' },
      data: { artifacts: { connect: [{ id: 'doc-2' }] } },
    });
  });

  it('deletes collection only when deleteArtifacts is false, and cascades artifacts + orphans when true', async () => {
    prisma.collection.findFirst.mockResolvedValueOnce({
      id: 'col-1',
      name: 'System Design',
      artifacts: [{ id: 'doc-1' }, { id: 'doc-2' }],
    });

    const folderOnly = await service.deleteCollection('user-1', 'col-1', false);
    expect(folderOnly).toEqual({
      success: true,
      collectionId: 'col-1',
      name: 'System Design',
      deletedArtifacts: 0,
      deletedOrphanTopics: 0,
      deletedOrphanEntities: 0,
    });
    expect(prisma.artifact.deleteMany).not.toHaveBeenCalled();
    expect(prisma.collection.delete).toHaveBeenCalledWith({ where: { id: 'col-1' } });

    prisma.collection.findFirst.mockResolvedValueOnce({
      id: 'col-2',
      name: 'DSA',
      artifacts: [{ id: 'doc-3' }, { id: 'doc-4' }],
    });

    const fullDelete = await service.deleteCollection('user-1', 'col-2', true);
    expect(fullDelete).toEqual({
      success: true,
      collectionId: 'col-2',
      name: 'DSA',
      deletedArtifacts: 2,
      deletedOrphanTopics: 2,
      deletedOrphanEntities: 1,
    });
    expect(prisma.artifact.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['doc-3', 'doc-4'] }, userId: 'user-1' },
    });
    expect(prisma.topic.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', artifacts: { none: {} } },
    });

    prisma.collection.findFirst.mockResolvedValueOnce(null);
    await expect(service.deleteCollection('user-1', 'missing', true)).rejects.toThrow('Collection not found');
  });

  it('generates dynamic cluster-grounded insights in append mode and deduplicates titles', async () => {
    const llmService = {
      generateJson: jest.fn().mockResolvedValue({
        insights: [
          {
            type: 'GAP',
            title: 'Existing Insight',
            description: 'Duplicate entry that should be skipped during append.',
            sources: ['Quantum Computing'],
          },
          {
            type: 'GAP',
            title: 'Quantum Error Correction Gap',
            description: 'Connects quantum algorithms with fault-tolerant hardware design.',
            sources: ['Quantum Computing', 'Quantum Graph Coloring'],
          },
          {
            type: 'EVOLUTION',
            title: 'Shift Toward Hybrid Solvers',
            description: 'Notes evolve from classical graph coloring to hybrid quantum methods.',
            sources: ['Quantum Graph Coloring'],
          },
        ],
      }),
    };
    const svc = new KnowledgeService(prisma, llmService as any);

    prisma.artifact.findMany.mockResolvedValue([
      {
        id: 'doc-1',
        title: 'Quantum Computing',
        createdAt: new Date('2026-12-01'),
        summary: { text: 'Quantum algorithms fundamentals.' },
        topics: [{ name: 'Quantum Computing' }],
        entities: [{ name: 'IBM' }],
      },
      {
        id: 'doc-2',
        title: 'Quantum Graph Coloring',
        createdAt: new Date('2026-12-10'),
        summary: { text: 'Hybrid quantum graph coloring techniques.' },
        topics: [{ name: 'Graph Coloring' }],
        entities: [{ name: 'IBM' }],
      },
      {
        id: 'doc-3',
        title: 'Local AI Deployment',
        createdAt: new Date('2026-12-20'),
        summary: { text: 'Running LLMs locally on RTX GPUs.' },
        topics: [{ name: 'Local AI' }],
        entities: [{ name: 'Ollama' }],
      },
    ]);
    prisma.$queryRaw.mockResolvedValue([
      { source: 'doc-1', target: 'doc-2', similarity: 0.86 },
    ]);
    prisma.insight.findMany
      .mockResolvedValueOnce([{ title: 'Existing Insight', type: 'GAP' }])
      .mockResolvedValueOnce([]);

    await svc.generateInsights('user-1', { mode: 'append' });

    const callArg = llmService.generateJson.mock.calls[0][0];
    expect(callArg.prompt).toContain('VERIFIED SEMANTICALLY RELATED PAIRS');
    expect(callArg.prompt).toContain('DO NOT force a fake "CONFLICT"');
    expect(callArg.prompt).toContain('Existing Insight');
    expect(prisma.insight.deleteMany).not.toHaveBeenCalled();
    expect(prisma.insight.create).toHaveBeenCalledTimes(2);
  });

  it('auto-generates insights only when enough new summarized docs exist', async () => {
    const svc = new KnowledgeService(prisma, {} as any);
    const spy = jest.spyOn(svc, 'generateInsights').mockResolvedValue([]);

    // Too few docs -> skip
    prisma.artifact.count.mockResolvedValueOnce(2);
    prisma.insight.findMany.mockResolvedValueOnce([]);
    expect(await svc.maybeAutoGenerateInsights('user-1')).toBe(false);
    expect(spy).not.toHaveBeenCalled();

    // 4 docs with 2 new since last insight -> trigger append
    prisma.artifact.count.mockResolvedValueOnce(4).mockResolvedValueOnce(2);
    prisma.insight.findMany.mockResolvedValueOnce([{ createdAt: new Date(Date.now() - 3600_000) }]);
    expect(await svc.maybeAutoGenerateInsights('user-1')).toBe(true);
    expect(spy).toHaveBeenCalledWith('user-1', { mode: 'append' });
  });
});
