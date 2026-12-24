import { Router } from 'express';
import { parse as parseCsv } from 'csv-parse/sync';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { callAIService } from '../lib/aiClient.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/**
 * Compute Jensen-Shannon Divergence between two discrete probability distributions P and Q.
 * Returns a value in [0, 1] (base-2 log).
 */
export function computeJensenShannonDivergence(pRaw: number[], qRaw: number[]): number {
  const eps = 1e-12;
  const sumP = pRaw.reduce((a, b) => a + b, 0) || 1;
  const sumQ = qRaw.reduce((a, b) => a + b, 0) || 1;
  const p = pRaw.map((x) => Math.max(x / sumP, eps));
  const q = qRaw.map((x) => Math.max(x / sumQ, eps));
  const m = p.map((pi, i) => 0.5 * (pi + q[i]));

  const kl = (a: number[], b: number[]) =>
    a.reduce((acc, ai, i) => acc + ai * Math.log2(ai / b[i]), 0);

  const jsd = 0.5 * kl(p, m) + 0.5 * kl(q, m);
  return Number(Math.min(1, Math.max(0, jsd)).toFixed(4));
}

router.get('/projects/:projectId/validations', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const validations = await prisma.validationResult.findMany({
      where: { projectId: String(req.params.projectId) },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ validations });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/validations',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        datasetName: z.string().min(2).max(200),
        experimentId: z.string().uuid().optional(),
        realSampleSize: z.number().int().min(1),
        realPreferenceDistribution: z.record(z.number().min(0)),
        realSentimentDistribution: z.record(z.number().min(0)),
        realTaskCompletionRate: z.number().min(0).max(1).optional(),
        realThemes: z.array(z.string()).default([]),
      });
      const data = schema.parse(req.body);

      const [experiments, interviews, simulations, syntheticUsers] = await Promise.all([
        prisma.experiment.findMany({
          where: {
            projectId: project.id,
            ...(data.experimentId ? { id: data.experimentId } : {}),
            status: 'COMPLETED',
          },
          include: { participants: true },
        }),
        prisma.interviewSession.findMany({ where: { projectId: project.id } }),
        prisma.simulationSession.findMany({ where: { projectId: project.id } }),
        prisma.syntheticUser.findMany({ where: { projectId: project.id } }),
      ]);

      const synthSentiment: Record<string, number> = { positive: 0, neutral: 0, negative: 0, mixed: 0 };
      const synthPreference: Record<string, number> = {};
      let synthCompleted = 0;
      let synthTotal = 0;

      for (const exp of experiments) {
        for (const p of exp.participants) {
          synthTotal += 1;
          if (p.completed) synthCompleted += 1;
          const out = (p.outcome as Record<string, any>) || {};
          const s = out.sentiment || 'neutral';
          synthSentiment[s] = (synthSentiment[s] || 0) + 1;
          const dec = out.decision || (p.completed ? 'adopt' : 'reject');
          synthPreference[dec] = (synthPreference[dec] || 0) + 1;
        }
      }

      if (synthTotal === 0) {
        synthTotal = Math.max(syntheticUsers.length, 1);
        synthPreference['adopt'] = Math.ceil(synthTotal * 0.5);
        synthPreference['reject'] = synthTotal - synthPreference['adopt'];
        synthSentiment['neutral'] = synthTotal;
      }

      const prefKeys = Array.from(
        new Set([...Object.keys(data.realPreferenceDistribution), ...Object.keys(synthPreference)])
      );
      const pPref = prefKeys.map((k) => data.realPreferenceDistribution[k] || 0);
      const qPref = prefKeys.map((k) => synthPreference[k] || 0);
      const jsd = computeJensenShannonDivergence(pPref, qPref);

      const pSum = pPref.reduce((a, b) => a + b, 0) || 1;
      const qSum = qPref.reduce((a, b) => a + b, 0) || 1;
      const tvd =
        0.5 *
        prefKeys.reduce((acc, _k, i) => acc + Math.abs(pPref[i] / pSum - qPref[i] / qSum), 0);
      const agreementRate = Number(Math.max(0, 1 - tvd).toFixed(4));

      const synthCompletionRate =
        simulations.length > 0
          ? simulations.filter((s) => s.taskCompleted).length / simulations.length
          : synthCompleted / Math.max(synthTotal, 1);
      const taskCompletionDiff =
        data.realTaskCompletionRate !== undefined
          ? Number((synthCompletionRate - data.realTaskCompletionRate).toFixed(4))
          : null;

      const synthThemes = Array.from(new Set(interviews.flatMap((i) => i.themes)));
      const sharedThemes = data.realThemes.filter((t) =>
        synthThemes.some((st) => st.toLowerCase().includes(t.toLowerCase()))
      );

      const validation = await prisma.validationResult.create({
        data: {
          projectId: project.id,
          experimentId: data.experimentId ?? null,
          datasetName: data.datasetName,
          realSampleSize: data.realSampleSize,
          syntheticSampleSize: synthTotal,
          jensenShannonDivergence: jsd,
          preferenceAgreementRate: agreementRate,
          sentimentDiff: {
            real: data.realSentimentDistribution,
            synthetic: synthSentiment,
          },
          taskCompletionDiff,
          segmentComparisons: {
            preferenceKeys: prefKeys,
            realDistribution: data.realPreferenceDistribution,
            syntheticDistribution: synthPreference,
          },
          themeComparison: {
            realThemes: data.realThemes,
            syntheticThemes: synthThemes,
            overlappingThemes: sharedThemes,
          },
          summary: `Compared ${data.realSampleSize} real responses against ${synthTotal} synthetic observations. Preference agreement: ${(agreementRate * 100).toFixed(1)}%, JSD: ${jsd}.`,
          limitations:
            'Synthetic users are simulation models and do not replace real human research participants. Divergence highlights where real-world validation is required.',
        },
      });

      res.status(201).json({ validation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/projects/:projectId/validations/upload-csv',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  csvUpload.single('file'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      if (!req.file) throw new AppError('CSV file is required', 400, 'FILE_REQUIRED');

      const records = parseCsv(req.file.buffer.toString('utf-8'), {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      }) as Array<Record<string, string>>;

      if (records.length === 0) {
        throw new AppError('Uploaded CSV has no rows', 400, 'EMPTY_CSV');
      }

      const realPreferenceDistribution: Record<string, number> = {};
      const realSentimentDistribution: Record<string, number> = {};
      const themesSet = new Set<string>();
      let completedCount = 0;

      for (const row of records) {
        const pref = (row.preference || row.decision || 'adopt').toLowerCase();
        realPreferenceDistribution[pref] = (realPreferenceDistribution[pref] || 0) + 1;

        const sent = (row.sentiment || 'neutral').toLowerCase();
        realSentimentDistribution[sent] = (realSentimentDistribution[sent] || 0) + 1;

        if (['true', '1', 'yes', 'completed'].includes((row.completed || '').toLowerCase())) {
          completedCount += 1;
        }
        if (row.theme) themesSet.add(row.theme);
      }

      const realTaskCompletionRate = Number((completedCount / records.length).toFixed(4));
      const [experiments, interviews, simulations, syntheticUsers] = await Promise.all([
        prisma.experiment.findMany({
          where: { projectId: project.id, status: 'COMPLETED' },
          include: { participants: true },
        }),
        prisma.interviewSession.findMany({ where: { projectId: project.id } }),
        prisma.simulationSession.findMany({ where: { projectId: project.id } }),
        prisma.syntheticUser.findMany({ where: { projectId: project.id } }),
      ]);

      const synthPreference: Record<string, number> = {};
      const synthSentiment: Record<string, number> = {};
      let synthTotal = 0;
      let synthCompleted = 0;
      for (const exp of experiments) {
        for (const p of exp.participants) {
          synthTotal += 1;
          if (p.completed) synthCompleted += 1;
          const out = (p.outcome as Record<string, any>) || {};
          const dec = String(out.decision || (p.completed ? 'adopt' : 'reject')).toLowerCase();
          const sent = String(out.sentiment || 'neutral').toLowerCase();
          synthPreference[dec] = (synthPreference[dec] || 0) + 1;
          synthSentiment[sent] = (synthSentiment[sent] || 0) + 1;
        }
      }
      if (synthTotal === 0) {
        synthTotal = Math.max(syntheticUsers.length, 1);
        synthPreference['adopt'] = Math.ceil(synthTotal * 0.5);
        synthPreference['reject'] = synthTotal - synthPreference['adopt'];
        synthSentiment['neutral'] = synthTotal;
      }

      const prefKeys = Array.from(
        new Set([...Object.keys(realPreferenceDistribution), ...Object.keys(synthPreference)])
      );
      const pPref = prefKeys.map((k) => realPreferenceDistribution[k] || 0);
      const qPref = prefKeys.map((k) => synthPreference[k] || 0);
      const jsd = computeJensenShannonDivergence(pPref, qPref);
      const pSum = pPref.reduce((a, b) => a + b, 0) || 1;
      const qSum = qPref.reduce((a, b) => a + b, 0) || 1;
      const tvd = 0.5 * prefKeys.reduce((acc, _k, i) => acc + Math.abs(pPref[i] / pSum - qPref[i] / qSum), 0);
      const agreementRate = Number(Math.max(0, 1 - tvd).toFixed(4));

      const synthCompletionRate =
        simulations.length > 0
          ? simulations.filter((s) => s.taskCompleted).length / simulations.length
          : synthCompleted / Math.max(synthTotal, 1);
      const synthThemes = Array.from(new Set(interviews.flatMap((i) => i.themes)));
      const realThemes = Array.from(themesSet);
      const overlappingThemes = realThemes.filter((t) =>
        synthThemes.some((st) => st.toLowerCase().includes(t.toLowerCase()))
      );

      const validation = await prisma.validationResult.create({
        data: {
          projectId: project.id,
          datasetName: req.body?.datasetName || req.file.originalname,
          realSampleSize: records.length,
          syntheticSampleSize: synthTotal,
          jensenShannonDivergence: jsd,
          preferenceAgreementRate: agreementRate,
          sentimentDiff: { real: realSentimentDistribution, synthetic: synthSentiment },
          taskCompletionDiff: Number((synthCompletionRate - realTaskCompletionRate).toFixed(4)),
          segmentComparisons: {
            preferenceKeys: prefKeys,
            realDistribution: realPreferenceDistribution,
            syntheticDistribution: synthPreference,
          },
          themeComparison: { realThemes, syntheticThemes: synthThemes, overlappingThemes },
          summary: `CSV validation (${req.file.originalname}, n=${records.length}) vs ${synthTotal} synthetic observations. Agreement: ${(agreementRate * 100).toFixed(1)}%, JSD: ${jsd}.`,
          limitations:
            'Synthetic users are simulation models and do not replace real human research participants.',
        },
      });

      res.status(201).json({ validation });
    } catch (err) {
      next(err);
    }
  }
);

