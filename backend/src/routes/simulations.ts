import { Router } from 'express';
import { z } from 'zod';
import { callAIService } from '../lib/aiClient.js';
import { recordAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { validateSafeExternalUrl } from '../lib/sanitize.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);

router.get('/projects/:projectId/simulations', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const simulations = await prisma.simulationSession.findMany({
      where: { projectId: String(req.params.projectId) },
      include: {
        syntheticUser: {
          select: { id: true, simulationCode: true, displayName: true, occupation: true },
        },
        _count: { select: { events: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ simulations });
  } catch (err) {
    next(err);
  }
});

router.get('/simulations/:id', async (req, res, next) => {
  try {
    const simulation = await prisma.simulationSession.findUnique({
      where: { id: String(req.params.id) },
      include: {
        syntheticUser: true,
        events: { orderBy: { stepIndex: 'asc' } },
      },
    });
    if (!simulation) throw new AppError('Simulation session not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(simulation.projectId, req.auth!.organizationId);
    res.json({ simulation });
  } catch (err) {
    next(err);
  }
});

async function executeAndPersistSimulation(
  sessionId: string,
  approvedExternalActions: boolean
) {
  const session = await prisma.simulationSession.findUnique({
    where: { id: sessionId },
    include: { syntheticUser: true },
  });
  if (!session) throw new AppError('Simulation session not found', 404, 'NOT_FOUND');

  const memories = await prisma.userMemory.findMany({
    where: { syntheticUserId: session.syntheticUserId },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });

  const aiSim = await callAIService<{
    status: 'COMPLETED' | 'AWAITING_APPROVAL' | 'FAILED';
    task_completed: boolean;
    abandoned: boolean;
    abandonment_reason?: string | null;
    requires_approval: boolean;
    pending_action?: Record<string, any> | null;
    duration_ms: number;
    summary: string;
    events: Array<{
      step_index: number;
      category: 'OBSERVED_BROWSER_EVENT' | 'INFERRED_INTENTION';
      event_type: string;
      page_url?: string | null;
      selector?: string | null;
      description: string;
      payload: Record<string, any>;
      is_error: boolean;
    }>;
    model_used: string;
    is_mock: boolean;
  }>('/agents/simulations/run', {
    session_id: session.id,
    target_url: session.targetUrl,
    objective: session.objective,
    constraints: session.constraints,
    persona: session.syntheticUser,
    relevant_memories: memories,
    approved_external_actions: approvedExternalActions,
  });

  await prisma.$transaction(async (tx) => {
    await tx.simulationEvent.deleteMany({ where: { sessionId: session.id } });
    for (const ev of aiSim.events) {
      await tx.simulationEvent.create({
        data: {
          sessionId: session.id,
          stepIndex: ev.step_index,
          category: ev.category,
          eventType: ev.event_type,
          pageUrl: ev.page_url ?? null,
          selector: ev.selector ?? null,
          description: ev.description,
          payload: ev.payload as any,
          isError: ev.is_error,
        },
      });
    }

    await tx.simulationSession.update({
      where: { id: session.id },
      data: {
        status: aiSim.status,
        taskCompleted: aiSim.task_completed,
        abandoned: aiSim.abandoned,
        abandonmentReason: aiSim.abandonment_reason ?? null,
        requiresApproval: aiSim.requires_approval,
        pendingAction: (aiSim.pending_action ?? null) as any,
        approvedByUser: approvedExternalActions ? true : null,
        durationMs: aiSim.duration_ms,
        summary: aiSim.summary,
        completedAt: aiSim.status === 'COMPLETED' ? new Date() : null,
      },
    });

    await tx.agentExecution.create({
      data: {
        projectId: session.projectId,
        experimentId: session.experimentId,
        agentName: 'SimulationAgent',
        status: aiSim.status,
        inputPayload: { targetUrl: session.targetUrl, objective: session.objective },
        outputPayload: { taskCompleted: aiSim.task_completed, abandoned: aiSim.abandoned },
        requiresApproval: aiSim.requires_approval,
        approvalStatus: aiSim.requires_approval ? 'PENDING' : null,
        latencyMs: aiSim.duration_ms,
        modelUsed: aiSim.model_used,
        isMock: aiSim.is_mock,
        completedAt: aiSim.status === 'COMPLETED' ? new Date() : null,
      },
    });
  });

  return prisma.simulationSession.findUnique({
    where: { id: session.id },
    include: {
      syntheticUser: true,
      events: { orderBy: { stepIndex: 'asc' } },
    },
  });
}

router.post(
  '/projects/:projectId/simulations',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        syntheticUserId: z.string().uuid(),
        targetUrl: z.string().url(),
        objective: z.string().min(3).max(500),
        constraints: z.array(z.string()).default([]),
        experimentId: z.string().uuid().optional(),
      });
      const data = schema.parse(req.body);
      const safeUrl = validateSafeExternalUrl(data.targetUrl);

      const syntheticUser = await prisma.syntheticUser.findFirst({
        where: { id: data.syntheticUserId, projectId: project.id },
      });
      if (!syntheticUser) {
        throw new AppError('Synthetic user not found in this project', 404, 'NOT_FOUND');
      }

      const session = await prisma.simulationSession.create({
        data: {
          projectId: project.id,
          experimentId: data.experimentId ?? null,
          syntheticUserId: syntheticUser.id,
          targetUrl: safeUrl,
          objective: data.objective,
          constraints: data.constraints.length
            ? data.constraints
            : syntheticUser.behavioralConstraints,
          status: 'RUNNING',
        },
      });

      const updated = await executeAndPersistSimulation(session.id, false);
      res.status(201).json({ simulation: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/simulations/:id/approve',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const session = await prisma.simulationSession.findUnique({ where: { id: String(req.params.id) } });
      if (!session) throw new AppError('Simulation session not found', 404, 'NOT_FOUND');
      await verifyProjectAccess(session.projectId, req.auth!.organizationId);

      const { approved } = z.object({ approved: z.boolean() }).parse(req.body);

      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
        action: approved ? 'SIMULATION_ACTION_APPROVED' : 'SIMULATION_ACTION_REJECTED',
        resourceType: 'simulation_session',
        resourceId: session.id,
      });

      if (!approved) {
        const rejected = await prisma.simulationSession.update({
          where: { id: session.id },
          data: {
            status: 'CANCELLED',
            requiresApproval: false,
            approvedByUser: false,
            abandoned: true,
            abandonmentReason: 'Human researcher declined consequential external action.',
            completedAt: new Date(),
          },
          include: { syntheticUser: true, events: { orderBy: { stepIndex: 'asc' } } },
        });
        return res.json({ simulation: rejected });
      }

      const updated = await executeAndPersistSimulation(session.id, true);
      res.json({ simulation: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
