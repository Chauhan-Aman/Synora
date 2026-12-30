import { Module } from '@nestjs/common';
import { InferenceProcessor } from './inference.processor/inference.processor';
import { PrismaModule } from '../prisma/prisma.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';

@Module({
  imports: [PrismaModule, KnowledgeModule],
  providers: [InferenceProcessor],
})
export class InferenceModule {}
