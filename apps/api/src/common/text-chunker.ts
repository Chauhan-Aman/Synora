/**
 * Splits long text into boundary-aware chunks without dropping any content.
 * Prefers paragraph, line, sentence (including Devanagari danda), and word boundaries.
 */
export function splitTextIntoChunks(text: string, maxChunkChars = 3500): string[] {
  const normalized = text?.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;

  while (start < normalized.length) {
    while (start < normalized.length && /\s/.test(normalized[start])) {
      start++;
    }
    if (start >= normalized.length) break;

    const maxEnd = Math.min(start + maxChunkChars, normalized.length);
    if (maxEnd === normalized.length) {
      chunks.push(normalized.slice(start).trim());
      break;
    }

    const minSplit = start + Math.floor(maxChunkChars * 0.5);
    const window = normalized.slice(start, maxEnd);
    let splitAt = -1;

    const boundaryPatterns = ['\n\n', '\n', '। ', '. ', '? ', '! ', ' '];
    for (const pattern of boundaryPatterns) {
      const idx = window.lastIndexOf(pattern);
      if (idx !== -1 && start + idx >= minSplit) {
        splitAt = start + idx + pattern.length;
        break;
      }
    }

    if (splitAt <= start) {
      splitAt = maxEnd;
    }

    const piece = normalized.slice(start, splitAt).trim();
    if (piece) {
      chunks.push(piece);
    }
    start = splitAt;
  }

  return chunks;
}

/**
 * Builds a representative excerpt covering the start, middle, and end of long documents
 * for tasks such as summarization and metadata extraction.
 */
export function buildRepresentativeExcerpt(text: string, maxChars = 12000): string {
  if (!text) return '';
  if (text.length <= maxChars) return text;

  const headSize = Math.floor(maxChars * 0.5);
  const midSize = Math.floor(maxChars * 0.25);
  const tailSize = maxChars - headSize - midSize;

  const midStart = Math.max(headSize, Math.floor((text.length - midSize) / 2));
  const tailStart = Math.max(midStart + midSize, text.length - tailSize);

  return [
    text.slice(0, headSize).trim(),
    text.slice(midStart, midStart + midSize).trim(),
    text.slice(tailStart).trim(),
  ]
    .filter(Boolean)
    .join('\n...\n');
}

