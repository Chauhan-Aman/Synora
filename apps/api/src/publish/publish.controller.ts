import { Controller, Post, Body, Logger, UseGuards, Res } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PublishService } from './publish.service';

const TONE_MAP: Record<string, string> = {
  professional: 'authoritative, crisp, and professional',
  conversational: 'conversational, clear, and engaging (using "you" and "we")',
  academic: 'formal, rigorous, and analytical with precise terminology',
};

function formatStyleAndPrefs(style: string, preferences: string): { tone: string; prefBlock: string } {
  const tone = TONE_MAP[style] || TONE_MAP.conversational;
  const prefBlock = preferences
    ? `\nUSER CUSTOM INSTRUCTIONS (apply to voice/structure without inventing facts):\n${preferences}\n`
    : '';
  return { tone, prefBlock };
}

const GROUNDING_RULE =
  'GROUNDING: Base claims, examples, and technical details strictly on the KNOWLEDGE BASE below. NEVER fabricate statistics, fake case studies, URLs, or personal anecdotes not supported by the source material.';

@UseGuards(JwtAuthGuard)
@Controller('publish')
export class PublishController {
  private readonly logger = new Logger(PublishController.name);

  constructor(private readonly publishService: PublishService) {}

  private setupSseHeaders(res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
  }

  @Post('blog')
  async generateBlog(
    @Body('topicIds') topicIds: string[],
    @Body('artifactIds') artifactIds: string[],
    @Body('style') style: string,
    @Body('model') model: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    this.logger.log(`Generating blog post for user ${user.userId} (style=${style || 'conversational'})`);
    this.setupSseHeaders(res);

    const promptFactory = (context: string, prefs: string) => {
      const { tone, prefBlock } = formatStyleAndPrefs(style, prefs);
      return `You are an expert technical blog writer. Write a rich, cohesive blog post synthesizing the author's saved knowledge base.
${prefBlock}
${GROUNDING_RULE}

KNOWLEDGE BASE:
${context || 'No specific saved documents matched — write a concise primer strictly scoped to the selected topic.'}

INSTRUCTIONS:
- Tone: ${tone}.
- Write in first person as the author distilling what they studied.
- Use clean markdown: # title, ## sections, **bold** key concepts, bullet lists or code snippets where helpful.
- Include a compelling opening, 3-5 substantive sections with concrete details from the notes, a concise takeaway/conclusion, and a short "References" bullet list of cited document titles.
- Target length: 700-1000 words.
- Output ONLY the post starting directly with \`# \`. No preamble or meta-commentary.`;
    };

    await this.publishService.streamPublish(user.userId, topicIds, artifactIds, promptFactory, res, model);
  }

  @Post('linkedin')
  async generateLinkedIn(
    @Body('topicIds') topicIds: string[],
    @Body('artifactIds') artifactIds: string[],
    @Body('style') style: string,
    @Body('model') model: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    this.logger.log(`Generating LinkedIn post for user ${user.userId} (style=${style || 'professional'})`);
    this.setupSseHeaders(res);

    const promptFactory = (context: string, prefs: string) => {
      const { tone, prefBlock } = formatStyleAndPrefs(style || 'professional', prefs);
      return `You are a sharp LinkedIn technical writer. Draft a high-signal LinkedIn post grounded in the author's saved notes.
${prefBlock}
${GROUNDING_RULE}

KNOWLEDGE BASE:
${context || 'No specific saved documents matched — focus on core practical takeaways.'}

INSTRUCTIONS:
- Tone: ${tone}.
- Open with a strong, specific insight hook (avoid clichés like "I'm thrilled to share" or "In today's fast-paced world").
- Short scannable paragraphs (1-2 sentences each) with concrete takeaways from the notes.
- Use at most 2-3 restrained emojis (zero if academic tone).
- Close with a thoughtful, specific question to spark discussion, followed by 4-6 focused hashtags on the last line.
- Target length: 180-280 words.
- Output plain text with line breaks (no markdown # headers). No preamble.`;
    };

    await this.publishService.streamPublish(user.userId, topicIds, artifactIds, promptFactory, res, model);
  }

