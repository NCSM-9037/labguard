export type PermissionResourceType =
  | 'task_manager'
  | 'settings'
  | 'usb_storage'
  | 'command_prompt';

export type PermissionStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'revoked';

export interface PermissionRequestRecord {
  id: string;
  session_id: string;
  student_id: string;
  computer_id: string;
  resource_type: PermissionResourceType;
  reason: string;
  status: PermissionStatus;
  duration_minutes: number;
  admin_note: string | null;
  requested_at: string;
  decided_at: string | null;
  expires_at: string | null;
}

export interface PermissionRequestView extends PermissionRequestRecord {
  student_name: string;
  student_roll_no: string;
  batch_name: string;
  pc_name: string;
}

export interface ActivePermissionGrant {
  id: string;
  resource_type: PermissionResourceType;
  expires_at: string;
}

export interface PermissionRepository {
  findActiveSessionById(sessionId: string, computerId: string): Promise<{
    id: string;
    student_id: string;
    computer_id: string;
  } | null>;
  findPendingRequest(
    computerId: string,
    resourceType: PermissionResourceType
  ): Promise<PermissionRequestRecord | null>;
  createPermissionRequest(input: {
    session_id: string;
    student_id: string;
    computer_id: string;
    resource_type: PermissionResourceType;
    reason: string;
    nowIso: string;
  }): Promise<PermissionRequestRecord>;
  listSessionPermissions(sessionId: string, computerId: string): Promise<PermissionRequestRecord[]>;
  listAllPermissionsWithDetails(limit: number): Promise<PermissionRequestView[]>;
  findPermissionById(id: string): Promise<PermissionRequestRecord | null>;
  updatePermissionDecision(input: {
    id: string;
    status: 'approved' | 'rejected';
    duration_minutes: number;
    admin_note: string | null;
    decided_at: string;
    expires_at: string | null;
  }): Promise<PermissionRequestRecord | null>;
  revokePermission(id: string, nowIso: string): Promise<PermissionRequestRecord | null>;
  markExpiredPermissions(nowIso: string): Promise<number>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
