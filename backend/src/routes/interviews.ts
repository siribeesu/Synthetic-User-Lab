import { Router } from 'express';
import { z } from 'zod';
import { callAIService } from '../lib/aiClient.js';
import { embedAndStoreMemory } from '../lib/embeddingHelper.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);

router.get('/projects/:projectId/interviews', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const sessions = await prisma.interviewSession.findMany({
      where: { projectId: String(req.params.projectId) },
      include: {
        syntheticUser: {
          select: { id: true, simulationCode: true, displayName: true, occupation: true },
        },
        _count: { select: { messages: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/interviews',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        syntheticUserId: z.string().uuid(),
        topic: z.string().min(2).max(300),
        objectives: z.array(z.string()).default([]),
      });
      const data = schema.parse(req.body);

      const syntheticUser = await prisma.syntheticUser.findFirst({
        where: { id: data.syntheticUserId, projectId: project.id },
      });
      if (!syntheticUser) {
        throw new AppError('Synthetic user not found in this project', 404, 'NOT_FOUND');
      }

      const session = await prisma.interviewSession.create({
        data: {
          projectId: project.id,
          syntheticUserId: syntheticUser.id,
          topic: data.topic,
          objectives: data.objectives,
          status: 'RUNNING',
        },
        include: {
          syntheticUser: true,
          messages: true,
        },
      });

      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/projects/:projectId/interviews/batch-segment',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        segmentId: z.string().uuid().optional(),
        topic: z.string().min(2).max(300),
        objectives: z.array(z.string()).default([]),
        maxUsers: z.number().int().min(1).max(20).default(5),
      });
      const data = schema.parse(req.body);

      const users = await prisma.syntheticUser.findMany({
        where: {
          projectId: project.id,
          ...(data.segmentId ? { segmentId: data.segmentId } : {}),
        },
        take: data.maxUsers,
      });

      if (users.length === 0) {
        throw new AppError('No synthetic users found for the selected segment', 400, 'NO_USERS');
      }

      const products = await prisma.product.findMany({ where: { projectId: project.id } });
      const productContext = [
        project.description || '',
        ...products.map((p) => `${p.name}: ${p.description}`),
      ]
        .filter(Boolean)
        .join('\n');

      const createdSessions = [];
      for (const user of users) {
        const session = await prisma.interviewSession.create({
          data: {
            projectId: project.id,
            syntheticUserId: user.id,
            topic: data.topic,
            objectives: data.objectives,
            status: 'RUNNING',
          },
        });

        const memories = await prisma.userMemory.findMany({
          where: { syntheticUserId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 5,
        });

        const aiTurn = await callAIService<{
          question: string;
          follow_up_reason: string;
          answer: string;
          sentiment: string;
          extracted_themes: string[];
          new_memory_content: string;
          new_memory_type: 'SHORT_TERM' | 'LONG_TERM' | 'PREFERENCE' | 'EPISODIC';
          model_used: string;
          is_mock: boolean;
          latency_ms: number;
        }>('/agents/interview/turn', {
          topic: data.topic,
          objectives: data.objectives,
          product_context: productContext,
          persona: user,
          relevant_memories: memories,
          history: [],
          interviewer_prompt: null,
          auto_generate_question: true,
        });

        await prisma.interviewMessage.createMany({
          data: [
            {
              sessionId: session.id,
              role: 'interviewer',
              content: aiTurn.question,
              followUpReason: aiTurn.follow_up_reason,
            },
            {
              sessionId: session.id,
              role: 'synthetic_user',
              content: aiTurn.answer,
              sentiment: aiTurn.sentiment,
              extractedThemes: aiTurn.extracted_themes,
            },
          ],
        });

        await embedAndStoreMemory({
          syntheticUserId: user.id,
          memoryType: aiTurn.new_memory_type,
          content: aiTurn.new_memory_content,
          sourceType: 'interview',
          sourceId: session.id,
          importance: 0.75,
        });

        createdSessions.push(session);
      }

      res.status(201).json({ sessions: createdSessions, count: createdSessions.length });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/interviews/:id', async (req, res, next) => {
  try {
    const session = await prisma.interviewSession.findUnique({
      where: { id: String(req.params.id) },
      include: {
        syntheticUser: true,
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!session) throw new AppError('Interview session not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(session.projectId, req.auth!.organizationId);
    res.json({ session });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/interviews/:id/turn',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const session = await prisma.interviewSession.findUnique({
        where: { id: String(req.params.id) },
        include: {
          syntheticUser: true,
          messages: { orderBy: { createdAt: 'asc' } },
          project: { include: { products: true } },
        },
      });
      if (!session) throw new AppError('Interview session not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(session.projectId, req.auth!.organizationId);

      const schema = z.object({
        interviewerPrompt: z.string().max(2000).optional(),
        autoGenerateQuestion: z.boolean().default(true),
      });
      const { interviewerPrompt, autoGenerateQuestion } = schema.parse(req.body);

      const memories = await prisma.userMemory.findMany({
        where: { syntheticUserId: session.syntheticUserId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      });

      // Semantic memory search for this topic/prompt
      let relevantMemories = memories.slice(0, 5);
      if (memories.length > 0) {
        try {
          const searchRes = await callAIService<{ results: Array<Record<string, any>> }>(
            '/memories/search',
            {
              query: interviewerPrompt || session.topic,
              memories: memories.map((m) => ({
                id: m.id,
                memoryType: m.memoryType,
                content: m.content,
                importance: m.importance,
                embeddingVector: m.embeddingVector,
              })),
              top_k: 5,
            }
          );
          relevantMemories = searchRes.results as any;
        } catch {
          // Fallback to most recent memories
        }
      }

      const productContext = [
        session.project.description || '',
        ...session.project.products.map((p) => `${p.name}: ${p.description}`),
      ]
        .filter(Boolean)
        .join('\n');

      const aiTurn = await callAIService<{
        question: string;
        follow_up_reason: string;
        answer: string;
        sentiment: string;
        extracted_themes: string[];
        new_memory_content: string;
        new_memory_type: 'SHORT_TERM' | 'LONG_TERM' | 'PREFERENCE' | 'EPISODIC';
        model_used: string;
        is_mock: boolean;
        latency_ms: number;
      }>('/agents/interview/turn', {
        topic: session.topic,
        objectives: session.objectives,
        product_context: productContext,
        persona: session.syntheticUser,
        relevant_memories: relevantMemories,
        history: session.messages.map((m) => ({ role: m.role, content: m.content })),
        interviewer_prompt: interviewerPrompt ?? null,
        auto_generate_question: autoGenerateQuestion,
      });

      const [qMsg, aMsg] = await prisma.$transaction([
        prisma.interviewMessage.create({
          data: {
            sessionId: session.id,
            role: 'interviewer',
            content: aiTurn.question,
            followUpReason: aiTurn.follow_up_reason,
          },
        }),
        prisma.interviewMessage.create({
          data: {
            sessionId: session.id,
            role: 'synthetic_user',
            content: aiTurn.answer,
            sentiment: aiTurn.sentiment,
            extractedThemes: aiTurn.extracted_themes,
          },
        }),
      ]);

      // Persist new memory with embedding
      let embedding: number[] = [];
      try {
        const emb = await callAIService<{ embedding: number[] }>('/memories/embed', {
          content: aiTurn.new_memory_content,
        });
        embedding = emb.embedding;
      } catch {
        embedding = [];
      }

      await prisma.userMemory.create({
        data: {
          syntheticUserId: session.syntheticUserId,
          memoryType: aiTurn.new_memory_type,
          content: aiTurn.new_memory_content,
          sourceType: 'interview',
          sourceId: session.id,
          importance: 0.75,
          embeddingVector: embedding,
        },
      });

      await prisma.agentExecution.create({
        data: {
          projectId: session.projectId,
          agentName: 'InterviewerAgent',
          status: 'COMPLETED',
          inputPayload: { sessionId: session.id, topic: session.topic },
          outputPayload: { sentiment: aiTurn.sentiment, themes: aiTurn.extracted_themes },
          latencyMs: aiTurn.latency_ms,
          modelUsed: aiTurn.model_used,
          isMock: aiTurn.is_mock,
          completedAt: new Date(),
        },
      });

      res.status(201).json({
        questionMessage: qMsg,
        answerMessage: aMsg,
        isMock: aiTurn.is_mock,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/interviews/:id/complete',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const session = await prisma.interviewSession.findUnique({
        where: { id: String(req.params.id) },
        include: {
          syntheticUser: true,
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!session) throw new AppError('Interview session not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(session.projectId, req.auth!.organizationId);

      const analysis = await callAIService<{
        summary: string;
        frustrations: string[];
        themes: string[];
        sentiment_score: number;
        key_preference_memory: string;
        model_used: string;
        is_mock: boolean;
        latency_ms: number;
      }>('/agents/interview/analyze', {
        topic: session.topic,
        persona: session.syntheticUser,
        messages: session.messages.map((m) => ({ role: m.role, content: m.content })),
      });

      const updated = await prisma.interviewSession.update({
        where: { id: session.id },
        data: {
          status: 'COMPLETED',
          summary: analysis.summary,
          frustrations: analysis.frustrations,
          themes: analysis.themes,
          sentimentScore: analysis.sentiment_score,
          completedAt: new Date(),
        },
        include: {
          syntheticUser: true,
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });

      await embedAndStoreMemory({
        syntheticUserId: session.syntheticUserId,
        memoryType: 'LONG_TERM',
        content: analysis.key_preference_memory,
        sourceType: 'interview_summary',
        sourceId: session.id,
        importance: 0.9,
      });

      res.json({ session: updated, isMock: analysis.is_mock });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/interviews/:id/export', async (req, res, next) => {
  try {
    const session = await prisma.interviewSession.findUnique({
      where: { id: String(req.params.id) },
      include: {
        syntheticUser: true,
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!session) throw new AppError('Interview session not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(session.projectId, req.auth!.organizationId);

    const lines = [
      `# Interview Transcript: ${session.topic}`,
      `**Synthetic User:** ${session.syntheticUser.displayName} (${session.syntheticUser.simulationCode})`,
      `**Status:** ${session.status}`,
      `**Disclaimer:** ${session.syntheticUser.disclaimer}`,
      '',
      ...(session.summary ? ['## Summary', session.summary, ''] : []),
      ...(session.themes.length ? [`**Themes:** ${session.themes.join(', ')}`, ''] : []),
      '## Transcript',
      ...session.messages.map(
        (m) => `**${m.role === 'interviewer' ? 'Interviewer' : session.syntheticUser.displayName}:** ${m.content}\n`
      ),
    ];

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="interview-${session.id.slice(0, 8)}.md"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

export default router;
