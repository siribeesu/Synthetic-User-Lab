import { Router } from 'express';
import { callAIService } from '../lib/aiClient.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/projects/:projectId/analytics', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const projectId = String(req.params.projectId);

    const fromDate = typeof req.query.from === 'string' ? new Date(req.query.from) : undefined;
    const toDate = typeof req.query.to === 'string' ? new Date(req.query.to) : undefined;
    const dateFilter =
      fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {};

    const [
      syntheticUsers,
      experiments,
      interviews,
      simulations,
      segments,
      findings,
      recommendations,
    ] = await Promise.all([
      prisma.syntheticUser.findMany({
        where: { projectId, ...dateFilter },
        include: { segment: true },
      }),
      prisma.experiment.findMany({
        where: { projectId, ...dateFilter },
        include: { participants: true },
      }),
      prisma.interviewSession.findMany({
        where: { projectId, ...dateFilter },
      }),
      prisma.simulationSession.findMany({
        where: { projectId, ...dateFilter },
      }),
      prisma.userSegment.findMany({
        where: { projectId },
        include: { _count: { select: { syntheticUsers: true } } },
      }),
      prisma.researchFinding.findMany({ where: { projectId } }),
      prisma.recommendation.findMany({ where: { projectId } }),
    ]);

    const completedExperiments = experiments.filter((e) => e.status === 'COMPLETED');
    const allParticipants = completedExperiments.flatMap((e) => e.participants);

    const simTotal = simulations.length;
    const simCompleted = simulations.filter((s) => s.taskCompleted).length;
    const simAbandoned = simulations.filter((s) => s.abandoned).length;

    const expCompletedCount = allParticipants.filter((p) => p.completed).length;
    const totalTaskAttempts = simTotal + allParticipants.length;
    const taskCompletionRate =
      totalTaskAttempts > 0
        ? Number(((simCompleted + expCompletedCount) / totalTaskAttempts).toFixed(4))
        : 0;
    const abandonmentRate =
      simTotal > 0 ? Number((simAbandoned / simTotal).toFixed(4)) : 0;

    // Sentiment distribution derived from interview messages + experiment outcomes
    const sentimentCounts: Record<string, number> = {
      positive: 0,
      neutral: 0,
      negative: 0,
      mixed: 0,
    };
    for (const p of allParticipants) {
      const outcome = p.outcome as Record<string, any> | null;
      const s = outcome?.sentiment;
      if (s && s in sentimentCounts) sentimentCounts[s] += 1;
    }
    for (const iv of interviews) {
      if (iv.sentimentScore !== null && iv.sentimentScore !== undefined) {
        if (iv.sentimentScore > 0.2) sentimentCounts.positive += 1;
        else if (iv.sentimentScore < -0.2) sentimentCounts.negative += 1;
        else sentimentCounts.neutral += 1;
      }
    }

    // Pain points frequency from synthetic user frustrations & interview frustrations
    const painPointMap: Record<string, number> = {};
    for (const u of syntheticUsers) {
      for (const f of u.frustrations) {
        painPointMap[f] = (painPointMap[f] || 0) + 1;
      }
    }
    for (const iv of interviews) {
      for (const f of iv.frustrations) {
        painPointMap[f] = (painPointMap[f] || 0) + 1;
      }
    }
    const commonPainPoints = Object.entries(painPointMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Segment comparisons
    const segmentComparison = segments.map((seg) => {
      const segUsers = syntheticUsers.filter((u) => u.segmentId === seg.id);
      const segUserIds = new Set(segUsers.map((u) => u.id));
      const segParts = allParticipants.filter((p) => segUserIds.has(p.syntheticUserId));
      const segComp = segParts.filter((p) => p.completed).length;
      return {
        segment: seg.name,
        userCount: segUsers.length,
        completionRate: segParts.length > 0 ? Number((segComp / segParts.length).toFixed(2)) : 0,
      };
    });

    // Experiment comparisons
    const experimentComparison = completedExperiments.map((exp) => {
      const summary = (exp.resultsSummary as Record<string, any>) || {};
      return {
        id: exp.id,
        name: exp.name,
        type: exp.type,
        completionRate: summary.completionRate ?? 0,
        averageWillingnessToPay: summary.averageWillingnessToPay ?? 0,
        sampleSize: exp.sampleSize,
      };
    });

    // Pricing sensitivity & preference distribution derived from experiment outcomes
    const pricingBuckets: Record<string, number> = {
      'High Sensitivity (<40% WTP)': 0,
      'Moderate (40-70% WTP)': 0,
      'Low Sensitivity (>70% WTP)': 0,
    };
    const preferenceMap: Record<string, number> = {};
    for (const p of allParticipants) {
      const outcome = p.outcome as Record<string, any> | null;
      if (!outcome) continue;
      const wtp = Number(outcome.willingness_to_pay_score ?? 0.5);
      if (wtp < 0.4) pricingBuckets['High Sensitivity (<40% WTP)'] += 1;
      else if (wtp <= 0.7) pricingBuckets['Moderate (40-70% WTP)'] += 1;
      else pricingBuckets['Low Sensitivity (>70% WTP)'] += 1;

      const dec = String(outcome.decision || (p.completed ? 'adopt' : 'reject'));
      preferenceMap[dec] = (preferenceMap[dec] || 0) + 1;
    }

    res.json({
      analytics: {
        totals: {
          syntheticUsers: syntheticUsers.length,
          completedExperiments: completedExperiments.length,
          totalExperiments: experiments.length,
          interviews: interviews.length,
          simulations: simTotal,
          findings: findings.length,
          recommendations: recommendations.length,
        },
        taskCompletionRate,
        abandonmentRate,
        sentimentDistribution: Object.entries(sentimentCounts).map(([name, value]) => ({
          name,
          value,
        })),
        pricingSensitivity: Object.entries(pricingBuckets).map(([bucket, count]) => ({
          bucket,
          count,
        })),
        preferenceDistribution: Object.entries(preferenceMap).map(([decision, count]) => ({
          decision,
          count,
        })),
        commonPainPoints,
        segmentComparison,
        experimentComparison,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/projects/:projectId/insights', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const [findings, recommendations] = await Promise.all([
      prisma.researchFinding.findMany({
        where: { projectId: String(req.params.projectId) },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.recommendation.findMany({
        where: { projectId: String(req.params.projectId) },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    res.json({ findings, recommendations });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/insights/generate',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const [products, objectives, syntheticUsers, experiments, interviews, simulations] =
        await Promise.all([
          prisma.product.findMany({ where: { projectId: project.id } }),
          prisma.researchObjective.findMany({ where: { projectId: project.id } }),
          prisma.syntheticUser.findMany({ where: { projectId: project.id } }),
          prisma.experiment.findMany({
            where: { projectId: project.id },
            include: { participants: true },
          }),
          prisma.interviewSession.findMany({ where: { projectId: project.id } }),
          prisma.simulationSession.findMany({ where: { projectId: project.id } }),
        ]);

      const productContext = [
        project.description || '',
        ...products.map((p) => `${p.name}: ${p.description}`),
      ]
        .filter(Boolean)
        .join('\n');

      const aiRes = await callAIService<{
        findings: Array<{
          title: string;
          category: string;
          segment_name?: string | null;
          description: string;
          evidence: string[];
          severity: string;
          sentiment?: string | null;
          confidence: number;
        }>;
        recommendations: Array<{
          identified_problem: string;
          relevant_segment: string;
          supporting_evidence: string[];
          explanation: string;
          suggested_improvement: string;
          confidence_level: string;
          uncertainty_notes: string;
          follow_up_experiment: string;
        }>;
        bias_report: Record<string, any>;
        agent_executions: Array<Record<string, any>>;
        model_used: string;
        is_mock: boolean;
      }>('/agents/insights/generate', {
        project_name: project.name,
        product_context: productContext,
        objectives: objectives.map((o) => `${o.title}: ${o.description}`),
        synthetic_users: syntheticUsers,
        experiments,
        interviews,
        simulations,
      });

      const createdFindings = [];
      for (const f of aiRes.findings) {
        createdFindings.push(
          await prisma.researchFinding.create({
            data: {
              projectId: project.id,
              title: f.title,
              category: f.category,
              segmentName: f.segment_name ?? null,
              description: f.description,
              evidence: f.evidence as any,
              severity: f.severity,
              sentiment: f.sentiment ?? null,
              confidence: f.confidence,
            },
          })
        );
      }

      const createdRecs = [];
      for (const r of aiRes.recommendations) {
        createdRecs.push(
          await prisma.recommendation.create({
            data: {
              projectId: project.id,
              findingId: createdFindings[0]?.id ?? null,
              identifiedProblem: r.identified_problem,
              relevantSegment: r.relevant_segment,
              supportingEvidence: r.supporting_evidence as any,
              explanation: r.explanation,
              suggestedImprovement: r.suggested_improvement,
              confidenceLevel: r.confidence_level,
              uncertaintyNotes: r.uncertainty_notes,
              followUpExperiment: r.follow_up_experiment,
            },
          })
        );
      }

      for (const exec of aiRes.agent_executions) {
        await prisma.agentExecution.create({
          data: {
            projectId: project.id,
            agentName: String(exec.agentName || 'InsightsAgent'),
            status: 'COMPLETED',
            inputPayload: { projectId: project.id },
            outputPayload: (exec.agentName === 'BiasDetectionAgent'
              ? aiRes.bias_report
              : { count: createdRecs.length }) as any,
            latencyMs: typeof exec.latencyMs === 'number' ? exec.latencyMs : null,
            modelUsed: aiRes.model_used,
            isMock: aiRes.is_mock,
            completedAt: new Date(),
          },
        });
      }

      res.status(201).json({
        findings: createdFindings,
        recommendations: createdRecs,
        biasReport: aiRes.bias_report,
        modelUsed: aiRes.model_used,
        isMock: aiRes.is_mock,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