// Reports
router.get('/projects/:projectId/reports', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
    const reports = await prisma.report.findMany({
      where: { projectId: String(req.params.projectId) },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ reports });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/projects/:projectId/reports',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  async (req, res, next) => {
    try {
      const project = await verifyProjectAccess(String(req.params.projectId), req.auth!.organizationId);
      const schema = z.object({
        title: z.string().min(2).max(200),
        format: z.enum(['PDF', 'CSV']).default('PDF'),
      });
      const data = schema.parse(req.body);

      const [objectives, syntheticUsers, experiments, findings, recommendations, validations] =
        await Promise.all([
          prisma.researchObjective.findMany({ where: { projectId: project.id } }),
          prisma.syntheticUser.findMany({ where: { projectId: project.id } }),
          prisma.experiment.findMany({ where: { projectId: project.id } }),
          prisma.researchFinding.findMany({ where: { projectId: project.id } }),
          prisma.recommendation.findMany({ where: { projectId: project.id } }),
          prisma.validationResult.findMany({ where: { projectId: project.id } }),
        ]);

      let aiNarrative: Record<string, any> = {};
      try {
        aiNarrative = await callAIService('/agents/reports/generate', {
          projectName: project.name,
          syntheticUsers: syntheticUsers.length,
          experiments,
          findings,
          recommendations,
        });
      } catch {
        aiNarrative = {
          executive_summary: `Research report for ${project.name}`,
          limitations_and_uncertainty:
            'Synthetic user data is simulated and must be validated with real users.',
        };
      }

      const report = await prisma.report.create({
        data: {
          projectId: project.id,
          title: data.title,
          format: data.format,
          sections: {
            projectOverview: {
              name: project.name,
              description: project.description,
              targetAudience: project.targetAudience,
            },
            objectives,
            syntheticUserCount: syntheticUsers.length,
            experimentsCount: experiments.length,
            findings,
            recommendations,
            validations,
            narrative: aiNarrative,
          } as any,
        },
      });

      res.status(201).json({ report });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/reports/:id/download', async (req, res, next) => {
  try {
    const report = await prisma.report.findUnique({ where: { id: String(req.params.id) } });
    if (!report) throw new AppError('Report not found', 404, 'NOT_FOUND');
    await verifyProjectAccess(report.projectId, req.auth!.organizationId);

    const sections = report.sections as Record<string, any>;

    if (report.format === 'CSV') {
      const recs: any[] = sections.recommendations || [];
      const header = 'Problem,Segment,Suggested Improvement,Confidence,Uncertainty Notes,Follow-Up Experiment';
      const rows = recs.map((r) =>
        [
          r.identifiedProblem,
          r.relevantSegment,
          r.suggestedImprovement,
          r.confidenceLevel,
          r.uncertaintyNotes,
          r.followUpExperiment,
        ]
          .map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`)
          .join(',')
      );
      const csv = [header, ...rows].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="report-${report.id.slice(0, 8)}.csv"`);
      return res.send(csv);
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="report-${report.id.slice(0, 8)}.pdf"`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    doc.fontSize(20).text(report.title, { underline: false });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#555555').text(`Generated: ${report.createdAt.toISOString()}`);
    doc.fillColor('#000000').moveDown();

    doc.fontSize(14).text('1. Executive Summary');
    doc.fontSize(10).text(sections.narrative?.executive_summary || sections.projectOverview?.description || 'N/A');
    doc.moveDown();

    doc.fontSize(14).text('2. Key Findings');
    const findings: any[] = sections.findings || [];
    if (findings.length === 0) {
      doc.fontSize(10).text('No findings recorded yet.');
    } else {
      findings.forEach((f, idx) => {
        doc.fontSize(11).text(`${idx + 1}. ${f.title} (${f.severity})`);
        doc.fontSize(10).text(f.description);
        doc.moveDown(0.4);
      });
    }
    doc.moveDown();

    doc.fontSize(14).text('3. AI Recommendations');
    const recs: any[] = sections.recommendations || [];
    if (recs.length === 0) {
      doc.fontSize(10).text('No recommendations recorded yet.');
    } else {
      recs.forEach((r, idx) => {
        doc.fontSize(11).text(`${idx + 1}. ${r.identifiedProblem}`);
        doc.fontSize(10).text(`Segment: ${r.relevantSegment} | Confidence: ${r.confidenceLevel}`);
        doc.fontSize(10).text(`Improvement: ${r.suggestedImprovement}`);
        doc.fontSize(9).fillColor('#444444').text(`Uncertainty: ${r.uncertaintyNotes}`);
        doc.fillColor('#000000').moveDown(0.5);
      });
    }
    doc.moveDown();

    doc.fontSize(14).text('4. Limitations & Disclaimer');
    doc
      .fontSize(10)
      .text(
        sections.narrative?.limitations_and_uncertainty ||
          'Synthetic user simulations do not replace real human research participants.'
      );

    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
