import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { callAIService } from './aiClient.js';
import { embedAndStoreMemory } from './embeddingHelper.js';
import { prisma } from './prisma.js';

const QUEUE_NAME = 'experiment-runs';

let experimentQueue: Queue | null = null;
let redisAvailable = false;

export async function executeExperimentNow(experimentId: string): Promise<void> {
  const experiment = await prisma.experiment.findUnique({
    where: { id: experimentId },
    include: {
      project: { include: { products: true } },
      participants: { include: { syntheticUser: true } },
    },
  });
  if (!experiment) return;

  await prisma.experiment.update({
    where: { id: experiment.id },
    data: { status: 'RUNNING', startedAt: new Date() },
  });

  try {
    const memoriesByUser: Record<string, any[]> = {};
    for (const part of experiment.participants) {
      const mems = await prisma.userMemory.findMany({
        where: { syntheticUserId: part.syntheticUserId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      memoriesByUser[part.syntheticUserId] = mems;
    }

    const productContext = [
      experiment.project.description || '',
      ...experiment.project.products.map((p) => `${p.name}: ${p.description}`),
    ]
      .filter(Boolean)
      .join('\n');

    const aiResult = await callAIService<{
      plan: Record<string, any>;
      participant_outcomes: Array<{
        syntheticUserId: string;
        assignedVariant: string;
        completed: boolean;
        outcome: Record<string, any>;
        newMemory: string;
      }>;
      summary: Record<string, any>;
      agent_executions: Array<Record<string, any>>;
      model_used: string;
      is_mock: boolean;
    }>('/agents/experiments/run', {
      experiment_id: experiment.id,
      name: experiment.name,
      experiment_type: experiment.type,
      hypothesis: experiment.hypothesis,
      configuration: experiment.configuration,
      scenarios: experiment.scenarios,
      product_context: productContext,
      participants: experiment.participants.map((p) => p.syntheticUser),
      memories_by_user: memoriesByUser,
    });

    for (const outcome of aiResult.participant_outcomes) {
      await prisma.experimentParticipant.update({
        where: {
          experimentId_syntheticUserId: {
            experimentId: experiment.id,
            syntheticUserId: outcome.syntheticUserId,
          },
        },
        data: {
          assignedVariant: outcome.assignedVariant,
          completed: outcome.completed,
          outcome: outcome.outcome as any,
        },
      });

      await embedAndStoreMemory({
        syntheticUserId: outcome.syntheticUserId,
        memoryType: 'EPISODIC',
        content: outcome.newMemory,
        sourceType: 'experiment',
        sourceId: experiment.id,
        importance: 0.8,
      });
    }

    for (const exec of aiResult.agent_executions) {
      await prisma.agentExecution.create({
        data: {
          projectId: experiment.projectId,
          experimentId: experiment.id,
          agentName: String(exec.agentName || 'ExperimentAgent'),
          status: 'COMPLETED',
          inputPayload: { experimentId: experiment.id },
          outputPayload: (exec.outputPayload ?? {}) as any,
          latencyMs: typeof exec.latencyMs === 'number' ? exec.latencyMs : null,
          modelUsed: String(exec.modelUsed || aiResult.model_used),
          isMock: Boolean(aiResult.is_mock),
          completedAt: new Date(),
        },
      });
    }

    await prisma.experiment.update({
      where: { id: experiment.id },
      data: {
        status: 'COMPLETED',
        resultsSummary: {
          ...aiResult.summary,
          modelUsed: aiResult.model_used,
          isMock: aiResult.is_mock,
        } as any,
        completedAt: new Date(),
      },
    });
  } catch (err) {
    await prisma.experiment.update({
      where: { id: experiment.id },
      data: {
        status: 'FAILED',
        resultsSummary: { error: String(err) } as any,
      },
    });
    await prisma.agentExecution.create({
      data: {
        projectId: experiment.projectId,
        experimentId: experiment.id,
        agentName: 'ExperimentOrchestrator',
        status: 'FAILED',
        inputPayload: { experimentId: experiment.id },
        errorMessage: String(err),
      },
    });
  }
}

export async function initExperimentQueue(): Promise<void> {
  try {
    const connection = new Redis(env.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      connectTimeout: 2000,
    });
    await connection.connect();
    await connection.ping();

    experimentQueue = new Queue(QUEUE_NAME, { connection: connection as any });
    new Worker(
      QUEUE_NAME,
      async (job) => {
        await executeExperimentNow(job.data.experimentId);
      },
      { connection: connection as any }
    );
    redisAvailable = true;
    console.log('[Queue] BullMQ connected to Redis');
  } catch {
    redisAvailable = false;
    console.log('[Queue] Redis unavailable; using in-process async execution fallback');
  }
}

export async function enqueueExperimentRun(experimentId: string): Promise<'queued' | 'in_process'> {
  if (redisAvailable && experimentQueue) {
    await experimentQueue.add('run-experiment', { experimentId });
    return 'queued';
  }
  setImmediate(() => {
    void executeExperimentNow(experimentId);
  });
  return 'in_process';
}
