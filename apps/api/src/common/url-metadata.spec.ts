import {
  extractHtmlTitle,
  extractYouTubeVideoId,
  fetchYouTubeTitle,
  isYouTubeUrl,
  looksLikeUrl,
} from './url-metadata';

describe('url-metadata', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('identifies YouTube domains accurately', () => {
    expect(isYouTubeUrl('https://www.youtube.com/watch?v=lFeYU31TnQ8&list=PLinedj3B30sBlBWRox2V2tg9QJ2zr4M3o')).toBe(true);
    expect(isYouTubeUrl('https://youtu.be/lFeYU31TnQ8')).toBe(true);
    expect(isYouTubeUrl('https://m.youtube.com/shorts/abc123')).toBe(true);
    expect(isYouTubeUrl('https://en.wikipedia.org/wiki/System_design')).toBe(false);
  });

  it('extracts video IDs from watch, playlist, short, live, and embed URLs', () => {
    expect(
      extractYouTubeVideoId('https://www.youtube.com/watch?v=lFeYU31TnQ8&list=PLinedj3B30sBlBWRox2V2tg9QJ2zr4M3o'),
    ).toBe('lFeYU31TnQ8');
    expect(extractYouTubeVideoId('https://youtu.be/lFeYU31TnQ8?t=42')).toBe('lFeYU31TnQ8');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/xyz987')).toBe('xyz987');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/live123')).toBe('live123');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/emb456')).toBe('emb456');
  });

  it('detects raw URLs or empty titles', () => {
    expect(looksLikeUrl(null)).toBe(true);
    expect(looksLikeUrl('')).toBe(true);
    expect(looksLikeUrl('https://www.youtube.com/watch?v=lFeYU31TnQ8')).toBe(true);
    expect(looksLikeUrl('System Design for Beginners')).toBe(false);
  });

  it('extracts clean titles from HTML meta tags and title elements', () => {
    const html = `
      <html>
        <head>
          <meta property="og:title" content="System Design for Beginners - YouTube" />
          <title>Fallback</title>
        </head>
      </html>
    `;
    expect(extractHtmlTitle(html)).toBe('System Design for Beginners');
    expect(extractHtmlTitle('<html><head><title>YouTube</title></head></html>')).toBeNull();
  });

  it('resolves YouTube title from oEmbed endpoint', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ title: 'System Design for Beginners' }),
    } as any);

    const title = await fetchYouTubeTitle(
      'https://www.youtube.com/watch?v=lFeYU31TnQ8&list=PLinedj3B30sBlBWRox2V2tg9QJ2zr4M3o',
    );
    expect(title).toBe('System Design for Beginners');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://www.youtube.com/oembed?url='),
      expect.any(Object),
    );
  });
});

