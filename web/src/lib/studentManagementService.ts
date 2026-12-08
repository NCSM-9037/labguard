import { KioskServiceError } from './kioskService';
import {
  MAX_STUDENT_PASSWORD_LENGTH,
  MIN_STUDENT_PASSWORD_LENGTH,
  hashStudentPassword,
} from './security';
import type {
  CsvImportPreviewResult,
  ParsedCsvStudentRow,
  StudentManagementRepository,
} from './studentManagementTypes';

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses CSV lines in any of these column layouts:
 * - Headerless: roll_no,full_name[,password][,batch_name]
 * - With header row matching roll_no / full_name / password / batch_name
 */
export function parseStudentCsv(csvText: string): CsvImportPreviewResult {
  const rawLines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim());

  const rows: ParsedCsvStudentRow[] = [];
  const errors: Array<{ line: number; message: string }> = [];

  let rollIdx = 0;
  let nameIdx = 1;
  let passIdx: number | null = 2;
  let batchIdx: number | null = 3;
  let started = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const lineNo = idx + 1;
    const raw = rawLines[idx];
    if (!raw) continue;

    const cols = splitCsvLine(raw);

    if (!started) {
      started = true;
      const lower = cols.map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, ''));
      const foundRoll = lower.findIndex((c) => c === 'rollno' || c === 'roll_no' || c === 'roll' || c === 'id');
      const foundName = lower.findIndex((c) => c === 'fullname' || c === 'full_name' || c === 'name' || c === 'studentname');
      if (foundRoll !== -1 && foundName !== -1) {
        rollIdx = foundRoll;
        nameIdx = foundName;
        const foundPass = lower.findIndex((c) => c === 'password' || c === 'passcode' || c === 'pin');
        const foundBatch = lower.findIndex((c) => c === 'batch' || c === 'batchname' || c === 'batch_name');
        passIdx = foundPass !== -1 ? foundPass : null;
        batchIdx = foundBatch !== -1 ? foundBatch : null;
        continue;
      }
    }

    const rollNo = (cols[rollIdx] ?? '').trim();
    const fullName = (cols[nameIdx] ?? '').trim();
    const rawPass = passIdx !== null ? (cols[passIdx] ?? '').trim() : '';
    const rawBatch = batchIdx !== null ? (cols[batchIdx] ?? '').trim() : '';

    if (!rollNo || !fullName) {
      errors.push({ line: lineNo, message: 'Roll number and full name are required.' });
      continue;
    }

    if (rawPass.length > 0 && rawPass.length < MIN_STUDENT_PASSWORD_LENGTH) {
      errors.push({
        line: lineNo,
        message: `Password for ${rollNo} must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`,
      });
      continue;
    }
    if (rawPass.length > MAX_STUDENT_PASSWORD_LENGTH) {
      errors.push({ line: lineNo, message: `Password for ${rollNo} exceeds max length.` });
      continue;
    }

    rows.push({
      line: lineNo,
      roll_no: rollNo,
      full_name: fullName,
      password: rawPass || null,
      batch_name: rawBatch || null,
    });
  }

  return { rows, errors };
}

export async function createLabBatch(
  repo: StudentManagementRepository,
  nameInput: string,
  now: Date = new Date()
) {
  const name = nameInput.trim();
  if (!name) {
    throw new KioskServiceError(400, 'BATCH_NAME_REQUIRED', 'Enter a batch name.');
  }

  const existing = await repo.findBatchByName(name);
  if (existing) {
    throw new KioskServiceError(409, 'BATCH_EXISTS', `Batch "${existing.name}" already exists.`);
  }

  const created = await repo.createBatch(name, now.toISOString());
  await repo.writeAuditLog('admin', 'admin', 'batch_created', {
    batch_id: created.id,
    name: created.name,
  });
  return created;
}

export async function updateLabBatchStatus(
  repo: StudentManagementRepository,
  batchId: string,
  isActive: boolean
) {
  const updated = await repo.setBatchActive(batchId, isActive);
  if (!updated) {
    throw new KioskServiceError(404, 'BATCH_NOT_FOUND', 'Batch not found.');
  }
  await repo.writeAuditLog('admin', 'admin', isActive ? 'batch_restored' : 'batch_archived', {
    batch_id: updated.id,
    name: updated.name,
  });
  return updated;
}

