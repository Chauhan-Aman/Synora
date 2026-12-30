import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LlmService } from '../common/llm.service';
import { buildRepresentativeExcerpt } from '../common/text-chunker';
import type { Response } from 'express';

const MAX_PUBLISH_CONTEXT_CHARS = 14_000;

@Injectable()
export class PublishService {
  private readonly logger = new Logger(PublishService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmService: LlmService,
  ) {}

  async getUserPreferences(userId: string): Promise<string> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { preferences: true },
      });
      return user?.preferences?.trim() || '';
    } catch {
      return '';
    }
  }

  async getKnowledgeContext(userId: string, topicIds: string[], artifactIds: string[]): Promise<string> {
    const sections: string[] = [];
    const seenArtifactIds = new Set<string>();
    let totalChars = 0;

    const pushArtifact = (
      artifact: any,
      topicLabel?: string,
      excerptChars = 1200,
    ) => {
      if (!artifact?.id || seenArtifactIds.has(artifact.id)) return;
      if (totalChars >= MAX_PUBLISH_CONTEXT_CHARS) return;
      seenArtifactIds.add(artifact.id);

      const header = topicLabel
        ? `### ${artifact.title || 'Untitled'} (Topic: ${topicLabel})`
        : `### ${artifact.title || 'Untitled'}`;
      const parts: string[] = [header];
      if (artifact.sourceUrl) parts.push(`URL: ${artifact.sourceUrl}`);
      if (artifact.summary?.text) parts.push(`Summary: ${artifact.summary.text}`);
      if (artifact.content) {
        parts.push(`Key Details:\n${buildRepresentativeExcerpt(artifact.content, excerptChars)}`);
      }

      const block = parts.join('\n');
      const remaining = MAX_PUBLISH_CONTEXT_CHARS - totalChars;
      const finalBlock = block.length > remaining ? `${block.slice(0, remaining)}...` : block;
      sections.push(finalBlock);
      totalChars += finalBlock.length + 2;
    };

    if (artifactIds && artifactIds.length > 0) {
      const artifacts = await this.prisma.artifact.findMany({
        where: { id: { in: artifactIds }, userId, status: 'completed' },
        include: { summary: true },
        take: 6,
      });

      for (const artifact of artifacts) {
        pushArtifact(artifact, undefined, 1600);
      }
    }

    if (topicIds && topicIds.length > 0) {
      const topics = await this.prisma.topic.findMany({
        where: { id: { in: topicIds }, userId },
        include: {
          artifacts: {
            where: { status: 'completed' },
            include: { summary: true },
            orderBy: { createdAt: 'desc' },
            take: 4,
          },
        },
        take: 10,
      });

      for (const topic of topics) {
        for (const artifact of topic.artifacts) {
          pushArtifact(artifact, topic.name, 1100);
        }
      }
    }

    return sections.join('\n\n');
  }

  async streamPublish(
    userId: string,
    topicIds: string[],
    artifactIds: string[],
    promptFactory: (context: string, preferences: string) => string,
    res: Response,
    modelParam?: string,
  ) {
    try {
      const [context, preferences] = await Promise.all([
        this.getKnowledgeContext(userId, topicIds || [], artifactIds || []),
        this.getUserPreferences(userId),
      ]);
      const prompt = promptFactory(context, preferences);

      // streamToResponse emits the terminal { type: 'done' } event in its finally block
      await this.llmService.streamToResponse(
        {
          modelType: 'DRAFTING',
          modelParam,
          prompt,
          stream: true,
          numCtx: 10240,
          numPredict: 2560,
          priority: 'high',
        },
        res,
      );
      if (!res.writableEnded) {
        res.end();
      }
    } catch (error: any) {
      this.logger.error(`Publish error: ${error.message}`);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', message: 'Failed to generate content' })}\n\n`);
        res.end();
      }
    }
  }
}
