import { Module, Global } from '@nestjs/common';
import { LlmService } from './llm.service';
import { LlmController } from './llm.controller';
import { ToolRegistryService } from './tools/tool-registry.service';
import { PrismaModule } from '../prisma/prisma.module';

/**
 * CommonModule — globally provides the core AI infrastructure:
 * - LlmService: Unified 7-stage LLM routing, resilience, caching, and telemetry pipeline.
 * - LlmController: Authenticated live inspection endpoints (/llm/status, /llm/pipeline).
 * - ToolRegistryService: Manages the registry of all AgentTool classes.
 *
 * Both services are exported globally so all other modules can inject them
 * without explicitly importing CommonModule.
 */
@Global()
@Module({
  imports: [PrismaModule],
  controllers: [LlmController],
  providers: [LlmService, ToolRegistryService],
  exports: [LlmService, ToolRegistryService],
})
export class CommonModule {}
