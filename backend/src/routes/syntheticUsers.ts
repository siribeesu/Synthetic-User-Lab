import { Router } from 'express';
import { z } from 'zod';
import { callAIService } from '../lib/aiClient.js';
import { recordAuditLog } from '../lib/audit.js';
import { embedAndStoreMemory } from '../lib/embeddingHelper.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);

router.get('/projects/:projectId/synthetic-users', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const segmentId = typeof req.query.segmentId === 'string' ? req.query.segmentId : undefined;
    const users = await prisma.syntheticUser.findMany({
      where: {
        projectId: String(req.params.projectId),
        ...(segmentId ? { segmentId } : {}),
      },
      include: {
        segment: true,
        _count: { select: { memories: true, interviewSessions: true, simulationSessions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ syntheticUsers: users });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/synthetic-users/generate',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        count: z.number().int().min(1).max(20).default(3),
        segmentId: z.string().uuid().optional(),
      });
      const { count, segmentId } = schema.parse(req.body);

      const [products, objectives, existingUsers, segment] = await Promise.all([
        prisma.product.findMany({ where: { projectId: project.id } }),
        prisma.researchObjective.findMany({ where: { projectId: project.id } }),
        prisma.syntheticUser.findMany({
          where: { projectId: project.id },
          select: { simulationCode: true, displayName: true, occupation: true, spendingHabits: true },
        }),
        segmentId
          ? prisma.userSegment.findFirst({ where: { id: segmentId, projectId: project.id } })
          : Promise.resolve(null),
      ]);

      const productContext = [
        project.description || '',
        ...products.map((p) => `${p.name}: ${p.description}`),
      ]
        .filter(Boolean)
        .join('\n');

      const aiRes = await callAIService<{
        profiles: Array<Record<string, any>>;
        model_used: string;
        is_mock: boolean;
        latency_ms: number;
        disclaimer: string;
      }>('/agents/generate-users', {
        project_name: project.name,
        product_description: productContext,
        target_audience: project.targetAudience || '',
        research_objectives: objectives.map((o) => `${o.title}: ${o.description}`),
        segment_name: segment?.name || 'General',
        segment_description: segment?.description || '',
        count,
        existing_codes: existingUsers.map((u) => u.simulationCode),
        existing_summaries: existingUsers.map(
          (u) => `${u.simulationCode} (${u.occupation}, ${u.spendingHabits})`
        ),
      });

      const createdUsers = [];
      for (const p of aiRes.profiles) {
        const created = await prisma.syntheticUser.create({
          data: {
            projectId: project.id,
            segmentId: segment?.id ?? null,
            simulationCode: p.simulation_code,
            displayName: p.display_name,
            ageGroup: p.age_group,
            location: p.location,
            occupation: p.occupation,
            incomeRange: p.income_range ?? null,
            techFamiliarity: p.tech_familiarity,
            spendingHabits: p.spending_habits,
            personalityTraits: p.personality_traits ?? {},
            preferences: p.preferences ?? {},
            goals: p.goals ?? [],
            frustrations: p.frustrations ?? [],
            decisionPatterns: p.decision_patterns,
            brandPreferences: p.brand_preferences ?? [],
            purchaseMotivations: p.purchase_motivations ?? [],
            behavioralConstraints: p.behavioral_constraints ?? [],
            userProvidedContext: {
              segment: segment?.name ?? null,
              targetAudience: project.targetAudience ?? null,
            },
            aiAssumptions: p.ai_assumptions ?? {},
            disclaimer: aiRes.disclaimer,
            generationModel: aiRes.model_used,
            isMock: aiRes.is_mock,
          },
          include: { segment: true },
        });
        createdUsers.push(created);
      }

      await prisma.agentExecution.create({
        data: {
          projectId: project.id,
          agentName: 'UserGenerationAgent',
          status: 'COMPLETED',
          inputPayload: { count, segmentId: segment?.id ?? null },
          outputPayload: { generatedCount: createdUsers.length },
          latencyMs: aiRes.latency_ms,
          modelUsed: aiRes.model_used,
          isMock: aiRes.is_mock,
          completedAt: new Date(),
        },
      });

      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
        action: 'SYNTHETIC_USERS_GENERATED',
        resourceType: 'project',
        resourceId: project.id,
        details: { count: createdUsers.length, isMock: aiRes.is_mock },
      });

      res.status(201).json({
        syntheticUsers: createdUsers,
        modelUsed: aiRes.model_used,
        isMock: aiRes.is_mock,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/synthetic-users/:id', async (req, res, next) => {
  try {
    const user = await prisma.syntheticUser.findUnique({
      where: { id: String(req.params.id) },
      include: {
        segment: true,
        memories: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!user) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(user.projectId, req.auth!.organizationId);
    res.json({ syntheticUser: user });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/synthetic-users/:id',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const existing = await prisma.syntheticUser.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(existing.projectId, req.auth!.organizationId);

      const schema = z.object({
        displayName: z.string().min(1).max(120).optional(),
        ageGroup: z.string().optional(),
        location: z.string().optional(),
        occupation: z.string().optional(),
        incomeRange: z.string().nullable().optional(),
        techFamiliarity: z.string().optional(),
        spendingHabits: z.string().optional(),
        decisionPatterns: z.string().optional(),
        goals: z.array(z.string()).optional(),
        frustrations: z.array(z.string()).optional(),
        behavioralConstraints: z.array(z.string()).optional(),
        segmentId: z.string().uuid().nullable().optional(),
      });
      const data = schema.parse(req.body);
      const updated = await prisma.syntheticUser.update({
        where: { id: existing.id },
        data,
        include: { segment: true },
      });
      res.json({ syntheticUser: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/synthetic-users/:id/regenerate',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const existing = await prisma.syntheticUser.findUnique({
        where: { id: String(req.params.id) },
        include: { segment: true },
      });
      if (!existing) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
      const project = await verifyProjectAccess(existing.projectId, req.auth!.organizationId);

      const [products, objectives] = await Promise.all([
        prisma.product.findMany({ where: { projectId: project.id } }),
        prisma.researchObjective.findMany({ where: { projectId: project.id } }),
      ]);

      const productContext = [
        project.description || '',
        ...products.map((p) => `${p.name}: ${p.description}`),
      ]
        .filter(Boolean)
        .join('\n');

      const aiRes = await callAIService<{
        profiles: Array<Record<string, any>>;
        model_used: string;
        is_mock: boolean;
        latency_ms: number;
      }>('/agents/generate-users', {
        project_name: project.name,
        product_description: productContext,
        target_audience: project.targetAudience || '',
        research_objectives: objectives.map((o) => `${o.title}: ${o.description}`),
        segment_name: existing.segment?.name || 'General',
        segment_description: existing.segment?.description || '',
        count: 1,
        existing_codes: [existing.simulationCode],
        existing_summaries: [`${existing.simulationCode} (${existing.occupation}, ${existing.spendingHabits})`],
      });

      const p = aiRes.profiles[0];
      if (!p) throw new AppError('AI service returned no profile', 502, 'AI_SERVICE_ERROR');

      const updated = await prisma.syntheticUser.update({
        where: { id: existing.id },
        data: {
          displayName: p.display_name,
          ageGroup: p.age_group,
          location: p.location,
          occupation: p.occupation,
          incomeRange: p.income_range ?? null,
          techFamiliarity: p.tech_familiarity,
          spendingHabits: p.spending_habits,
          personalityTraits: p.personality_traits ?? {},
          preferences: p.preferences ?? {},
          goals: p.goals ?? [],
          frustrations: p.frustrations ?? [],
          decisionPatterns: p.decision_patterns,
          brandPreferences: p.brand_preferences ?? [],
          purchaseMotivations: p.purchase_motivations ?? [],
          behavioralConstraints: p.behavioral_constraints ?? [],
          aiAssumptions: p.ai_assumptions ?? {},
          generationModel: aiRes.model_used,
          isMock: aiRes.is_mock,
        },
        include: { segment: true },
      });

      res.json({ syntheticUser: updated, isMock: aiRes.is_mock });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/synthetic-users/:id',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const existing = await prisma.syntheticUser.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(existing.projectId, req.auth!.organizationId);
      await prisma.syntheticUser.delete({ where: { id: existing.id } });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

// Memories & Semantic Search
router.get('/synthetic-users/:id/memories', async (req, res, next) => {
  try {
    const user = await prisma.syntheticUser.findUnique({ where: { id: String(req.params.id) } });
    if (!user) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(user.projectId, req.auth!.organizationId);

    const memories = await prisma.userMemory.findMany({
      where: { syntheticUserId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ memories });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/synthetic-users/:id/memories',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const user = await prisma.syntheticUser.findUnique({ where: { id: String(req.params.id) } });
      if (!user) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(user.projectId, req.auth!.organizationId);

      const schema = z.object({
        content: z.string().min(2).max(2000),
        memoryType: z.enum(['SHORT_TERM', 'LONG_TERM', 'PREFERENCE', 'EPISODIC']).default('PREFERENCE'),
        importance: z.number().min(0).max(1).default(0.7),
      });
      const data = schema.parse(req.body);

      const memory = await embedAndStoreMemory({
        syntheticUserId: user.id,
        memoryType: data.memoryType,
        content: data.content,
        sourceType: 'manual_researcher_note',
        importance: data.importance,
      });
      res.status(201).json({ memory });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/memories/:memoryId',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const mem = await prisma.userMemory.findUnique({
        where: { id: String(req.params.memoryId) },
        include: { syntheticUser: { select: { projectId: true } } },
      });
      if (!mem) throw new AppError('Memory not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(mem.syntheticUser.projectId, req.auth!.organizationId);
      await prisma.userMemory.delete({ where: { id: mem.id } });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

router.post('/synthetic-users/:id/memories/search', async (req, res, next) => {
  try {
    const user = await prisma.syntheticUser.findUnique({ where: { id: String(req.params.id) } });
    if (!user) throw new AppError('Synthetic user not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(user.projectId, req.auth!.organizationId);

    const { query, topK } = z
      .object({
        query: z.string().min(1),
        topK: z.number().int().min(1).max(20).default(5),
      })
      .parse(req.body);

    const memories = await prisma.userMemory.findMany({
      where: { syntheticUserId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const searchRes = await callAIService<{ results: Array<Record<string, any>> }>(
      '/memories/search',
      {
        query,
        memories: memories.map((m) => ({
          id: m.id,
          memoryType: m.memoryType,
          content: m.content,
          importance: m.importance,
          embeddingVector: m.embeddingVector,
          createdAt: m.createdAt,
        })),
        top_k: topK,
      }
    );

    res.json({ results: searchRes.results });
  } catch (err) {
    next(err);
  }
});

export default router;
