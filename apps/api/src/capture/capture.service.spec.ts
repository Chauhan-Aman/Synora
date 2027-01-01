import { CaptureService } from './capture.service';

describe('CaptureService', () => {
  let service: CaptureService;
  let prisma: any;
  let queue: any;
  let llmService: any;

  beforeEach(() => {
    prisma = {
      artifact: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      topic: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
      entity: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    queue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
      getJobs: jest.fn().mockResolvedValue([]),
      getJob: jest.fn(),
    };
    llmService = {
      generateText: jest.fn(),
    };

    service = new CaptureService(prisma, queue, llmService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolves YouTube video title immediately during URL capture', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('youtube.com/oembed')) {
        return {
          ok: true,
          json: async () => ({ title: 'System Design for Beginners' }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/html' },
        text: async () => '<html></html>',
      } as any;
    });

    prisma.artifact.create.mockResolvedValue({ id: 'art-1', title: 'System Design for Beginners' });

    await service.create(
      {
        type: 'URL',
        sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8&list=PLinedj3B30sBlBWRox2V2tg9QJ2zr4M3o',
      },
      'user-1',
    );

    expect(prisma.artifact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'System Design for Beginners',
        sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8&list=PLinedj3B30sBlBWRox2V2tg9QJ2zr4M3o',
      }),
    });
  });

  it('translates long documents in chunks with GPU-sized context, emits progress, and queues reindex', async () => {
    const chunkBase = 'यह सिस्टम डिज़ाइन का विस्तृत भाग है जिसमें हम लोड बैलेंसर और कैशिंग समझते हैं। ';
    const longHindi = chunkBase.repeat(110); // ~9,000+ chars -> >= 3 chunks of <=3500 chars

    prisma.artifact.findUnique.mockResolvedValue({
      id: 'art-2',
      userId: 'user-1',
      title: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
      sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
      content: longHindi,
    });

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ title: 'System Design for Beginners' }),
    } as any);

    let callIndex = 0;
    llmService.generateText.mockImplementation(async (req: any) => {
      callIndex++;
      expect(req.numCtx).toBe(6144);
      expect(req.numPredict).toBe(3072);
      return `Translated section ${callIndex}: ` + 'Detailed explanation of load balancers and caching. '.repeat(25);
    });

    prisma.artifact.update.mockImplementation(async ({ data }: any) => ({
      id: 'art-2',
      ...data,
    }));

    const progressEvents: Array<{ current: number; total: number }> = [];
    const updated = await service.translateArtifactToEnglish('art-2', 'user-1', {
      onProgress: ({ current, total }) => {
        progressEvents.push({ current, total });
      },
    });

    expect(callIndex).toBeGreaterThanOrEqual(3);
    expect(progressEvents[0].current).toBe(0);
    expect(progressEvents[progressEvents.length - 1]).toEqual({
      current: callIndex,
      total: callIndex,
    });
    expect(updated.title).toBe('System Design for Beginners');
    expect(updated.content).toContain('Translated section 1:');
    expect(updated.content).toContain(`Translated section ${callIndex}:`);
    expect(queue.add).toHaveBeenCalledWith(
      'reindex-chunks',
      expect.objectContaining({ artifactId: 'art-2', userId: 'user-1' }),
      expect.any(Object),
    );
  });

  it('queues background translation and returns active/recent task progress for user', async () => {
    prisma.artifact.findUnique.mockResolvedValue({
      id: 'art-4',
      userId: 'user-1',
      title: 'System Design for Beginners',
      sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
      content: 'कुछ हिंदी पाठ',
    });

    const queued = await service.enqueueTransform('art-4', 'user-1', 'TRANSLATE');
    expect(queued.status).toBe('queued');
    expect(queue.add).toHaveBeenCalledWith(
      'translate-artifact',
      expect.objectContaining({ artifactId: 'art-4', userId: 'user-1' }),
      expect.any(Object),
    );

    queue.getJobs
      .mockResolvedValueOnce([
        {
          id: 'job-99',
          name: 'translate-artifact',
          data: { artifactId: 'art-4', userId: 'user-1', artifactTitle: 'System Design for Beginners' },
          progress: {
            stage: 'Translating',
            message: 'Translated 3/12 sections (~48s left)',
            current: 3,
            total: 12,
            percent: 28,
          },
          getState: async () => 'active',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const tasks = await service.getActiveTasks('user-1');
    expect(tasks.active).toHaveLength(1);
    expect(tasks.active[0]).toMatchObject({
      jobId: 'job-99',
      taskType: 'TRANSLATE',
      percent: 28,
      current: 3,
      total: 12,
    });
  });

  it('surfaces failed stalled jobs with friendly retry guidance for up to 10 minutes', async () => {
    queue.getJobs
      .mockResolvedValueOnce([]) // inFlight
      .mockResolvedValueOnce([]) // completed
      .mockResolvedValueOnce([
        {
          id: '93',
          name: 'translate-artifact',
          data: { artifactId: 'art-4', userId: 'user-1', artifactTitle: 'Cloud Computing Scalability Strategies' },
          progress: { stage: 'Translating', current: 3, total: 15, percent: 23 },
          failedReason: 'job stalled more than allowable limit',
          finishedOn: Date.now() - 5 * 60_000, // 5 min ago
          getState: async () => 'failed',
        },
      ]);

    const tasks = await service.getActiveTasks('user-1');
    expect(tasks.recent).toHaveLength(1);
    expect(tasks.recent[0].state).toBe('failed');
    expect(tasks.recent[0].failedReason).toContain('interrupted before finishing');
    expect(tasks.recent[0].failedReason).toContain('job stalled more than allowable limit');
  });

  it('passes truncation validation and retry instructions into LlmService pipeline', async () => {
    const longSection = 'सिस्टम आर्किटेक्चर विवरण। '.repeat(40); // ~1000 chars
    prisma.artifact.findUnique.mockResolvedValue({
      id: 'art-3',
      userId: 'user-1',
      title: 'System Design',
      sourceUrl: null,
      content: longSection,
    });

    const fullText = 'Full translated explanation preserving all architectural details in detail. '.repeat(5);
    llmService.generateText.mockImplementation(async (req: any) => {
      expect(req.validate('Short summary.').ok).toBe(false);
      expect(req.validate(fullText).ok).toBe(true);
      expect(req.buildRetryPrompt('BASE', 'too short', 'Short summary.')).toContain('CRITICAL RETRY');
      return fullText;
    });

    prisma.artifact.update.mockImplementation(async ({ data }: any) => ({
      id: 'art-3',
      ...data,
    }));

    const updated = await service.translateArtifactToEnglish('art-3', 'user-1');
    expect(llmService.generateText).toHaveBeenCalledTimes(1);
    expect(updated.content).toContain('Full translated explanation preserving all architectural details');
  });

  it('automatically prunes orphan topics and entities after deleting an artifact', async () => {
    const result = await service.deleteArtifact('art-99', 'user-1');

    expect(result).toEqual({ count: 1 });
    expect(prisma.artifact.deleteMany).toHaveBeenCalledWith({
      where: { id: 'art-99', userId: 'user-1' },
    });
    expect(prisma.topic.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', artifacts: { none: {} } },
    });
    expect(prisma.entity.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', artifacts: { none: {} } },
    });
  });

  it('removes waiting jobs and sets Redis cancel flag for active jobs', async () => {
    const removeFn = jest.fn().mockResolvedValue(undefined);
    queue.getJob.mockResolvedValueOnce({
      id: 'job-wait',
      data: { userId: 'user-1', artifactId: 'art-1' },
      getState: async () => 'waiting',
      remove: removeFn,
    });

    const waitRes = await service.cancelTask('job-wait', 'user-1');
    expect(waitRes).toMatchObject({ success: true, status: 'removed', jobId: 'job-wait' });
    expect(removeFn).toHaveBeenCalled();

    const updateProgress = jest.fn().mockResolvedValue(undefined);
    const updateData = jest.fn().mockResolvedValue(undefined);
    queue.getJob.mockResolvedValueOnce({
      id: 'job-active',
      data: { userId: 'user-1', artifactId: 'art-1' },
      progress: { current: 2, total: 10 },
      getState: async () => 'active',
      updateData,
      updateProgress,
    });

    const activeRes = await service.cancelTask('job-active', 'user-1');
    expect(activeRes).toMatchObject({ success: true, status: 'cancelling', jobId: 'job-active' });
    expect(updateData).toHaveBeenCalledWith(expect.objectContaining({ cancelRequested: true }));
    expect(updateProgress).toHaveBeenCalledWith(expect.objectContaining({ stage: 'Cancelling', cancelRequested: true }));
  });

  it('marks cancelled jobs as cancelled instead of failed in getActiveTasks', async () => {
    queue.getJobs
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'job-c1',
          name: 'translate-artifact',
          data: { artifactId: 'art-4', userId: 'user-1', artifactTitle: 'My Doc' },
          progress: { stage: 'Cancelling', current: 2, total: 10, percent: 20 },
          failedReason: 'TASK_CANCELLED: Task cancelled by user',
          finishedOn: Date.now(),
          getState: async () => 'failed',
        },
      ]);

    const tasks = await service.getActiveTasks('user-1');
    expect(tasks.recent).toHaveLength(1);
    expect(tasks.recent[0].state).toBe('cancelled');
    expect(tasks.recent[0].failedReason).toBeUndefined();
  });
});
