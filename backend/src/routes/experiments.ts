import { Router } from 'express';
import { ExperimentType } from '@prisma/client';
import { z } from 'zod';
import { enqueueExperimentRun } from '../lib/experimentRunner.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);

router.get('/projects/:projectId/experiments', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const experiments = await prisma.experiment.findMany({
      where: { projectId: String(req.params.projectId) },
      include: {
        _count: { select: { participants: true, simulations: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ experiments });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/experiments',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        name: z.string().min(2).max(200),
        type: z.nativeEnum(ExperimentType),
        hypothesis: z.string().min(4).max(2000),
        configuration: z.record(z.unknown()).default({}),
        scenarios: z.array(z.record(z.unknown())).default([]),
        sampleSize: z.number().int().min(1).max(100).default(5),
        segmentId: z.string().uuid().optional(),
        syntheticUserIds: z.array(z.string().uuid()).optional(),
        seed: z.number().int().optional(),
      });
      const data = schema.parse(req.body);

      let participantIds = data.syntheticUserIds ?? [];
      if (participantIds.length === 0) {
        const users = await prisma.syntheticUser.findMany({
          where: {
            projectId: project.id,
            ...(data.segmentId ? { segmentId: data.segmentId } : {}),
          },
          take: data.sampleSize,
          select: { id: true },
        });
        participantIds = users.map((u) => u.id);
      }

      if (participantIds.length === 0) {
        throw new AppError(
          'No synthetic users available in this project. Generate synthetic users first.',
          400,
          'NO_PARTICIPANTS'
        );
      }

      const experiment = await prisma.experiment.create({
        data: {
          projectId: project.id,
          name: data.name,
          type: data.type,
          hypothesis: data.hypothesis,
          configuration: data.configuration as any,
          scenarios: data.scenarios as any,
          sampleSize: participantIds.length,
          seed: data.seed,
          status: 'PENDING',
          participants: {
            create: participantIds.map((id) => ({ syntheticUserId: id })),
          },
        },
        include: {
          participants: { include: { syntheticUser: true } },
        },
      });

      res.status(201).json({ experiment });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/experiments/:id', async (req, res, next) => {
  try {
    const experiment = await prisma.experiment.findUnique({
      where: { id: String(req.params.id) },
      include: {
        participants: { include: { syntheticUser: true } },
        agentExecutions: { orderBy: { createdAt: 'desc' } },
        simulations: true,
      },
    });
    if (!experiment) throw new AppError('Experiment not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(experiment.projectId, req.auth!.organizationId);
    res.json({ experiment });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/experiments/:id/run',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const experiment = await prisma.experiment.findUnique({ where: { id: String(req.params.id) } });
      if (!experiment) throw new AppError('Experiment not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(experiment.projectId, req.auth!.organizationId);

      await prisma.experiment.update({
        where: { id: experiment.id },
        data: { status: 'QUEUED' },
      });

      const mode = await enqueueExperimentRun(experiment.id);
      res.status(202).json({
        message: 'Experiment execution scheduled',
        experimentId: experiment.id,
        executionMode: mode,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/projects/:projectId/agents/executions', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const executions = await prisma.agentExecution.findMany({
      where: { projectId: String(req.params.projectId) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ executions });
  } catch (err) {
    next(err);
  }
});

export default router;
