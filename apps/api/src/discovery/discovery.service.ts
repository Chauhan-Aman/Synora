import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { WebSearchService } from '../chat/web-search.service';
import { LlmService } from '../common/llm.service';
import { isYouTubeUrl } from '../common/url-metadata';

@Injectable()
export class DiscoveryService {
  private readonly logger = new Logger(DiscoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('capture-processing') private captureQueue: Queue,
    private readonly webSearch: WebSearchService,
    private readonly llmService: LlmService,
  ) {}

  async getFeed(userId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let recs = await this.prisma.recommendation.findMany({
      where: {
        userId,
        status: 'UNREAD',
        createdAt: { gte: today },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recs.length === 0) {
      this.logger.log(`No recent recommendations for user ${userId}. Generating new ones...`);
      recs = await this.generateDailyFeed(userId);
    }

    return recs;
  }

  async generateMore(userId: string) {
    this.logger.log(`User ${userId} requested more recommendations`);
    await this.prisma.recommendation.updateMany({
      where: { userId, status: 'UNREAD' },
      data: { status: 'DISMISSED' },
    });
    return this.generateDailyFeed(userId);
  }

  async generateCustom(userId: string, topic: string) {
    this.logger.log(`User ${userId} requested custom topic: ${topic}`);
    const recommendation = await this.prisma.recommendation.create({
      data: {
        userId,
        title: topic,
        type: 'CONCEPT',
        description: `Custom exploration of ${topic}`,
        reasoning: 'Requested by you',
        status: 'UNREAD',
      },
    });

    await this.exploreRecommendation(userId, recommendation.id);
    return recommendation;
  }

  private async generateDailyFeed(userId: string) {
    const [topTopics, recentSummaries, priorRecs] = await Promise.all([
      this.prisma.topic.findMany({
        where: {
          userId,
          artifacts: { some: { status: 'completed' } },
        },
        include: { _count: { select: { artifacts: { where: { status: 'completed' } } } } },
        orderBy: { artifacts: { _count: 'desc' } },
        take: 10,
      }),
      this.prisma.summary.findMany({
        where: { userId },
        orderBy: { artifact: { createdAt: 'desc' } },
        take: 5,
      }),
      this.prisma.recommendation.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: { title: true },
      }),
    ]);

    if (topTopics.length === 0 && recentSummaries.length === 0) {
      return [];
    }

    const topicNames = topTopics.map((t) => t.name).join(', ');
    const summaryTexts = recentSummaries.map((s) => s.text).join('\n- ');
    const avoidTitles = priorRecs.map((r) => r.title).filter(Boolean);
    const avoidNote =
      avoidTitles.length > 0
        ? `\nDO NOT repeat or closely duplicate any of these already-suggested topics:\n[${avoidTitles.join(', ')}]\n`
        : '';

    const prompt = `
You are an intelligent discovery engine. The user has a personal knowledge graph with the following core interests (Top Topics):
[${topicNames}]

Recent things they learned about:
- ${summaryTexts || 'No recent learnings'}
${avoidNote}
Your task is to expand their horizons based on their unique taste profile. You must generate exactly 4 recommendations:
1. Three "CONCEPT" recommendations: fascinating, deeply adjacent concepts they haven't explicitly captured but would love based on their interests.
2. One "SYNTHESIS" recommendation: a creative and surprising connection between two completely disparate topics from their interests.

Output ONLY a valid JSON object matching this schema. Do NOT wrap it in markdown block quotes.
{
  "recommendations": [
    {
      "title": "Name of the concept or synthesis",
      "description": "A compelling 2-sentence hook explaining what this is",
      "reasoning": "A 1-sentence explanation of why this was recommended based on their knowledge graph",
      "type": "CONCEPT"
    }
  ]
}
`;

    try {
      const parsed = await this.llmService.generateJson<{ recommendations?: any[] }>({
        modelType: 'REASONING',
        prompt,
        numCtx: 8192,
        numPredict: 1536,
        priority: 'high',
      });
      const items = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];
      return this.createRecommendations(userId, items);
    } catch (error) {
      this.logger.error(`Failed to generate daily feed: ${(error as Error).message}`);
      return [];
    }
  }

  async exploreRecommendation(userId: string, id: string) {
    const recommendation = await this.prisma.recommendation.findUnique({
      where: { id, userId },
    });

    if (!recommendation) {
      throw new Error('Recommendation not found');
    }

    let targetUrl = `synora://discovery/${recommendation.id}`;
    let selectedScrapedContent = '';
    let hasVerifiedHttpPage = false;

    try {
      const results = await this.webSearch.search(recommendation.title, 3);
      const usableResult = results.find(
        (r) => r.url?.startsWith('http') && !isYouTubeUrl(r.url) && (r.content?.length ?? 0) > 250,
      );
      if (usableResult) {
        targetUrl = usableResult.url;
        selectedScrapedContent = usableResult.content;
        hasVerifiedHttpPage = true;
      } else if (results.length > 0 && results[0].snippet) {
        selectedScrapedContent = results.map((r) => `${r.title}: ${r.snippet}`).join('\n\n');
      }
    } catch {
      this.logger.warn(`Search failed for ${recommendation.title}; synthesizing fallback text artifact.`);
    }

    const fallbackTextContent = [
      recommendation.title,
      recommendation.description,
      recommendation.reasoning,
      selectedScrapedContent,
    ]
      .filter(Boolean)
      .join('\n\n');

    const artifact = await this.prisma.artifact.create({
      data: {
        userId,
        title: recommendation.title,
        type: hasVerifiedHttpPage ? 'URL' : 'TEXT',
        status: 'pending',
        sourceUrl: targetUrl,
        content: hasVerifiedHttpPage ? undefined : fallbackTextContent,
      },
    });

    await this.prisma.recommendation.update({
      where: { id },
      data: { status: 'SAVED' },
    });

    await this.captureQueue.add(
      'process-artifact',
      {
        artifactId: artifact.id,
        userId,
        artifactTitle: artifact.title || recommendation.title,
      },
      { removeOnComplete: { age: 120, count: 30 }, removeOnFail: { age: 120, count: 30 } },
    );

    return artifact;
  }

  async getTasteProfile(userId: string) {
    const topTopics = await this.prisma.topic.findMany({
      where: {
        userId,
        artifacts: { some: { status: 'completed' } },
      },
      include: { _count: { select: { artifacts: { where: { status: 'completed' } } } } },
      orderBy: { artifacts: { _count: 'desc' } },
      take: 10,
    });

    if (topTopics.length === 0) {
      return {
        profile: "We don't have enough data to determine your taste profile yet. Start capturing more knowledge!",
      };
    }

    const topicNames = topTopics.map((t) => t.name).join(', ');

    const prompt = `
You are an expert psychological profiler. Based on the following topics the user frequently explores:
[${topicNames}]

Write a 2-sentence summary of their intellectual "taste profile" and aesthetic. Keep it insightful, flattering, and punchy.
Do not use conversational filler or quotes. Just output the 2 sentences directly.
    `.trim();

    try {
      const responseText = await this.llmService.generateText({
        modelType: 'REASONING',
        prompt,
        numCtx: 8192,
        numPredict: 256,
      });
      return { profile: responseText.trim() };
    } catch {
      this.logger.error('Failed to generate taste profile');
      return { profile: 'An explorer of ideas, always seeking deeper connections across diverse domains.' };
    }
  }

  async diveDeeper(userId: string, sourceRecommendationId: string) {
    const sourceRec = await this.prisma.recommendation.findUnique({
      where: { id: sourceRecommendationId, userId },
    });

    if (!sourceRec) throw new Error('Source recommendation not found');

    const prompt = `
You are an intelligent discovery engine. The user has explicitly chosen to "Dive Deeper" into this specific concept:
TITLE: ${sourceRec.title}
DESCRIPTION: ${sourceRec.description}

Your task is to generate exactly 3 new "CONCEPT" recommendations that represent deeper, more obscure, or highly specific sub-domains branching off of this concept.

Output ONLY a valid JSON object matching this schema. Do NOT wrap it in markdown block quotes.
{
  "recommendations": [
    {
      "title": "Name of the deeper concept",
      "description": "A compelling 2-sentence hook explaining what this is",
      "reasoning": "A 1-sentence explanation of why this was recommended",
      "type": "CONCEPT"
    }
  ]
}
    `.trim();

    try {
      const parsed = await this.llmService.generateJson<{ recommendations?: any[] }>({
        modelType: 'REASONING',
        prompt,
        numCtx: 6144,
        numPredict: 1024,
        priority: 'high',
      });
      const items = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];
      return this.createRecommendations(userId, items, 'CONCEPT');
    } catch (error) {
      this.logger.error('Failed to generate deeper dive', error);
      return [];
    }
  }

  private async createRecommendations(userId: string, items: any[], forcedType?: string) {
    const createdRecs = [];
    for (const rec of items) {
      const created = await this.prisma.recommendation.create({
        data: {
          title: rec.title || 'Unknown Concept',
          description: rec.description || 'No description provided.',
          reasoning: rec.reasoning || 'Generated based on your interests.',
          type: forcedType || rec.type || 'CONCEPT',
          imageUrl: null,
          userId,
        },
      });
      createdRecs.push(created);
    }
    return createdRecs;
  }
}
