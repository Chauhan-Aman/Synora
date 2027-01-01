import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LlmService } from '../common/llm.service';
import {
  canonicalKey,
  canonicalizeEntityName,
  entityTypePriority,
  isValidEntityName,
  isValidTopicName,
  normalizeEntityType,
  normalizeGraphLabel,
  pruneOrphanGraphNodes,
} from '../common/graph-taxonomy';

export interface GraphOptions {
  sharedOnly?: boolean;
  includeSemantic?: boolean;
  minSimilarity?: number;
}

const DEFAULT_MIN_SIMILARITY = 0.72;
const MAX_SEMANTIC_LINKS_PER_DOC = 3;

@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmService: LlmService,
  ) {}

  async getTopics(userId: string) {
    const topics = await this.prisma.topic.findMany({
      where: { 
        userId,
        artifacts: {
          some: { status: 'completed' }
        }
      },
      include: {
        _count: {
          select: { artifacts: { where: { status: 'completed' } } }
        }
      },
      orderBy: {
        artifacts: {
          _count: 'desc'
        }
      }
    });

    return topics.map(topic => ({
      id: topic.id,
      name: topic.name,
      count: topic._count.artifacts
    }));
  }

  async getEntities(userId: string) {
    const entities = await this.prisma.entity.findMany({
      where: { 
        userId,
        artifacts: {
          some: { status: 'completed' }
        }
      },
      include: {
        _count: {
          select: { artifacts: { where: { status: 'completed' } } }
        }
      },
      orderBy: {
        artifacts: {
          _count: 'desc'
        }
      }
    });

    return entities.map(entity => ({
      id: entity.id,
      name: entity.name,
      type: entity.type,
      count: entity._count.artifacts
    }));
  }

  async getGraph(userId: string, options: GraphOptions = {}) {
    const sharedOnly = options.sharedOnly === true;
    const includeSemantic = options.includeSemantic !== false;
    const rawThreshold = options.minSimilarity;
    const minSimilarity =
      typeof rawThreshold === 'number' && Number.isFinite(rawThreshold)
        ? Math.min(0.99, Math.max(0.5, rawThreshold))
        : DEFAULT_MIN_SIMILARITY;

    // OPTIMIZATION: Specifically exclude 'content' to prevent massive memory footprint
    const [artifacts, orphanTopics, orphanEntities] = await Promise.all([
      this.prisma.artifact.findMany({
        where: {
          userId,
          status: 'completed',
        },
        select: {
          id: true,
          title: true,
          sourceUrl: true,
          summary: true,
          topics: { select: { id: true, name: true } },
          entities: { select: { id: true, name: true, type: true } },
        },
      }),
      this.prisma.topic.count({ where: { userId, artifacts: { none: {} } } }).catch(() => 0),
      this.prisma.entity.count({ where: { userId, artifacts: { none: {} } } }).catch(() => 0),
    ]);

    const topicDegrees = new Map<string, number>();
    const entityDegrees = new Map<string, number>();

    for (const artifact of artifacts) {
      for (const topic of artifact.topics) {
        topicDegrees.set(topic.id, (topicDegrees.get(topic.id) ?? 0) + 1);
      }
      for (const entity of artifact.entities) {
        entityDegrees.set(entity.id, (entityDegrees.get(entity.id) ?? 0) + 1);
      }
    }

    const nodes: any[] = [];
    const links: any[] = [];
    const addedNodes = new Set<string>();
    const artifactDegree = new Map<string, number>();

    for (const artifact of artifacts) {
      let artifactName = artifact.title;

      if (!artifactName && artifact.sourceUrl) {
        try {
          const url = new URL(artifact.sourceUrl);
          artifactName = url.hostname;
        } catch {
          artifactName = artifact.sourceUrl;
        }
      }

      if (!artifactName) {
        artifactName = 'Untitled Artifact';
      }

      if (!addedNodes.has(artifact.id)) {
        nodes.push({
          id: artifact.id,
          name: artifactName,
          group: 'artifact',
          details: artifact.summary?.text,
          sourceUrl: artifact.sourceUrl,
          degree: 0,
        });
        addedNodes.add(artifact.id);
      }

      for (const topic of artifact.topics) {
        const deg = topicDegrees.get(topic.id) ?? 0;
        if (sharedOnly && deg < 2) continue;

        if (!addedNodes.has(topic.id)) {
          nodes.push({
            id: topic.id,
            name: topic.name,
            group: 'topic',
            degree: deg,
          });
          addedNodes.add(topic.id);
        }
        links.push({ source: topic.id, target: artifact.id, kind: 'topic' });
        artifactDegree.set(artifact.id, (artifactDegree.get(artifact.id) ?? 0) + 1);
      }

      for (const entity of artifact.entities) {
        const deg = entityDegrees.get(entity.id) ?? 0;
        if (sharedOnly && deg < 2) continue;

        if (!addedNodes.has(entity.id)) {
          nodes.push({
            id: entity.id,
            name: entity.name,
            group: 'entity',
            entityType: entity.type,
            degree: deg,
          });
          addedNodes.add(entity.id);
        }
        links.push({ source: artifact.id, target: entity.id, kind: 'entity' });
        artifactDegree.set(artifact.id, (artifactDegree.get(artifact.id) ?? 0) + 1);
      }
    }

    let semanticLinkCount = 0;
    if (includeSemantic && artifacts.length >= 2) {
      const semanticLinks = await this.computeSemanticLinks(userId, minSimilarity);
      for (const edge of semanticLinks) {
        if (!addedNodes.has(edge.source) || !addedNodes.has(edge.target)) continue;
        links.push({
          source: edge.source,
          target: edge.target,
          kind: 'semantic',
          similarity: edge.similarity,
        });
        artifactDegree.set(edge.source, (artifactDegree.get(edge.source) ?? 0) + 1);
        artifactDegree.set(edge.target, (artifactDegree.get(edge.target) ?? 0) + 1);
        semanticLinkCount++;
      }
    }

    for (const node of nodes) {
      if (node.group === 'artifact') {
        node.degree = artifactDegree.get(node.id) ?? 0;
      }
    }

    const sharedTopics = Array.from(topicDegrees.values()).filter((d) => d >= 2).length;
    const sharedEntities = Array.from(entityDegrees.values()).filter((d) => d >= 2).length;

    return {
      nodes,
      links,
      meta: {
        totalArtifacts: artifacts.length,
        totalTopics: topicDegrees.size,
        totalEntities: entityDegrees.size,
        sharedTopics,
        sharedEntities,
        semanticLinks: semanticLinkCount,
        similarityThreshold: minSimilarity,
        orphanTopics,
        orphanEntities,
      },
    };
  }

  private async computeSemanticLinks(
    userId: string,
    minSimilarity: number,
  ): Promise<Array<{ source: string; target: string; similarity: number }>> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ source: string; target: string; similarity: number }>
      >`
        WITH doc_vecs AS (
          SELECT c."artifactId", AVG(c.embedding) AS vec
          FROM "Chunk" c
          JOIN "Artifact" a ON a.id = c."artifactId"
          WHERE c."userId" = ${userId}
            AND a.status = 'completed'
            AND c.embedding IS NOT NULL
          GROUP BY c."artifactId"
        )
        SELECT
          d1."artifactId" AS source,
          d2."artifactId" AS target,
          (1 - (d1.vec <=> d2.vec))::float AS similarity
        FROM doc_vecs d1
        JOIN doc_vecs d2 ON d1."artifactId" < d2."artifactId"
        WHERE (1 - (d1.vec <=> d2.vec)) >= ${minSimilarity}
        ORDER BY similarity DESC
      `;

      const counts = new Map<string, number>();
      const selected: Array<{ source: string; target: string; similarity: number }> = [];

      for (const row of rows) {
        const sCount = counts.get(row.source) ?? 0;
        const tCount = counts.get(row.target) ?? 0;
        if (sCount >= MAX_SEMANTIC_LINKS_PER_DOC || tCount >= MAX_SEMANTIC_LINKS_PER_DOC) {
          continue;
        }
        selected.push({
          source: row.source,
          target: row.target,
          similarity: Math.round(Number(row.similarity) * 1000) / 1000,
        });
        counts.set(row.source, sCount + 1);
        counts.set(row.target, tCount + 1);
      }

      return selected;
    } catch (err: any) {
      this.logger.warn(`Failed to compute semantic graph links: ${err?.message || err}`);
      return [];
    }
  }

  async cleanupGraph(userId: string) {
    let deletedNoiseTopics = 0;
    let deletedNoiseEntities = 0;
    let mergedTopics = 0;
    let mergedEntities = 0;

    const [topics, entities] = await Promise.all([
      this.prisma.topic.findMany({
        where: { userId },
        include: { artifacts: { select: { id: true } } },
      }),
      this.prisma.entity.findMany({
        where: { userId },
        include: { artifacts: { select: { id: true } } },
      }),
    ]);

    // 1. Delete invalid/noise topics and merge case/whitespace duplicates
    const topicGroups = new Map<string, typeof topics>();
    for (const topic of topics) {
      if (!isValidTopicName(topic.name)) {
        await this.prisma.topic.delete({ where: { id: topic.id } });
        deletedNoiseTopics++;
        continue;
      }
      const key = normalizeGraphLabel(topic.name).toLowerCase();
      const group = topicGroups.get(key) ?? [];
      group.push(topic);
      topicGroups.set(key, group);
    }

    for (const group of topicGroups.values()) {
      group.sort((a, b) => b.artifacts.length - a.artifacts.length || a.name.length - b.name.length);
      const [keeper, ...duplicates] = group;
      const keeperArtifactIds = new Set(keeper.artifacts.map((a) => a.id));
      const toConnect = new Set<string>();

      for (const dup of duplicates) {
        for (const a of dup.artifacts) {
          if (!keeperArtifactIds.has(a.id)) toConnect.add(a.id);
        }
        await this.prisma.topic.delete({ where: { id: dup.id } });
        mergedTopics++;
      }

      const normalizedName = normalizeGraphLabel(keeper.name);
      if (toConnect.size > 0 || normalizedName !== keeper.name) {
        await this.prisma.topic
          .update({
            where: { id: keeper.id },
            data: {
              ...(normalizedName !== keeper.name ? { name: normalizedName } : {}),
              ...(toConnect.size > 0
                ? { artifacts: { connect: Array.from(toConnect).map((id) => ({ id })) } }
                : {}),
            },
          })
          .catch(async () => {
            if (toConnect.size > 0) {
              await this.prisma.topic.update({
                where: { id: keeper.id },
                data: { artifacts: { connect: Array.from(toConnect).map((id) => ({ id })) } },
              });
            }
          });
      }
    }

    // 2. Delete invalid-type/noise entities and merge case/whitespace/alias/type duplicates
    const entityGroups = new Map<string, typeof entities>();
    for (const entity of entities) {
      const normalizedType = normalizeEntityType(entity.type);
      const canonicalName = canonicalizeEntityName(entity.name);
      if (!normalizedType || !isValidEntityName(canonicalName)) {
        await this.prisma.entity.delete({ where: { id: entity.id } });
        deletedNoiseEntities++;
        continue;
      }
      const key = canonicalKey(entity.name);
      const group = entityGroups.get(key) ?? [];
      group.push(entity);
      entityGroups.set(key, group);
    }

    for (const group of entityGroups.values()) {
      group.sort(
        (a, b) =>
          b.artifacts.length - a.artifacts.length ||
          entityTypePriority(b.type) - entityTypePriority(a.type) ||
          a.name.length - b.name.length,
      );
      const [keeper, ...duplicates] = group;
      const keeperArtifactIds = new Set(keeper.artifacts.map((a) => a.id));
      const toConnect = new Set<string>();

      for (const dup of duplicates) {
        for (const a of dup.artifacts) {
          if (!keeperArtifactIds.has(a.id)) toConnect.add(a.id);
        }
        await this.prisma.entity.delete({ where: { id: dup.id } });
        mergedEntities++;
      }

      const canonicalName = canonicalizeEntityName(keeper.name);
      if (toConnect.size > 0 || canonicalName !== keeper.name) {
        await this.prisma.entity
          .update({
            where: { id: keeper.id },
            data: {
              ...(canonicalName !== keeper.name ? { name: canonicalName } : {}),
              ...(toConnect.size > 0
                ? { artifacts: { connect: Array.from(toConnect).map((id) => ({ id })) } }
                : {}),
            },
          })
          .catch(async () => {
            if (toConnect.size > 0) {
              await this.prisma.entity.update({
                where: { id: keeper.id },
                data: { artifacts: { connect: Array.from(toConnect).map((id) => ({ id })) } },
              });
            }
          });
      }
    }

    // 3. Prune any remaining orphans (0 linked artifacts)
    const { deletedTopics: deletedOrphanTopics, deletedEntities: deletedOrphanEntities } =
      await pruneOrphanGraphNodes(this.prisma, userId);

    const [remainingTopics, remainingEntities] = await Promise.all([
      this.prisma.topic.count({ where: { userId } }),
      this.prisma.entity.count({ where: { userId } }),
    ]);

    return {
      deletedOrphanTopics,
      deletedOrphanEntities,
      deletedNoiseTopics,
      deletedNoiseEntities,
      mergedTopics,
      mergedEntities,
      remainingTopics,
      remainingEntities,
    };
  }

  async getArtifacts(userId: string) {
    const artifacts = await this.prisma.artifact.findMany({
      where: { userId },
      include: {
        summary: true,
        topics: { select: { id: true, name: true } },
        collections: true
      },
      orderBy: { createdAt: 'desc' }
    });

    return artifacts.map(a => ({
      id: a.id,
      title: a.title,
      sourceUrl: a.sourceUrl,
      type: a.type,
      status: a.status,
      content: a.content,
      summary: a.summary?.text,
      createdAt: a.createdAt,
      topics: a.topics,
      collections: a.collections
    }));
  }

  async getCollections(userId: string) {
    return this.prisma.collection.findMany({
      where: { userId },
      include: {
        artifacts: { select: { id: true, title: true, sourceUrl: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async createCollection(userId: string, name: string) {
    return this.prisma.collection.create({
      data: {
        name,
        userId
      }
    });
  }

  async addArtifactToCollection(userId: string, artifactId: string, collectionId: string) {
    return this.prisma.artifact.update({
      where: { id: artifactId, userId },
      data: {
        collections: {
          connect: { id: collectionId }
        }
      }
    });
  }

  async deleteCollection(userId: string, collectionId: string, deleteArtifacts = false) {
    const collection = await this.prisma.collection.findFirst({
      where: { id: collectionId, userId },
      include: {
        artifacts: { select: { id: true } },
      },
    });

    if (!collection) {
      throw new NotFoundException('Collection not found');
    }

    const artifactIds = collection.artifacts.map((a) => a.id);
    let deletedArtifacts = 0;

    if (deleteArtifacts && artifactIds.length > 0) {
      const result = await this.prisma.artifact.deleteMany({
        where: { id: { in: artifactIds }, userId },
      });
      deletedArtifacts = result.count ?? 0;
    }

    await this.prisma.collection.delete({
      where: { id: collectionId },
    });

    let deletedOrphanTopics = 0;
    let deletedOrphanEntities = 0;
    if (deleteArtifacts && deletedArtifacts > 0) {
      const pruned = await pruneOrphanGraphNodes(this.prisma, userId);
      deletedOrphanTopics = pruned.deletedTopics;
      deletedOrphanEntities = pruned.deletedEntities;
    }

    return {
      success: true,
      collectionId,
      name: collection.name,
      deletedArtifacts,
      deletedOrphanTopics,
      deletedOrphanEntities,
    };
  }

  private readonly activeInsightUsers = new Set<string>();

  async getInsights(userId: string) {
    return this.prisma.insight.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' }
    });
  }

  async deleteInsight(userId: string, insightId: string) {
    const deleted = await this.prisma.insight.deleteMany({
      where: { id: insightId, userId },
    });
    return { success: deleted.count > 0, deleted: deleted.count };
  }

  /**
   * Automatically refreshes insights in the background when a user has enough new
   * summarized documents since the last insight batch (without spamming the GPU).
   */
  async maybeAutoGenerateInsights(userId: string): Promise<boolean> {
    if (this.activeInsightUsers.has(userId)) return false;

    const [summarizedCount, existingInsights] = await Promise.all([
      this.prisma.artifact.count({
        where: { userId, status: 'completed', summary: { isNot: null } },
      }),
      this.prisma.insight.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { createdAt: true },
      }),
    ]);

    if (summarizedCount < 3) return false;

    const lastInsightAt = existingInsights[0]?.createdAt ?? null;
    if (lastInsightAt) {
      const newDocs = await this.prisma.artifact.count({
        where: {
          userId,
          status: 'completed',
          summary: { isNot: null },
          createdAt: { gt: lastInsightAt },
        },
      });
      const hoursSinceLast = (Date.now() - lastInsightAt.getTime()) / 3_600_000;
      if (newDocs < 2 && !(newDocs >= 1 && hoursSinceLast >= 24)) {
        return false;
      }
    }

    await this.generateInsights(userId, { mode: lastInsightAt ? 'append' : 'replace' });
    return true;
  }

  async generateInsights(userId: string, options: { mode?: 'replace' | 'append' } = {}) {
    const mode = options.mode === 'append' ? 'append' : 'replace';
    if (this.activeInsightUsers.has(userId)) {
      return this.getInsights(userId);
    }
    this.activeInsightUsers.add(userId);

    try {
      // 1. Fetch recent artifacts with summaries, topics, and entities
      const [artifacts, existingInsights] = await Promise.all([
        this.prisma.artifact.findMany({
          where: { userId, status: 'completed', summary: { isNot: null } },
          take: 40,
          orderBy: { createdAt: 'desc' },
          include: {
            summary: true,
            topics: { select: { name: true } },
            entities: { select: { name: true } },
          },
        }),
        mode === 'append'
          ? this.prisma.insight.findMany({
              where: { userId },
              select: { title: true, type: true },
            })
          : Promise.resolve([]),
      ]);

      if (artifacts.length === 0) {
        return [];
      }
      if (artifacts.length < 2) {
        return this.getInsights(userId);
      }

      // Dynamic target scaled to actual knowledge base size
      const minTarget = Math.max(2, Math.min(6, Math.floor(artifacts.length / 2)));
      const maxTarget = Math.max(minTarget + 1, Math.min(10, Math.ceil(artifacts.length * 0.85)));

      // Reverse to chronological order for temporal tracking
      const chronologicalArtifacts = [...artifacts].reverse();
      const titleById = new Map(chronologicalArtifacts.map((a) => [a.id, a.title || 'Untitled']));

      let contextText = '';
      for (const a of chronologicalArtifacts) {
        const date = a.createdAt.toISOString().split('T')[0];
        const topicNames = a.topics.map((t) => t.name).join(', ') || 'General';
        const entityNames = a.entities.map((e) => e.name).slice(0, 5).join(', ');
        const rawSummary = a.summary?.text || 'No summary available.';
        const summary = rawSummary.length > 420 ? `${rawSummary.slice(0, 420)}...` : rawSummary;
        const title = a.title || 'Untitled';
        contextText += `[${date}] Title: "${title}" | Topics: [${topicNames}]${entityNames ? ` | Entities: [${entityNames}]` : ''}\nSummary: ${summary}\n\n`;
      }

      if (contextText.length > 14000) {
        contextText = '... (older entries trimmed)\n\n' + contextText.slice(-14000);
      }

      // 2. Include semantic document clusters so the LLM only compares genuinely related notes
      const semanticLinks = await this.computeSemanticLinks(userId, 0.65);
      const clusterLines = semanticLinks
        .filter((l) => titleById.has(l.source) && titleById.has(l.target))
        .slice(0, 12)
        .map(
          (l) =>
            `- "${titleById.get(l.source)}" <-> "${titleById.get(l.target)}" (${Math.round(l.similarity * 100)}% related)`,
        );
      const clusterSection =
        clusterLines.length > 0
          ? `\nVERIFIED SEMANTICALLY RELATED PAIRS (use these to ground comparisons & avoid comparing unrelated docs):\n${clusterLines.join('\n')}\n`
          : '';

      const avoidSection =
        existingInsights.length > 0
          ? `\nALREADY COVERED INSIGHTS (DO NOT repeat or paraphrase these — discover NEW angles):\n${existingInsights.map((i) => `- [${i.type}] ${i.title}`).join('\n')}\n`
          : '';

      const prompt = `
        You are an intelligent Knowledge Synthesis AI analyzing a user's personal knowledge graph.

        Here is a chronological list of the user's captured documents (${chronologicalArtifacts.length} docs):

        ${contextText}${clusterSection}${avoidSection}

        INSTRUCTIONS (STRICT):
        - Generate between ${minTarget} and ${maxTarget} HIGH-SIGNAL, DISTINCT insights supported strictly by the provided documents.
        - DO NOT force a fake "CONFLICT" between unrelated domains (e.g., do NOT contrast emotional writing with software debugging). Emit "CONFLICT" ONLY when two RELATED documents genuinely disagree, present opposing trade-offs, or show tension on the same subject.
        - You may produce multiple "GAP" and "EVOLUTION" insights when warranted, and 0 "CONFLICT" insights if no real contradiction exists.
        - "GAP": A specific missing concept, bridge, or follow-up topic connecting existing subjects.
        - "CONFLICT": A real trade-off, contradiction, or opposing approach within related documents.
        - "EVOLUTION": A genuine chronological deepening or shift across related captures.
        - In "sources", ONLY use exact document titles or topic names from the list above.

        Respond ONLY with valid JSON matching this exact schema:
        {
          "insights": [
            {
              "type": "GAP" | "CONFLICT" | "EVOLUTION",
              "title": "Short punchy title (4-8 words)",
              "description": "Sharp 2-3 sentence evidence-backed explanation referencing the specific documents/concepts.",
              "sources": ["Exact Document Title or Topic"]
            }
          ]
        }
      `;

      let rawResponse: any = [];
      try {
        rawResponse = await this.llmService.generateJson(
          {
            modelType: 'REASONING',
            prompt,
            numCtx: 10240,
            numPredict: 2560,
            priority: mode === 'append' ? 'normal' : 'high',
          },
          150_000,
        );
      } catch (parseErr: any) {
        this.logger.error('Failed to generate/parse insights JSON:', parseErr?.message);
        rawResponse = [];
      }

      let insightsList: any[] = [];
      if (Array.isArray(rawResponse)) {
        insightsList = rawResponse;
      } else if (rawResponse && typeof rawResponse === 'object') {
        for (const key in rawResponse) {
          if (Array.isArray(rawResponse[key])) {
            insightsList.push(...rawResponse[key]);
          }
        }
      }

      const existingTitleKeys = new Set(
        existingInsights.map((i) => i.title.trim().toLowerCase()),
      );
      const seenNewTitles = new Set<string>();
      const validTypes = new Set(['GAP', 'CONFLICT', 'EVOLUTION']);

      const cleaned = insightsList
        .map((item) => {
          const rawType = String(item?.type ?? 'GAP').trim().toUpperCase();
          const type = validTypes.has(rawType) ? rawType : 'GAP';
          const title = String(item?.title ?? '').trim();
          const description = String(item?.description ?? '').trim();
          const sources = Array.isArray(item?.sources)
            ? Array.from(
                new Set(
                  item.sources
                    .map((s: any) => String(s ?? '').trim())
                    .filter((s: string) => s.length > 0),
                ),
              ).slice(0, 5)
            : [];
          return { type, title, description, sources };
        })
        .filter((item) => {
          if (item.title.length < 4 || item.description.length < 20) return false;
          const key = item.title.toLowerCase();
          if (seenNewTitles.has(key)) return false;
          if (mode === 'append' && existingTitleKeys.has(key)) return false;
          seenNewTitles.add(key);
          return true;
        })
        .slice(0, maxTarget);

      if (cleaned.length === 0) {
        return this.getInsights(userId);
      }

      if (mode === 'replace') {
        await this.prisma.insight.deleteMany({ where: { userId } });
      }

      for (const insight of cleaned) {
        await this.prisma.insight.create({
          data: {
            type: insight.type,
            title: insight.title,
            description: insight.description,
            sources: insight.sources as string[],
            userId,
          },
        });
      }

      return this.getInsights(userId);
    } catch (error) {
      this.logger.error('Insights generation failed:', error);
      throw error;
    } finally {
      this.activeInsightUsers.delete(userId);
    }
  }

  async wipeKnowledgeBase(userId: string) {
    this.logger.warn(`Wiping knowledge base for user ${userId}`);
    
    await this.prisma.$transaction([
      this.prisma.chunk.deleteMany({ where: { userId } }),
      this.prisma.flashcard.deleteMany({ where: { userId } }),
      this.prisma.summary.deleteMany({ where: { userId } }),
      this.prisma.annotation.deleteMany({ where: { userId } }),
      this.prisma.insight.deleteMany({ where: { userId } }),
      this.prisma.recommendation.deleteMany({ where: { userId } }),
      
      this.prisma.topic.deleteMany({ where: { userId } }),
      this.prisma.entity.deleteMany({ where: { userId } }),
      this.prisma.collection.deleteMany({ where: { userId } }),
      
      this.prisma.artifact.deleteMany({ where: { userId } })
    ]);
    
    return { success: true, message: 'Knowledge base wiped successfully' };
  }
}
