import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { KnowledgeService } from './knowledge.service';

@Injectable()
export class KnowledgeCronService {
  private readonly logger = new Logger(KnowledgeCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledgeService: KnowledgeService,
  ) {}

  @Cron(CronExpression.EVERY_6_HOURS)
  async handleAutoInsights() {
    this.logger.log('Checking users for automatic insight synthesis...');
    const users = await this.prisma.user.findMany({ select: { id: true } });

    for (const user of users) {
      try {
        const ran = await this.knowledgeService.maybeAutoGenerateInsights(user.id);
        if (ran) {
          this.logger.log(`Auto-generated new insights for user ${user.id}`);
        }
      } catch (err: any) {
        this.logger.warn(
          `Auto-insights failed for user ${user.id}: ${err?.message || err}`,
        );
      }
    }
  }
}

