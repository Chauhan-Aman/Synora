import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LlmService } from './llm.service';

@UseGuards(JwtAuthGuard)
@Controller('llm')
export class LlmController {
  constructor(private readonly llmService: LlmService) {}

  /** Live snapshot of Ollama inventory, warm GPU models, circuit breakers, queues, caches, and telemetry. */
  @Get('pipeline')
  getPipelineStatus() {
    return this.llmService.getPipelineStatus();
  }

  @Get('status')
  getStatus() {
    return this.llmService.getPipelineStatus();
  }
}

