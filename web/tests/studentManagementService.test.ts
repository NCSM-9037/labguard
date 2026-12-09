import { describe, expect, it } from 'vitest';
import { verifyStudentPassword } from '../src/lib/security';
import {
  addSingleStudent,
  buildSampleStudentsExcelBuffer,
  deleteLabBatch,
  importStudentsFromCsv,
  importStudentsFromExcel,
  parseStudentCsv,
  renameLabBatch,
  setBatchBulkPassword,
} from '../src/lib/studentManagementService';
import type {
  BatchSummary,
  StudentManagementRepository,
} from '../src/lib/studentManagementTypes';

class FakeStudentMgmtRepo implements StudentManagementRepository {
  batches: BatchSummary[] = [
    { id: 'b-1', name: 'BCA 2026', is_active: true, created_at: '2026-12-01T00:00:00Z', student_count: 0 },
  ];
  students: Array<{
    id: string;
    batch_id: string;
    roll_no: string;
    full_name: string;
    password_hash: string | null;
  }> = [];
  audits: Array<{ action: string; details: Record<string, unknown> }> = [];
  private seq = 1;

  async listBatchesWithCounts() {
    return this.batches;
  }

  async findBatchByName(name: string) {
    return this.batches.find((b) => b.name.toLowerCase() === name.trim().toLowerCase()) ?? null;
  }

  async findBatchById(id: string) {
    return this.batches.find((b) => b.id === id) ?? null;
  }

  async createBatch(name: string, nowIso: string) {
    const rec = { id: `b-${this.seq++}`, name, is_active: true, created_at: nowIso, student_count: 0 };
    this.batches.push(rec);
    return rec;
  }

  async setBatchActive(id: string, isActive: boolean) {
    const b = this.batches.find((x) => x.id === id);
    if (!b) return null;
    b.is_active = isActive;
    return b;
  }

  async renameBatch(id: string, newName: string) {
    const b = this.batches.find((x) => x.id === id);
    if (!b) return null;
    b.name = newName;
    return b;
  }

  async deleteBatch(id: string) {
    const idx = this.batches.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const [b] = this.batches.splice(idx, 1);
    const before = this.students.length;
    this.students = this.students.filter((s) => s.batch_id !== id);
    return { id: b.id, name: b.name, deleted_students: before - this.students.length };
  }

  async setBatchBulkPassword(batchId: string, passwordHash: string, overwriteExisting: boolean) {
    let count = 0;
    for (const s of this.students) {
      if (s.batch_id !== batchId) continue;
      if (!overwriteExisting && s.password_hash !== null) continue;
      s.password_hash = passwordHash;
      count++;
    }
    return count;
  }

  async findStudentByBatchAndRoll(batchId: string, rollNo: string) {
    const found = this.students.find(
      (s) => s.batch_id === batchId && s.roll_no.toLowerCase() === rollNo.trim().toLowerCase()
    );
    return found ? { id: found.id } : null;
  }

  async findStudentBasicById(id: string) {
    return this.students.find((s) => s.id === id) ?? null;
  }

  async createStudent(input: {
    batch_id: string;
    roll_no: string;
    full_name: string;
    password_hash: string | null;
  }) {
    const rec = {
      id: `s-${this.seq++}`,
      batch_id: input.batch_id,
      roll_no: input.roll_no,
      full_name: input.full_name,
      password_hash: input.password_hash,
    };
    this.students.push(rec);
    return { ...rec, has_password: Boolean(rec.password_hash) };
  }

  async deleteStudent(id: string) {
    const idx = this.students.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const [removed] = this.students.splice(idx, 1);
    return removed;
  }

  async writeAuditLog(
    _actorType: 'admin' | 'student' | 'computer' | 'system',
    _actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    this.audits.push({ action, details });
  }
}

describe('studentManagementService & CSV import', () => {
  it('parses CSV rows with optional password and batch columns and flags short passwords', () => {
    const csv = [
      'roll_no,full_name,password,batch_name',
      'CS101,"Menon, Ananya",pass1234,BCA 2026',
      'CS102,Vikram Das,,MCA 2026',
      'CS103,Bad Pass,12,BCA 2026',
    ].join('\n');

    const parsed = parseStudentCsv(csv);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].full_name).toBe('Menon, Ananya');
    expect(parsed.rows[0].password).toBe('pass1234');
    expect(parsed.rows[1].password).toBeNull();
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].line).toBe(4);
  });

  it('imports CSV with bcrypt-hashed passwords, auto-creates batches, and skips duplicates', async () => {
    const repo = new FakeStudentMgmtRepo();
    await addSingleStudent(repo, {
      batch_id: 'b-1',
      roll_no: 'CS101',
      full_name: 'Existing Student',
      password: null,
    });

    const csv = [
      'roll_no,full_name,password,batch_name',
      'CS101,Duplicate Row,abcd1234,BCA 2026',
      'CS102,Neha Patel,neha2026,BCA 2026',
      'MC201,Arjun Rao,,MCA 2026',
    ].join('\n');

    const result = await importStudentsFromCsv(repo, { csv_text: csv });
    expect(result.created_count).toBe(2);
    expect(result.with_password_count).toBe(1);
    expect(result.batches_created).toBe(1);
    expect(result.skipped_duplicates).toHaveLength(1);

    const neha = repo.students.find((s) => s.roll_no === 'CS102');
    expect(neha?.password_hash).toBeTruthy();
    expect(await verifyStudentPassword('neha2026', neha!.password_hash!)).toBe(true);
  });

  it('supports batch rename, bulk password assignment, batch deletion, and Excel sample import round-trip', async () => {
    const repo = new FakeStudentMgmtRepo();
    const sampleBuf = await buildSampleStudentsExcelBuffer();
    const imported = await importStudentsFromExcel(repo, { buffer: sampleBuf });
    expect(imported.created_count).toBe(2);
    expect(imported.with_password_count).toBe(1);

    // Rename batch
    const renamed = await renameLabBatch(repo, 'b-1', 'BCA 2026-A');
    expect(renamed.name).toBe('BCA 2026-A');

    // Bulk password only to students without a password (CS102 Vikram Das)
    const pwRes = await setBatchBulkPassword(repo, 'b-1', 'batch99', false);
    expect(pwRes.updated_count).toBe(1);
    const vikram = repo.students.find((s) => s.roll_no === 'CS102');
    expect(await verifyStudentPassword('batch99', vikram!.password_hash!)).toBe(true);

    // Delete batch removes all students in that batch
    const delRes = await deleteLabBatch(repo, 'b-1');
    expect(delRes.deleted_students).toBe(2);
    expect(repo.students).toHaveLength(0);
  });
});
