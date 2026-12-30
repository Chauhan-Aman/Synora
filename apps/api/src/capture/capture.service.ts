import { Injectable, Logger, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCaptureDto } from './dto/create-capture.dto';
import { LlmService } from '../common/llm.service';
import { buildRepresentativeExcerpt } from '../common/text-chunker';
import { fetchYouTubeTitle, isYouTubeUrl, looksLikeUrl, resolveUrlTitle } from '../common/url-metadata';
import {
  TransformMode,
  TransformOptions,
  TransformProgress,
  isTaskCancelledError,
  transformTextInChunks,
} from '../common/document-transform';
import { pruneOrphanGraphNodes } from '../common/graph-taxonomy';

export type { TransformOptions, TransformProgress };

export interface ActiveTaskInfo {
  jobId: string;
  taskType: 'CAPTURE' | 'TRANSLATE' | 'FORMAT' | 'REINDEX';
  artifactId: string;
  artifactTitle: string;
  state: string;
  stage: string;
  message: string;
  current: number;
  total: number;
  percent: number;
  partialContent?: string;
  etaSeconds?: number;
  failedReason?: string;
  finishedOn?: number;
}

@Injectable()
export class CaptureService {
  private readonly logger = new Logger(CaptureService.name);

  constructor(
    private prisma: PrismaService,
    @InjectQueue('capture-processing') private captureQueue: Queue,
    private llmService: LlmService,
  ) {}

  async create(createCaptureDto: CreateCaptureDto, userId: string) {
    let resolvedTitle = createCaptureDto.title?.trim() || undefined;

    if (createCaptureDto.type === 'URL' && createCaptureDto.sourceUrl) {
      let prefetchedHtml: string | undefined;
      try {
        const testRes = await fetch(createCaptureDto.sourceUrl, {
          method: 'GET',
          signal: AbortSignal.timeout(10_000),
        });
        if (!testRes.ok && testRes.status !== 403 && testRes.status !== 401) {
          throw new Error(`HTTP error! status: ${testRes.status}`);
        }
        const contentType = testRes.headers.get('content-type') || '';
        if (testRes.ok && contentType.includes('text/html') && !isYouTubeUrl(createCaptureDto.sourceUrl)) {
          prefetchedHtml = (await testRes.text()).slice(0, 150_000);
        }
      } catch {
        throw new BadRequestException('Failed to fetch the URL. Please verify the link is correct and accessible.');
      }

      if (!resolvedTitle) {
        resolvedTitle = (await resolveUrlTitle(createCaptureDto.sourceUrl, prefetchedHtml)) ?? undefined;
      }
    }

    const artifact = await this.prisma.artifact.create({
      data: {
        type: createCaptureDto.type,
        title: resolvedTitle,
        sourceUrl: createCaptureDto.sourceUrl,
        content: createCaptureDto.content,
        status: 'pending',
        userId: userId,
      },
    });

    await this.captureQueue.add(
      'process-capture',
      {
        artifactId: artifact.id,
        userId,
        artifactTitle: resolvedTitle || createCaptureDto.sourceUrl || 'New Document',
        model: createCaptureDto.model,
      },
      { removeOnComplete: { age: 120, count: 30 }, removeOnFail: { age: 600, count: 50 } },
    );

    this.logger.log(`Received capture and queued for processing: ${artifact.id}`);

    return {
      message: 'Capture received and queued for processing',
      artifactId: artifact.id,
    };
  }

  async update(id: string, updateDto: Partial<CreateCaptureDto>, userId: string) {
    const artifact = await this.prisma.artifact.update({
      where: { id, userId },
      data: {
        title: updateDto.title,
        content: updateDto.content,
        status: 'pending',
      },
    });

    await this.prisma.chunk.deleteMany({
      where: { artifactId: id, userId },
    });

    await this.captureQueue.add(
      'process-capture',
      {
        artifactId: artifact.id,
        userId,
        artifactTitle: artifact.title || artifact.sourceUrl || 'Updated Document',
        model: updateDto.model,
      },
      { removeOnComplete: { age: 120, count: 30 }, removeOnFail: { age: 600, count: 50 } },
    );

    this.logger.log(`Updated capture and queued for re-processing: ${artifact.id}`);

    return {
      message: 'Capture updated and queued for processing',
      artifactId: artifact.id,
    };
  }

  async getArtifact(id: string, userId: string) {
    return this.prisma.artifact.findUnique({
      where: { id, userId },
    });
  }

  async updateArtifactContent(id: string, newContent: string, userId: string, title?: string) {
    const updated = await this.prisma.artifact.update({
      where: { id, userId },
      data: {
        content: newContent,
        ...(title ? { title } : {}),
      },
    });

    // Keep RAG chunks and full-text index synchronized with translated/formatted content
    await this.captureQueue.add(
      'reindex-chunks',
      {
        artifactId: id,
        userId,
        artifactTitle: updated.title || updated.sourceUrl || 'Document',
      },
      { removeOnComplete: { age: 120, count: 30 }, removeOnFail: { age: 600, count: 50 } },
    );
    return updated;
  }

