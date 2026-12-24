import { prisma } from './prisma.js';

export async function recordAuditLog(params: {
  organizationId?: string;
  userId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        details: (params.details ?? {}) as any,
        ipAddress: params.ipAddress,
      },
    });
  } catch (err) {
    // Audit logging should not crash primary request flow if DB is momentarily busy
    console.error('[AuditLog] Failed to write audit log:', err);
  }
}
