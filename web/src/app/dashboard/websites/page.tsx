'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { GlobeLock, Plus, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { BlockedWebsiteView } from '@/lib/websiteBlockTypes';

export default function WebsiteBlockingPage() {
  const router = useRouter();
  const [rules, setRules] = useState<BlockedWebsiteView[]>([]);
  const [computers, setComputers] = useState<Array<{ id: string; pc_name: string }>>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');

  const [domainInput, setDomainInput] = useState('');
  const [includeSubdomains, setIncludeSubdomains] = useState(true);
  const [scope, setScope] = useState<'global' | 'computer'>('global');
  const [computerId, setComputerId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadRules = useCallback(async () => {
    const [webRes, ovRes] = await Promise.all([
      fetch('/api/admin/websites'),
      fetch('/api/admin/overview'),
    ]);

    if (webRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (webRes.ok) {
      const data = await webRes.json();
      setRules(data.rules ?? []);
      setComputers(data.computers ?? []);
      if (!computerId && data.computers?.length > 0) {
        setComputerId(data.computers[0].id);
      }
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [computerId, router]);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/websites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain_or_url: domainInput,
          include_subdomains: includeSubdomains,
          scope,
          computer_id: scope === 'computer' ? computerId : null,
          reason: reason || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not add blocked website.');
        return;
      }
      setDomainInput('');
      setReason('');
      await loadRules();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/admin/websites/${id}`, { method: 'DELETE' });
    await loadRules();
  };

  const filtered = rules.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.domain.toLowerCase().includes(q) ||
      (r.pc_name?.toLowerCase().includes(q) ?? false) ||
      (r.reason?.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <AdminShell
      title="WEBSITE BLOCKING"
      subtitleTag="MANAGED CHROME / EDGE / FIREFOX POLICIES + HOSTS SYNC"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Add Rule Form */}
      <form
        onSubmit={handleAddRule}
        className="neo-box"
        style={{ padding: 20, marginBottom: 20 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <GlobeLock size={18} />
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>ADD BLOCKED WEBSITE</h2>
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 12,
            alignItems: 'end',
          }}
        >
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              WEBSITE URL OR DOMAIN
            </label>
            <input
              type="text"
              required
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="e.g. youtube.com or shorts.youtube.com"
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            />
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              MATCH MODE
            </label>
            <select
              value={includeSubdomains ? 'subdomains' : 'exact'}
              onChange={(e) => setIncludeSubdomains(e.target.value === 'subdomains')}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            >
              <option value="subdomains">Domain + All Subdomains</option>
              <option value="exact">Exact Host / Subdomain Only</option>
            </select>
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              TARGET SCOPE
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as 'global' | 'computer')}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            >
              <option value="global">All Lab Computers (Global)</option>
              <option value="computer">Specific Computer Only</option>
            </select>
          </div>

          {scope === 'computer' && (
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                SELECT COMPUTER
              </label>
              <select
                value={computerId}
                onChange={(e) => setComputerId(e.target.value)}
                className="neo-input"
                style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
              >
                {computers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.pc_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              REASON (OPTIONAL)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Distraction during lab"
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 13 }}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="neo-btn"
            style={{ background: '#FDE047', padding: '10px 16px', fontSize: 12 }}
          >
            <Plus size={15} />
            {submitting ? 'ADDING...' : 'BLOCK WEBSITE'}
          </button>
        </div>
      </form>

      {/* Active Rules Table */}
      <div data-doll-anchor="main-panel" className="neo-box" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#FDE047', borderBottom: '2px solid #111827' }}>
              <th style={{ padding: '12px 14px' }}>DOMAIN</th>
              <th style={{ padding: '12px 14px' }}>SUBDOMAINS</th>
              <th style={{ padding: '12px 14px' }}>SCOPE</th>
              <th style={{ padding: '12px 14px' }}>REASON</th>
              <th style={{ padding: '12px 14px' }}>ADDED</th>
              <th style={{ padding: '12px 14px' }}>ACTION</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="font-mono-label" style={{ padding: 28, textAlign: 'center', color: '#64748B' }}>
                  NO BLOCKED WEBSITES CONFIGURED.
                </td>
              </tr>
            ) : (
              filtered.map((rule) => (
                <tr key={rule.id} style={{ borderBottom: '1.5px solid #E2E8F0' }}>
                  <td className="font-mono-label" style={{ padding: '11px 14px', fontWeight: 900 }}>
                    {rule.domain}
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    <span
                      className="font-mono-label"
                      style={{
                        border: '1.5px solid #111827',
                        background: rule.include_subdomains ? '#FEF08A' : '#E2E8F0',
                        padding: '2px 7px',
                        fontSize: 10,
                        fontWeight: 900,
                      }}
                    >
                      {rule.include_subdomains ? '+ ALL SUBDOMAINS' : 'EXACT ONLY'}
                    </span>
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    <span
                      className="font-mono-label"
                      style={{
                        border: '1.5px solid #111827',
                        background: rule.scope === 'global' ? '#2DD4BF' : '#C4B5FD',
                        padding: '2px 7px',
                        fontSize: 10,
                        fontWeight: 900,
                      }}
                    >
                      {rule.scope === 'global' ? 'ALL PCS (GLOBAL)' : rule.pc_name ?? 'SPECIFIC PC'}
                    </span>
                  </td>
                  <td style={{ padding: '11px 14px', color: '#475569' }}>{rule.reason || '-'}</td>
                  <td className="font-mono-label" style={{ padding: '11px 14px', fontSize: 11, color: '#64748B' }}>
                    {new Date(rule.created_at).toLocaleDateString()}
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    <button
                      type="button"
                      onClick={() => handleDelete(rule.id)}
                      className="neo-btn"
                      style={{ background: '#FB7185', padding: '5px 10px', fontSize: 10 }}
                    >
                      <Trash2 size={12} />
                      REMOVE
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
