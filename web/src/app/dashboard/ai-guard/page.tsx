'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Eye, Save, ShieldAlert, X } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type {
  AiDurationUnit,
  AiGuardPublicConfig,
  AiSuspensionRecommendation,
} from '@/lib/aiGuardTypes';

const FREE_MODEL_OPTIONS = [
  { id: 'openrouter/free', label: 'openrouter/free — Auto Free Vision Router ($0/$0)' },
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'NVIDIA: Nemotron 3.5 Super VL ($0/$0)' },
  { id: 'google/gemma-4-26b-a4b-it:free', label: 'Google: Gemma 4 26B A4B ($0/$0)' },
  { id: 'google/gemma-4-31b-it:free', label: 'Google: Gemma 4 31B ($0/$0)' },
];

const PRESET_RULES = [
  {
    label: '+ Non-Study YouTube / Movies',
    text: 'Watching movies, music videos, comedy/entertainment clips, or YouTube Shorts unrelated to coursework.',
  },
  {
    label: '+ Gaming',
    text: 'Playing or downloading games (Roblox, PUBG, Valorant, Minecraft, or browser games).',
  },
  {
    label: '+ Social Media',
    text: 'Using Instagram, Facebook, Snapchat, WhatsApp Web, or X/Twitter.',
  },
];

