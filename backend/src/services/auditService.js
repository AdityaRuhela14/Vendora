import AuditLog from '../models/AuditLog.js';
import logger from '../config/logger.js';

/** Writes an audit record. Pass a session to make it atomic with the business change. */
export async function recordAudit({ req = null, actor = null, actorRole = 'system', action, entityType, entityId = '', metadata = {}, session = null }) {
  try {
    const docs = [
      {
        actor: actor || req?.user?._id || null,
        actorRole: actorRole || req?.user?.role || 'system',
        action,
        entityType,
        entityId: String(entityId || ''),
        metadata,
        ip: req?.ip || '',
        userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
        requestId: req?.id || '',
      },
    ];
    await AuditLog.create(docs, session ? { session } : {});
  } catch (error) {
    logger.error({ err: error, action }, 'Failed to write audit log');
    if (session) throw error;
  }
}
