'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  Download,
  FolderPlus,
  KeyRound,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  UserX,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { BatchSummary } from '@/lib/studentManagementTypes';
import type { StudentRosterItem, SuspensionMode } from '@/lib/studentSuspensionTypes';

type StatusFilter = 'all' | 'suspended' | 'online';

export default function StudentsPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Array<{ id: string; name: string }>>([]);
  const [allBatches, setAllBatches] = useState<BatchSummary[]>([]);
  const [students, setStudents] = useState<StudentRosterItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Management panels
  const [showBatchPanel, setShowBatchPanel] = useState(false);
  const [newBatchName, setNewBatchName] = useState('');

  const [showAddStudentPanel, setShowAddStudentPanel] = useState(false);
  const [addBatchId, setAddBatchId] = useState('');
  const [addRollNo, setAddRollNo] = useState('');
  const [addFullName, setAddFullName] = useState('');
  const [addPassword, setAddPassword] = useState('');

  // Bulk CSV import modal
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    'roll_no,full_name,password,batch_name\nCS101,Ananya Menon,lab1234,BCA 2026\nCS102,Vikram Das,,BCA 2026'
  );
  const [csvDefaultBatchId, setCsvDefaultBatchId] = useState('');
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvResult, setCsvResult] = useState<{
    created_count: number;
    with_password_count: number;
    batches_created: number;
    skipped_duplicates: Array<{ line: number; roll_no: string; reason: string }>;
    row_errors: Array<{ line: number; message: string }>;
  } | null>(null);

  // Suspend modal
  const [modalStudent, setModalStudent] = useState<StudentRosterItem | null>(null);
  const [preset, setPreset] = useState<'60' | '480' | '1440' | '10080' | 'custom' | 'indefinite'>('60');
  const [customDateTime, setCustomDateTime] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    const [stuRes, batchRes, ovRes] = await Promise.all([
      fetch('/api/admin/students'),
      fetch('/api/admin/batches'),
      fetch('/api/admin/overview'),
    ]);

    if (stuRes.status === 401 || batchRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (stuRes.ok) {
      const data = await stuRes.json();
      setBatches(data.batches ?? []);
      setStudents(data.students ?? []);
      if (!addBatchId && data.batches?.length > 0) {
        setAddBatchId(data.batches[0].id);
      }
      if (!csvDefaultBatchId && data.batches?.length > 0) {
        setCsvDefaultBatchId(data.batches[0].id);
      }
    }
    if (batchRes.ok) {
      const bData = await batchRes.json();
      setAllBatches(bData.batches ?? []);
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [addBatchId, csvDefaultBatchId, router]);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 10000);
    return () => clearInterval(timer);
  }, [loadData]);

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch('/api/admin/batches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newBatchName }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: 'err', text: data.error || 'Could not create batch.' });
      return;
    }
    setNewBatchName('');
    setBanner({ type: 'ok', text: `Batch "${data.batch.name}" created.` });
    await loadData();
  };

  const handleToggleBatch = async (b: BatchSummary) => {
    setBanner(null);
    const res = await fetch(`/api/admin/batches/${b.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !b.is_active }),
    });
    if (res.ok) {
      await loadData();
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch('/api/admin/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batch_id: addBatchId,
        roll_no: addRollNo,
        full_name: addFullName,
        password: addPassword.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: 'err', text: data.error || 'Could not add student.' });
      return;
    }
    setAddRollNo('');
    setAddFullName('');
    setAddPassword('');
    setBanner({
      type: 'ok',
      text: `Added student ${data.student.full_name} (${data.student.roll_no})${
        data.student.has_password ? ' with pre-set password.' : '.'
      }`,
    });
    await loadData();
  };

  const handleDeleteStudent = async (student: StudentRosterItem) => {
    if (
      !window.confirm(
        `Delete ${student.full_name} (${student.roll_no}) and their session history? This cannot be undone.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/students/${student.id}`, { method: 'DELETE' });
    if (res.ok) {
      setBanner({ type: 'ok', text: `Deleted ${student.full_name}.` });
      await loadData();
    }
  };

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvResult(null);
  };

  const handleDownloadSampleCsv = () => {
    const sample = 'roll_no,full_name,password,batch_name\nCS101,Ananya Menon,lab1234,BCA 2026\nCS102,Vikram Das,,BCA 2026\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'labguard_students_template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setCsvImporting(true);
    setCsvResult(null);
    setBanner(null);

    try {
      const res = await fetch('/api/admin/students/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csv_text: csvText,
          default_batch_id: csvDefaultBatchId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: data.error || 'CSV import failed.' });
        return;
      }
      setCsvResult(data);
      await loadData();
    } finally {
      setCsvImporting(false);
    }
  };

  const openSuspendModal = (student: StudentRosterItem) => {
    setModalStudent(student);
    setPreset('60');
    setReason('');
    const d = new Date(Date.now() + 2 * 3600_000);
    const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
    setCustomDateTime(localIso);
  };

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalStudent) return;
    setSubmitting(true);
    setBanner(null);

    try {
      const mode: SuspensionMode = preset === 'indefinite' ? 'indefinite' : 'duration';
      const body: Record<string, unknown> = {
        mode,
        reason: reason.trim() || null,
      };

      if (mode === 'duration') {
        if (preset === 'custom') {
          if (!customDateTime) {
            setBanner({ type: 'err', text: 'Choose a custom expiry date & time.' });
            return;
          }
          body.suspended_until = new Date(customDateTime).toISOString();
        } else {
          body.duration_minutes = Number(preset);
        }
      }

      const res = await fetch(`/api/admin/students/${modalStudent.id}/suspend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: data.error || 'Could not suspend student.' });
        return;
      }

      setBanner({
        type: 'ok',
        text: `Suspended ${modalStudent.full_name}${
          data.terminated_sessions > 0 ? ' and ended their active lab session.' : '.'
        }`,
      });
      setModalStudent(null);
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnsuspend = async (student: StudentRosterItem) => {
    setBanner(null);
    const res = await fetch(`/api/admin/students/${student.id}/unsuspend`, {
      method: 'POST',
    });
    if (res.ok) {
      setBanner({ type: 'ok', text: `Lifted suspension for ${student.full_name}.` });
      await loadData();
    }
  };

  const handleResetPassword = async (student: StudentRosterItem) => {
    if (
      !window.confirm(
        `Reset lab password for ${student.full_name} (${student.roll_no})? They will create a new password on next Kiosk login.`
      )
    ) {
      return;
    }

    setBanner(null);
    const res = await fetch(`/api/admin/students/${student.id}/reset-password`, {
      method: 'POST',
    });
    if (res.ok) {
      setBanner({
        type: 'ok',
        text: `Password cleared for ${student.full_name}. They can create a new password on next login.`,
      });
      await loadData();
    }
  };

  const filtered = students.filter((s) => {
    if (batchFilter !== 'all' && s.batch_id !== batchFilter) return false;
    if (statusFilter === 'suspended' && !s.is_suspended) return false;
    if (statusFilter === 'online' && !s.active_session) return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.full_name.toLowerCase().includes(q) ||
      s.roll_no.toLowerCase().includes(q) ||
      s.batch_name.toLowerCase().includes(q)
    );
  });

  const suspendedCount = students.filter((s) => s.is_suspended).length;
  const onlineCount = students.filter((s) => Boolean(s.active_session)).length;

  return (
    <AdminShell
      title="STUDENTS & BATCHES"
      subtitleTag="ONBOARDING, BULK CSV WITH PASSWORDS, SUSPENSIONS & RESETS"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Top Action Toolbar */}
      <div
        className="neo-box"
        style={{
          padding: 16,
          marginBottom: 18,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => {
              setShowAddStudentPanel((v) => !v);
              setShowBatchPanel(false);
            }}
            className="neo-btn"
            style={{ background: '#FDE047', padding: '8px 13px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <UserPlus size={14} />
            ADD STUDENT
          </button>

          <button
            type="button"
            onClick={() => {
              setCsvResult(null);
              setShowCsvModal(true);
            }}
            className="neo-btn"
            style={{ background: '#A7F3D0', padding: '8px 13px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Upload size={14} />
            BULK CSV IMPORT
          </button>

          <button
            type="button"
            onClick={() => {
              setShowBatchPanel((v) => !v);
              setShowAddStudentPanel(false);
            }}
            className="neo-btn"
            style={{ background: '#BFDBFE', padding: '8px 13px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <FolderPlus size={14} />
            MANAGE BATCHES ({allBatches.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="font-mono-label" style={{ padding: '4px 9px', fontSize: 11, fontWeight: 900, background: '#F3F4F6', border: '2px solid #111827' }}>
            STUDENTS: {students.length}
          </span>
          <span className="font-mono-label" style={{ padding: '4px 9px', fontSize: 11, fontWeight: 900, background: '#A7F3D0', border: '2px solid #111827' }}>
            ONLINE: {onlineCount}
          </span>
          <span className="font-mono-label" style={{ padding: '4px 9px', fontSize: 11, fontWeight: 900, background: suspendedCount > 0 ? '#FB7185' : '#E5E7EB', border: '2px solid #111827' }}>
            SUSPENDED: {suspendedCount}
          </span>

          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="neo-input"
            style={{ padding: '7px 10px', fontSize: 12, fontWeight: 700 }}
          >
            <option value="all">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="neo-input"
            style={{ padding: '7px 10px', fontSize: 12, fontWeight: 700 }}
          >
            <option value="all">All Statuses</option>
            <option value="suspended">Suspended Only</option>
            <option value="online">Online Now</option>
          </select>
        </div>
      </div>

      {/* Add Student Panel */}
      {showAddStudentPanel && (
        <form onSubmit={handleAddStudent} className="neo-box" style={{ padding: 18, marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 900 }}>ADD SINGLE STUDENT</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>BATCH</label>
              <select
                required
                value={addBatchId}
                onChange={(e) => setAddBatchId(e.target.value)}
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>ROLL NO / ID</label>
              <input
                type="text"
                required
                value={addRollNo}
                onChange={(e) => setAddRollNo(e.target.value)}
                placeholder="e.g. CS04"
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              />
            </div>
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>FULL NAME</label>
              <input
                type="text"
                required
                value={addFullName}
                onChange={(e) => setAddFullName(e.target.value)}
                placeholder="e.g. Meera Nair"
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              />
            </div>
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>INITIAL PASSWORD (OPTIONAL)</label>
              <input
                type="text"
                value={addPassword}
                onChange={(e) => setAddPassword(e.target.value)}
                placeholder="Blank = set on first login"
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              />
            </div>
            <button type="submit" className="neo-btn" style={{ background: '#FDE047', padding: '9px 14px', fontSize: 12, fontWeight: 900 }}>
              SAVE STUDENT
            </button>
          </div>
        </form>
      )}

      {/* Batch Management Panel */}
      {showBatchPanel && (
        <div className="neo-box" style={{ padding: 18, marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 900 }}>MANAGE BATCHES</h3>
          <form onSubmit={handleCreateBatch} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <input
              type="text"
              required
              value={newBatchName}
              onChange={(e) => setNewBatchName(e.target.value)}
              placeholder="New batch name (e.g. MCA 2026)"
              className="neo-input"
              style={{ minWidth: 260, padding: '8px 10px', fontSize: 13 }}
            />
            <button type="submit" className="neo-btn" style={{ background: '#BFDBFE', padding: '8px 14px', fontSize: 12, fontWeight: 900 }}>
              CREATE BATCH
            </button>
          </form>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {allBatches.map((b) => (
              <div
                key={b.id}
                style={{
                  border: '2px solid #111827',
                  background: b.is_active ? '#FFFFFF' : '#F3F4F6',
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 900, fontSize: 13 }}>{b.name}</div>
                  <div className="font-mono-label" style={{ fontSize: 10, color: '#4B5563' }}>
                    {b.student_count} students · {b.is_active ? 'ACTIVE' : 'ARCHIVED'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleBatch(b)}
                  className="neo-btn"
                  style={{ background: b.is_active ? '#FEF08A' : '#A7F3D0', padding: '4px 8px', fontSize: 10, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  {b.is_active ? <Archive size={12} /> : <RotateCcw size={12} />}
                  {b.is_active ? 'ARCHIVE' : 'RESTORE'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {banner && (
        <div
          className="neo-box"
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            background: banner.type === 'ok' ? '#A7F3D0' : '#FB7185',
            fontWeight: 800,
            fontSize: 13,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* Students Roster */}
      <div className="neo-box" style={{ padding: 18 }}>
        {filtered.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
            No students match the current filter.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {filtered.map((s) => (
              <div
                key={s.id}
                style={{
                  border: '2px solid #111827',
                  boxShadow: '3px 3px 0 #111827',
                  background: s.is_suspended ? '#FFF1F2' : '#FFFFFF',
                  padding: 14,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'grid', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 900, fontSize: 15 }}>{s.full_name}</span>
                    <span className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 800, background: '#F3F4F6', border: '2px solid #111827' }}>
                      {s.roll_no}
                    </span>
                    <span className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 800, background: '#BFDBFE', border: '2px solid #111827' }}>
                      {s.batch_name}
                    </span>
                    {s.active_session && (
                      <span className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 900, background: '#A7F3D0', border: '2px solid #111827' }}>
                        ONLINE ON {s.active_session.pc_name}
                      </span>
                    )}
                    {s.is_suspended ? (
                      <span className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 900, background: '#FB7185', border: '2px solid #111827' }}>
                        SUSPENDED
                      </span>
                    ) : !s.has_password ? (
                      <span className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 800, background: '#FEF08A', border: '2px solid #111827' }}>
                        FIRST LOGIN PENDING
                      </span>
                    ) : null}
                  </div>

                  {s.is_suspended && (
                    <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 700, color: '#991B1B' }}>
                      {s.is_suspended_indefinitely
                        ? 'Until manually lifted by Admin'
                        : `Until ${new Date(s.suspended_until!).toLocaleString()}`}
                      {s.suspension_reason ? ` · Reason: ${s.suspension_reason}` : ''}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/reports?student=${s.id}`)}
                    className="neo-btn"
                    style={{ background: '#DDD6FE', padding: '7px 11px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <BarChart3 size={14} />
                    USAGE
                  </button>

                  {s.is_suspended ? (
                    <button
                      type="button"
                      onClick={() => handleUnsuspend(s)}
                      className="neo-btn"
                      style={{ background: '#A7F3D0', padding: '7px 12px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <ShieldCheck size={14} />
                      LIFT SUSPENSION
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openSuspendModal(s)}
                      className="neo-btn"
                      style={{ background: '#FB7185', padding: '7px 12px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <UserX size={14} />
                      SUSPEND
                    </button>
                  )}

                  {s.has_password && (
                    <button
                      type="button"
                      onClick={() => handleResetPassword(s)}
                      className="neo-btn"
                      style={{ background: '#FFFFFF', padding: '7px 12px', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <KeyRound size={14} />
                      RESET PW
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteStudent(s)}
                    className="neo-btn"
                    style={{ background: '#FECACA', padding: '7px 10px', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    title="Delete student"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bulk CSV Import Modal */}
      {showCsvModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleImportCsv}
            className="neo-box"
            style={{ width: '100%', maxWidth: 620, maxHeight: '90vh', overflowY: 'auto', padding: 22, background: '#FFFFFF' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>BULK CSV STUDENT IMPORT</h3>
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="neo-btn"
                style={{ background: '#F3F4F6', padding: '6px 10px', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <Download size={13} />
                SAMPLE CSV
              </button>
            </div>

            <p style={{ fontSize: 12.5, color: '#4B5563', marginBottom: 12 }}>
              Columns supported: <code>roll_no,full_name,password,batch_name</code>. Leave <code>password</code> blank for first-login setup, or enter at least 4 characters to pre-assign passwords.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                  UPLOAD .CSV FILE
                </label>
                <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} style={{ fontSize: 12 }} />
              </div>
              <div>
                <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                  DEFAULT BATCH (IF CSV OMITS BATCH)
                </label>
                <select
                  value={csvDefaultBatchId}
                  onChange={(e) => setCsvDefaultBatchId(e.target.value)}
                  className="neo-input"
                  style={{ width: '100%', padding: '7px 10px', fontSize: 12 }}
                >
                  <option value="">None (use batch_name column)</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              CSV CONTENT
            </label>
            <textarea
              rows={7}
              required
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="neo-input font-mono-label"
              style={{ width: '100%', padding: 10, fontSize: 12, marginBottom: 12 }}
            />

            {csvResult && (
              <div
                style={{
                  marginBottom: 12,
                  padding: 12,
                  border: '2px solid #111827',
                  background: '#ECFDF5',
                  fontSize: 12,
                }}
              >
                <strong>
                  Imported {csvResult.created_count} students ({csvResult.with_password_count} with passwords, {csvResult.batches_created} new batches created).
                </strong>
                {csvResult.skipped_duplicates.length > 0 && (
                  <div style={{ marginTop: 4, color: '#92400E' }}>
                    Skipped {csvResult.skipped_duplicates.length} existing roll numbers.
                  </div>
                )}
                {csvResult.row_errors.length > 0 && (
                  <ul style={{ marginTop: 6, paddingLeft: 18, color: '#991B1B' }}>
                    {csvResult.row_errors.slice(0, 6).map((err, i) => (
                      <li key={i}>Line {err.line}: {err.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="neo-btn"
                style={{ background: '#FFFFFF', padding: '8px 14px', fontSize: 12, fontWeight: 800 }}
              >
                CLOSE
              </button>
              <button
                type="submit"
                disabled={csvImporting}
                className="neo-btn"
                style={{ background: '#A7F3D0', padding: '8px 16px', fontSize: 12, fontWeight: 900 }}
              >
                {csvImporting ? 'IMPORTING...' : 'IMPORT STUDENTS'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Suspend Modal */}
      {modalStudent && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleConfirmSuspend}
            className="neo-box"
            style={{ width: '100%', maxWidth: 460, padding: 22, background: '#FFFFFF' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <ShieldAlert size={20} />
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
                SUSPEND {modalStudent.full_name.toUpperCase()}
              </h3>
            </div>

            {modalStudent.active_session && (
              <div
                style={{
                  marginBottom: 12,
                  padding: '8px 10px',
                  background: '#FEF08A',
                  border: '2px solid #111827',
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                Active on {modalStudent.active_session.pc_name}: suspending will immediately log them out.
              </div>
            )}

            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 6 }}>
              SUSPENSION DURATION
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
              {[
                { key: '60', label: '1 Hour' },
                { key: '480', label: '8 Hours' },
                { key: '1440', label: '24 Hours' },
                { key: '10080', label: '7 Days' },
                { key: 'custom', label: 'Custom' },
                { key: 'indefinite', label: 'Indefinite' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPreset(opt.key as typeof preset)}
                  className="font-mono-label"
                  style={{
                    padding: '8px 6px',
                    fontSize: 11,
                    fontWeight: 900,
                    background: preset === opt.key ? '#FDE047' : '#FFFFFF',
                    border: '2px solid #111827',
                    boxShadow: preset === opt.key ? '2px 2px 0 #111827' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div style={{ marginBottom: 12 }}>
                <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                  SUSPEND UNTIL
                </label>
                <input
                  type="datetime-local"
                  required
                  value={customDateTime}
                  onChange={(e) => setCustomDateTime(e.target.value)}
                  className="neo-input"
                  style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
                />
              </div>
            )}

            <div style={{ marginBottom: 16 }}>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                REASON (SHOWN TO STUDENT)
              </label>
              <input
                type="text"
                maxLength={250}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Unauthorized software installation"
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setModalStudent(null)}
                className="neo-btn"
                style={{ background: '#FFFFFF', padding: '8px 14px', fontSize: 12, fontWeight: 800 }}
              >
                CANCEL
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="neo-btn"
                style={{ background: '#FB7185', padding: '8px 16px', fontSize: 12, fontWeight: 900 }}
              >
                {submitting ? 'SUSPENDING...' : 'CONFIRM SUSPEND'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
