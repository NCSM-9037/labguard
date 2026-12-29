'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Lock, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { ScheduleTargetComputer, ScheduleView } from '@/lib/scheduleTypes';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export default function SchedulesPage() {
  const router = useRouter();
  const [schedules, setSchedules] = useState<ScheduleView[]>([]);
  const [computers, setComputers] = useState<ScheduleTargetComputer[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<'global' | 'selected'>('global');
  const [selectedComputerIds, setSelectedComputerIds] = useState<string[]>([]);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('14:00');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    const [schedRes, ovRes] = await Promise.all([
      fetch('/api/admin/schedules'),
      fetch('/api/admin/overview'),
    ]);

    if (schedRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (schedRes.ok) {
      const data = await schedRes.json();
      setSchedules(data.schedules ?? []);
      setComputers(data.computers ?? []);
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [router]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    }, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadData]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setScope('global');
    setSelectedComputerIds([]);
    setDaysOfWeek([1, 2, 3, 4, 5]);
    setStartTime('13:00');
    setEndTime('14:00');
    setError('');
  };

  const toggleDay = (day: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const toggleComputer = (id: string) => {
    setSelectedComputerIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const startEdit = (item: ScheduleView) => {
    setEditingId(item.id);
    setTitle(item.title);
    setScope(item.scope);
    setSelectedComputerIds(item.computers.map((c) => c.id));
    setDaysOfWeek([...item.days_of_week].sort((a, b) => a - b));
    setStartTime(item.start_time);
    setEndTime(item.end_time);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
      const payload = {
        title,
        scope,
        days_of_week: daysOfWeek,
        start_time: startTime,
        end_time: endTime,
        timezone: browserTz,
        computer_ids: scope === 'selected' ? selectedComputerIds : [],
      };

      const res = await fetch(
        editingId ? `/api/admin/schedules/${editingId}` : '/api/admin/schedules',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save lock schedule.');
        return;
      }

      resetForm();
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePause = async (item: ScheduleView) => {
    await fetch(`/api/admin/schedules/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_paused: !item.is_paused }),
    });
    await loadData();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/admin/schedules/${id}`, { method: 'DELETE' });
    if (editingId === id) resetForm();
    await loadData();
  };

  const filtered = schedules.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.computers.some((c) => c.pc_name.toLowerCase().includes(q)) ||
      s.start_time.includes(q) ||
      s.end_time.includes(q)
    );
  });

  const activeNowCount = schedules.filter((s) => s.is_locked_now).length;

  return (
    <AdminShell
      title="SCHEDULED COMPUTER LOCKING"
      subtitleTag="OFFLINE-SYNCED LAB LOCK WINDOWS & TIMETABLE CONTROL"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Schedule Builder Card */}
      <form
        onSubmit={handleSubmit}
        className="neo-box"
        style={{ padding: 20, marginBottom: 20 }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarClock size={18} />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
              {editingId ? 'EDIT LOCK SCHEDULE' : 'CREATE LOCK SCHEDULE'}
            </h2>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span
              className="font-mono-label"
              style={{
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 800,
                background: activeNowCount > 0 ? '#FB7185' : '#A7F3D0',
                border: '2px solid #111827',
              }}
            >
              {activeNowCount > 0 ? `${activeNowCount} LOCK ACTIVE NOW` : 'NO ACTIVE LOCK NOW'}
            </span>
          </div>
        </div>

        {error && (
          <div
            style={{
              marginBottom: 12,
              padding: '9px 12px',
              background: '#FB7185',
              border: '2px solid #111827',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {error}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              SCHEDULE TITLE
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Lunch Break or Night Lock"
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            />
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              START LOCK TIME (LOCAL)
            </label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            />
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              UNLOCK TIME (LOCAL)
            </label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            />
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              TARGET COMPUTERS
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as 'global' | 'selected')}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            >
              <option value="global">All Lab Computers</option>
              <option value="selected">Selected Computers Only</option>
            </select>
          </div>
        </div>

        {/* Days of week */}
        <div style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
            <label className="font-mono-label" style={{ fontSize: 10, fontWeight: 800 }}>
              DAYS OF WEEK
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => setDaysOfWeek([1, 2, 3, 4, 5])}
                style={{
                  padding: '3px 8px',
                  fontSize: 11,
                  fontWeight: 800,
                  background: '#F3F4F6',
                  border: '2px solid #111827',
                  cursor: 'pointer',
                }}
              >
                Mon–Fri
              </button>
              <button
                type="button"
                onClick={() => setDaysOfWeek([0, 1, 2, 3, 4, 5, 6])}
                style={{
                  padding: '3px 8px',
                  fontSize: 11,
                  fontWeight: 800,
                  background: '#F3F4F6',
                  border: '2px solid #111827',
                  cursor: 'pointer',
                }}
              >
                All Days
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {DAY_LABELS.map((label, idx) => {
              const selected = daysOfWeek.includes(idx);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleDay(idx)}
                  className="font-mono-label"
                  style={{
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 900,
                    background: selected ? '#FDE047' : '#FFFFFF',
                    border: '2px solid #111827',
                    boxShadow: selected ? '2px 2px 0 #111827' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected PCs picker */}
        {scope === 'selected' && (
          <div style={{ marginBottom: 14 }}>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 6 }}>
              SELECT COMPUTERS ({selectedComputerIds.length} SELECTED)
            </label>
            {computers.length === 0 ? (
              <div style={{ fontSize: 12, color: '#6B7280' }}>No lab computers registered yet.</div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {computers.map((pc) => {
                  const picked = selectedComputerIds.includes(pc.id);
                  return (
                    <button
                      key={pc.id}
                      type="button"
                      onClick={() => toggleComputer(pc.id)}
                      className="font-mono-label"
                      style={{
                        padding: '6px 12px',
                        fontSize: 12,
                        fontWeight: 800,
                        background: picked ? '#93C5FD' : '#FFFFFF',
                        border: '2px solid #111827',
                        boxShadow: picked ? '2px 2px 0 #111827' : 'none',
                        cursor: 'pointer',
                      }}
                    >
                      {pc.pc_name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="submit"
            disabled={submitting}
            className="neo-btn"
            style={{
              background: '#FDE047',
              padding: '9px 16px',
              fontSize: 12,
              fontWeight: 900,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Plus size={15} />
            {submitting ? 'SAVING...' : editingId ? 'UPDATE SCHEDULE' : 'ADD SCHEDULE'}
          </button>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="neo-btn"
              style={{ background: '#FFFFFF', padding: '9px 14px', fontSize: 12, fontWeight: 800 }}
            >
              CANCEL EDIT
            </button>
          )}

          {startTime > endTime && (
            <span className="font-mono-label" style={{ fontSize: 11, fontWeight: 800, color: '#9A3412' }}>
              OVERNIGHT WINDOW: LOCKS {startTime} TO {endTime} NEXT DAY
            </span>
          )}
        </div>
      </form>

      {/* Active Schedules Table / Cards */}
      <div className="neo-box" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
            CONFIGURED LOCK SCHEDULES ({filtered.length})
          </h2>
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
            No lock schedules configured yet. Add a break or overnight lock above.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {filtered.map((item) => {
              const overnight = item.end_time < item.start_time;
              return (
                <div
                  key={item.id}
                  style={{
                    border: '2px solid #111827',
                    background: item.is_locked_now ? '#FFF1F2' : item.is_paused ? '#F9FAFB' : '#FFFFFF',
                    boxShadow: '3px 3px 0 #111827',
                    padding: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Lock size={15} />
                      <span style={{ fontWeight: 900, fontSize: 15 }}>{item.title}</span>
                      <span
                        className="font-mono-label"
                        style={{
                          padding: '2px 8px',
                          fontSize: 10,
                          fontWeight: 900,
                          border: '2px solid #111827',
                          background: item.is_paused
                            ? '#E5E7EB'
                            : item.is_locked_now
                            ? '#FB7185'
                            : '#FDE047',
                        }}
                      >
                        {item.is_paused ? 'PAUSED' : item.is_locked_now ? 'LOCKED NOW' : 'SCHEDULED'}
                      </span>
                      <span
                        className="font-mono-label"
                        style={{
                          padding: '2px 8px',
                          fontSize: 10,
                          fontWeight: 800,
                          border: '2px solid #111827',
                          background: item.scope === 'global' ? '#BFDBFE' : '#DDD6FE',
                        }}
                      >
                        {item.scope === 'global'
                          ? 'ALL COMPUTERS'
                          : item.computers.map((c) => c.pc_name).join(', ') || 'SELECTED PCS'}
                      </span>
                    </div>

                    <div className="font-mono-label" style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>
                      {item.start_time} – {item.end_time}
                      {overnight ? ' (+1 day)' : ''} ·{' '}
                      {item.days_of_week.map((d) => DAY_LABELS[d]).join(', ')} · ({item.timezone})
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => handleTogglePause(item)}
                      className="neo-btn"
                      style={{
                        background: item.is_paused ? '#A7F3D0' : '#FDE68A',
                        padding: '6px 10px',
                        fontSize: 11,
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      {item.is_paused ? <Play size={13} /> : <Pause size={13} />}
                      {item.is_paused ? 'RESUME' : 'PAUSE'}
                    </button>

                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="neo-btn"
                      style={{
                        background: '#FFFFFF',
                        padding: '6px 10px',
                        fontSize: 11,
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <Pencil size={13} />
                      EDIT
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="neo-btn"
                      style={{
                        background: '#FECACA',
                        padding: '6px 10px',
                        fontSize: 11,
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <Trash2 size={13} />
                      DELETE
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
