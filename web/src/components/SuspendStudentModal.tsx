'use client';

import { useState } from 'react';
import { Ban, X } from 'lucide-react';

interface SuspendStudentModalProps {
  studentId: string;
  studentName: string;
  rollNo?: string | null;
  pcName: string;
  onClose: () => void;
  onSuspended: () => void;
}

export function SuspendStudentModal({
  studentId,
  studentName,
  rollNo,
  pcName,
  onClose,
  onSuspended,
}: SuspendStudentModalProps) {
  const [mode, setMode] = useState<'duration' | 'indefinite'>('duration');
  const [unit, setUnit] = useState<'hours' | 'days'>('days');
  const [value, setValue] = useState(2);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      const payload =
        mode === 'indefinite'
          ? { mode: 'indefinite' as const, reason: reason.trim() || null }
          : {
              mode: 'duration' as const,
              duration_minutes: Math.max(1, Math.round(value)) * (unit === 'days' ? 1440 : 60),
              reason: reason.trim() || null,
            };

      const res = await fetch(`/api/admin/students/${studentId}/suspend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Could not suspend student.');
        return;
      }

      onSuspended();
      onClose();
    } catch {
      setError('Network error while suspending student.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(17, 24, 39, 0.58)',
        zIndex: 80,
        display: 'grid',
        placeItems: 'center',
        padding: 20,
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="neo-box"
        style={{ width: '100%', maxWidth: 460, padding: 22, background: '#FFFFFF' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Ban size={18} color="#C2410C" />
              SUSPEND STUDENT
            </h2>
            <div className="font-mono-label" style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>
              {studentName}
              {rollNo ? ` (${rollNo})` : ''} &bull; {pcName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="neo-btn"
            style={{ background: '#FFFFFF', padding: '5px 7px' }}
            aria-label="Close suspend dialog"
          >
            <X size={15} />
          </button>
        </div>

        {error && (
          <div
            style={{
              border: '2px solid #111827',
              background: '#FECACA',
              padding: '8px 10px',
              fontSize: 12,
              fontWeight: 800,
              marginBottom: 12,
            }}
          >
            {error}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <div className="font-mono-label" style={{ fontSize: 10, fontWeight: 800, marginBottom: 6 }}>
            QUICK PRESETS
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { label: '1H', u: 'hours' as const, v: 1 },
              { label: '6H', u: 'hours' as const, v: 6 },
              { label: '1D', u: 'days' as const, v: 1 },
              { label: '3D', u: 'days' as const, v: 3 },
              { label: '7D', u: 'days' as const, v: 7 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setMode('duration');
                  setUnit(p.u);
                  setValue(p.v);
                }}
                className="neo-btn"
                style={{
                  padding: '5px 9px',
                  fontSize: 10,
                  background: mode === 'duration' && unit === p.u && value === p.v ? '#FDBA74' : '#F8FAFC',
                }}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMode('indefinite')}
              className="neo-btn"
              style={{
                padding: '5px 9px',
                fontSize: 10,
                background: mode === 'indefinite' ? '#FB7185' : '#F8FAFC',
              }}
            >
              INDEFINITE
            </button>
          </div>
        </div>

        {mode === 'duration' && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input
              type="number"
              min={1}
              max={365}
              value={value}
              onChange={(e) => setValue(Math.max(1, Number(e.target.value) || 1))}
              className="neo-input"
              style={{ width: 96, padding: '8px 10px', fontWeight: 800 }}
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as 'hours' | 'days')}
              className="neo-input"
              style={{ flex: 1, padding: '8px 10px', fontWeight: 800 }}
            >
              <option value="hours">Hours</option>
              <option value="days">Days</option>
            </select>
          </div>
        )}

        <div style={{ marginBottom: 16 }}>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            REASON (OPTIONAL)
          </label>
          <input
            type="text"
            maxLength={250}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Watching non-study videos during lab"
            className="neo-input"
            style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="neo-btn"
            style={{ background: '#F3F4F6', padding: '8px 14px', fontSize: 11 }}
          >
            CANCEL
          </button>
          <button
            type="submit"
            disabled={busy}
            className="neo-btn"
            style={{ background: '#EA580C', color: '#FFFFFF', padding: '8px 14px', fontSize: 11 }}
          >
            <Ban size={13} />
            {busy ? 'SUSPENDING...' : 'SUSPEND & LOCK NOW'}
          </button>
        </div>
      </form>
    </div>
  );
}
