import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  HttpException,
  HttpStatus,
  Logger,
  Res,
  Delete,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { LlmService } from '../common/llm.service';

import { PrismaService } from '../prisma/prisma.service';

import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';

/**
 * ChatController — the primary entry point for the Synora AI chat interface.
 *
 * Architecture:
 * - Accepts a user query, conversation history, and optional model preference.
 * - Immediately opens an SSE stream to the frontend for real-time progress.
 * - Builds a rich system prompt and delegates ALL reasoning and tool orchestration
 *   to the LlmService agentic loop (chatWithTools).
 * - The LLM itself decides when to search the web, read URLs, query the knowledge
 *   graph, run code, or perform calculations — without any hardcoded branching here.
 *
 * This follows the "Thin Controller, Fat Service" architectural principle.
 */
@UseGuards(OptionalJwtAuthGuard)
@Controller('chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(
    private readonly llmService: LlmService,
    private readonly prisma: PrismaService,
  ) {}

  @Post()
  async chat(
    @Body('query') query: string,
    @Body('history') history: any[],
    @Body('sessionId') clientSessionId: string | undefined,
    @Body('forceWebSearch') forceWebSearch: boolean | undefined,
    @CurrentUser() user: any,
    @Res() res: Response,
    @Body('model') modelParam?: string,
  ) {
    if (!query?.trim()) {
      throw new HttpException('Query is required', HttpStatus.BAD_REQUEST);
    }

    const userId: string = user?.userId ?? 'anonymous';

    try {
      // --- Session Management (with ownership verification) ---
      let sessionId = clientSessionId;

      if (userId !== 'anonymous') {
        if (sessionId) {
          const ownedSession = await this.prisma.chatSession.findUnique({
            where: { id: sessionId },
            select: { id: true, userId: true },
          });
          if (!ownedSession || ownedSession.userId !== userId) {
            throw new HttpException('Chat session not found', HttpStatus.NOT_FOUND);
          }
        } else {
          const newSession = await this.prisma.chatSession.create({
            data: {
              userId,
              title: query.trim().substring(0, 56) + (query.trim().length > 56 ? '...' : ''),
            },
          });
          sessionId = newSession.id;
        }

        await this.prisma.chatMessage.create({
          data: {
            sessionId: sessionId!,
            role: 'user',
            content: query.trim(),
          },
        });
        await this.prisma.chatSession
          .update({
            where: { id: sessionId! },
            data: { updatedAt: new Date() },
          })
          .catch(() => {});
      }

      // --- SSE Setup ---
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      
      // Tell frontend about the session ID so it can append future messages to it
      if (sessionId) {
        res.write(`data: ${JSON.stringify({ type: 'session_info', sessionId })}\n\n`);
      }

      const sendLog = (
        action: string,
        status: 'pending' | 'done' | 'error',
        message: string,
      ) => {
        res.write(
          `data: ${JSON.stringify({ type: 'log', log: { action, status, message } })}\n\n`,
        );
      };

      this.logger.log(`[Chat] User [${userId}] query: "${query}" (Session: ${sessionId || 'none'})`);

      let userPreferences = '';
      if (userId !== 'anonymous') {
        const dbUser = await this.prisma.user.findUnique({ where: { id: userId }, select: { preferences: true } });
        if (dbUser?.preferences) {
          userPreferences = `\n\nUser Preferences/Custom Instructions:\n${dbUser.preferences}`;
        }
      }

      // --- Build clean, bounded conversation history ---
      let rawHistory = Array.isArray(history) ? history : [];
      if (rawHistory.length === 0 && userId !== 'anonymous' && sessionId) {
        const dbMessages = await this.prisma.chatMessage.findMany({
          where: { sessionId },
          orderBy: { createdAt: 'desc' },
          take: 11, // includes the user message we just saved
          select: { role: true, content: true },
        });
        // Drop the newest message (it matches current `query`) and restore chronological order
        rawHistory = dbMessages.slice(1).reverse();
      }

      const historyMessages = rawHistory
        .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string' && m.content.trim().length > 0)
        .filter((m: any) => !m.content.includes('**System Error:**'))
        .slice(-10)
        .map((m: any) => ({
          role: m.role,
          content: m.content.length > 1600 ? `${m.content.slice(0, 1600)}... [truncated]` : m.content,
        }));

      const today = new Date().toISOString().split('T')[0];
      const forceWebRule = forceWebSearch
        ? '\n- FORCE WEB SEARCH IS ON: You MUST call `web_search` (and `web_scrape` on the top result if useful) before answering so the response reflects current live information.'
        : '';

      const systemPrompt = `You are Synora, an intelligent personal Knowledge OS assistant. Today's date is ${today}.

LANGUAGE RULE: Think and respond strictly in fluent ENGLISH unless the user explicitly asks for another language. NEVER emit internal translation notes or filler.

AVAILABLE TOOLS:
- knowledge_graph_search: Hybrid semantic + full-text search across the user's private saved documents. Call this FIRST for questions about their notes, saved links, concepts, or past reading.
- web_search: Search the live web for current events, recent releases, or facts not in the user's saved library.
- web_scrape: Read the full text of a promising URL returned by web_search (or provided by the user).
- calculator: Evaluate exact mathematical expressions.
- code_runner: Run Python scripts for computations, data transformations, or algorithmic checks.

RESPONSE & GROUNDING RULES:
1. Ground claims in tool results whenever you use tools. Cite saved documents by exact title (and URL if returned) — e.g., *Source: "System Design for Beginners"*.
2. NEVER invent or assume saved notes, quotes, statistics, or URLs. If \`knowledge_graph_search\` returns nothing relevant, say so clearly and either answer from general knowledge (labeled clearly) or search the web.
3. Structure longer answers cleanly with concise headings, bullet points, or code blocks so they are effortless to scan.
4. For simple conceptual or follow-up questions already answered in conversation history, answer directly and concisely without redundant tool calls.
5. Prefer direct, high-signal explanations over vague fluff or robotic openers ("As an AI...").${forceWebRule}

${userPreferences ? `USER CUSTOM INSTRUCTIONS (follow for tone/style without breaking grounding or safety rules):\n${userPreferences.trim()}` : ''}`.trim();

      const messages = [
        { role: 'system', content: systemPrompt },
        ...historyMessages,
        { role: 'user', content: query },
      ];

      sendLog('Thinking', 'done', 'Analyzed your query — selecting the best approach...');

      // --- Delegate to the Autonomous Agentic Loop ---
      const finalAssistantText = await this.llmService.chatWithTools(
        'REASONING',
        modelParam,
        messages as any,
        res,
        userId,
        {
          onToolCall: (toolName, args) => {
            this.logger.log(`[Agent] Calling tool: [${toolName}]`);
            const toolLabels: Record<string, string> = {
              web_search: `Searching the web for: "${args.query}"`,
              web_scrape: `Reading page: ${args.url}`,
              knowledge_graph_search: `Searching your knowledge graph for: "${args.query}"`,
              code_runner: 'Running Python script...',
              calculator: `Calculating: ${args.expression}`,
            };
            sendLog(
              this.formatToolName(toolName),
              'pending',
              toolLabels[toolName] ?? `Executing ${toolName}...`,
            );
          },
          onToolResult: (toolName, result) => {
            this.logger.log(
              `[Agent] Tool [${toolName}] returned ${result.length} chars.`,
            );
            sendLog(
              this.formatToolName(toolName),
              'done',
              `${this.formatToolName(toolName)} completed.`,
            );
          },
          onSources: (sources) => {
            res.write(`data: ${JSON.stringify({ type: 'metadata', sources })}\n\n`);
          },
        },
      );

      // Save non-empty assistant response to DB
      const trimmedFinal = (finalAssistantText || '').trim();
      if (!trimmedFinal) {
        res.write(
          `data: ${JSON.stringify({
            type: 'text',
            text: "I couldn't produce a complete answer for that request. Please try rephrasing or check that Ollama is responding.",
          })}\n\n`,
        );
      } else if (userId !== 'anonymous' && sessionId) {
        await this.prisma.chatMessage.create({
          data: {
            sessionId: sessionId,
            role: 'assistant',
            content: trimmedFinal,
          },
        });
      }

      sendLog('Generating', 'done', 'Response complete.');

      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
      this.logger.log(`[Chat] Stream complete for user [${userId}].`);
    } catch (error: any) {
      this.logger.error(`[Chat] Error for user [${userId}]: ${error.message}`, error.stack);

      if (!res.headersSent) {
        const statusCode =
          typeof error?.getStatus === 'function'
            ? error.getStatus()
            : HttpStatus.INTERNAL_SERVER_ERROR;
        const message =
          statusCode < 500
            ? error.message
            : 'Failed to communicate with Synora.';
        res.status(statusCode).json({ message });
      } else {
        res.write(
          `data: ${JSON.stringify({
            type: 'text',
            text: '\n\n**System Error:** Failed to connect to Synora. Please ensure Ollama is running (`ollama serve`) and the selected model has been pulled.',
          })}\n\n`,
        );
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
    }
  }

  @Get('sessions')
  async getSessions(@CurrentUser() user: any) {
    if (!user?.userId) return [];
    
    return this.prisma.chatSession.findMany({
      where: { userId: user.userId },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true
      }
    });
  }

  @Get('sessions/:id')
  async getSessionMessages(@Param('id') sessionId: string, @CurrentUser() user: any) {
    if (!user?.userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);

    const session = await this.prisma.chatSession.findUnique({
      where: { id: sessionId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' }
        }
      }
    });

    if (!session || session.userId !== user.userId) {
      throw new HttpException('Session not found', HttpStatus.NOT_FOUND);
    }

    return session;
  }

  @Delete('sessions/:id')
  async deleteSession(@Param('id') sessionId: string, @CurrentUser() user: any) {
    if (!user?.userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);

    const session = await this.prisma.chatSession.findUnique({
      where: { id: sessionId }
    });

    if (!session || session.userId !== user.userId) {
      throw new HttpException('Session not found', HttpStatus.NOT_FOUND);
    }

    await this.prisma.chatSession.delete({
      where: { id: sessionId }
    });

    return { success: true };
  }

  @Post('sessions/:id/rename')
  async renameSession(
    @Param('id') sessionId: string,
    @Body('title') title: string,
    @CurrentUser() user: any,
  ) {
    if (!user?.userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    if (!title?.trim()) throw new HttpException('Title is required', HttpStatus.BAD_REQUEST);

    const session = await this.prisma.chatSession.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== user.userId) {
      throw new HttpException('Session not found', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.chatSession.update({
      where: { id: sessionId },
      data: { title: title.trim() },
    });

    return updated;
  }

  /**
   * Converts a snake_case tool name into a human-readable label for the UI.
   */
  private formatToolName(toolName: string): string {
    const labels: Record<string, string> = {
      web_search: 'Web Search',
      web_scrape: 'Web Scrape',
      knowledge_graph_search: 'Knowledge Graph',
      code_runner: 'Code Execution',
      calculator: 'Calculator',
    };
    return labels[toolName] ?? toolName;
  }
}
