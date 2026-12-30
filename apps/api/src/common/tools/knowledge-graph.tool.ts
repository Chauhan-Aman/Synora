import { AgentTool } from './agent-tool';
import { PrismaClient } from '@prisma/client';
import { ModelRouter } from '../model-router';
import { hasNonEnglishScript } from '../json-utils';
import type { LlmService } from '../llm.service';

/**
 * Gives the LLM the ability to search the user's private Knowledge Graph.
 * Uses hybrid vector + keyword search (Reciprocal Rank Fusion) via pgvector and tsvector.
 * Requires PrismaClient and the user's ID to be injected at construction time.
 */
export class KnowledgeGraphTool extends AgentTool {
  name = 'knowledge_graph_search';
  description =
    "Search the user's personal, private Knowledge Graph for notes, bookmarks, and saved articles. " +
    'Use this when the user asks about something they may have previously saved, ' +
    'or when their personal notes would be more relevant than a generic web search. ' +
    'Returns a list of relevant text excerpts from the user\'s knowledge base.';

  schema = {
    properties: {
      query: {
        type: 'string',
        description: "The search query to look up in the user's personal knowledge graph.",
      },
    },
    required: ['query'],
  };

  private static readonly EMBEDDING_URL = `${process.env.OLLAMA_BASE_URL || 'http://localhost:11434'}/api/embeddings`;

  constructor(
    private readonly prisma: PrismaClient | any,
    private readonly userId: string,
    private readonly llmService?: LlmService,
  ) {
    super();
  }

