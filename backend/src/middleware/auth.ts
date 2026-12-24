import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { OrgRole } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from './error.js';

export interface AuthUser {
  userId: string;
  email: string;
  organizationId: string;
  role: OrgRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

export function signJwt(payload: {
  userId: string;
  email: string;
  organizationId: string;
  role: OrgRole;
}): string {
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const token = header.slice(7).trim();
    const decoded = jwt.verify(token, env.jwtSecret) as AuthUser;

    // Verify membership is still active in DB
    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: decoded.organizationId,
          userId: decoded.userId,
        },
      },
      include: { user: { select: { isActive: true } } },
    });

    if (!membership || !membership.user.isActive) {
      throw new AppError('Invalid or inactive session', 401, 'UNAUTHORIZED');
    }

    req.auth = {
      userId: decoded.userId,
      email: decoded.email,
      organizationId: decoded.organizationId,
      role: membership.role,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(new AppError('Invalid or expired token', 401, 'UNAUTHORIZED'));
  }
}

export function requireRole(...allowedRoles: OrgRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(
        new AppError(
          `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      );
    }
    next();
  };
}

export async function verifyProjectAccess(
  projectId: string | string[],
  organizationId: string
) {
  const id = Array.isArray(projectId) ? projectId[0] : projectId;
  const project = await prisma.project.findFirst({
    where: { id, organizationId },
  });
  if (!project) {
    throw new AppError('Project not found in your organization', 404, 'NOT_FOUND');
  }
  return project;
}
