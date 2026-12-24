import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { requireAuth, signJwt } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  fullName: z.string().min(2).max(120),
  organizationName: z.string().min(2).max(120).optional(),
  jobTitle: z.string().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
    });
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const orgName = data.organizationName || `${data.fullName.split(' ')[0]}'s Research Lab`;
    const slugBase = orgName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'research-lab';
    const slug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          passwordHash,
          fullName: data.fullName,
          jobTitle: data.jobTitle,
        },
      });

      const organization = await tx.organization.create({
        data: {
          name: orgName,
          slug,
        },
      });

      const membership = await tx.organizationMember.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: 'OWNER',
        },
      });

      return { user, organization, membership };
    });

    const token = signJwt({
      userId: result.user.id,
      email: result.user.email,
      organizationId: result.organization.id,
      role: result.membership.role,
    });

    await recordAuditLog({
      organizationId: result.organization.id,
      userId: result.user.id,
      action: 'USER_REGISTERED',
      resourceType: 'user',
      resourceId: result.user.id,
      ipAddress: req.ip,
    });

    res.status(201).json({
      token,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        jobTitle: result.user.jobTitle,
      },
      organization: result.organization,
      role: result.membership.role,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
      include: {
        memberships: {
          include: { organization: true },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const primaryMembership = user.memberships[0];
    if (!primaryMembership) {
      throw new AppError('User does not belong to any organization', 403, 'NO_ORG');
    }

    const token = signJwt({
      userId: user.id,
      email: user.email,
      organizationId: primaryMembership.organizationId,
      role: primaryMembership.role,
    });

    await recordAuditLog({
      organizationId: primaryMembership.organizationId,
      userId: user.id,
      action: 'USER_LOGIN',
      resourceType: 'user',
      resourceId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        jobTitle: user.jobTitle,
      },
      organization: primaryMembership.organization,
      role: primaryMembership.role,
      memberships: user.memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        role: m.role,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        jobTitle: true,
        avatarUrl: true,
        createdAt: true,
        memberships: {
          include: { organization: true },
        },
      },
    });
    if (!user) throw new AppError('User not found', 404, 'NOT_FOUND');

    const currentOrg = user.memberships.find(
      (m) => m.organizationId === req.auth!.organizationId
    );

    res.json({
      user,
      currentOrganization: currentOrg?.organization ?? null,
      role: req.auth!.role,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      jobTitle: z.string().max(120).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data,
      select: { id: true, email: true, fullName: true, jobTitle: true },
    });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Always return success message to prevent email enumeration
    let resetToken: string | undefined;
    if (user) {
      resetToken = crypto.randomBytes(24).toString('hex');
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          token: resetToken,
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });
    }

    res.json({
      message: 'If an account exists for that email, a password reset token has been generated.',
      // In development without an SMTP server, surface token only in non-production
      ...(process.env.NODE_ENV !== 'production' && resetToken ? { devResetToken: resetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8),
    });
    const { token, newPassword } = schema.parse(req.body);

    const record = await prisma.passwordResetToken.findUnique({
      where: { token },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError('Invalid or expired reset token', 400, 'INVALID_TOKEN');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
});

export default router;
