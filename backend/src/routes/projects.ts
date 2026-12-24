import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { extractDocumentText } from '../lib/documentParser.js';
import { sanitizeUntrustedText, validateSafeExternalUrl } from '../lib/sanitize.js';
import { requireAuth, requireRole, verifyProjectAccess } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();
router.use(requireAuth);

if (!fs.existsSync(env.uploadDir)) {
  fs.mkdirSync(env.uploadDir, { recursive: true });
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const upload = multer({
  dest: env.uploadDir,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExts = ['.pdf', '.docx', '.csv', '.xls', '.xlsx', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp'];
    if (ALLOWED_MIME_TYPES.has(file.mimetype) || allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new AppError(`Unsupported file type: ${file.originalname}`, 400, 'UNSUPPORTED_FILE'));
    }
  },
});

const projectSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(5000).optional(),
  targetAudience: z.string().max(2000).optional(),
  websiteUrl: z.string().url().optional().or(z.literal('')),
  consentNotice: z.string().max(2000).optional(),
});

router.get('/', async (req, res, next) => {
  try {
    const status = req.query.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
    const projects = await prisma.project.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        ...(req.query.status === 'ALL' ? {} : { status }),
      },
      include: {
        _count: {
          select: {
            syntheticUsers: true,
            experiments: true,
            interviewSessions: true,
            simulations: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    const data = projectSchema.parse(req.body);
    let safeUrl: string | undefined;
    if (data.websiteUrl) {
      safeUrl = validateSafeExternalUrl(data.websiteUrl);
    }

    const project = await prisma.project.create({
      data: {
        organizationId: req.auth!.organizationId,
        createdById: req.auth!.userId,
        name: data.name,
        description: data.description ? sanitizeUntrustedText(data.description) : undefined,
        targetAudience: data.targetAudience ? sanitizeUntrustedText(data.targetAudience) : undefined,
        websiteUrl: safeUrl,
        consentNotice: data.consentNotice,
      },
    });

    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      userId: req.auth!.userId,
      action: 'PROJECT_CREATED',
      resourceType: 'project',
      resourceId: project.id,
      details: { name: project.name },
    });

    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const project = await prisma.project.findUnique({
      where: { id: String(req.params.id) },
      include: {
        products: { orderBy: { createdAt: 'desc' } },
        objectives: { orderBy: { priority: 'asc' } },
        documents: { orderBy: { createdAt: 'desc' } },
        segments: {
          include: { _count: { select: { syntheticUsers: true } } },
          orderBy: { createdAt: 'asc' },
        },
        _count: {
          select: {
            syntheticUsers: true,
            experiments: true,
            interviewSessions: true,
            simulations: true,
            recommendations: true,
          },
        },
      },
    });
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const updateSchema = projectSchema.partial().extend({
      status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
    });
    const data = updateSchema.parse(req.body);
    let safeUrl = data.websiteUrl;
    if (safeUrl) {
      safeUrl = validateSafeExternalUrl(safeUrl);
    }

    const project = await prisma.project.update({
      where: { id: String(req.params.id) },
      data: {
        ...data,
        websiteUrl: safeUrl === '' ? null : safeUrl,
      },
    });
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('OWNER', 'ADMIN'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    await prisma.project.delete({ where: { id: String(req.params.id) } });
    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      userId: req.auth!.userId,
      action: 'PROJECT_DELETED',
      resourceType: 'project',
      resourceId: String(req.params.id),
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// Products
router.post('/:id/products', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const schema = z.object({
      name: z.string().min(1).max(160),
      description: z.string().min(1).max(5000),
      category: z.string().max(100).optional(),
      pricingInfo: z.record(z.unknown()).optional(),
      websiteUrl: z.string().url().optional().or(z.literal('')),
      features: z.array(z.string()).default([]),
    });
    const data = schema.parse(req.body);
    const product = await prisma.product.create({
      data: {
        projectId: String(req.params.id),
        name: data.name,
        description: sanitizeUntrustedText(data.description),
        category: data.category,
        pricingInfo: (data.pricingInfo ?? {}) as any,
        websiteUrl: data.websiteUrl ? validateSafeExternalUrl(data.websiteUrl) : undefined,
        features: data.features,
      },
    });
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/products/:productId', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    await prisma.product.deleteMany({
      where: { id: String(req.params.productId), projectId: String(req.params.id) },
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// Research Objectives
router.post('/:id/objectives', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const schema = z.object({
      title: z.string().min(2).max(200),
      description: z.string().min(2).max(3000),
      priority: z.number().int().min(1).max(5).default(1),
      metrics: z.array(z.string()).default([]),
    });
    const data = schema.parse(req.body);
    const objective = await prisma.researchObjective.create({
      data: {
        projectId: String(req.params.id),
        title: data.title,
        description: sanitizeUntrustedText(data.description),
        priority: data.priority,
        metrics: data.metrics,
      },
    });
    res.status(201).json({ objective });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/objectives/:objectiveId', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    await prisma.researchObjective.deleteMany({
      where: { id: String(req.params.objectiveId), projectId: String(req.params.id) },
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// Document Upload
router.post(
  '/:id/documents',
  requireRole('OWNER', 'ADMIN', 'RESEARCHER'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
      if (!req.file) {
        throw new AppError('No file uploaded', 400, 'FILE_REQUIRED');
      }

      const extractedText = await extractDocumentText(
        req.file.path,
        req.file.mimetype,
        req.file.originalname
      );

      const document = await prisma.uploadedDocument.create({
        data: {
          projectId: String(req.params.id),
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          storagePath: req.file.path,
          extractedText,
          sanitized: true,
        },
      });

      res.status(201).json({ document });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/:id/documents/:docId', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    await prisma.uploadedDocument.deleteMany({
      where: { id: String(req.params.docId), projectId: String(req.params.id) },
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// User Segments
router.get('/:id/segments', async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const segments = await prisma.userSegment.findMany({
      where: { projectId: String(req.params.id) },
      include: { _count: { select: { syntheticUsers: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ segments });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/segments', requireRole('OWNER', 'ADMIN', 'RESEARCHER'), async (req, res, next) => {
  try {
    await verifyProjectAccess(String(req.params.id), req.auth!.organizationId);
    const schema = z.object({
      name: z.string().min(2).max(120),
      description: z.string().min(2).max(2000),
      criteria: z.record(z.unknown()).default({}),
      targetCount: z.number().int().min(1).max(100).default(5),
    });
    const data = schema.parse(req.body);
    const segment = await prisma.userSegment.create({
      data: {
        projectId: String(req.params.id),
        name: data.name,
        description: sanitizeUntrustedText(data.description),
        criteria: data.criteria as any,
        targetCount: data.targetCount,
      },
    });
    res.status(201).json({ segment });
  } catch (err) {
    next(err);
  }
});

export default router;
