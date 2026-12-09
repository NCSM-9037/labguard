export interface BatchSummary {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  student_count: number;
}

export interface ParsedCsvStudentRow {
  line: number;
  roll_no: string;
  full_name: string;
  password: string | null;
  batch_name: string | null;
}

export interface CsvImportPreviewResult {
  rows: ParsedCsvStudentRow[];
  errors: Array<{ line: number; message: string }>;
}

export interface StudentManagementRepository {
  listBatchesWithCounts(): Promise<BatchSummary[]>;
  findBatchByName(name: string): Promise<{ id: string; name: string; is_active: boolean } | null>;
  findBatchById(id: string): Promise<{ id: string; name: string; is_active: boolean } | null>;
  createBatch(name: string, nowIso: string): Promise<{ id: string; name: string; is_active: boolean; created_at: string }>;
  renameBatch(id: string, newName: string): Promise<{ id: string; name: string; is_active: boolean } | null>;
  setBatchActive(id: string, isActive: boolean): Promise<{ id: string; name: string; is_active: boolean } | null>;
  deleteBatch(id: string): Promise<{ id: string; name: string; deleted_students: number } | null>;
  setBatchBulkPassword(batchId: string, passwordHash: string, overwriteExisting: boolean): Promise<number>;
  findStudentByBatchAndRoll(batchId: string, rollNo: string): Promise<{ id: string } | null>;
  findStudentBasicById(id: string): Promise<{ id: string; roll_no: string; full_name: string; batch_id: string } | null>;
  createStudent(input: {
    batch_id: string;
    roll_no: string;
    full_name: string;
    password_hash: string | null;
    nowIso: string;
  }): Promise<{ id: string; batch_id: string; roll_no: string; full_name: string; has_password: boolean }>;
  deleteStudent(id: string): Promise<{ id: string; roll_no: string; full_name: string } | null>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
