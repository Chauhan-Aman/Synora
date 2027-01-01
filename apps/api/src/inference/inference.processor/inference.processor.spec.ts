jest.mock('jsdom', () => ({ JSDOM: jest.fn() }));
jest.mock('@mozilla/readability', () => ({ Readability: jest.fn() }));

import { Test, TestingModule } from '@nestjs/testing';
import { InferenceProcessor } from './inference.processor';
import { PrismaService } from '../../prisma/prisma.service';
import { LlmService } from '../../common/llm.service';

describe('InferenceProcessor', () => {
  let provider: InferenceProcessor;
  let prisma: any;
  let llmService: any;

  beforeEach(async () => {
    prisma = {
      artifact: { findUnique: jest.fn(), update: jest.fn() },
      chunk: { deleteMany: jest.fn(), create: jest.fn() },
      $executeRaw: jest.fn(),
    };
    llmService = {
      generateText: jest.fn(),
      embedText: jest.fn().mockResolvedValue([0.1, 0.2]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InferenceProcessor,
        { provide: PrismaService, useValue: prisma },
        { provide: LlmService, useValue: llmService },
      ],
    }).compile();

    provider = module.get<InferenceProcessor>(InferenceProcessor);
  });

  it('should be defined', () => {
    expect(provider).toBeDefined();
  });

  it('executes background translate-artifact job with live progress and reindexing', async () => {
    prisma.artifact.findUnique.mockResolvedValue({
      id: 'art-1',
      userId: 'user-1',
      title: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
      sourceUrl: 'https://www.youtube.com/watch?v=lFeYU31TnQ8',
      content: 'यह सिस्टम डिज़ाइन का विस्तृत परिचय है।',
    });

    jest.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('youtube.com/oembed')) {
        return { ok: true, json: async () => ({ title: 'System Design for Beginners' }) } as any;
      }
      if (url.includes('/api/embeddings')) {
        return { ok: true, json: async () => ({ embedding: [0.1, 0.2] }) } as any;
      }
      return { ok: false, statusText: 'Not found' } as any;
    });

    llmService.generateText.mockResolvedValue('This is a detailed introduction to system design.');
    prisma.artifact.update.mockImplementation(async ({ data }: any) => ({ id: 'art-1', ...data }));
    prisma.chunk.create.mockResolvedValue({ id: 'chunk-1' });

    const updateProgress = jest.fn().mockResolvedValue(undefined);
    const result = await provider.process({
      id: 'job-1',
      name: 'translate-artifact',
      data: { artifactId: 'art-1', userId: 'user-1' },
      updateProgress,
    } as any);

    expect(result.content).toBe('This is a detailed introduction to system design.');
    expect(result.title).toBe('System Design for Beginners');
    expect(updateProgress).toHaveBeenCalled();
    expect(llmService.embedText).toHaveBeenCalled();
    expect(prisma.chunk.create).toHaveBeenCalled();
  });
});
