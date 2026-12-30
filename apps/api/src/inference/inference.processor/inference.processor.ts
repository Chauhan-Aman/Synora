import { Processor, WorkerHost } from '@nestjs/bullmq';
import { YoutubeTranscript } from 'youtube-transcript';
import { Job, UnrecoverableError } from 'bullmq';
import { ModelRouter } from '../../common/model-router';
import { LlmService } from '../../common/llm.service';
import { Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import * as fs from 'fs';
import { buildRepresentativeExcerpt } from '../../common/text-chunker';
import { extractHtmlTitle, fetchYouTubeTitle, isYouTubeUrl, looksLikeUrl } from '../../common/url-metadata';
import { parseLlmJson } from '../../common/json-utils';
import {
  TaskCancelledError,
  TransformMode,
  isTaskCancelledError,
  transformTextInChunks,
} from '../../common/document-transform';
import {
  MAX_ENTITIES_PER_ARTIFACT,
  MAX_TOPICS_PER_ARTIFACT,
  pruneOrphanGraphNodes,
  sanitizeEntities,
  sanitizeTopics,
} from '../../common/graph-taxonomy';

@Processor('capture-processing', {
  concurrency: 1,
  lockDuration: 120_000,
  stalledInterval: 60_000,
  maxStalledCount: 3,
})
export class InferenceProcessor extends WorkerHost {
  private readonly logger = new Logger(InferenceProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly llmService?: LlmService,
    @Optional() private readonly knowledgeService?: KnowledgeService,
  ) {
    super();
  }

  private chunkText(text: string, chunkSize: number = 1000, overlap: number = 200): string[] {
    const chunks: string[] = [];
    let i = 0;
    while (i < text.length) {
      chunks.push(text.substring(i, i + chunkSize));
      i += chunkSize - overlap;
    }
    return chunks;
  }

  private async reportProgress(
    job: Job<any, any, string>,
    taskType: 'CAPTURE' | 'TRANSLATE' | 'FORMAT' | 'REINDEX',
    artifactId: string,
    artifactTitle: string,
    stage: string,
    message: string,
    current: number,
    total: number,
    percent: number,
    extra: { partialContent?: string; etaSeconds?: number } = {},
  ): Promise<void> {
    await job
      .updateProgress({
        taskType,
        artifactId,
        artifactTitle,
        stage,
        message,
        current,
        total,
        percent,
        ...extra,
        updatedAt: Date.now(),
      })
      .catch(() => {});
  }

  private async createCancelWatcher(job: Job<any, any, string>): Promise<{
    signal: AbortSignal;
    isCancelled: () => boolean;
    stop: () => Promise<void>;
  }> {
    const controller = new AbortController();
    let worker: any = null;
    try {
      worker = (this as any).worker;
    } catch {
      worker = null;
    }

    if (job.data?.cancelRequested) {
      controller.abort(new TaskCancelledError());
    }

    const checkCancelled = async () => {
      if (!worker || controller.signal.aborted || !job.id) return;
      try {
        const fresh = await Job.fromId(worker, String(job.id));
        if (fresh?.data?.cancelRequested) {
          controller.abort(new TaskCancelledError());
        }
      } catch {
        // Ignore transient BullMQ lookup failures
      }
    };

    await checkCancelled();
    const timer = worker && job.id ? setInterval(checkCancelled, 750) : null;

    return {
      signal: controller.signal,
      isCancelled: () => controller.signal.aborted,
      stop: async () => {
        if (timer) clearInterval(timer);
      },
    };
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const watcher = await this.createCancelWatcher(job);
    try {
      return await this.executeJob(job, watcher.signal, watcher.isCancelled);
    } catch (err: any) {
      if (watcher.isCancelled() || isTaskCancelledError(err)) {
        this.logger.warn(`Job ${job.id} (${job.name}) cancelled by user.`);
        if (job.name !== 'translate-artifact' && job.name !== 'format-artifact' && job.name !== 'reindex-chunks' && job.data?.artifactId) {
          await this.prisma.artifact
            .update({
              where: { id: job.data.artifactId },
              data: { status: 'cancelled' },
            })
            .catch(() => {});
        }
        throw new UnrecoverableError('TASK_CANCELLED: Task cancelled by user');
      }
      throw err;
    } finally {
      await watcher.stop();
    }
  }

  private async executeJob(
    job: Job<any, any, string>,
    signal: AbortSignal,
    isCancelled: () => boolean,
  ): Promise<any> {
    const { artifactId, model } = job.data;

    if (isCancelled()) {
      throw new TaskCancelledError();
    }

    if (job.name === 'translate-artifact' || job.name === 'format-artifact') {
      return this.processTransformJob(
        job,
        job.name === 'translate-artifact' ? 'TRANSLATE' : 'FORMAT',
        signal,
        isCancelled,
      );
    }

    if (job.name === 'reindex-chunks') {
      this.logger.log(`Reindexing vector and search chunks for artifact ${artifactId}`);
      const existing = await this.prisma.artifact.findUnique({ where: { id: artifactId } });
      if (!existing || !existing.content?.trim()) return;
      const title = existing.title || existing.sourceUrl || 'Document';
      await this.rebuildChunks(existing.id, existing.userId, existing.content, job, 'REINDEX', title, 50, 96, signal, isCancelled);
      return;
    }

    const targetModel = ModelRouter.getBestModel('EXTRACTION', model);
    this.logger.log(`Processing job ${job.id} for artifact ${artifactId} using model ${targetModel}`);

    const artifact = await this.prisma.artifact.findUnique({
      where: { id: artifactId },
      include: { user: true }
    });

    if (!artifact) {
      throw new Error('Artifact not found');
    }

    const displayTitle = artifact.title || artifact.sourceUrl || 'New Document';
    await this.reportProgress(
      job,
      'CAPTURE',
      artifactId,
      displayTitle,
      'Extracting Source',
      artifact.type === 'URL'
        ? isYouTubeUrl(artifact.sourceUrl)
          ? 'Fetching YouTube transcript & video title...'
          : 'Fetching and reading web page...'
        : `Preparing ${artifact.type} content...`,
      0,
      3,
      10,
    );

    await this.prisma.artifact.update({
      where: { id: artifactId },
      data: { status: 'processing' },
    });

    try {
      let contentToProcess = artifact.content || '';
      let resolvedUrlTitle: string | null = !looksLikeUrl(artifact.title) ? artifact.title : null;
      let isYouTubeSource = false;

      if (artifact.type === 'URL' && artifact.sourceUrl) {
        if (isYouTubeUrl(artifact.sourceUrl)) {
          isYouTubeSource = true;
          this.logger.log(`Fetching YouTube transcript for: ${artifact.sourceUrl}`);
          try {
            const [transcriptResult, ytTitle] = await Promise.all([
              (async () => {
                try {
                  return await YoutubeTranscript.fetchTranscript(artifact.sourceUrl!, { lang: 'en' });
                } catch {
                  this.logger.log(`English transcript not found, falling back to default language...`);
                  return await YoutubeTranscript.fetchTranscript(artifact.sourceUrl!);
                }
              })(),
              resolvedUrlTitle ? Promise.resolve(resolvedUrlTitle) : fetchYouTubeTitle(artifact.sourceUrl),
            ]);

            contentToProcess = transcriptResult.map(t => t.text).join(' ').replace(/\s+/g, ' ').trim();
            if (ytTitle) {
              resolvedUrlTitle = ytTitle;
            }
          } catch (error: any) {
            throw new Error(`FATAL_FETCH_ERROR: Failed to fetch YouTube transcript: ${error.message}`);
          }
        } else {
          this.logger.log(`Fetching content from URL: ${artifact.sourceUrl}`);
          try {
            const response = await fetch(artifact.sourceUrl);
            const html = await response.text();

            // Extract clean article HTML using Readability
            const dom = new JSDOM(html, { url: artifact.sourceUrl });
            const reader = new Readability(dom.window.document);
            const article = reader.parse();

            const pageTitle = article?.title?.trim() || extractHtmlTitle(html);
            if (!resolvedUrlTitle && pageTitle && !looksLikeUrl(pageTitle)) {
              resolvedUrlTitle = pageTitle;
            }

            let cleanHtml = article?.content || '';
            
            // Fallback to cheerio if Readability fails
            if (!cleanHtml) {
              const $ = cheerio.load(html);
              $('script, style, nav, footer, iframe, noscript, header, aside').remove();
              cleanHtml = $('body').html() || '';
            }

            const turndownService = new TurndownService({
              headingStyle: 'atx',
              codeBlockStyle: 'fenced'
            });
            contentToProcess = turndownService.turndown(cleanHtml);
          } catch (error: any) {
            throw new Error(`FATAL_FETCH_ERROR: Failed to fetch URL content: ${error.message}`);
          }
        }

        await this.prisma.artifact.update({
          where: { id: artifactId },
          data: {
            content: contentToProcess,
            ...(resolvedUrlTitle && looksLikeUrl(artifact.title) ? { title: resolvedUrlTitle } : {}),
          },
        });
      } else if (artifact.type === 'PDF' && artifact.content) {
        if (artifact.content.length < 500 && (artifact.content.toLowerCase().endsWith('.pdf') || artifact.content.includes('uploads'))) {
          this.logger.log(`Parsing PDF file: ${artifact.content}`);
          const dataBuffer = fs.readFileSync(artifact.content);
          const pdfParseLib = require('pdf-parse');
          const data = await pdfParseLib(dataBuffer);
          contentToProcess = data.text.replace(/\s+/g, ' ').trim();

          await this.prisma.artifact.update({
            where: { id: artifactId },
            data: { content: contentToProcess },
          });
        } else {
          // Already parsed in a previous attempt
          contentToProcess = artifact.content;
        }
      } else if (artifact.type === 'IMAGE' && artifact.content) {
        if (artifact.content.length < 500 && artifact.content.includes('uploads')) {
          this.logger.log(`Routing image analysis through VISION pipeline: ${artifact.content}`);
          const imageBuffer = fs.readFileSync(artifact.content);
          const base64Image = imageBuffer.toString('base64');

          try {
            if (!this.llmService) {
              throw new Error('LlmService unavailable for image analysis');
            }
            const visionText = await this.llmService.generateText({
              modelType: 'VISION',
              prompt:
                'Please transcribe all text in this image accurately. If it is a diagram, chart, or infographic, provide a detailed description of the concepts and structures shown.',
              images: [base64Image],
              priority: 'normal',
            });
            contentToProcess = visionText.trim();
          } catch (visionErr: any) {
            throw new Error(`FATAL_FETCH_ERROR: ${visionErr.message}`);
          }

          await this.prisma.artifact.update({
            where: { id: artifactId },
            data: { content: contentToProcess },
          });
        } else {
          // Already parsed in a previous attempt
          contentToProcess = artifact.content;
        }
      }

      this.logger.log(`Sending to Ollama (${targetModel}) for extraction...`);
      const activeTitle = resolvedUrlTitle || displayTitle;
      await this.reportProgress(
        job,
        'CAPTURE',
        artifactId,
        activeTitle,
        'AI Analysis',
        `Extracting summary, topics, entities & flashcards with ${targetModel}...`,
        1,
        3,
        35,
      );

      const userPreferences = artifact.user?.preferences ? `\nUSER CUSTOM INSTRUCTIONS:\n${artifact.user.preferences}\n` : '';
      const titleContext = resolvedUrlTitle ? `\nSOURCE TITLE:\n"${resolvedUrlTitle}"\n` : '';
      const analysisExcerpt = buildRepresentativeExcerpt(contentToProcess, 12000);

      const prompt = `
        You are an expert Knowledge Graph AI. Your ONLY job is to extract MEANINGFUL, ACCURATE structured data from the given text.
        ${userPreferences}${titleContext}
        STRICT RULES — READ CAREFULLY:
        
        For "topics" (array of strings):
        - ONLY extract the core academic, technical, or professional subjects discussed.
        - Prioritize specific domains (e.g. "Computer Vision", "Microservices Architecture", "Machine Learning", "Backend Engineering") over generic terms.
        - Topics must be 2-5 words and read like Wikipedia article titles.
        - DO NOT extract: speaker names, channel names, platform names, single letters, generic words, error states, or conversational context.
        - Maximum ${MAX_TOPICS_PER_ARTIFACT} topics. Focus ONLY on the most dominant and specialized themes.

        For "entities" (array of objects):
        - ONLY extract SPECIFIC, REAL-WORLD named entities that are CENTRAL to the text's subject matter.
        - Valid entity types ONLY: PERSON (real historical/technical figures), ORGANIZATION (real companies/institutions), TECHNOLOGY (specific programming languages/tools/frameworks), CONCEPT (well-defined academic concepts).
        - NEVER use other types like TV SHOW, YOUTUBE CHANNEL, PROGRAM, or LOCATION.
        - DO NOT extract: variable names, single letters (e.g. "K"), IP addresses, URLs, social media/video platforms (e.g. "YouTube"), generic terms (e.g. "Sequence"), or anything not directly central to the core topic.
        - Maximum ${MAX_ENTITIES_PER_ARTIFACT} entities. If unsure, leave it out — an empty array is better than noisy entities.

        TEXT TO ANALYZE:
        "${analysisExcerpt}"
        
        Respond ONLY with a valid JSON object. No markdown, no code blocks, just raw JSON:
        {
          "title": "3-6 word descriptive title of the TOPIC. NEVER USE '...', DO NOT truncate the summary. Invent a REAL short title.",
          "summary": "2-3 sentences summarizing the core technical/academic content only",
          "topics": ["Core Technical Topic 1", "Algorithm or Concept 2"],
          "entities": [
            {"name": "Specific Named Entity", "type": "PERSON | ORGANIZATION | TECHNOLOGY | CONCEPT"}
          ],
          "flashcards": [
            {"question": "Specific technical question about the core subject", "answer": "Precise factual answer from the text"}
          ]
        }
      `;

      let extractedData: any;

      try {
        if (this.llmService && typeof this.llmService.generateJson === 'function') {
          extractedData = await this.llmService.generateJson({
            modelType: 'EXTRACTION',
            modelParam: model,
            prompt,
            numCtx: 8192,
            priority: 'normal',
            signal,
          });
        } else {
          const ollamaResponse = await fetch(LlmService.OLLAMA_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: targetModel,
              prompt,
              stream: false,
              format: 'json',
              options: { num_ctx: 8192 },
            }),
            signal: AbortSignal.timeout(180_000),
          });
          if (!ollamaResponse.ok) {
            throw new Error(`Ollama responded with status: ${ollamaResponse.status}`);
          }
          const data = await ollamaResponse.json();
          extractedData = parseLlmJson(data.response);
        }
      } catch (ollamaError) {
        if (isCancelled() || isTaskCancelledError(ollamaError)) {
          throw new TaskCancelledError();
        }
        this.logger.error(`Ollama Extraction Failed: ${(ollamaError as Error).message}`);
        this.logger.warn('Ensure Ollama is running on port 11434 with llama3.1 or qwen2.5:14b installed.');
        throw new Error('LLM Extraction Failed');
      }

      this.logger.log('Ollama extraction successful! Saving metadata to the database...');

      // Preserve authentic YouTube video titles from URL metadata; otherwise use extracted or resolved title
      const finalTitle =
        isYouTubeSource && resolvedUrlTitle && !looksLikeUrl(resolvedUrlTitle)
          ? resolvedUrlTitle
          : extractedData.title || resolvedUrlTitle;

      if (finalTitle && !looksLikeUrl(finalTitle)) {
        await this.prisma.artifact.update({
          where: { id: artifactId },
          data: { title: finalTitle }
        });
      }

      if (extractedData.summary) {
        await this.prisma.summary.upsert({
          where: { artifactId: artifactId },
          update: { text: extractedData.summary },
          create: {
            text: extractedData.summary,
            artifactId: artifactId,
            userId: artifact.userId,
          },
        });
      }

      const cleanTopics = sanitizeTopics(extractedData.topics);
      for (const topic of cleanTopics) {
        const existingTopic = await this.prisma.topic.findFirst({
          where: {
            userId: artifact.userId,
            name: { equals: topic, mode: 'insensitive' },
          },
        });
        if (existingTopic) {
          await this.prisma.topic.update({
            where: { id: existingTopic.id },
            data: { artifacts: { connect: { id: artifactId } } },
          });
        } else {
          await this.prisma.topic.upsert({
            where: { name_userId: { name: topic, userId: artifact.userId } },
            update: { artifacts: { connect: { id: artifactId } } },
            create: { name: topic, userId: artifact.userId, artifacts: { connect: { id: artifactId } } },
          });
        }
      }

      const cleanEntities = sanitizeEntities(extractedData.entities);
      for (const entity of cleanEntities) {
        const existingEntity = await this.prisma.entity.findFirst({
          where: {
            userId: artifact.userId,
            name: { equals: entity.name, mode: 'insensitive' },
          },
        });
        if (existingEntity) {
          await this.prisma.entity.update({
            where: { id: existingEntity.id },
            data: { artifacts: { connect: { id: artifactId } } },
          });
        } else {
          await this.prisma.entity.upsert({
            where: { name_type_userId: { name: entity.name, type: entity.type, userId: artifact.userId } },
            update: { artifacts: { connect: { id: artifactId } } },
            create: { name: entity.name, type: entity.type, userId: artifact.userId, artifacts: { connect: { id: artifactId } } },
          });
        }
      }

      // Clear old flashcards if this is a full re-extraction
      await this.prisma.flashcard.deleteMany({ where: { artifactId } });

      if (Array.isArray(extractedData.flashcards)) {
        this.logger.log(`Saving ${extractedData.flashcards.length} flashcards...`);
        for (const card of extractedData.flashcards) {
          if (card.question && card.answer) {
            await this.prisma.flashcard.create({
              data: {
                question: card.question,
                answer: card.answer,
                userId: artifact.userId,
                artifactId: artifactId,
              }
            });
          }
        }
      }

      if (isCancelled()) {
        throw new TaskCancelledError();
      }

      await this.rebuildChunks(
        artifactId,
        artifact.userId,
        contentToProcess,
        job,
        'CAPTURE',
        finalTitle && !looksLikeUrl(finalTitle) ? finalTitle : activeTitle,
        50,
        96,
        signal,
        isCancelled,
      );

      await this.prisma.artifact.update({
        where: { id: artifactId },
        data: { status: 'completed' },
      });

      await this.reportProgress(
        job,
        'CAPTURE',
        artifactId,
        finalTitle && !looksLikeUrl(finalTitle) ? finalTitle : activeTitle,
        'Completed',
        'Knowledge capture complete!',
        3,
        3,
        100,
      );

      // Fire-and-forget smart auto-refresh when enough new documents have accumulated
      if (this.knowledgeService && typeof this.knowledgeService.maybeAutoGenerateInsights === 'function') {
        this.knowledgeService
          .maybeAutoGenerateInsights(artifact.userId)
          .catch((err) => this.logger.warn(`Auto-insights check failed: ${err?.message || err}`));
      }

      this.logger.log(`Successfully completed job ${job.id}`);
    } catch (error) {
      if (isCancelled() || isTaskCancelledError(error)) {
        throw new TaskCancelledError();
      }
      const errMsg = (error as Error).message;
      this.logger.error(`Failed to process job ${job.id}: ${errMsg}`);
      
      if (errMsg.includes('FATAL_FETCH_ERROR')) {
        await this.prisma.artifact.delete({ where: { id: artifactId } }).catch(() => {});
        await pruneOrphanGraphNodes(this.prisma, artifact.userId).catch(() => {});
      } else {
        await this.prisma.artifact.update({
          where: { id: artifactId },
          data: { status: 'failed' },
        }).catch(() => {});
      }
      
      throw error;
    }
  }

  private async processTransformJob(
    job: Job<any, any, string>,
    mode: TransformMode,
    signal?: AbortSignal,
    isCancelled?: () => boolean,
  ): Promise<any> {
    const { artifactId, userId, model } = job.data;
    if (!this.llmService) {
      throw new Error('LlmService is required for background document transformation');
    }

    const artifact = await this.prisma.artifact.findUnique({
      where: { id: artifactId },
    });
    if (!artifact || (userId && artifact.userId !== userId)) {
      throw new Error('Artifact not found');
    }
    if (!artifact.content?.trim()) {
      throw new Error('Artifact has no content to process');
    }

    let resolvedTitle = !looksLikeUrl(artifact.title) ? artifact.title : null;
    if (!resolvedTitle && artifact.sourceUrl && isYouTubeUrl(artifact.sourceUrl)) {
      resolvedTitle = await fetchYouTubeTitle(artifact.sourceUrl);
    }
    const displayTitle = resolvedTitle || artifact.sourceUrl || 'Document';

    const finalContent = await transformTextInChunks(
      artifact.content,
      mode,
      this.llmService,
      this.logger,
      {
        model,
        signal,
        shouldAbort: isCancelled,
        onProgress: async (p) => {
          await this.reportProgress(
            job,
            mode,
            artifactId,
            displayTitle,
            p.stage,
            p.message,
            p.current,
            p.total,
            p.percent,
            { partialContent: p.partialContent, etaSeconds: p.etaSeconds },
          );
        },
      },
    );

    if (isCancelled?.() || signal?.aborted) {
      throw new TaskCancelledError();
    }

    const updated = await this.prisma.artifact.update({
      where: { id: artifactId },
      data: {
        content: finalContent,
        ...(resolvedTitle && looksLikeUrl(artifact.title) ? { title: resolvedTitle } : {}),
      },
    });

    await this.rebuildChunks(artifactId, artifact.userId, finalContent, job, mode, displayTitle, 95, 99, signal, isCancelled);
    await this.reportProgress(
      job,
      mode,
      artifactId,
      displayTitle,
      'Completed',
      mode === 'TRANSLATE' ? 'English translation complete!' : 'Document formatting complete!',
      1,
      1,
      100,
    );

    return updated;
  }

  private async rebuildChunks(
    artifactId: string,
    userId: string,
    content: string,
    job?: Job<any, any, string>,
    taskType: 'CAPTURE' | 'TRANSLATE' | 'FORMAT' | 'REINDEX' = 'REINDEX',
    artifactTitle = 'Document',
    progressStart = 50,
    progressEnd = 96,
    signal?: AbortSignal,
    isCancelled?: () => boolean,
  ): Promise<void> {
    this.logger.log(`Generating vector embeddings and search vectors for artifact ${artifactId}...`);
    await this.prisma.chunk.deleteMany({ where: { artifactId } });

    const chunks = this.chunkText(content);
    for (let i = 0; i < chunks.length; i++) {
      if (isCancelled?.() || signal?.aborted) {
        throw new TaskCancelledError();
      }
      const chunkText = chunks[i];
      if (!chunkText.trim()) continue;

      try {
        const newChunk = await this.prisma.chunk.create({
          data: {
            text: chunkText,
            userId,
            artifactId,
          },
        });

        let vector: number[] | null = null;
        if (this.llmService && typeof this.llmService.embedText === 'function') {
          vector = await this.llmService.embedText(chunkText, { priority: 'low', signal });
        } else {
          const embeddingResponse = await fetch(LlmService.EMBEDDING_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: 'nomic-embed-text',
              prompt: chunkText,
            }),
            signal: AbortSignal.timeout(20_000),
          });
          if (embeddingResponse.ok) {
            const embedData = await embeddingResponse.json();
            vector = embedData.embedding;
          }
        }

        if (Array.isArray(vector) && vector.length > 0) {
          const vectorString = `[${vector.join(',')}]`;
          await this.prisma.$executeRaw`UPDATE "Chunk" SET embedding = ${vectorString}::vector, "searchVector" = to_tsvector('english', ${chunkText}) WHERE id = ${newChunk.id}`;
        } else {
          await this.prisma.$executeRaw`UPDATE "Chunk" SET "searchVector" = to_tsvector('english', ${chunkText}) WHERE id = ${newChunk.id}`;
          this.logger.warn(`Failed to generate embedding for chunk ${i + 1}`);
        }
      } catch (err) {
        if (isCancelled?.() || signal?.aborted || isTaskCancelledError(err)) {
          throw new TaskCancelledError();
        }
        this.logger.warn(`Failed to connect to Ollama for embeddings: ${(err as Error).message}`);
      }

      if (job && (i === 0 || (i + 1) % 5 === 0 || i + 1 === chunks.length)) {
        const ratio = (i + 1) / Math.max(1, chunks.length);
        const pct = Math.round(progressStart + ratio * (progressEnd - progressStart));
        await this.reportProgress(
          job,
          taskType,
          artifactId,
          artifactTitle,
          'Indexing Search',
          `Indexing chunk ${i + 1}/${chunks.length} for semantic search...`,
          i + 1,
          chunks.length,
          pct,
        );
      }
    }
    this.logger.log(`Indexed ${chunks.length} chunks for artifact ${artifactId}.`);
  }
}
