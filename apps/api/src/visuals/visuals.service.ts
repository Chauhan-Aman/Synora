import { Injectable, Logger } from '@nestjs/common';
import { LlmService } from '../common/llm.service';
import { buildRepresentativeExcerpt } from '../common/text-chunker';

@Injectable()
export class VisualsService {
  private readonly logger = new Logger(VisualsService.name);

  constructor(private readonly llmService: LlmService) {}

  async generateDiagram(text: string, type: string): Promise<string> {
    try {
      this.logger.log(`Generating ${type} diagram...`);
      const excerpt = buildRepresentativeExcerpt(text || '', 10000);

      const prompt = `You are an expert at generating Mermaid JS diagrams.
I will give you a text. Your task is to extract the key concepts and relationships and output a valid Mermaid JS diagram of type: ${type}.
Only output the raw Mermaid code block. Do NOT include markdown \`\`\`mermaid backticks, just the raw code.
Do not include any other text, explanation, or HTML.

CRITICAL RULES FOR MERMAID SYNTAX:
1. NEVER use hyphens, dashes, or special punctuation (like -, :, ;, (, ), [, ]) in node names, as they break the Mermaid syntax.
2. Keep node names extremely short (1-4 words). Do NOT output long sentences or paragraphs.
3. If a node name must contain spaces or special characters, wrap it in double quotes (e.g., id("Node Name Here")) or standard shapes like id((Node Name)).
4. DO NOT use PlantUML syntax (like @startmindmap or @endmindmap). You MUST use valid Mermaid JS syntax starting with 'mindmap' or 'flowchart'.
5. For mindmaps, STRICT INDENTATION IS REQUIRED. You must use EXACTLY 2 spaces per indentation level. Never output an unindented node after the root, as that causes a "multiple roots" parsing error.
6. HIERARCHY IS MANDATORY. Do NOT attach 50 items directly to the root. You MUST group concepts into logical parent branches (e.g., categories) so the graph has depth, not just a massive flat list. Maximum 5-7 direct children per branch.
7. MAX 15-20 NODES TOTAL: Do not extract every single detail from the text. Summarize and keep only the most important, high-level concepts. If the graph has more than 20 nodes, it becomes unreadable.

Example for mindmap:
mindmap
  root((Central Topic))
    Category 1
      Concept A
      Concept B
    Category 2
      Concept C
        Detail C1
        Detail C2

Example for flowchart LR:
flowchart LR
  A[Concept 1] --> B[Concept 2]

Generate a ${type} diagram for the following text (in English):
"${excerpt}"`;

      const response = await this.llmService.generateText({
        modelType: 'REASONING',
        prompt,
        numCtx: 8192,
        numPredict: 1536,
        temperature: 0.1,
        priority: 'high',
      });

      let diagram = response.trim();
      diagram = diagram.replace(/```mermaid\s*/gi, '').replace(/```\s*/g, '').trim();
      diagram = diagram.replace(/@startmindmap/gi, 'mindmap').replace(/@endmindmap/gi, '').trim();

      const lines = diagram.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length > 35) {
        diagram = lines.slice(0, 35).join('\n');
      } else {
        diagram = lines.join('\n');
      }

      if (!diagram) {
        return type === 'mindmap' ? 'mindmap\n  root((No data extracted))' : 'flowchart LR\n  A[No data extracted]';
      }

      return diagram;
    } catch (error) {
      this.logger.error('Error generating diagram:', error);
      return type === 'mindmap'
        ? 'mindmap\n  root((Error generating diagram))'
        : 'flowchart LR\n  A[Error] --> B[Generation Failed]';
    }
  }

  async generateCoverTheme(title: string, content: string): Promise<any> {
    try {
      this.logger.log('Generating procedural cover theme...');
      const excerpt = buildRepresentativeExcerpt(content || '', 2000);

      const prompt = `You are an expert designer. Based on the following article title and content, determine a beautiful CSS gradient and visual theme.
Title: "${title}"
Content snippet: "${excerpt}"

Return ONLY a strict JSON object with no markdown formatting or other text.
Format:
{
  "theme": "dark" | "light",
  "gradient": "string",
  "patternOpacity": 0.1,
  "mood": "string"
}`;

      return await this.llmService.generateJson({
        modelType: 'REASONING',
        prompt,
        numCtx: 6144,
        numPredict: 512,
        temperature: 0.4,
        priority: 'high',
      });
    } catch (error) {
      this.logger.error('Error generating cover theme:', error);
      return {
        theme: 'dark',
        gradient: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
        patternOpacity: 0.1,
        mood: 'Default',
      };
    }
  }
}
