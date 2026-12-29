'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Ban, Camera, Download, Monitor, Play, Square, Wifi } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { SuspendStudentModal } from '@/components/SuspendStudentModal';
import type {
  IceCandidatePayload,
  ScreenComputerSummary,
  ScreenViewSessionRecord,
} from '@/lib/screenStreamTypes';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

function ScreensViewerInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPcId = searchParams.get('pc');

  const [computers, setComputers] = useState<ScreenComputerSummary[]>([]);
  const [selectedPcId, setSelectedPcId] = useState<string>('');
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');

  const [activeView, setActiveView] = useState<ScreenViewSessionRecord | null>(null);
  const [transportLabel, setTransportLabel] = useState<string>('IDLE');
  const [fps, setFps] = useState(0);
  const [hasFrame, setHasFrame] = useState(false);
  const [error, setError] = useState('');
  const [suspendOpen, setSuspendOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const activeViewIdRef = useRef<string | null>(null);
  const appliedOfferRef = useRef<string>('');
  const appliedCandidateCountRef = useRef<number>(0);
  const pendingAdminIceRef = useRef<IceCandidatePayload[]>([]);
  const lastFallbackSeqRef = useRef<number>(0);
  const frameCountWindowRef = useRef<number>(0);
  const webrtcReceivingRef = useRef<boolean>(false);

  const cleanupPeer = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    appliedOfferRef.current = '';
    appliedCandidateCountRef.current = 0;
    pendingAdminIceRef.current = [];
    lastFallbackSeqRef.current = 0;
    webrtcReceivingRef.current = false;
  }, []);

  const drawFrameSource = useCallback(async (src: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      const resp = await fetch(src);
      const blob = await resp.blob();
      const bitmap = await createImageBitmap(blob);
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      setHasFrame(true);
      frameCountWindowRef.current += 1;
    } catch {
      // Skip malformed partial frame
    }
  }, []);

  const loadComputers = useCallback(async () => {
    const [scrRes, ovRes] = await Promise.all([
      fetch('/api/admin/screens'),
      fetch('/api/admin/overview'),
    ]);
    if (scrRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }
    if (scrRes.ok) {
      const data = await scrRes.json();
      const list: ScreenComputerSummary[] = data.computers ?? [];
      setComputers(list);
      setSelectedPcId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        if (initialPcId && list.some((c) => c.id === initialPcId)) return initialPcId;
        const firstOnline = list.find((c) => c.status !== 'offline');
        return firstOnline?.id ?? list[0]?.id ?? '';
      });
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [initialPcId, router]);

  useEffect(() => {
    loadComputers();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadComputers();
      }
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadComputers();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadComputers]);

  // FPS meter ticker
  useEffect(() => {
    const t = setInterval(() => {
      setFps(frameCountWindowRef.current);
      frameCountWindowRef.current = 0;
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const stopViewing = useCallback(async () => {
    const vid = activeViewIdRef.current;
    activeViewIdRef.current = null;
    cleanupPeer();
    setActiveView(null);
    setTransportLabel('IDLE');
    setFps(0);

    if (vid) {
      await fetch(`/api/admin/screens/${vid}/stop`, { method: 'POST' }).catch(() => {});
    }
  }, [cleanupPeer]);

  // Ensure active stream stops if Admin closes/navigates away
  useEffect(() => {
    const onPageHide = () => {
      const vid = activeViewIdRef.current;
      if (vid) {
        fetch(`/api/admin/screens/${vid}/stop`, { method: 'POST', keepalive: true }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      onPageHide();
    };
  }, []);

  const createPeerConnection = useCallback(
    (viewId: string) => {
      cleanupPeer();
      const pc = new RTCPeerConnection(RTC_CONFIG);

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          pendingAdminIceRef.current.push({
            candidate: ev.candidate.candidate,
            sdpMid: ev.candidate.sdpMid,
            sdpMLineIndex: ev.candidate.sdpMLineIndex,
          });
        }
      };

      pc.ondatachannel = (ev) => {
        const channel = ev.channel;
        channel.onmessage = async (msgEv) => {
          webrtcReceivingRef.current = true;
          setTransportLabel('P2P WEBRTC');
          if (typeof msgEv.data === 'string') {
            await drawFrameSource(msgEv.data);
          } else if (msgEv.data instanceof Blob) {
            const url = URL.createObjectURL(msgEv.data);
            await drawFrameSource(url);
            URL.revokeObjectURL(url);
          } else if (msgEv.data instanceof ArrayBuffer) {
            const blob = new Blob([msgEv.data], { type: 'image/jpeg' });
            const url = URL.createObjectURL(blob);
            await drawFrameSource(url);
            URL.revokeObjectURL(url);
          }
        };
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          setTransportLabel('P2P WEBRTC');
          fetch(`/api/admin/screens/${viewId}/signal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'webrtc_live' }),
          }).catch(() => {});
        } else if (pc.iceConnectionState === 'failed') {
          if (!webrtcReceivingRef.current) {
            setTransportLabel('RELAY FALLBACK');
          }
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [cleanupPeer, drawFrameSource]
  );

  const handleStartView = async () => {
    if (!selectedPcId) return;
    setError('');
    setHasFrame(false);
    setTransportLabel('REQUESTING PC...');

    await stopViewing();

    const res = await fetch('/api/admin/screens/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ computer_id: selectedPcId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not start live screen stream.');
      setTransportLabel('IDLE');
      return;
    }

    const session: ScreenViewSessionRecord = data.session;
    activeViewIdRef.current = session.id;
    setActiveView(session);
    createPeerConnection(session.id);
    setTransportLabel('CONNECTING WEBRTC...');
  };

  // Poll signaling + fallback frames while activeView is open
  useEffect(() => {
    if (!activeView?.id) return;
    const viewId = activeView.id;
    let cancelled = false;

    const tick = async () => {
      if (cancelled || activeViewIdRef.current !== viewId) return;

      // Flush buffered Admin ICE candidates
      if (pendingAdminIceRef.current.length > 0) {
        const batch = pendingAdminIceRef.current.splice(0, 20);
        await fetch(`/api/admin/screens/${viewId}/signal`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ admin_ice_candidates: batch }),
        }).catch(() => {});
      }

      const res = await fetch(`/api/admin/screens/${viewId}`);
      if (!res.ok) return;
      const data = await res.json();
      const session: ScreenViewSessionRecord = data.session;
      if (cancelled || activeViewIdRef.current !== viewId) return;

      setActiveView(session);
      if (session.status === 'closed') {
        cleanupPeer();
        activeViewIdRef.current = null;
        setTransportLabel('STOPPED');
        return;
      }

      const pc = pcRef.current;
      if (pc && session.offer_sdp && session.offer_sdp.sdp !== appliedOfferRef.current) {
        appliedOfferRef.current = session.offer_sdp.sdp;
        await pc.setRemoteDescription(new RTCSessionDescription(session.offer_sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await fetch(`/api/admin/screens/${viewId}/signal`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answer_sdp: { type: 'answer', sdp: answer.sdp ?? '' },
            status: 'signaling',
          }),
        });
      }

      if (pc && session.pc_ice_candidates.length > appliedCandidateCountRef.current) {
        const fresh = session.pc_ice_candidates.slice(appliedCandidateCountRef.current);
        appliedCandidateCountRef.current = session.pc_ice_candidates.length;
        for (const cand of fresh) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // Ignore late candidates
          }
        }
      }

      if (
        session.status === 'fallback_live' &&
        session.fallback_frame_data &&
        session.fallback_frame_seq > lastFallbackSeqRef.current
      ) {
        lastFallbackSeqRef.current = session.fallback_frame_seq;
        setTransportLabel('RELAY FALLBACK');
        await drawFrameSource(session.fallback_frame_data);
      }
    };

    const interval = setInterval(tick, 700);
    tick();
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeView?.id, cleanupPeer, drawFrameSource]);

  const handleSaveScreenshot = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasFrame) return;

    const selectedPc = computers.find((c) => c.id === selectedPcId);
    const pcSlug = (selectedPc?.pc_name ?? 'LAB-PC').replace(/[^a-zA-Z0-9_-]/g, '_');
    const studentSlug = (selectedPc?.student_name ?? 'Kiosk').replace(/[^a-zA-Z0-9_-]/g, '_');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `${pcSlug}_${studentSlug}_${stamp}.png`;

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      if (activeViewIdRef.current) {
        fetch(`/api/admin/screens/${activeViewIdRef.current}/screenshot-log`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_name: fileName }),
        }).catch(() => {});
      }
    }, 'image/png');
  };

  const selectedPc = computers.find((c) => c.id === selectedPcId);
  const filteredPcs = computers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.pc_name.toLowerCase().includes(q) ||
      (c.student_name?.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <AdminShell
      title="LIVE SCREEN MONITORING"
      subtitleTag="1 PC P2P WEBRTC STREAM (15 FPS) · DIRECT PNG SCREENSHOTS"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Controls & PC Selector */}
      <div
        className="neo-box"
        style={{
          padding: 18,
          marginBottom: 18,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 280px' }}>
          <Monitor size={18} />
          <select
            value={selectedPcId}
            onChange={(e) => setSelectedPcId(e.target.value)}
            className="neo-input"
            style={{ minWidth: 'min(100%, 240px)', flex: '1 1 220px', padding: '8px 10px', fontSize: 13, fontWeight: 800 }}
          >
            {filteredPcs.map((pc) => (
              <option key={pc.id} value={pc.id}>
                {pc.pc_name} · {pc.status.toUpperCase()}
                {pc.student_name ? ` (${pc.student_name})` : ''}
              </option>
            ))}
          </select>

          {!activeView ? (
            <button
              type="button"
              disabled={!selectedPcId}
              onClick={handleStartView}
              className="neo-btn"
              style={{
                background: '#A7F3D0',
                padding: '9px 15px',
                fontSize: 12,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Play size={14} />
              WATCH LIVE SCREEN
            </button>
          ) : (
            <button
              type="button"
              onClick={stopViewing}
              className="neo-btn"
              style={{
                background: '#FB7185',
                padding: '9px 15px',
                fontSize: 12,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Square size={14} />
              STOP VIEWING
            </button>
          )}

          <button
            type="button"
            disabled={!hasFrame}
            onClick={handleSaveScreenshot}
            className="neo-btn"
            style={{
              background: hasFrame ? '#FDE047' : '#E5E7EB',
              padding: '9px 15px',
              fontSize: 12,
              fontWeight: 900,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Download size={14} />
            SAVE SCREENSHOT (.PNG)
          </button>

          {selectedPc?.student_id && selectedPc.student_name && (
            <button
              type="button"
              onClick={() => setSuspendOpen(true)}
              className="neo-btn"
              style={{
                background: '#EA580C',
                color: '#FFFFFF',
                padding: '9px 15px',
                fontSize: 12,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Ban size={14} />
              SUSPEND STUDENT
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            className="font-mono-label"
            style={{
              padding: '5px 10px',
              fontSize: 11,
              fontWeight: 900,
              border: '2px solid #111827',
              background:
                transportLabel === 'P2P WEBRTC'
                  ? '#A7F3D0'
                  : transportLabel === 'RELAY FALLBACK'
                  ? '#FDE047'
                  : '#F3F4F6',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Wifi size={13} />
            {transportLabel} {activeView ? `· ${fps} FPS` : ''}
          </span>
        </div>
      </div>

      {error && (
        <div
          className="neo-box"
          style={{ marginBottom: 16, padding: 12, background: '#FB7185', fontWeight: 800, fontSize: 13 }}
        >
          {error}
        </div>
      )}

      {/* Viewport */}
      <div className="neo-box" style={{ padding: 16, background: '#0F172A' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
            color: '#F8FAFC',
            fontSize: 12,
          }}
        >
          <span className="font-mono-label" style={{ fontWeight: 800 }}>
            <Camera size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {selectedPc ? `${selectedPc.pc_name}` : 'NO PC SELECTED'}
            {selectedPc?.student_name ? ` — ${selectedPc.student_name} (${selectedPc.student_roll_no})` : ''}
          </span>
          <span className="font-mono-label" style={{ color: '#94A3B8', fontSize: 11 }}>
            Screenshots save directly to your device (never stored in cloud)
          </span>
        </div>

        <div
          style={{
            position: 'relative',
            width: '100%',
            minHeight: 420,
            background: '#1E293B',
            border: '2px solid #334155',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <canvas
            ref={canvasRef}
            style={{
              maxWidth: '100%',
              maxHeight: '72vh',
              display: hasFrame ? 'block' : 'none',
            }}
          />
          {!hasFrame && (
            <div style={{ textAlign: 'center', color: '#CBD5E1', padding: 28, maxWidth: 420 }}>
              <Monitor size={38} style={{ marginBottom: 10, opacity: 0.7 }} />
              <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 6 }}>
                {activeView ? 'Waiting for live frames from LabGuard PC...' : 'Select a lab computer and click Watch Live Screen'}
              </div>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>
                Connects P2P via WebRTC (15 FPS). Automatically switches to 1.5 FPS relay if firewall blocks P2P.
              </div>
            </div>
          )}
        </div>
      </div>
      {suspendOpen && selectedPc?.student_id && selectedPc.student_name && (
        <SuspendStudentModal
          studentId={selectedPc.student_id}
          studentName={selectedPc.student_name}
          rollNo={selectedPc.student_roll_no}
          pcName={selectedPc.pc_name}
          onClose={() => setSuspendOpen(false)}
          onSuspended={loadComputers}
        />
      )}
    </AdminShell>
  );
}

export default function ScreensPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading live screen monitor...</div>}>
      <ScreensViewerInner />
    </Suspense>
  );
}
