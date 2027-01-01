export const ALLOWED_ENTITY_TYPES = ['PERSON', 'ORGANIZATION', 'TECHNOLOGY', 'CONCEPT'] as const;
export type AllowedEntityType = (typeof ALLOWED_ENTITY_TYPES)[number];

export const MAX_TOPICS_PER_ARTIFACT = 3;
export const MAX_ENTITIES_PER_ARTIFACT = 5;

const ALLOWED_ENTITY_TYPE_SET = new Set<string>(ALLOWED_ENTITY_TYPES);

const TYPE_PRIORITY: Record<AllowedEntityType, number> = {
  TECHNOLOGY: 4,
  ORGANIZATION: 3,
  PERSON: 2,
  CONCEPT: 1,
};

const BLOCKED_ENTITY_NAMES = new Set<string>([
  'youtube',
  'google search',
  'reddit',
  'twitter',
  'x',
  'instagram',
  'facebook',
  'tiktok',
  'linkedin',
  'medium',
  'wikipedia',
  'web',
  'internet',
  'website',
  'video',
  'article',
  'blog',
  'podcast',
  'channel',
  'app',
  'software',
  'tool',
  'system',
  'concept',
  'topic',
  'sequence',
  'subsequence',
  'subsequences',
  'data',
  'code',
  'programming',
  'algorithm',
  'algorithms',
  'user',
  'alice',
  'bob',
  'bigg boss',
  'setting extremely well',
]);

const BLOCKED_TOPIC_NAMES = new Set<string>([
  'general',
  'misc',
  'miscellaneous',
  'other',
  'unknown',
  'introduction',
  'overview',
  'captcha challenge',
  'human verification',
  'http request failing',
  'url fetching errors',
  'uninterpretable strings',
  'village description',
  'geographic location',
]);

const ENTITY_ALIASES: Record<string, { name: string; preferredType?: AllowedEntityType }> = {
  'amazon web services': { name: 'AWS', preferredType: 'TECHNOLOGY' },
  aws: { name: 'AWS', preferredType: 'TECHNOLOGY' },
  postgres: { name: 'PostgreSQL', preferredType: 'TECHNOLOGY' },
  k8s: { name: 'Kubernetes', preferredType: 'TECHNOLOGY' },
  js: { name: 'JavaScript', preferredType: 'TECHNOLOGY' },
  ts: { name: 'TypeScript', preferredType: 'TECHNOLOGY' },
  llm: { name: 'LLM', preferredType: 'TECHNOLOGY' },
  llms: { name: 'LLM', preferredType: 'TECHNOLOGY' },
  'large language model': { name: 'LLM', preferredType: 'TECHNOLOGY' },
  'large language models': { name: 'LLM', preferredType: 'TECHNOLOGY' },
  ai: { name: 'Artificial Intelligence', preferredType: 'CONCEPT' },
  ml: { name: 'Machine Learning', preferredType: 'CONCEPT' },
};

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const URL_RE = /^(?:https?:\/\/|www\.)/i;
const ONLY_PUNCT_OR_DIGITS_RE = /^[\d\s\W_]+$/;

export function normalizeGraphLabel(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[,.;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalKey(raw: string): string {
  const cleaned = normalizeGraphLabel(raw).toLowerCase();
  const alias = ENTITY_ALIASES[cleaned];
  return (alias ? alias.name : cleaned).toLowerCase();
}

export function normalizeEntityType(rawType: string): AllowedEntityType | null {
  const upper = String(rawType ?? '').trim().toUpperCase();
  if (ALLOWED_ENTITY_TYPE_SET.has(upper)) {
    return upper as AllowedEntityType;
  }
  return null;
}

export function entityTypePriority(rawType: string): number {
  const normalized = normalizeEntityType(rawType);
  return normalized ? TYPE_PRIORITY[normalized] : 0;
}

export function isValidTopicName(rawName: string): boolean {
  const cleaned = normalizeGraphLabel(rawName);
  if (cleaned.length < 3 || cleaned.length > 60) return false;
  if (ONLY_PUNCT_OR_DIGITS_RE.test(cleaned)) return false;
  if (IPV4_RE.test(cleaned) || URL_RE.test(cleaned)) return false;
  if (BLOCKED_TOPIC_NAMES.has(cleaned.toLowerCase())) return false;
  if (cleaned.split(' ').length > 6) return false;
  return true;
}

export function isValidEntityName(rawName: string): boolean {
  const cleaned = normalizeGraphLabel(rawName);
  if (cleaned.length < 2 || cleaned.length > 60) return false;
  if (ONLY_PUNCT_OR_DIGITS_RE.test(cleaned)) return false;
  if (IPV4_RE.test(cleaned) || URL_RE.test(cleaned)) return false;
  if (BLOCKED_ENTITY_NAMES.has(cleaned.toLowerCase())) return false;
  if (cleaned.split(' ').length > 5) return false;
  return true;
}

export function canonicalizeEntityName(rawName: string): string {
  const cleaned = normalizeGraphLabel(rawName);
  const alias = ENTITY_ALIASES[cleaned.toLowerCase()];
  return alias ? alias.name : cleaned;
}

export function sanitizeTopics(rawTopics: unknown, max = MAX_TOPICS_PER_ARTIFACT): string[] {
  if (!Array.isArray(rawTopics)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawTopics) {
    if (typeof item !== 'string') continue;
    const cleaned = normalizeGraphLabel(item);
    if (!isValidTopicName(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= max) break;
  }

  return result;
}

export interface SanitizedEntity {
  name: string;
  type: AllowedEntityType;
}

export function sanitizeEntities(rawEntities: unknown, max = MAX_ENTITIES_PER_ARTIFACT): SanitizedEntity[] {
  if (!Array.isArray(rawEntities)) return [];
  const byKey = new Map<string, SanitizedEntity>();

  for (const item of rawEntities) {
    if (!item || typeof item !== 'object') continue;
    const rawName = (item as any).name;
    const rawType = (item as any).type;
    if (typeof rawName !== 'string' || typeof rawType !== 'string') continue;

    const type = normalizeEntityType(rawType);
    if (!type) continue;

    const normalizedRaw = normalizeGraphLabel(rawName);
    const alias = ENTITY_ALIASES[normalizedRaw.toLowerCase()];
    const cleanedName = alias ? alias.name : normalizedRaw;
    if (!isValidEntityName(cleanedName)) continue;

    const key = cleanedName.toLowerCase();
    const resolvedType = alias?.preferredType ?? type;
    const existing = byKey.get(key);

    if (!existing) {
      if (byKey.size >= max) continue;
      byKey.set(key, { name: cleanedName, type: resolvedType });
    } else if (entityTypePriority(resolvedType) > entityTypePriority(existing.type)) {
      byKey.set(key, { name: existing.name, type: resolvedType });
    }
  }

  return Array.from(byKey.values());
}

export async function pruneOrphanGraphNodes(
  prisma: any,
  userId?: string,
): Promise<{ deletedTopics: number; deletedEntities: number }> {
  const where = {
    ...(userId ? { userId } : {}),
    artifacts: { none: {} },
  };

  const [topicsResult, entitiesResult] = await Promise.all([
    prisma.topic.deleteMany({ where }),
    prisma.entity.deleteMany({ where }),
  ]);

  return {
    deletedTopics: topicsResult?.count ?? 0,
    deletedEntities: entitiesResult?.count ?? 0,
  };
}
