import {
  canonicalKey,
  isValidEntityName,
  isValidTopicName,
  pruneOrphanGraphNodes,
  sanitizeEntities,
  sanitizeTopics,
} from './graph-taxonomy';

describe('graph-taxonomy', () => {
  it('filters invalid topics, normalizes whitespace, deduplicates case-insensitively, and caps at 3', () => {
    const result = sanitizeTopics([
      '  Machine   Learning  ',
      'machine learning',
      'Captcha Challenge',
      'HTTP Request Failing',
      'K',
      '12345',
      'Quantum Computing',
      'Distributed Systems',
      'Extra Fourth Topic',
    ]);

    expect(result).toEqual(['Machine Learning', 'Quantum Computing', 'Distributed Systems']);
  });

  it('rejects blocked entity types, noise names, IPs, URLs, and single letters while aliasing AWS/LLM', () => {
    const result = sanitizeEntities([
      { name: 'K', type: 'CONCEPT' },
      { name: '103.212.147.17', type: 'TECHNOLOGY' },
      { name: 'https://youtube.com/watch?v=123', type: 'TECHNOLOGY' },
      { name: 'YouTube', type: 'TECHNOLOGY' },
      { name: 'Bigg Boss', type: 'TV SHOW' },
      { name: 'Setting Extremely Well', type: 'YOUTUBE CHANNEL' },
      { name: 'Mars', type: 'LOCATION' },
      { name: 'Artemis', type: 'PROGRAM' },
      { name: 'Amazon Web Services', type: 'ORGANIZATION' },
      { name: 'AWS', type: 'ORGANIZATION' },
      { name: 'Large Language Models', type: 'CONCEPT' },
      { name: 'PostgreSQL', type: 'TECHNOLOGY' },
      { name: 'NASA', type: 'ORGANIZATION' },
      { name: 'Peter Shor', type: 'PERSON' },
      { name: 'Sixth Entity', type: 'CONCEPT' },
    ]);

    expect(result).toEqual([
      { name: 'AWS', type: 'TECHNOLOGY' },
      { name: 'LLM', type: 'TECHNOLOGY' },
      { name: 'PostgreSQL', type: 'TECHNOLOGY' },
      { name: 'NASA', type: 'ORGANIZATION' },
      { name: 'Peter Shor', type: 'PERSON' },
    ]);
  });

  it('matches canonical keys across whitespace and aliases', () => {
    expect(canonicalKey('  Amazon   Web Services ')).toBe('aws');
    expect(canonicalKey('AWS')).toBe('aws');
    expect(canonicalKey('postgres')).toBe('postgresql');
    expect(isValidEntityName('Go')).toBe(true);
    expect(isValidEntityName('Sequence')).toBe(false);
    expect(isValidTopicName('AI Systems')).toBe(true);
    expect(isValidTopicName('General')).toBe(false);
    expect(isValidTopicName('This Is Way Too Many Words For One Topic')).toBe(false);
  });

  it('prunes orphan topics and entities scoped to user', async () => {
    const prisma = {
      topic: { deleteMany: jest.fn().mockResolvedValue({ count: 7 }) },
      entity: { deleteMany: jest.fn().mockResolvedValue({ count: 4 }) },
    };

    const res = await pruneOrphanGraphNodes(prisma, 'user-1');

    expect(res).toEqual({ deletedTopics: 7, deletedEntities: 4 });
    expect(prisma.topic.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', artifacts: { none: {} } },
    });
    expect(prisma.entity.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', artifacts: { none: {} } },
    });
  });
});

