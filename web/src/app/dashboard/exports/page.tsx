'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  CloudUpload,
  Copy,
  DatabaseBackup,
  ExternalLink,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { BackupLogRecord } from '@/lib/excelReportTypes';

const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  var expected = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
  if (expected && body.secret !== expected) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Invalid secret' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  var folderId = PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID');
  var folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
  var bytes = Utilities.base64Decode(body.base64Data);
  var blob = Utilities.newBlob(bytes, body.mimeType, body.fileName);
  var file = folder.createFile(blob);
  return ContentService.createTextOutput(JSON.stringify({ ok: true, fileUrl: file.getUrl() }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default function ExportsPage() {
  const router = useRouter();
  const [from, setFrom] = useState(() => {
    const now = new Date();
    return ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
  });
  const [to, setTo] = useState(() => ymd(new Date()));
  const [batchId, setBatchId] = useState('');
  const [batches, setBatches] = useState<Array<{ id: string; name: string }>>([]);
  const [logs, setLogs] = useState<BackupLogRecord[]>([]);
  const [gdriveConfigured, setGdriveConfigured] = useState(false);
  const [prunableCount, setPrunableCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [copied, setCopied] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    const [expRes, ovRes] = await Promise.all([
      fetch('/api/admin/exports/overview'),
      fetch('/api/admin/overview'),
    ]);

    if (expRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (expRes.ok) {
      const data = await expRes.json();
      setGdriveConfigured(Boolean(data.gdrive_configured));
      setPrunableCount(data.prunable_sessions_count ?? 0);
      setLogs(data.logs ?? []);
      setBatches(data.batches ?? []);
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [router]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const applyPreset = (kind: 'this_month' | 'last_month' | '30d' | '90d') => {
    const now = new Date();
    if (kind === 'this_month') {
      setFrom(ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))));
      setTo(ymd(now));
    } else if (kind === 'last_month') {
      const year = now.getUTCFullYear();
      const month = now.getUTCMonth();
      const start = new Date(Date.UTC(month === 0 ? year - 1 : year, month === 0 ? 11 : month - 1, 1));
      const end = new Date(Date.UTC(year, month, 0));
      setFrom(ymd(start));
      setTo(ymd(end));
    } else if (kind === '30d') {
      setFrom(ymd(new Date(now.getTime() - 29 * 86_400_000)));
      setTo(ymd(now));
    } else {
      setFrom(ymd(new Date(now.getTime() - 89 * 86_400_000)));
      setTo(ymd(now));
    }
  };

  const handleDownloadExcel = async () => {
    setBanner(null);
    const qs = new URLSearchParams({ from, to });
    if (batchId) qs.set('batch_id', batchId);
    window.location.href = `/api/admin/exports/excel?${qs.toString()}`;
    setTimeout(loadOverview, 1500);
  };

  const handleDriveBackup = async () => {
    setBanner(null);
    setBusy(true);
    try {
      const res = await fetch('/api/admin/exports/gdrive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to,
          batch_id: batchId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: data.error || 'Google Drive backup failed.' });
        return;
      }
      setBanner({
        type: 'ok',
        text: `Backed up ${data.log.file_name} to Google Drive (${data.log.session_count} sessions).`,
      });
      await loadOverview();
    } finally {
      setBusy(false);
    }
  };

  const handlePruneOld = async () => {
    if (
      !window.confirm(
        `Delete ${prunableCount} closed session(s) older than 90 days? Download or back up your Excel archive first.`
      )
    ) {
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/exports/prune-old', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `Cleaned up ${data.deleted_sessions} expired session(s) older than 90 days.`,
        });
        await loadOverview();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(APPS_SCRIPT_SNIPPET);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredLogs = logs.filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.file_name.toLowerCase().includes(q) ||
      l.backup_type.toLowerCase().includes(q) ||
      l.period_from.includes(q)
    );
  });

  return (
    <AdminShell
      title="EXPORTS & GOOGLE DRIVE BACKUP"
      subtitleTag="MULTI-SHEET .XLSX WORKBOOKS, MONTHLY DRIVE BACKUP & 90-DAY RETENTION"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Export Controls */}
      <div className="neo-box" style={{ padding: 20, marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileSpreadsheet size={18} />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>GENERATE EXCEL REPORT & BACKUP</h2>
          </div>

          <span
            className="font-mono-label"
            style={{
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 900,
              border: '2px solid #111827',
              background: gdriveConfigured ? '#A7F3D0' : '#FEF08A',
            }}
          >
            GOOGLE DRIVE: {gdriveConfigured ? 'CONNECTED' : 'NOT CONFIGURED'}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end', marginBottom: 14 }}>
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>FROM DATE</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="neo-input" style={{ padding: '7px 10px', fontSize: 12 }} />
          </div>
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>TO DATE</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="neo-input" style={{ padding: '7px 10px', fontSize: 12 }} />
          </div>
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>BATCH FILTER</label>
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="neo-input" style={{ padding: '7px 10px', fontSize: 12, fontWeight: 700 }}>
              <option value="">All Batches</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { key: 'this_month', label: 'This Month' },
              { key: 'last_month', label: 'Last Month' },
              { key: '30d', label: 'Last 30 Days' },
              { key: '90d', label: 'Last 90 Days' },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p.key as 'this_month' | 'last_month' | '30d' | '90d')}
                className="neo-btn"
                style={{ background: '#F3F4F6', padding: '7px 10px', fontSize: 11, fontWeight: 800 }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="neo-btn"
            style={{ background: '#FDE047', padding: '10px 16px', fontSize: 12, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <FileSpreadsheet size={15} />
            DOWNLOAD EXCEL (.XLSX)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleDriveBackup}
            className="neo-btn"
            style={{ background: '#A7F3D0', padding: '10px 16px', fontSize: 12, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <CloudUpload size={15} />
            {busy ? 'UPLOADING...' : 'BACKUP TO GOOGLE DRIVE'}
          </button>

          <button
            type="button"
            onClick={() => setShowSetup((v) => !v)}
            className="neo-btn"
            style={{ background: '#FFFFFF', padding: '10px 14px', fontSize: 12, fontWeight: 800 }}
          >
            {showSetup ? 'HIDE DRIVE SETUP GUIDE' : 'FREE GOOGLE DRIVE SETUP GUIDE'}
          </button>
        </div>
      </div>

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

      {/* Google Apps Script Setup Guide */}
      {showSetup && (
        <div className="neo-box" style={{ padding: 18, marginBottom: 18, background: '#FFFBEB' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 900 }}>
              CONNECT FREE GOOGLE DRIVE BACKUP (3 STEPS)
            </h3>
            <button
              type="button"
              onClick={handleCopySnippet}
              className="neo-btn"
              style={{ background: '#FDE047', padding: '6px 10px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <Copy size={13} />
              {copied ? 'COPIED!' : 'COPY APPS SCRIPT'}
            </button>
          </div>
          <ol style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 12.5, lineHeight: 1.6 }}>
            <li>Open <strong>script.google.com</strong> on your Google account, create a new project, and paste the script below.</li>
            <li>In Project Settings → Script Properties, optionally add <code>DRIVE_FOLDER_ID</code> and <code>WEBHOOK_SECRET</code>, then click <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>).</li>
            <li>Paste the deployed Web App URL into <code>GDRIVE_BACKUP_WEBHOOK_URL</code> (and secret into <code>GDRIVE_WEBHOOK_SECRET</code>) in your <code>.env.local</code> / Vercel environment variables.</li>
          </ol>
          <pre
            className="font-mono-label"
            style={{
              margin: 0,
              padding: 12,
              background: '#111827',
              color: '#F9FAFB',
              fontSize: 11,
              overflowX: 'auto',
              border: '2px solid #111827',
            }}
          >
            {APPS_SCRIPT_SNIPPET}
          </pre>
        </div>
      )}

      {/* 3-Month Data Retention Card */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <DatabaseBackup size={20} />
          <div>
            <div style={{ fontWeight: 900, fontSize: 14 }}>3-MONTH SESSION RETENTION CLEANUP</div>
            <div style={{ fontSize: 12, color: '#4B5563' }}>
              Closed sessions older than 90 days currently in database: <strong>{prunableCount}</strong>. Download or back up to Google Drive before pruning.
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={busy || prunableCount === 0}
          onClick={handlePruneOld}
          className="neo-btn"
          style={{
            background: prunableCount > 0 ? '#FECACA' : '#E5E7EB',
            padding: '8px 14px',
            fontSize: 11,
            fontWeight: 900,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
          }}
        >
          <Trash2 size={14} />
          PRUNE SESSIONS &gt; 90 DAYS
        </button>
      </div>

      {/* Backup & Export History Table */}
      <div className="neo-box" style={{ padding: 18 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 900 }}>
          EXPORT &amp; BACKUP HISTORY ({filteredLogs.length})
        </h2>

        {filteredLogs.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
            No Excel exports or Google Drive backups recorded yet.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #111827', textAlign: 'left' }}>
                  <th style={{ padding: '8px 6px' }}>DATE</th>
                  <th style={{ padding: '8px 6px' }}>TYPE</th>
                  <th style={{ padding: '8px 6px' }}>PERIOD</th>
                  <th style={{ padding: '8px 6px' }}>FILE NAME</th>
                  <th style={{ padding: '8px 6px' }}>SESSIONS</th>
                  <th style={{ padding: '8px 6px' }}>STATUS</th>
                  <th style={{ padding: '8px 6px' }}>GOOGLE DRIVE</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <td style={{ padding: '8px 6px' }}>{new Date(l.created_at).toLocaleString()}</td>
                    <td style={{ padding: '8px 6px', fontWeight: 800 }}>{l.backup_type.toUpperCase()}</td>
                    <td style={{ padding: '8px 6px' }}>{l.period_from} → {l.period_to}</td>
                    <td style={{ padding: '8px 6px', fontWeight: 700 }}>{l.file_name}</td>
                    <td style={{ padding: '8px 6px' }}>{l.session_count}</td>
                    <td style={{ padding: '8px 6px' }}>
                      <span
                        className="font-mono-label"
                        style={{
                          padding: '2px 7px',
                          fontSize: 10,
                          fontWeight: 900,
                          border: '1.5px solid #111827',
                          background: l.status === 'success' ? '#A7F3D0' : '#FB7185',
                        }}
                      >
                        {l.status.toUpperCase()}
                      </span>
                    </td>
                    <td style={{ padding: '8px 6px' }}>
                      {l.drive_file_url ? (
                        <a
                          href={l.drive_file_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          Open Drive <ExternalLink size={12} />
                        </a>
                      ) : l.error_message ? (
                        <span style={{ color: '#B91C1C', fontSize: 11 }}>{l.error_message}</span>
                      ) : (
                        'Local Download'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
