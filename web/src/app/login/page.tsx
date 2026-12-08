'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { DollMascot } from '@/components/DollMascot';

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid administrator password.');
        return;
      }
      router.push('/dashboard');
    } catch {
      setError('Unable to connect to server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#EE8A52',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
      }}
    >
      <DollMascot mode="login" />

      <div
        data-doll-anchor="login-card"
        style={{
          width: '100%',
          maxWidth: 380,
          background: '#FCE4D6',
          border: '2px solid #111827',
          boxShadow: '8px 8px 0 #111827',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <div className="neo-chevron-banner" />

        <div style={{ padding: '20px 28px 36px' }}>
          <h1 className="retro-title" style={{ margin: 0, fontSize: 30, textAlign: 'center' }}>
            LOG IN
          </h1>
          <p
            className="font-mono-label"
            style={{
              marginTop: 6,
              marginBottom: 24,
              textAlign: 'center',
              fontSize: 12,
              color: '#3B0D11',
              fontWeight: 700,
            }}
          >
            LabGuard Admin Console
          </p>

          {error && (
            <div
              style={{
                marginBottom: 14,
                padding: '10px 12px',
                background: '#FB7185',
                color: '#111827',
                border: '2px solid #111827',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#3B0D11',
                }}
              />
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter Admin Password"
                required
                className="neo-input"
                style={{
                  width: '100%',
                  background: '#FEF3C7',
                  padding: '12px 40px 12px 36px',
                  fontWeight: 700,
                }}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label="Toggle password visibility"
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#3B0D11',
                }}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="neo-btn"
              style={{
                width: '100%',
                background: '#F5B82E',
                color: '#111827',
                padding: '13px 16px',
                fontSize: 14,
              }}
            >
              {loading ? 'SIGNING IN...' : 'Continue >>'}
            </button>
          </form>

          {/* Retro bottom accent shapes */}
          <div
            style={{
              marginTop: 28,
              display: 'flex',
              justifyContent: 'center',
              gap: 12,
              opacity: 0.85,
            }}
          >
            <span style={{ width: 14, height: 14, background: '#E14B4B', border: '2px solid #111827', transform: 'rotate(45deg)' }} />
            <span style={{ width: 14, height: 14, background: '#F9C74F', border: '2px solid #111827', borderRadius: '50%' }} />
            <span style={{ width: 14, height: 14, background: '#3B0D11', border: '2px solid #111827', transform: 'rotate(45deg)' }} />
          </div>
        </div>
      </div>
    </div>
  );
}