  async enqueueTransform(
    id: string,
    userId: string,
    mode: TransformMode,
    model?: string,
  ) {
    const artifact = await this.getArtifact(id, userId);
    if (!artifact) throw new BadRequestException('Artifact not found');
    if (!artifact.content?.trim()) {
      throw new BadRequestException('Artifact has no content to process');
    }

    const jobName = mode === 'TRANSLATE' ? 'translate-artifact' : 'format-artifact';
    const existingJobs = await this.captureQueue.getJobs(['active', 'waiting']);
    const duplicate = existingJobs.find(
      (j) => j.name === jobName && j.data?.artifactId === id && j.data?.userId === userId,
    );

    if (duplicate) {
      return {
        jobId: String(duplicate.id),
        artifactId: id,
        taskType: mode,
        status: 'already_running',
        message: `${mode === 'TRANSLATE' ? 'Translation' : 'Formatting'} is already in progress.`,
      };
    }

    const job = await this.captureQueue.add(
      jobName,
      {
        artifactId: id,
        userId,
        artifactTitle: artifact.title || artifact.sourceUrl || 'Document',
        model,
      },
      { removeOnComplete: { age: 120, count: 30 }, removeOnFail: { age: 600, count: 50 } },
    );

    return {
      jobId: String(job.id),
      artifactId: id,
      taskType: mode,
      status: 'queued',
      message: `${mode === 'TRANSLATE' ? 'Translation' : 'Formatting'} started in background.`,
    };
  }

  async getActiveTasks(userId: string): Promise<{ active: ActiveTaskInfo[]; recent: ActiveTaskInfo[] }> {
    const [inFlight, completed, failed] = await Promise.all([
      this.captureQueue.getJobs(['active', 'waiting', 'delayed']),
      this.captureQueue.getJobs(['completed'], 0, 15, true),
      this.captureQueue.getJobs(['failed'], 0, 15, true),
    ]);

    const completedCutoff = Date.now() - 60_000;
    const failedCutoff = Date.now() - 10 * 60_000;

    const toTaskInfo = async (job: any, stateOverride?: string): Promise<ActiveTaskInfo | null> => {
      if (!job?.data?.artifactId) return null;
      if (job.data.userId && job.data.userId !== userId) return null;

      // Legacy jobs without userId in data: verify artifact ownership when needed
      if (!job.data.userId) {
        const owned = await this.prisma.artifact.findFirst({
          where: { id: job.data.artifactId, userId },
          select: { id: true },
        });
        if (!owned) return null;
      }

      const taskType: ActiveTaskInfo['taskType'] =
        job.name === 'translate-artifact'
          ? 'TRANSLATE'
          : job.name === 'format-artifact'
            ? 'FORMAT'
            : job.name === 'reindex-chunks'
              ? 'REINDEX'
              : 'CAPTURE';

      const progress = typeof job.progress === 'object' && job.progress !== null ? job.progress : {};
      const rawFailedReason: string | undefined = job.failedReason;
      const isCancelled = isTaskCancelledError(rawFailedReason);
      const state = isCancelled ? 'cancelled' : stateOverride || (await job.getState().catch(() => 'active'));
      const friendlyFailure =
        !isCancelled && rawFailedReason?.toLowerCase().includes('stalled')
          ? `Task was interrupted before finishing (e.g., backend reload or GPU pause). Details: ${rawFailedReason}. You can retry this action.`
          : rawFailedReason;

      return {
        jobId: String(job.id),
        taskType,
        artifactId: job.data.artifactId,
        artifactTitle: progress.artifactTitle || job.data.artifactTitle || 'Document',
        state,
        stage: progress.stage || (state === 'waiting' ? 'Queued' : state === 'cancelled' ? 'Cancelled' : state === 'failed' ? 'Failed' : 'Processing'),
        message:
          state === 'cancelled'
            ? 'Task cancelled.'
            : state === 'failed'
              ? friendlyFailure || 'Task failed'
              : progress.message ||
                (state === 'completed'
                  ? 'Completed!'
                  : state === 'waiting'
                    ? 'Waiting in queue...'
                    : 'Processing with AI...'),
        current: typeof progress.current === 'number' ? progress.current : 0,
        total: typeof progress.total === 'number' ? progress.total : 0,
        percent:
          state === 'completed'
            ? 100
            : typeof progress.percent === 'number'
              ? progress.percent
              : 5,
        partialContent: progress.partialContent,
        etaSeconds: progress.etaSeconds,
        failedReason: isCancelled ? undefined : friendlyFailure,
        finishedOn: job.finishedOn,
      };
    };

    const active = (await Promise.all(inFlight.map((j) => toTaskInfo(j)))).filter(
      (t): t is ActiveTaskInfo => Boolean(t),
    );

    const recentRaw = [
      ...completed.filter((j) => (j.finishedOn ?? 0) >= completedCutoff),
      ...failed.filter((j) => (j.finishedOn ?? 0) >= failedCutoff),
    ];
    const recent = (
      await Promise.all(
        recentRaw.map((j) => toTaskInfo(j, j.failedReason ? 'failed' : 'completed')),
      )
    ).filter((t): t is ActiveTaskInfo => Boolean(t));

    return { active, recent };
  }