  async execute(args: Record<string, any>): Promise<string> {
    const query: string = args.query?.trim();

    if (!query) return 'Error: query is required for knowledge_graph_search.';
    if (!this.userId) return 'Error: No user context available for knowledge graph search.';

    try {
      let vectorString: string | null = null;
      try {
        let vector: number[] | null = null;
        if (this.llmService && typeof this.llmService.embedText === 'function') {
          vector = await this.llmService.embedText(query, { priority: 'high' });
        } else {
          const embeddingResponse = await fetch(KnowledgeGraphTool.EMBEDDING_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'nomic-embed-text', prompt: query }),
            signal: AbortSignal.timeout(15_000),
          });
          if (embeddingResponse.ok) {
            const embedData = await embeddingResponse.json();
            if (Array.isArray(embedData.embedding)) {
              vector = embedData.embedding;
            }
          }
        }
        if (Array.isArray(vector) && vector.length > 0) {
          vectorString = `[${vector.join(',')}]`;
        }
      } catch {
        // Proceed with keyword/title fallback if embedding service is temporarily busy
      }

      let chunks: any[];
      if (vectorString) {
        // True Reciprocal Rank Fusion (RRF): combine pgvector semantic rank and PostgreSQL full-text/title rank
        chunks = await this.prisma.$queryRaw<any[]>`
          WITH vector_ranked AS (
            SELECT
              a.id AS "artifactId",
              c.id,
              c.text AS content,
              a."sourceUrl" AS "sourceUrl",
              a.title AS title,
              ROW_NUMBER() OVER (ORDER BY c.embedding <=> ${vectorString}::vector ASC) AS v_rank
            FROM (
              SELECT DISTINCT ON (c_inner."artifactId")
                c_inner.id,
                c_inner."artifactId",
                c_inner.text,
                c_inner.embedding
              FROM "Chunk" c_inner
              WHERE c_inner."userId" = ${this.userId}
                AND c_inner.embedding IS NOT NULL
                AND LENGTH(TRIM(c_inner.text)) > 20
                AND c_inner.text NOT LIKE '%PMID%'
              ORDER BY c_inner."artifactId", c_inner.embedding <=> ${vectorString}::vector ASC
            ) c
            JOIN "Artifact" a ON c."artifactId" = a.id
            WHERE a."userId" = ${this.userId}
          ),
          keyword_ranked AS (
            SELECT
              a.id AS "artifactId",
              c.id,
              c.text AS content,
              a."sourceUrl" AS "sourceUrl",
              a.title AS title,
              ROW_NUMBER() OVER (
                ORDER BY
                  (CASE WHEN a.title ILIKE '%' || ${query} || '%' THEN 2.0 ELSE 0.0 END) +
                  COALESCE(ts_rank_cd(c."searchVector", plainto_tsquery('english', ${query})), 0) DESC
              ) AS k_rank
            FROM (
              SELECT DISTINCT ON (c_inner."artifactId")
                c_inner.id,
                c_inner."artifactId",
                c_inner.text,
                c_inner."searchVector"
              FROM "Chunk" c_inner
              WHERE c_inner."userId" = ${this.userId}
                AND LENGTH(TRIM(c_inner.text)) > 20
              ORDER BY c_inner."artifactId",
                COALESCE(ts_rank_cd(c_inner."searchVector", plainto_tsquery('english', ${query})), 0) DESC
            ) c
            JOIN "Artifact" a ON c."artifactId" = a.id
            WHERE a."userId" = ${this.userId}
              AND (
                c."searchVector" @@ plainto_tsquery('english', ${query})
                OR a.title ILIKE '%' || ${query} || '%'
              )
          )
          SELECT
            COALESCE(v.id, k.id) AS id,
            COALESCE(v.content, k.content) AS content,
            COALESCE(v."sourceUrl", k."sourceUrl") AS "sourceUrl",
            COALESCE(v.title, k.title) AS title,
            (COALESCE(1.0 / (60.0 + v.v_rank), 0.0) + COALESCE(1.0 / (60.0 + k.k_rank), 0.0)) AS rrf_score
          FROM vector_ranked v
          FULL OUTER JOIN keyword_ranked k ON v."artifactId" = k."artifactId"
          ORDER BY rrf_score DESC
          LIMIT 5;
        `;
      } else {
        chunks = await this.prisma.$queryRaw<any[]>`
          SELECT DISTINCT ON (a.id)
            c.id,
            c.text AS content,
            a."sourceUrl" AS "sourceUrl",
            a.title AS title
          FROM "Chunk" c
          JOIN "Artifact" a ON c."artifactId" = a.id
          WHERE c."userId" = ${this.userId}
            AND LENGTH(TRIM(c.text)) > 20
            AND (
              c."searchVector" @@ plainto_tsquery('english', ${query})
              OR a.title ILIKE '%' || ${query} || '%'
              OR c.text ILIKE '%' || ${query} || '%'
            )
          ORDER BY a.id,
            COALESCE(ts_rank_cd(c."searchVector", plainto_tsquery('english', ${query})), 0) DESC
          LIMIT 5;
        `;
      }

      if (!chunks || chunks.length === 0) {
        return `No relevant content found in your Knowledge Graph for: "${query}"`;
      }

      const cleanChunk = (text: string): string => {
        return text
          .replace(/^\d{1,3}\.\s+[A-Z][a-z]+,\s+.+$/gm, '')
          .replace(/[A-Z]{2,}\s*\(identifier\)[")]*\s*[\d\.\-\w]*/g, '')
          .replace(/(?:PMID|S2CID|arXiv|Bibcode|doi|PMC|ISSN|hdl|SSN|ISBN|OCLC)\s*(?:["(][^)"]*[)"])?[\s:]*[\d\.\/\-\w]*/gi, '')
          .replace(/!\[.*?\]\([^)]*\)?/g, '')
          .replace(/\[(.*?)\]\([^)]*\)?/g, '$1')
          .replace(/\[\d+\]/g, '')
          .replace(/https?:\/\/[^\s]+/g, '')
          .replace(/[↑→←]/g, '')
          .replace(/<[^>]*>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      };

      const processedChunks = await Promise.all(
        chunks.map(async (c: any) => {
          const cleaned = cleanChunk(c.content);
          if (hasNonEnglishScript(cleaned)) {
            try {
              const translatePrompt = `Translate the following text accurately to English without omitting details. Reply ONLY with the English translation.\n\nText:\n${cleaned}`;
              if (this.llmService && typeof this.llmService.generateText === 'function') {
                const translated = await this.llmService.generateText({
                  modelType: 'TRANSLATION',
                  prompt: translatePrompt,
                  priority: 'high',
                  cacheable: true,
                });
                return { ...c, content: translated.trim() || cleaned };
              }

              const tRes = await fetch(
                `${process.env.OLLAMA_BASE_URL || 'http://localhost:11434'}/api/generate`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    model: ModelRouter.getBestModel('TRANSLATION'),
                    prompt: translatePrompt,
                    stream: false,
                    options: { num_ctx: 6144 },
                  }),
                  signal: AbortSignal.timeout(45_000),
                },
              );
              if (tRes.ok) {
                const tData = await tRes.json();
                return { ...c, content: tData.response?.trim() || cleaned };
              }
            } catch {
              // Ignore translation errors and keep cleaned original
            }
          }
          return { ...c, content: cleaned };
        }),
      );

      const formatted = processedChunks
        .map((c: any, i: number) => {
          const sourceHeader = c.title || c.sourceUrl || 'Local Note';
          const sourceUrlLine =
            typeof c.sourceUrl === 'string' && c.sourceUrl.startsWith('http')
              ? `\nSource URL: ${c.sourceUrl}`
              : '';
          return `[Knowledge Chunk ${i + 1}] From: ${sourceHeader}${sourceUrlLine}\n${c.content}`;
        })
        .join('\n\n---\n\n');

      return `Found ${processedChunks.length} relevant entries in your Knowledge Graph:\n\n${formatted}`;
    } catch (e: any) {
      return `Knowledge graph search failed: ${e.message}`;
    }
  }
}
