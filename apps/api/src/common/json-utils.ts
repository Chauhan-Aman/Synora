/** Detects whether text contains common non-Latin scripts requiring English translation. */
export function hasNonEnglishScript(text: string): boolean {
  return /[\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF\u0400-\u04FF\u0E00-\u0E7F\uAC00-\uD7AF\u3040-\u309F\u30A0-\u30FF]/.test(
    text,
  );
}

/**
 * Safely parses JSON returned by local LLMs, stripping optional markdown code
 * fences or stray wrapper prose around the root JSON object/array.
 */
export function parseLlmJson<T = any>(raw: string): T {
  let cleaned = (raw || '').trim();

  // Strip fenced blocks like ```json ... ```
  if (cleaned.startsWith('```')) {
    const lines = cleaned.split(/\r?\n/);
    lines.shift();
    if (lines.length > 0 && lines[lines.length - 1].trim().startsWith('```')) {
      lines.pop();
    }
    cleaned = lines.join('\n').trim();
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');

    if (firstObj !== -1 && lastObj > firstObj && (firstArr === -1 || firstObj < firstArr)) {
      return JSON.parse(cleaned.slice(firstObj, lastObj + 1)) as T;
    }
    if (firstArr !== -1 && lastArr > firstArr) {
      return JSON.parse(cleaned.slice(firstArr, lastArr + 1)) as T;
    }
    throw new Error(`Invalid JSON from LLM: ${cleaned.slice(0, 120)}`);
  }
}