export default function AiGuardrailsPage() {
  const router = useRouter();
  const [config, setConfig] = useState<AiGuardPublicConfig | null>(null);
  const [recommendations, setRecommendations] = useState<AiSuspensionRecommendation[]>([]);
  const [pendingPermissions, setPendingPermissions] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Form fields
  const [enabled, setEnabled] = useState(true);
  const [unwantedRules, setUnwantedRules] = useState('');
  const [defaultUnit, setDefaultUnit] = useState<AiDurationUnit>('days');
  const [defaultValue, setDefaultValue] = useState(2);
  const [openRouterModel, setOpenRouterModel] = useState('openrouter/free');
  const [cooldownSeconds, setCooldownSeconds] = useState(60);
  const [newApiKey, setNewApiKey] = useState('');

  // Per-recommendation editable overrides
  const [editDurations, setEditDurations] = useState<
    Record<string, { unit: AiDurationUnit; value: number; reason: string }>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [aiRes, ovRes] = await Promise.all([
          fetch('/api/admin/ai-guard'),
          fetch('/api/admin/overview'),
        ]);
        if (aiRes.status === 401 || ovRes.status === 401) {
          router.push('/login');
          return;
        }
        if (aiRes.ok) {
          const data = await aiRes.json();
          const cfg: AiGuardPublicConfig = data.config;
          setConfig(cfg);
          setRecommendations(data.recommendations ?? []);

          if (!silent) {
            setEnabled(cfg.enabled);
            setUnwantedRules(cfg.unwanted_rules);
            setDefaultUnit(cfg.default_duration_unit);
            setDefaultValue(cfg.default_duration_value);
            setOpenRouterModel(cfg.openrouter_model);
            setCooldownSeconds(cfg.cooldown_seconds);
          }
        }
        if (ovRes.ok) {
          const ov = await ovRes.json();
          setPendingPermissions(ov.pending_permissions ?? 0);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    loadData(false);
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData(true);
      }
    }, 20000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadData(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/ai-guard', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          unwanted_rules: unwantedRules,
          default_duration_unit: defaultUnit,
          default_duration_value: defaultValue,
          openrouter_model: openRouterModel,
          cooldown_seconds: cooldownSeconds,
          openrouter_api_key: newApiKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: data.error || 'Could not save AI Guardrails settings.' });
        return;
      }
      setConfig(data.config);
      setNewApiKey('');
      setBanner({ type: 'ok', text: 'AI Guardrails settings saved cleanly.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDecide = async (
    rec: AiSuspensionRecommendation,
    decision: 'approve' | 'dismiss'
  ) => {
    setBusyId(rec.id);
    setBanner(null);
    try {
      const edits = editDurations[rec.id];
      const res = await fetch(`/api/admin/ai-guard/recommendations/${rec.id}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          duration_unit: edits?.unit ?? rec.recommended_unit,
          duration_value: edits?.value ?? rec.recommended_value,
          reason: edits?.reason ?? rec.ai_reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to apply decision.' });
        return;
      }
      setBanner({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Suspended ${rec.student_name} for ${edits?.value ?? rec.recommended_value} ${edits?.unit ?? rec.recommended_unit}.`
            : `Dismissed recommendation for ${rec.student_name}.`,
      });
      await loadData(true);
    } finally {
      setBusyId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = recommendations.filter((r) => {
    if (!q) return true;
    return (
      r.student_name.toLowerCase().includes(q) ||
      r.roll_no.toLowerCase().includes(q) ||
      r.pc_name.toLowerCase().includes(q) ||
      r.ai_reason.toLowerCase().includes(q) ||
      (r.active_window_title ?? '').toLowerCase().includes(q)
    );
  });

  const pendingList = filtered.filter((r) => r.status === 'pending');
  const historyList = filtered.filter((r) => r.status !== 'pending');
  const totalPendingCount = recommendations.filter((r) => r.status === 'pending').length;

  return (
    <AdminShell
      title="AI GUARDRAILS"
      subtitleTag="CHANGE-TRIGGERED SCREEN INSPECTION ($0/$0 OPENROUTER) & APPROVAL QUEUE"
      pendingPermissionsCount={pendingPermissions}
      pendingAiRecommendationsCount={totalPendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {banner && (
        <div
          className="neo-box"
          style={{
            padding: '12px 16px',
            marginBottom: 16,
            background: banner.type === 'ok' ? '#A7F3D0' : '#FECDD3',
            fontWeight: 800,
            fontSize: 13,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* AI Policy & OpenRouter Settings */}
      <form onSubmit={handleSaveConfig} className="neo-box" style={{ padding: 18, marginBottom: 22 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={20} />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
              AI UNWANTED-ACTIVITY RULES &amp; OPENROUTER ($0/$0)
            </h2>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 900, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              style={{ width: 18, height: 18 }}
            />
            AI SCREEN MONITORING {enabled ? 'ENABLED' : 'PAUSED'}
          </label>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 11, fontWeight: 900, marginBottom: 6 }}>
            WHAT UNWANTED CONTENT SHOULD AI FLAG?
          </label>
          <textarea
            value={unwantedRules}
            onChange={(e) => setUnwantedRules(e.target.value)}
            rows={3}
            className="neo-input"
            style={{ width: '100%', padding: '10px 12px', fontSize: 13, fontWeight: 600 }}
            placeholder="Describe games, non-study videos, social media, or forbidden activities..."
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {PRESET_RULES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  setUnwantedRules((prev) =>
                    prev.includes(preset.text)
                      ? prev
                      : prev.trim()
                        ? `${prev.trim()} ${preset.text}`
                        : preset.text
                  )
                }
                className="neo-btn"
                style={{ background: '#F8FAFC', padding: '5px 9px', fontSize: 11 }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 14 }}>
          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              DEFAULT RECOMMENDED SUSPENSION
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="number"
                min={1}
                max={365}
                value={defaultValue}
                onChange={(e) => setDefaultValue(Math.max(1, Number(e.target.value) || 1))}
                className="neo-input"
                style={{ width: 85, padding: '8px 10px', fontWeight: 800 }}
              />
              <select
                value={defaultUnit}
                onChange={(e) => setDefaultUnit(e.target.value as AiDurationUnit)}
                className="neo-input"
                style={{ flex: 1, padding: '8px 10px', fontWeight: 800 }}
              >
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
            </div>
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              OPENROUTER FREE VISION MODEL ($0/$0)
            </label>
            <select
              value={openRouterModel}
              onChange={(e) => setOpenRouterModel(e.target.value)}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontSize: 12, fontWeight: 700 }}
            >
              {FREE_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              MIN COOLDOWN PER PC (SECONDS)
            </label>
            <input
              type="number"
              min={15}
              max={300}
              value={cooldownSeconds}
              onChange={(e) => setCooldownSeconds(Math.max(15, Number(e.target.value) || 60))}
              className="neo-input"
              style={{ width: '100%', padding: '8px 10px', fontWeight: 800 }}
            />
          </div>

          <div>
            <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
              OPENROUTER API KEY ({config?.has_api_key ? `SET: ${config.api_key_preview}` : 'NOT SET'})
            </label>
            <input
              type="password"
              value={newApiKey}
              onChange={(e) => setNewApiKey(e.target.value)}
              className="neo-input"
              placeholder={config?.has_api_key ? 'Leave blank to keep existing key' : 'sk-or-v1-...'}
              style={{ width: '100%', padding: '8px 10px', fontSize: 12 }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span className="font-mono-label" style={{ fontSize: 11, color: '#475569' }}>
            Checks run automatically whenever a student switches app (Alt+Tab), browser tab, or video.
          </span>
          <button
            type="submit"
            disabled={saving}
            className="neo-btn"
            style={{ background: '#FDE047', padding: '9px 16px', fontSize: 12 }}
          >
            <Save size={15} />
            {saving ? 'SAVING...' : 'SAVE AI RULES'}
          </button>
        </div>
      </form>

      {/* Pending Suspension Recommendations */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <ShieldAlert size={18} />
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
            PENDING AI SUSPENSION RECOMMENDATIONS ({pendingList.length})
          </h2>
        </div>

        {loading ? (
          <div className="neo-box" style={{ padding: 20, textAlign: 'center', fontWeight: 800 }}>
            Loading AI recommendations...
          </div>
        ) : pendingList.length === 0 ? (
          <div className="neo-box" style={{ padding: 20, fontSize: 13, color: '#64748B', fontWeight: 700 }}>
            No pending AI violation recommendations right now.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            {pendingList.map((rec) => {
              const edit = editDurations[rec.id] ?? {
                unit: rec.recommended_unit,
                value: rec.recommended_value,
                reason: rec.ai_reason,
              };
              const updateEdit = (patch: Partial<typeof edit>) =>
                setEditDurations((prev) => ({ ...prev, [rec.id]: { ...edit, ...patch } }));

              return (
                <div
                  key={rec.id}
                  className="neo-box"
                  style={{
                    padding: 16,
                    background: '#FFFBEB',
                    display: 'grid',
                    gridTemplateColumns: rec.screenshot_data_url ? 'minmax(0, 1fr) 240px' : '1fr',
                    gap: 16,
                    alignItems: 'start',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                      <span style={{ fontSize: 16, fontWeight: 900 }}>
                        {rec.student_name} ({rec.roll_no})
                      </span>
                      <span className="font-mono-label" style={{ background: '#FDE047', border: '1.5px solid #111827', padding: '2px 7px', fontSize: 10, fontWeight: 900 }}>
                        {rec.pc_name} &bull; {rec.batch_name}
                      </span>
                      <span className="font-mono-label" style={{ background: '#FECDD3', border: '1.5px solid #111827', padding: '2px 7px', fontSize: 10, fontWeight: 900 }}>
                        {rec.confidence}% CONFIDENCE
                      </span>
                    </div>

                    <div className="font-mono-label" style={{ fontSize: 11, color: '#475569', marginBottom: 8 }}>
                      App: <strong>{rec.active_app || 'Unknown'}</strong>
                      {rec.active_domain ? ` • Site: ${rec.active_domain}` : ''}
                      {rec.active_window_title ? ` • Window: ${rec.active_window_title}` : ''}
                    </div>

                    <div style={{ marginBottom: 10 }}>
                      <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 3 }}>
                        AI REASON (EDITABLE BEFORE APPROVING)
                      </label>
                      <input
                        value={edit.reason}
                        onChange={(e) => updateEdit({ reason: e.target.value })}
                        className="neo-input"
                        style={{ width: '100%', padding: '7px 10px', fontSize: 12, fontWeight: 700 }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="font-mono-label" style={{ fontSize: 10, fontWeight: 900 }}>SUSPEND FOR:</span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={edit.value}
                          onChange={(e) => updateEdit({ value: Math.max(1, Number(e.target.value) || 1) })}
                          className="neo-input"
                          style={{ width: 68, padding: '6px 8px', fontWeight: 900 }}
                        />
                        <select
                          value={edit.unit}
                          onChange={(e) => updateEdit({ unit: e.target.value as AiDurationUnit })}
                          className="neo-input"
                          style={{ padding: '6px 8px', fontWeight: 900 }}
                        >
                          <option value="hours">Hours</option>
                          <option value="days">Days</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => handleDecide(rec, 'approve')}
                        className="neo-btn"
                        style={{ background: '#FB7185', padding: '7px 14px', fontSize: 11 }}
                      >
                        <Check size={14} />
                        APPROVE &amp; SUSPEND
                      </button>

                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => handleDecide(rec, 'dismiss')}
                        className="neo-btn"
                        style={{ background: '#FFFFFF', padding: '7px 12px', fontSize: 11 }}
                      >
                        <X size={14} />
                        DISMISS
                      </button>
                    </div>
                  </div>

                  {rec.screenshot_data_url && (
                    <div>
                      <img
                        src={rec.screenshot_data_url}
                        alt={`Screenshot evidence on ${rec.pc_name}`}
                        onClick={() => setPreviewImg(rec.screenshot_data_url)}
                        style={{
                          width: '100%',
                          border: '2px solid #111827',
                          cursor: 'pointer',
                          display: 'block',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setPreviewImg(rec.screenshot_data_url)}
                        className="font-mono-label"
                        style={{
                          marginTop: 4,
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: 10,
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Eye size={12} /> Click screenshot to enlarge ({new Date(rec.created_at).toLocaleTimeString()})
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reviewed History */}
      {historyList.length > 0 && (
        <div className="neo-box" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 900 }}>
            RECENT REVIEWED RECOMMENDATIONS ({historyList.length})
          </h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #111827', textAlign: 'left' }}>
                  <th style={{ padding: '7px 6px' }}>STUDENT</th>
                  <th style={{ padding: '7px 6px' }}>PC</th>
                  <th style={{ padding: '7px 6px' }}>REASON</th>
                  <th style={{ padding: '7px 6px' }}>ACTION</th>
                  <th style={{ padding: '7px 6px' }}>TIME</th>
                </tr>
              </thead>
              <tbody>
                {historyList.slice(0, 20).map((item) => (
                  <tr key={item.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <td style={{ padding: '7px 6px', fontWeight: 800 }}>
                      {item.student_name} ({item.roll_no})
                    </td>
                    <td style={{ padding: '7px 6px' }}>{item.pc_name}</td>
                    <td style={{ padding: '7px 6px' }}>{item.ai_reason}</td>
                    <td style={{ padding: '7px 6px', fontWeight: 900 }}>
                      {item.status === 'approved'
                        ? `SUSPENDED (${item.decided_value ?? item.recommended_value} ${item.decided_unit ?? item.recommended_unit})`
                        : 'DISMISSED'}
                    </td>
                    <td style={{ padding: '7px 6px' }}>
                      {new Date(item.decided_at ?? item.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.8)',
            zIndex: 80,
            display: 'grid',
            placeItems: 'center',
            padding: 24,
          }}
        >
          <div style={{ maxWidth: '92vw', maxHeight: '90vh', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="neo-btn"
              style={{ position: 'absolute', top: -14, right: -14, background: '#FFFFFF', padding: '6px 8px' }}
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
            <img
              src={previewImg}
              alt="Enlarged screenshot evidence"
              style={{ maxWidth: '100%', maxHeight: '85vh', border: '3px solid #111827', display: 'block' }}
            />
          </div>
        </div>
      )}
    </AdminShell>
  );
}