export async function addSingleStudent(
  repo: StudentManagementRepository,
  input: {
    batch_id: string;
    roll_no: string;
    full_name: string;
    password?: string | null;
  },
  now: Date = new Date()
) {
  const rollNo = input.roll_no.trim();
  const fullName = input.full_name.trim();
  const rawPass = (input.password ?? '').trim();

  if (!rollNo || !fullName) {
    throw new KioskServiceError(400, 'INVALID_STUDENT', 'Roll number and full name are required.');
  }

  const batch = await repo.findBatchById(input.batch_id);
  if (!batch) {
    throw new KioskServiceError(404, 'BATCH_NOT_FOUND', 'Selected batch not found.');
  }

  if (rawPass.length > 0 && rawPass.length < MIN_STUDENT_PASSWORD_LENGTH) {
    throw new KioskServiceError(
      400,
      'PASSWORD_TOO_SHORT',
      `Initial password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`
    );
  }

  const dup = await repo.findStudentByBatchAndRoll(batch.id, rollNo);
  if (dup) {
    throw new KioskServiceError(
      409,
      'STUDENT_EXISTS',
      `Roll number "${rollNo}" already exists in ${batch.name}.`
    );
  }

  const passwordHash = rawPass ? await hashStudentPassword(rawPass) : null;
  const created = await repo.createStudent({
    batch_id: batch.id,
    roll_no: rollNo,
    full_name: fullName,
    password_hash: passwordHash,
    nowIso: now.toISOString(),
  });

  await repo.writeAuditLog('admin', 'admin', 'student_created', {
    student_id: created.id,
    roll_no: created.roll_no,
    full_name: created.full_name,
    batch_id: created.batch_id,
    has_initial_password: created.has_password,
  });

  return created;
}

export async function removeStudent(repo: StudentManagementRepository, studentId: string) {
  const existing = await repo.findStudentBasicById(studentId);
  if (!existing) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  const deleted = await repo.deleteStudent(studentId);
  await repo.writeAuditLog('admin', 'admin', 'student_deleted', {
    student_id: existing.id,
    roll_no: existing.roll_no,
    full_name: existing.full_name,
  });
  return deleted;
}

export async function importStudentsFromCsv(
  repo: StudentManagementRepository,
  input: {
    csv_text: string;
    default_batch_id?: string | null;
  },
  now: Date = new Date()
) {
  const parsed = parseStudentCsv(input.csv_text);
  if (parsed.rows.length === 0 && parsed.errors.length === 0) {
    throw new KioskServiceError(400, 'EMPTY_CSV', 'No student rows found in CSV.');
  }

  let defaultBatch: { id: string; name: string } | null = null;
  if (input.default_batch_id) {
    defaultBatch = await repo.findBatchById(input.default_batch_id);
    if (!defaultBatch) {
      throw new KioskServiceError(404, 'BATCH_NOT_FOUND', 'Default batch not found.');
    }
  }

  const batchCache = new Map<string, string>();
  let batchesCreated = 0;
  let createdCount = 0;
  let withPasswordCount = 0;
  const skippedDuplicates: Array<{ line: number; roll_no: string; reason: string }> = [];
  const rowErrors = [...parsed.errors];
  const nowIso = now.toISOString();

  for (const row of parsed.rows) {
    let targetBatchId = defaultBatch?.id ?? null;

    if (row.batch_name) {
      const key = row.batch_name.toLowerCase();
      if (batchCache.has(key)) {
        targetBatchId = batchCache.get(key)!;
      } else {
        const found = await repo.findBatchByName(row.batch_name);
        if (found) {
          targetBatchId = found.id;
        } else {
          const createdBatch = await repo.createBatch(row.batch_name, nowIso);
          targetBatchId = createdBatch.id;
          batchesCreated++;
        }
        batchCache.set(key, targetBatchId);
      }
    }

    if (!targetBatchId) {
      rowErrors.push({
        line: row.line,
        message: `Row ${row.line} (${row.roll_no}): specify batch_name in CSV or choose a default batch.`,
      });
      continue;
    }

    const dup = await repo.findStudentByBatchAndRoll(targetBatchId, row.roll_no);
    if (dup) {
      skippedDuplicates.push({
        line: row.line,
        roll_no: row.roll_no,
        reason: 'Already exists in batch',
      });
      continue;
    }

    const passwordHash = row.password ? await hashStudentPassword(row.password) : null;
    await repo.createStudent({
      batch_id: targetBatchId,
      roll_no: row.roll_no,
      full_name: row.full_name,
      password_hash: passwordHash,
      nowIso,
    });

    createdCount++;
    if (passwordHash) withPasswordCount++;
  }

  await repo.writeAuditLog('admin', 'admin', 'students_csv_imported', {
    created_count: createdCount,
    with_password_count: withPasswordCount,
    skipped_duplicates: skippedDuplicates.length,
    error_count: rowErrors.length,
    batches_created: batchesCreated,
  });

  return {
    created_count: createdCount,
    with_password_count: withPasswordCount,
    batches_created: batchesCreated,
    skipped_duplicates: skippedDuplicates,
    row_errors: rowErrors,
  };
}
