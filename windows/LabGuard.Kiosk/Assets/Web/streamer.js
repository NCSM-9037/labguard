// WebRTC Peer Streamer inside Session 1 WebView2 (P2P 15 FPS + NAT fallback signal)
let activeViewId = null;
let pc = null;
let dataChannel = null;
let pollTimer = null;
let fallbackTimeout = null;
let appliedAnswerSdp = '';
let appliedAdminCandCount = 0;
let pendingPcIce = [];
const pendingReplies = new Map();

function hostCall(action, payload = {}) {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    pendingReplies.set(requestId, resolve);
    window.chrome.webview.postMessage({ requestId, action, ...payload });
  });
}

function stopStreamer() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (fallbackTimeout) {
    clearTimeout(fallbackTimeout);
    fallbackTimeout = null;
  }
  if (dataChannel) {
    try { dataChannel.close(); } catch {}
    dataChannel = null;
  }
  if (pc) {
    try { pc.close(); } catch {}
    pc = null;
  }
  activeViewId = null;
  appliedAnswerSdp = '';
  appliedAdminCandCount = 0;
  pendingPcIce = [];
}

async function startStreamer(viewId) {
  stopStreamer();
  activeViewId = viewId;

  pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  });

  dataChannel = pc.createDataChannel('screen', { ordered: false, maxRetransmits: 0 });
  dataChannel.onopen = () => {
    if (fallbackTimeout) {
      clearTimeout(fallbackTimeout);
      fallbackTimeout = null;
    }
    window.chrome.webview.postMessage({
      requestId: 'streamer-event',
      action: 'screen_webrtc_connected',
      viewId,
    });
  };

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      pendingPcIce.push({
        candidate: ev.candidate.candidate,
        sdpMid: ev.candidate.sdpMid,
        sdpMLineIndex: ev.candidate.sdpMLineIndex,
      });
    }
  };

  pc.oniceconnectionstatechange = () => {
    if (!pc || activeViewId !== viewId) return;
    if (pc.iceConnectionState === 'failed') {
      triggerFallback(viewId);
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  await hostCall('post_screen_signal', {
    viewId,
    payloadJson: JSON.stringify({
      offer_sdp: { type: 'offer', sdp: offer.sdp ?? '' },
      status: 'signaling',
    }),
  });

  // If P2P fails to open within 8 seconds (e.g. symmetric NAT), switch to 1.5 FPS JPEG fallback
  fallbackTimeout = setTimeout(() => {
    if (activeViewId === viewId && dataChannel?.readyState !== 'open') {
      triggerFallback(viewId);
    }
  }, 8000);

  pollTimer = setInterval(async () => {
    if (!activeViewId || activeViewId !== viewId) return;

    if (pendingPcIce.length > 0) {
      const batch = pendingPcIce.splice(0, 20);
      await hostCall('post_screen_signal', {
        viewId,
        payloadJson: JSON.stringify({ pc_ice_candidates: batch }),
      });
    }

    const res = await hostCall('get_screen_signal', { viewId });
    const session = res?.data?.session;
    if (!session || session.status === 'closed') {
      window.chrome.webview.postMessage({
        requestId: 'streamer-event',
        action: 'screen_remote_closed',
        viewId,
      });
      stopStreamer();
      return;
    }

    if (pc && session.answer_sdp && session.answer_sdp.sdp !== appliedAnswerSdp) {
      appliedAnswerSdp = session.answer_sdp.sdp;
      await pc.setRemoteDescription(new RTCSessionDescription(session.answer_sdp));
    }

    if (pc && Array.isArray(session.admin_ice_candidates) && session.admin_ice_candidates.length > appliedAdminCandCount) {
      const fresh = session.admin_ice_candidates.slice(appliedAdminCandCount);
      appliedAdminCandCount = session.admin_ice_candidates.length;
      for (const cand of fresh) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {}
      }
    }
  }, 600);
}

function triggerFallback(viewId) {
  if (activeViewId !== viewId) return;
  window.chrome.webview.postMessage({
    requestId: 'streamer-event',
    action: 'screen_fallback_mode',
    viewId,
  });
}

if (window.chrome?.webview) {
  window.chrome.webview.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.requestId && pendingReplies.has(msg.requestId)) {
      const resolve = pendingReplies.get(msg.requestId);
      pendingReplies.delete(msg.requestId);
      resolve(msg);
      return;
    }

    if (msg.type === 'screen_watch_start' && msg.viewId) {
      startStreamer(msg.viewId);
    } else if (msg.type === 'screen_watch_stop') {
      stopStreamer();
    } else if (msg.type === 'screen_frame' && msg.dataUrl) {
      if (dataChannel && dataChannel.readyState === 'open' && dataChannel.bufferedAmount < 512_000) {
        try {
          dataChannel.send(msg.dataUrl);
        } catch {}
      }
    }
  });
}
