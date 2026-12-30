import { Logger } from '@nestjs/common';
import { LlmService } from './llm.service';
import { splitTextIntoChunks } from './text-chunker';
import { hasNonEnglishScript } from './json-utils';
import type { TaskCategory } from './model-router';

export type TransformMode = 'TRANSLATE' | 'FORMAT';

export class TaskCancelledError extends Error {
  constructor(message = 'TASK_CANCELLED: Task cancelled by user') {
    super(message);
    this.name = 'TaskCancelledError';
  }
}

export function isTaskCancelledError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TaskCancelledError) return true;
  const anyErr = err as any;
  const msg = String(anyErr?.message ?? err ?? '');
  return (
    anyErr?.name === 'AbortError' ||
    anyErr?.name === 'TaskCancelledError' ||
    msg.includes('TASK_CANCELLED') ||
    msg.toLowerCase().includes('cancelled by user')
  );
}

export interface TransformProgress {
  current: number;
  total: number;
  percent: number;
  stage: string;
  message: string;
  partialContent: string;
  etaSeconds?: number;
}

export interface TransformOptions {
  model?: string;
  onProgress?: (progress: TransformProgress) => void | Promise<void>;
  shouldAbort?: () => boolean;
  signal?: AbortSignal;
}

const PREAMBLE_LINE_RE =
  /^(?:(?:sure|certainly|of course)[,!.\s]+)?here(?:'s| is)\s+(?:the\s+)?(?:english\s+)?(?:translation|formatted|revised|cleaned)[^:\n]*:\s*/i;

/** Strips common LLM conversational preamble lines from translated/formatted chunks. */
export function stripTransformPreamble(text: string): string {
  const trimmed = (text || '').trim();
  const lines = trimmed.split(/\r?\n/);
  if (lines.length > 1 && PREAMBLE_LINE_RE.test(lines[0].trim())) {
    lines.shift();
    return lines.join('\n').trim();
  }
  return trimmed.replace(PREAMBLE_LINE_RE, '').trim();
}

/** Counts non-Latin script characters (Devanagari, Arabic, CJK, Cyrillic, etc.) remaining in text. */
export function countNonEnglishChars(text: string): number {
  const matches = (text || '').match(
    /[\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF\u0400-\u04FF\u0E00-\u0E7F\uAC00-\uD7AF\u3040-\u309F\u30A0-\u30FF]/g,
  );
  return matches ? matches.length : 0;
}

export function needsTranslationRetry(sourceChunk: string, result: string): boolean {
  if (!hasNonEnglishScript(sourceChunk)) return false;
  const nonEnglishCount = countNonEnglishChars(result);
  return nonEnglishCount > Math.max(15, Math.floor(result.length * 0.05));
}

/**
 * Translates or formats arbitrarily long documents in bounded chunks via Synora's
 * unified LLM pipeline chain. Validation, preamble stripping, retries, and model
 * escalation (`llama3.1` -> `qwen2.5:14b`) happen inside the pipeline itself.
 */
export async function transformTextInChunks(
  content: string,
  mode: TransformMode,
  llmService: LlmService,
  logger: Logger,
  options: TransformOptions = {},
): Promise<string> {
  const chunks = splitTextIntoChunks(content, 3500);
  if (chunks.length === 0) {
    throw new Error('Artifact has no content to process');
  }

  const taskCategory: TaskCategory = mode === 'TRANSLATE' ? 'TRANSLATION' : 'FORMATTING';
  const transformedParts: string[] = [];
  const startedAt = Date.now();

  await options.onProgress?.({
    current: 0,
    total: chunks.length,
    percent: 2,
    stage: mode === 'TRANSLATE' ? 'Preparing translation' : 'Preparing formatting',
    message:
      mode === 'TRANSLATE'
        ? `Translating section 1 of ${chunks.length} to English...`
        : `Formatting section 1 of ${chunks.length}...`,
    partialContent: '',
  });

  for (let i = 0; i < chunks.length; i++) {
    if (options.shouldAbort?.() || options.signal?.aborted) {
      throw new TaskCancelledError();
    }

    const chunk = chunks[i];
    const previousTail =
      i > 0 && transformedParts[i - 1]
        ? transformedParts[i - 1].slice(-180).trim()
        : '';

    const continuityNote = previousTail
      ? `\nCONTINUITY CONTEXT (last lines of previous section — DO NOT repeat or translate this):\n"""\n${previousTail}\n"""\n`
      : '';

    const prompt =
      mode === 'TRANSLATE'
        ? `You are a professional technical translator.
Translate Section ${i + 1} of ${chunks.length} below from its source language (e.g., Hindi/Hinglish) into clear, complete, natural ENGLISH markdown.

STRICT RULES:
1. Output MUST be 100% in ENGLISH. Translate EVERY sentence, idea, example, and technical term starting from the very first word.
2. NEVER summarize, skip the opening sentences, or leave Hindi/Devanagari script untranslated.
3. Clean only verbal filler tics ("theek hai", "okay so") and format into readable paragraphs/bullet points.
4. Add a concise ## Topic heading ONLY when a major new subject starts here.
5. Start directly with the translated English text. NEVER write "Here is the translation" or any intro/outro.${continuityNote}

SOURCE SECTION (${i + 1}/${chunks.length}):
${chunk}`
        : `You are an expert technical editor.
Format Section ${i + 1} of ${chunks.length} below into clean, structured markdown while preserving all content.

STRICT RULES:
1. Preserve ALL technical details, explanations, logic, examples, formulas, and wording from the very first sentence to the last. DO NOT summarize or omit content.
2. Break large walls of text into readable paragraphs and bullet points.
3. Add a concise ## Topic heading ONLY when a distinct new subject starts here.
4. Start directly with the formatted markdown. NEVER write "Here is the formatted text" or any intro/outro.${continuityNote}

SOURCE SECTION (${i + 1}/${chunks.length}):
${chunk}`;

    const minExpectedLength = chunk.length >= 500 ? Math.floor(chunk.length * 0.15) : 1;

    const result = await llmService.generateText({
      modelType: taskCategory,
      modelParam: options.model,
      prompt,
      numCtx: 6144,
      numPredict: 3072,
      temperature: mode === 'TRANSLATE' ? 0.2 : 0.1,
      priority: 'low',
      cacheable: true,
      signal: options.signal,
      transformOutput: stripTransformPreamble,
      validate: (output) => {
        if (!output || output.length < minExpectedLength) {
          return {
            ok: false,
            reason: `Output too short (${output.length} chars for ${chunk.length} input chars)`,
          };
        }
        if (mode === 'TRANSLATE' && needsTranslationRetry(chunk, output)) {
          return {
            ok: false,
            reason: 'Translation left untranslated non-English script',
          };
        }
        return { ok: true };
      },
      buildRetryPrompt: (originalPrompt, reason) =>
        `${originalPrompt}\n\nCRITICAL RETRY INSTRUCTION: Previous attempt failed (${reason}). Output EVERY sentence completely in fluent ENGLISH ONLY, starting from the very first sentence of SOURCE SECTION.`,
    });

    if (options.shouldAbort?.() || options.signal?.aborted) {
      throw new TaskCancelledError();
    }

    transformedParts.push(result);
    logger.debug(`[${mode}] Completed section ${i + 1}/${chunks.length} (${result.length} chars).`);

    const completed = i + 1;
    const elapsedMs = Date.now() - startedAt;
    const avgMsPerChunk = elapsedMs / completed;
    const remainingChunks = chunks.length - completed;
    const etaSeconds =
      remainingChunks > 0 ? Math.max(1, Math.round((avgMsPerChunk * remainingChunks) / 1000)) : 0;
    const percent = Math.min(95, Math.round((completed / chunks.length) * 90) + 5);

    await options.onProgress?.({
      current: completed,
      total: chunks.length,
      percent,
      stage: mode === 'TRANSLATE' ? 'Translating' : 'Formatting',
      message:
        completed < chunks.length
          ? `${mode === 'TRANSLATE' ? 'Translated' : 'Formatted'} ${completed}/${chunks.length} sections (~${etaSeconds}s left)`
          : `Finalizing ${chunks.length}/${chunks.length} sections...`,
      partialContent: transformedParts.join('\n\n'),
      etaSeconds,
    });
  }

  return transformedParts.join('\n\n');
}
