import { MemoryType } from '@prisma/client';
import { callAIService } from './aiClient.js';
import { prisma } from './prisma.js';

export async function embedAndStoreMemory(params: {
  syntheticUserId: string;
  memoryType: MemoryType;
  content: string;
  sourceType: string;
  sourceId?: string;
  importance?: number;
}) {
  let embedding: number[] = [];
  try {
    const embRes = await callAIService<{ embedding: number[] }>('/memories/embed', {
      content: params.content,
    });
    embedding = embRes.embedding;
  } catch {
    embedding = [];
  }

  return prisma.userMemory.create({
    data: {
      syntheticUserId: params.syntheticUserId,
      memoryType: params.memoryType,
      content: params.content,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      importance: params.importance ?? 0.7,
      embeddingVector: embedding,
    },
  });
}
