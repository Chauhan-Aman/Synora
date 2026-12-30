import { hasNonEnglishScript, parseLlmJson } from './json-utils';

describe('json-utils', () => {
  it('parses raw JSON, fenced JSON blocks, and prose-wrapped JSON objects', () => {
    expect(parseLlmJson('{"ok": true}')).toEqual({ ok: true });
    expect(parseLlmJson('```json\n{"items": [1, 2]}\n```')).toEqual({ items: [1, 2] });
    expect(parseLlmJson('Here is the result:\n{"type": "GAP"}\nHope this helps.')).toEqual({
      type: 'GAP',
    });
    expect(() => parseLlmJson('not json at all')).toThrow();
  });

  it('detects non-Latin scripts accurately', () => {
    expect(hasNonEnglishScript('यह एक सिस्टम डिज़ाइन वीडियो है')).toBe(true);
    expect(hasNonEnglishScript('System design for scalable architectures.')).toBe(false);
  });
});

