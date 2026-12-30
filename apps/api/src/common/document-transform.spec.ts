import { Logger } from '@nestjs/common';
import {
  countNonEnglishChars,
  stripTransformPreamble,
  transformTextInChunks,
} from './document-transform';

describe('document-transform', () => {
  const logger = new Logger('TestTransform');

  it('strips conversational preamble lines cleanly', () => {
    expect(
      stripTransformPreamble(
        "Here is the English translation of the text:\n\nLoad balancers distribute traffic.",
      ),
    ).toBe('Load balancers distribute traffic.');
    expect(stripTransformPreamble('Sure, here is the translation: System design matters.')).toBe(
      'System design matters.',
    );
  });

  it('counts remaining non-English script characters accurately', () => {
    expect(countNonEnglishChars('Pure English system design explanation.')).toBe(0);
    expect(countNonEnglishChars('यह सिस्टम डिज़ाइन है')).toBeGreaterThan(10);
  });

  it('wires TRANSLATION category with preamble cleanup and non-English validation into LlmService pipeline', async () => {
    const hindiText = 'सो मेनली फ्रॉम अ बिगिनर पर्सपेक्टिव यह आपका पूरा एक सिस्टम डिज़ाइन है। '.repeat(8);
    const llmService: any = {
      generateText: jest.fn().mockImplementation(async (req: any) => {
        expect(req.modelType).toBe('TRANSLATION');
        expect(req.priority).toBe('low');
        expect(req.cacheable).toBe(true);
        expect(req.numCtx).toBe(6144);

        const cleaned = req.transformOutput(
          'Sure, here is the translation:\nSo mainly from a beginner perspective, this is your complete system design overview covering load balancers, caching, and scalable architecture in full detail.',
        );
        // Reject untranslated Hindi in validator
        expect(req.validate('यह अभी भी हिंदी में है। '.repeat(8)).ok).toBe(false);
        // Accept clean fluent English
        expect(req.validate(cleaned).ok).toBe(true);
        return cleaned;
      }),
    };

    const result = await transformTextInChunks(hindiText, 'TRANSLATE', llmService, logger);
    expect(result).toBe(
      'So mainly from a beginner perspective, this is your complete system design overview covering load balancers, caching, and scalable architecture in full detail.',
    );
  });
});
