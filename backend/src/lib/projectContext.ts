import { prisma } from './prisma.js';

const MAX_DOC_CHARS_PER_FILE = 3000;
const MAX_TOTAL_DOC_CHARS = 9000;

/**
 * Builds a comprehensive, grounded context string for AI agents from the project's
 * description, products (including pricing & features), objectives, and uploaded documents.
 */
export async function buildProjectContext(projectId: string): Promise<string> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      products: { orderBy: { createdAt: 'desc' } },
      objectives: { orderBy: { priority: 'asc' } },
      documents: { orderBy: { createdAt: 'desc' }, take: 5 },
    },
  });

  if (!project) return '';

  const sections: string[] = [];

  if (project.description) {
    sections.push(`Project Description: ${project.description}`);
  }
  if (project.targetAudience) {
    sections.push(`Target Audience: ${project.targetAudience}`);
  }
  if (project.websiteUrl) {
    sections.push(`Website URL: ${project.websiteUrl}`);
  }

  if (project.products.length > 0) {
    const productLines = project.products.map((p) => {
      const parts = [`- ${p.name}${p.category ? ` (${p.category})` : ''}: ${p.description}`];
      if (p.features?.length) {
        parts.push(`  Features: ${p.features.join(', ')}`);
      }
      if (p.pricingInfo && Object.keys(p.pricingInfo as object).length > 0) {
        parts.push(`  Pricing: ${JSON.stringify(p.pricingInfo)}`);
      }
      return parts.join('\n');
    });
    sections.push(`Products:\n${productLines.join('\n')}`);
  }

  if (project.objectives.length > 0) {
    sections.push(
      `Research Objectives:\n${project.objectives
        .map((o) => `- ${o.title}: ${o.description}`)
        .join('\n')}`
    );
  }

  let docChars = 0;
  const docSnippets: string[] = [];
  for (const doc of project.documents) {
    const text = (doc.extractedText || '').trim();
    if (!text) continue;
    const remaining = MAX_TOTAL_DOC_CHARS - docChars;
    if (remaining <= 0) break;
    const slice = text.slice(0, Math.min(MAX_DOC_CHARS_PER_FILE, remaining));
    docChars += slice.length;
    docSnippets.push(`[Document: ${doc.fileName}]\n${slice}`);
  }

  if (docSnippets.length > 0) {
    sections.push(`Uploaded Reference Documents:\n${docSnippets.join('\n\n')}`);
  }

  return sections.join('\n\n');
}