  @Post('twitter')
  async generateTwitter(
    @Body('topicIds') topicIds: string[],
    @Body('artifactIds') artifactIds: string[],
    @Body('style') style: string,
    @Body('model') model: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    this.logger.log(`Generating Twitter thread for user ${user.userId} (style=${style || 'conversational'})`);
    this.setupSseHeaders(res);

    const promptFactory = (context: string, prefs: string) => {
      const { tone, prefBlock } = formatStyleAndPrefs(style, prefs);
      return `You are an expert X/Twitter thread editor. Turn the saved notes below into a tight, high-value 6-tweet thread.
${prefBlock}
${GROUNDING_RULE}

KNOWLEDGE BASE:
${context || 'No specific saved documents matched — focus on core principles.'}

INSTRUCTIONS:
- Tone: ${tone}.
- Output EXACTLY 6 tweets labeled \`1/\`, \`2/\`, \`3/\`, \`4/\`, \`5/\`, \`6/\`, separated by blank lines.
- Each tweet MUST be strictly under 260 characters (including the label).
- \`1/\` = crisp insight hook; \`2/\`–\`5/\` = concrete concepts/trade-offs from the notes; \`6/\` = concise takeaway + 2-3 hashtags.
- Plain text only (no markdown headers or bold markers). No preamble.`;
    };

    await this.publishService.streamPublish(user.userId, topicIds, artifactIds, promptFactory, res, model);
  }

  @Post('newsletter')
  async generateNewsletter(
    @Body('topicIds') topicIds: string[],
    @Body('artifactIds') artifactIds: string[],
    @Body('style') style: string,
    @Body('model') model: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    this.logger.log(`Generating Newsletter for user ${user.userId} (style=${style || 'conversational'})`);
    this.setupSseHeaders(res);

    const promptFactory = (context: string, prefs: string) => {
      const { tone, prefBlock } = formatStyleAndPrefs(style, prefs);
      return `You are an expert technical newsletter curator. Write an engaging, substantive newsletter issue synthesizing the knowledge below.
${prefBlock}
${GROUNDING_RULE}

KNOWLEDGE BASE:
${context || 'No specific saved documents matched.'}

INSTRUCTIONS:
- Tone: ${tone}.
- Start directly with \`Subject: \` followed by a specific, curiosity-driven subject line.
- Write a brief 2-3 sentence welcome framing why these notes matter together.
- Organize into 3-4 distinct sections with \`## \` headings and practical bullet takeaways drawn from the sources.
- End with a crisp closing thought and short sign-off.
- Target length: 450-650 words. No meta-commentary.`;
    };

    await this.publishService.streamPublish(user.userId, topicIds, artifactIds, promptFactory, res, model);
  }

  @Post('paper')
  async generatePaper(
    @Body('topicIds') topicIds: string[],
    @Body('artifactIds') artifactIds: string[],
    @Body('style') style: string,
    @Body('model') model: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    this.logger.log(`Generating Academic Paper for user ${user.userId} (style=${style || 'academic'})`);
    this.setupSseHeaders(res);

    const promptFactory = (context: string, prefs: string) => {
      const { tone, prefBlock } = formatStyleAndPrefs(style || 'academic', prefs);
      return `You are a rigorous academic writer synthesizing primary source notes into a structured research paper draft.
${prefBlock}
${GROUNDING_RULE}

KNOWLEDGE BASE:
${context || 'No specific saved documents matched.'}

INSTRUCTIONS:
- Tone: ${tone}.
- Structure with clean markdown headings: \`# Title\`, \`## Abstract\`, \`## 1. Introduction\`, \`## 2. Core Concepts & Analysis\` (with subsections as needed), \`## 3. Synthesis & Trade-Offs\`, \`## 4. Conclusion\`, and \`## References\` (listing exact source titles/URLs from the Knowledge Base).
- Clearly flag any open questions or areas where the provided sources lack empirical data rather than inventing numbers.
- Target length: 850-1200 words. Start directly with the \`# \` title.`;
    };

    await this.publishService.streamPublish(user.userId, topicIds, artifactIds, promptFactory, res, model);
  }
}
