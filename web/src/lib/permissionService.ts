import { KioskServiceError } from './kioskService';
import type {
  ActivePermissionGrant,
  PermissionRepository,
  PermissionRequestRecord,
  PermissionRequestView,
  PermissionResourceType,
} from './permissionTypes';

export const MIN_PERMISSION_MINUTES = 1;
export const MAX_PERMISSION_MINUTES = 120;

export async function submitPermissionRequest(
  repo: PermissionRepository,
  computerId: string,
  sessionId: string,
  resourceType: PermissionResourceType,
  reason: string,
  now: Date = new Date()
): Promise<PermissionRequestRecord> {
  const session = await repo.findActiveSessionById(sessionId, computerId);
  if (!session) {
    throw new KioskServiceError(
      404,
      'SESSION_NOT_FOUND',
      'Active session not found for this computer.'
    );
  }

  const existing = await repo.findPendingRequest(computerId, resourceType);
  if (existing) {
    throw new KioskServiceError(
      409,
      'REQUEST_ALREADY_PENDING',
      'A permission request for this tool is already waiting for Admin approval.'
    );
  }

  const created = await repo.createPermissionRequest({
    session_id: session.id,
    student_id: session.student_id,
    computer_id: computerId,
    resource_type: resourceType,
    reason: reason.trim(),
    nowIso: now.toISOString(),
  });

  await repo.writeAuditLog('student', session.student_id, 'permission_requested', {
    request_id: created.id,
    computer_id: computerId,
    resource_type: resourceType,
    reason: created.reason,
  });

  return created;
}

export async function getSessionPermissionStatus(
  repo: PermissionRepository,
  computerId: string,
  sessionId: string,
  now: Date = new Date()
): Promise<{
  requests: PermissionRequestRecord[];
  active_grants: ActivePermissionGrant[];
}> {
  const nowIso = now.toISOString();
  await repo.markExpiredPermissions(nowIso);
  const requests = await repo.listSessionPermissions(sessionId, computerId);

  const activeGrants: ActivePermissionGrant[] = requests
    .filter(
      (r) =>
        r.status === 'approved' &&
        r.expires_at !== null &&
        Date.parse(r.expires_at) > now.getTime()
    )
    .map((r) => ({
      id: r.id,
      resource_type: r.resource_type,
      expires_at: r.expires_at!,
    }));

  return { requests, active_grants: activeGrants };
}

export async function decidePermissionRequest(
  repo: PermissionRepository,
  requestId: string,
  decision: 'approved' | 'rejected',
  durationMinutes: number,
  adminNote: string | null,
  now: Date = new Date()
): Promise<PermissionRequestRecord> {
  if (
    decision === 'approved' &&
    (durationMinutes < MIN_PERMISSION_MINUTES || durationMinutes > MAX_PERMISSION_MINUTES)
  ) {
    throw new KioskServiceError(
      400,
      'INVALID_DURATION',
      `Duration must be between ${MIN_PERMISSION_MINUTES} and ${MAX_PERMISSION_MINUTES} minutes.`
    );
  }

  const existing = await repo.findPermissionById(requestId);
  if (!existing) {
    throw new KioskServiceError(404, 'REQUEST_NOT_FOUND', 'Permission request not found.');
  }
  if (existing.status !== 'pending') {
    throw new KioskServiceError(
      409,
      'ALREADY_DECIDED',
      `Request was already ${existing.status}.`
    );
  }

  const nowIso = now.toISOString();
  const expiresAt =
    decision === 'approved'
      ? new Date(now.getTime() + durationMinutes * 60_000).toISOString()
      : null;

  const updated = await repo.updatePermissionDecision({
    id: requestId,
    status: decision,
    duration_minutes: decision === 'approved' ? durationMinutes : existing.duration_minutes,
    admin_note: adminNote?.trim() || null,
    decided_at: nowIso,
    expires_at: expiresAt,
  });

  if (!updated) {
    throw new KioskServiceError(409, 'ALREADY_DECIDED', 'Request could not be updated.');
  }

  await repo.writeAuditLog('admin', 'admin', `permission_${decision}`, {
    request_id: updated.id,
    student_id: updated.student_id,
    computer_id: updated.computer_id,
    resource_type: updated.resource_type,
    duration_minutes: updated.duration_minutes,
    expires_at: updated.expires_at,
  });

  return updated;
}

export async function revokeActivePermission(
  repo: PermissionRepository,
  requestId: string,
  now: Date = new Date()
): Promise<PermissionRequestRecord> {
  const updated = await repo.revokePermission(requestId, now.toISOString());
  if (!updated) {
    throw new KioskServiceError(
      404,
      'ACTIVE_GRANT_NOT_FOUND',
      'Active approved permission not found.'
    );
  }

  await repo.writeAuditLog('admin', 'admin', 'permission_revoked', {
    request_id: updated.id,
    computer_id: updated.computer_id,
    resource_type: updated.resource_type,
  });

  return updated;
}

export async function listAdminPermissions(
  repo: PermissionRepository,
  now: Date = new Date()
): Promise<PermissionRequestView[]> {
  await repo.markExpiredPermissions(now.toISOString());
  return repo.listAllPermissionsWithDetails(100);
}
