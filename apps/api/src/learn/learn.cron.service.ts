import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { LlmService } from '../common/llm.service';

@Injectable()
export class LearnCronService {
  private readonly logger = new Logger(LearnCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmService: LlmService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleDailySpacedRepetition() {
    this.logger.log('Running daily SM-2 Spaced Repetition Cron Job...');

    const today = new Date();
    const dueFlashcards = await this.prisma.flashcard.findMany({
      where: {
        nextReviewDate: {
          lte: today,
        },
      },
    });
    this.logger.log(`Found ${dueFlashcards.length} flashcards due for review.`);

    const users = await this.prisma.user.findMany();

    for (const user of users) {
      // Only consider topics that actually have completed artifacts with indexed chunks
      const topics = await this.prisma.topic.findMany({
        where: {
          userId: user.id,
          artifacts: {
            some: {
              status: 'completed',
              chunks: { some: {} },
            },
          },
        },
        include: {
          artifacts: {
            where: { status: 'completed', chunks: { some: {} } },
            include: {
              chunks: { take: 5 },
              flashcards: { select: { question: true } },
            },
          },
        },
      });

      if (topics.length === 0) continue;

      // Prioritize topics whose artifacts currently have the fewest flashcards
      const sortedTopics = [...topics].sort((a, b) => {
        const countA = a.artifacts.reduce((sum, art) => sum + art.flashcards.length, 0);
        const countB = b.artifacts.reduce((sum, art) => sum + art.flashcards.length, 0);
        return countA - countB;
      });

      const candidatePool = sortedTopics.slice(0, Math.min(3, sortedTopics.length));
      const chosenTopic = candidatePool[Math.floor(Math.random() * candidatePool.length)];
      const sourceArtifact = chosenTopic.artifacts.find((a) => a.chunks.length > 0);
      if (!sourceArtifact) continue;

      const contextText = sourceArtifact.chunks
        .slice(0, 5)
        .map((c) => c.text)
        .join('\n\n');
      if (!contextText.trim()) continue;

      const existingQuestions = sourceArtifact.flashcards.map((f) => f.question);
      const avoidSection =
        existingQuestions.length > 0
          ? `\nDO NOT repeat any of these existing questions:\n- ${existingQuestions.join('\n- ')}\n`
          : '';

      this.logger.log(
        `Generating daily reinforcement flashcard for user ${user.id} on topic: ${chosenTopic.name}`,
      );

      const prompt = `
        You are a tutor creating flashcards for spaced repetition.
        The user is studying the topic: "${chosenTopic.name}" (from "${sourceArtifact.title || 'Saved Document'}").
        ${avoidSection}
        Using ONLY the following context, generate 1 highly specific Question & Answer flashcard in English to test their knowledge.
        DO NOT include markdown formatting outside the JSON.

        CONTEXT:
        ${contextText}

        Respond with ONLY a valid JSON object matching this schema:
        {
          "question": "A specific question",
          "answer": "The specific factual answer"
        }
      `;

      try {
        const parsed = await this.llmService.generateJson<{ question?: string; answer?: string }>({
          modelType: 'EXTRACTION',
          prompt,
          numCtx: 6144,
          numPredict: 512,
          priority: 'low',
        });
        if (parsed.question && parsed.answer) {
          await this.prisma.flashcard.create({
            data: {
              question: parsed.question,
              answer: parsed.answer,
              userId: user.id,
              artifactId: sourceArtifact.id,
            },
          });
          this.logger.log(`Successfully generated new flashcard: ${parsed.question}`);
        }
      } catch (err) {
        this.logger.error(`Failed to generate flashcard: ${(err as Error).message}`);
      }
    }

    this.logger.log('Daily Spaced Repetition Cron Job completed.');
  }
}
