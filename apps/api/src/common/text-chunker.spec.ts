import { buildRepresentativeExcerpt, splitTextIntoChunks } from './text-chunker';

describe('text-chunker', () => {
  it('returns empty array for empty or whitespace strings', () => {
    expect(splitTextIntoChunks('')).toEqual([]);
    expect(splitTextIntoChunks('   \n\t  ')).toEqual([]);
  });

  it('returns single chunk when text is within maxChunkChars', () => {
    const text = 'Short document content.';
    expect(splitTextIntoChunks(text, 100)).toEqual([text]);
  });

  it('splits long Hindi/Devanagari transcript on sentence boundaries without dropping words', () => {
    const sentence = 'सिस्टम डिज़ाइन में लोड बैलेंसर और कैशिंग का उपयोग स्केलेबिलिटी बढ़ाने के लिए होता है। ';
    const longText = sentence.repeat(120).trim(); // ~10,000 chars

    const chunks = splitTextIntoChunks(longText, 3500);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(3500);
      expect(chunk.length).toBeGreaterThan(0);
    }

    const reconstructed = chunks.join(' ').replace(/\s+/g, ' ').trim();
    const original = longText.replace(/\s+/g, ' ').trim();
    expect(reconstructed).toBe(original);
  });

  it('handles continuous text with no whitespace without infinite looping', () => {
    const text = 'a'.repeat(8000);
    const chunks = splitTextIntoChunks(text, 3000);
    expect(chunks.map((c) => c.length)).toEqual([3000, 3000, 2000]);
    expect(chunks.join('')).toBe(text);
  });

  it('builds a representative excerpt from start, middle, and end for long documents', () => {
    const head = 'HEAD_MARKER '.repeat(500);
    const middle = 'MIDDLE_MARKER '.repeat(500);
    const tail = 'TAIL_MARKER '.repeat(500);
    const full = `${head}${middle}${tail}`;

    const excerpt = buildRepresentativeExcerpt(full, 6000);
    expect(excerpt.length).toBeLessThanOrEqual(6100);
    expect(excerpt).toContain('HEAD_MARKER');
    expect(excerpt).toContain('MIDDLE_MARKER');
    expect(excerpt).toContain('TAIL_MARKER');
  });
});