  async cancelTask(jobId: string, userId: string) {
    const job = await this.captureQueue.getJob(jobId);
    if (!job) {
      return { success: false, status: 'not_found', jobId, message: 'Task already finished or not found.' };
    }

    if (job.data?.userId && job.data.userId !== userId) {
      throw new ForbiddenException('You do not have permission to cancel this task.');
    }
    if (!job.data?.userId && job.data?.artifactId) {
      const owned = await this.prisma.artifact.findFirst({
        where: { id: job.data.artifactId, userId },
        select: { id: true },
      });
      if (!owned) {
        throw new ForbiddenException('You do not have permission to cancel this task.');
      }
    }

    const state = await job.getState().catch(() => 'unknown');
    if (state === 'waiting' || state === 'delayed' || state === 'prioritized' || state === 'paused') {
      await job.remove();
      return { success: true, status: 'removed', jobId, message: 'Queued task removed.' };
    }

    if (state === 'active') {
      await job.updateData({
        ...(job.data || {}),
        cancelRequested: true,
      });
      const prevProgress = typeof job.progress === 'object' && job.progress !== null ? job.progress : {};
      await job
        .updateProgress({
          ...prevProgress,
          cancelRequested: true,
          stage: 'Cancelling',
          message: 'Stopping AI operation...',
          updatedAt: Date.now(),
        })
        .catch(() => {});
      return { success: true, status: 'cancelling', jobId, message: 'Cancellation requested.' };
    }

    return { success: false, status: state, jobId, message: 'Task is no longer running.' };
  }

  async translateArtifactToEnglish(id: string, userId: string, options: TransformOptions = {}) {
    return this.transformArtifactContent(id, userId, 'TRANSLATE', options);
  }

  async formatArtifactDocument(id: string, userId: string, options: TransformOptions = {}) {
    return this.transformArtifactContent(id, userId, 'FORMAT', options);
  }

  async generateArtifactSummary(id: string, userId: string, model?: string) {
    const artifact = await this.getArtifact(id, userId);
    if (!artifact) throw new BadRequestException('Artifact not found');

    const excerpt = buildRepresentativeExcerpt(artifact.content || '', 12000) || artifact.title || '';
    const prompt = `Write a concise, insightful 2-3 sentence AI summary of the following document.
Focus only on the core concepts and the main takeaway.
Respond ONLY with the summary text itself.

DOCUMENT:
${excerpt}`;

    const summary = await this.llmService.generateText({
      modelType: 'SUMMARIZATION',
      modelParam: model,
      prompt,
      numCtx: 6144,
      numPredict: 512,
      priority: 'high',
      cacheable: true,
    });

    return this.updateArtifactSummary(id, summary.trim(), userId);
  }

  private async transformArtifactContent(
    id: string,
    userId: string,
    mode: TransformMode,
    options: TransformOptions,
  ) {
    const artifact = await this.getArtifact(id, userId);
    if (!artifact) throw new BadRequestException('Artifact not found');
    if (!artifact.content?.trim()) {
      throw new BadRequestException('Artifact has no content to process');
    }

    let resolvedTitle: string | undefined;
    if (artifact.sourceUrl && isYouTubeUrl(artifact.sourceUrl) && looksLikeUrl(artifact.title)) {
      resolvedTitle = (await fetchYouTubeTitle(artifact.sourceUrl)) ?? undefined;
    }

    const finalContent = await transformTextInChunks(
      artifact.content,
      mode,
      this.llmService,
      this.logger,
      options,
    );

    return this.updateArtifactContent(id, finalContent, userId, resolvedTitle);
  }

  async updateArtifactSummary(id: string, newSummary: string, userId: string) {
    return this.prisma.artifact.update({
      where: { id, userId },
      data: {
        summary: {
          upsert: {
            create: { text: newSummary, userId },
            update: { text: newSummary },
          },
        },
      },
      include: {
        summary: true,
      },
    });
  }

  async renameArtifact(id: string, title: string, userId: string) {
    return this.prisma.artifact.update({
      where: { id, userId },
      data: { title },
    });
  }

  async deleteArtifact(id: string, userId: string) {
    const deleted = await this.prisma.artifact.deleteMany({
      where: { id, userId },
    });
    if (deleted.count > 0) {
      await pruneOrphanGraphNodes(this.prisma, userId).catch((err) => {
        this.logger.warn(`Failed to prune orphan graph nodes after delete: ${err?.message || err}`);
      });
    }
    return deleted;
  }
}
