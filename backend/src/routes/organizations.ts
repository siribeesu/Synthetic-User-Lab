import { Router } from 'express';
import crypto from 'crypto';
import { OrgRole } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { requireAuth, requireRole, signJwt } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();

router.use(requireAuth);

router.get('/current', async (req, res, next) => {
  try {
    const org = await prisma.organization.findUnique({
      where: { id: req.auth!.organizationId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, email: true, fullName: true, jobTitle: true, isActive: true },
            },
          },
          orderBy: { joinedAt: 'asc' },
        },
        invitations: {
          where: { acceptedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!org) throw new AppError('Organization not found', 404, 'NOT_FOUND');
    res.json({ organization: org });
  } catch (err) {
    next(err);
  }
});

router.post('/switch', async (req, res, next) => {
  try {
    const { organizationId } = z.object({ organizationId: z.string().uuid() }).parse(req.body);
    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: req.auth!.userId,
        },
      },
      include: { organization: true },
    });
    if (!membership) {
      throw new AppError('Not a member of that organization', 403, 'FORBIDDEN');
    }

    const token = signJwt({
      userId: req.auth!.userId,
      email: req.auth!.email,
      organizationId: membership.organizationId,
      role: membership.role,
    });

    res.json({
      token,
      organization: membership.organization,
      role: membership.role,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/invitations',
  requireRole('OWNER', 'ADMIN'),
  async (req, res, next) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        role: z.enum(['ADMIN', 'RESEARCHER', 'VIEWER']).default('RESEARCHER'),
      });
      const data = schema.parse(req.body);
      const token = crypto.randomBytes(20).toString('hex');

      const invitation = await prisma.teamInvitation.create({
        data: {
          organizationId: req.auth!.organizationId,
          email: data.email.toLowerCase(),
          role: data.role as OrgRole,
          token,
          expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        },
      });

      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
        action: 'TEAM_INVITATION_CREATED',
        resourceType: 'team_invitation',
        resourceId: invitation.id,
        details: { email: invitation.email, role: invitation.role },
      });

      res.status(201).json({ invitation });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/invitations/accept', async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    const invitation = await prisma.teamInvitation.findUnique({ where: { token } });
    if (!invitation || invitation.acceptedAt || invitation.expiresAt < new Date()) {
      throw new AppError('Invalid or expired invitation', 400, 'INVALID_INVITATION');
    }

    await prisma.$transaction([
      prisma.organizationMember.upsert({
        where: {
          organizationId_userId: {
            organizationId: invitation.organizationId,
            userId: req.auth!.userId,
          },
        },
        create: {
          organizationId: invitation.organizationId,
          userId: req.auth!.userId,
          role: invitation.role,
        },
        update: { role: invitation.role },
      }),
      prisma.teamInvitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      }),
    ]);

    res.json({ message: 'Invitation accepted', organizationId: invitation.organizationId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/members/:memberId/role',
  requireRole('OWNER', 'ADMIN'),
  async (req, res, next) => {
    try {
      const { role } = z
        .object({ role: z.enum(['ADMIN', 'RESEARCHER', 'VIEWER']) })
        .parse(req.body);

      const member = await prisma.organizationMember.findFirst({
        where: {
          id: String(req.params.memberId),
          organizationId: req.auth!.organizationId,
        },
      });
      if (!member) throw new AppError('Member not found', 404, 'NOT_FOUND');
      if (member.role === 'OWNER') {
        throw new AppError('Cannot demote organization owner', 400, 'CANNOT_DEMOTE_OWNER');
      }

      const updated = await prisma.organizationMember.update({
        where: { id: member.id },
        data: { role: role as OrgRole },
      });

      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
        action: 'MEMBER_ROLE_UPDATED',
        resourceType: 'organization_member',
        resourceId: member.id,
        details: { newRole: role },
      });

      res.json({ member: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/members/:memberId',
  requireRole('OWNER', 'ADMIN'),
  async (req, res, next) => {
    try {
      const member = await prisma.organizationMember.findFirst({
        where: {
          id: String(req.params.memberId),
          organizationId: req.auth!.organizationId,
        },
      });
      if (!member) throw new AppError('Member not found', 404, 'NOT_FOUND');
      if (member.role === 'OWNER') {
        throw new AppError('Cannot remove organization owner', 400, 'CANNOT_REMOVE_OWNER');
      }

      await prisma.organizationMember.delete({ where: { id: member.id } });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

router.get('/audit-logs', requireRole('OWNER', 'ADMIN'), async (req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
