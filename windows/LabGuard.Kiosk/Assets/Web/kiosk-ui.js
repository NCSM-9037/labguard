import { KioskCharacterController } from './character-3d.js?v=8';

const MIN_PASSWORD_LENGTH = 4;

const state = {
  batches: [],
  selectedBatch: null,
  selectedStudent: null,
  pendingRequests: new Map(),
  bootstrapTimer: null,
  bootstrapLoading: false,
};

let forcedSuspendedView = false;

const els = {
  loginCard: document.getElementById('login-card'),
  title: document.getElementById('card-title'),
  subtitle: document.getElementById('card-subtitle'),
  alert: document.getElementById('alert-box'),
  viewLoading: document.getElementById('view-loading'),
  viewBatches: document.getElementById('view-batches'),
  viewStudents: document.getElementById('view-students'),
  viewPassword: document.getElementById('view-password'),
  viewSuspended: document.getElementById('view-suspended'),
  suspendedStudentName: document.getElementById('suspended-student-name'),
  suspendedUntilText: document.getElementById('suspended-until-text'),
  suspendedReasonText: document.getElementById('suspended-reason-text'),
  suspendedBackBtn: document.getElementById('suspended-back-btn'),
  loadingText: document.getElementById('loading-text'),
  retryBtn: document.getElementById('retry-btn'),
  batchSearch: document.getElementById('batch-search'),
  batchList: document.getElementById('batch-list'),
  studentSearch: document.getElementById('student-search'),
  studentList: document.getElementById('student-list'),
  selectedBatchPill: document.getElementById('selected-batch-pill'),
  selectedStudentPill: document.getElementById('selected-student-pill'),
  passwordLabel: document.getElementById('password-label'),
  passwordInput: document.getElementById('password-input'),
  confirmBlock: document.getElementById('confirm-block'),
  confirmInput: document.getElementById('confirm-input'),
  submitBtn: document.getElementById('submit-btn'),
  connDot: document.getElementById('conn-dot'),
  pcLabel: document.getElementById('pc-label'),
  lockCountdown: document.getElementById('lock-countdown'),
};

function renderDaisies() {
  const layer = document.getElementById('daisy-layer');
  if (!layer) return;
  const spots = [
    [110, 212, 0.9], [235, 198, 1.0], [340, 224, 0.8], [465, 210, 1.0],
    [620, 226, 0.75], [820, 218, 0.95], [975, 196, 1.0], [1095, 222, 0.85],
    [1220, 205, 0.9], [1345, 215, 0.8],
  ];
  for (const [x, y, s] of spots) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', `translate(${x}, ${y}) scale(${s})`);
    for (let i = 0; i < 6; i++) {
      const petal = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      petal.setAttribute('cx', '0');
      petal.setAttribute('cy', '-7');
      petal.setAttribute('rx', '3.5');
      petal.setAttribute('ry', '6.5');
      petal.setAttribute('fill', '#FFFFFF');
      petal.setAttribute('transform', `rotate(${i * 60})`);
      g.appendChild(petal);
    }
    const center = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    center.setAttribute('r', '4');
    center.setAttribute('fill', '#FACC15');
    g.appendChild(center);
    layer.appendChild(g);
  }
}

function sendToHost(action, payload = {}) {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    state.pendingRequests.set(requestId, resolve);
    window.chrome.webview.postMessage({ requestId, action, ...payload });
  });
}

window.chrome?.webview?.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg?.type === 'reset_kiosk') {
    if (msg.reason === 'suspended') {
      showSuspendedView(msg.suspension || {});
      loadBootstrap();
    } else if (msg.reason === 'schedule') {
      forcedSuspendedView = false;
      resetToBatches();
      syncScheduleLockState();
      loadBootstrap();
    } else {
      forcedSuspendedView = false;
      resetToBatches();
      character3d.resetIntro();
      loadBootstrap();
    }
    return;
  }
  if (msg?.type === 'lock_countdown') {
    if (els.lockCountdown) {
      if (typeof msg.seconds === 'number' && msg.seconds >= 0) {
        els.lockCountdown.textContent = msg.seconds === 0
          ? 'Shutting down...'
          : `Auto-shutdown in ${msg.seconds}s`;
      } else {
        els.lockCountdown.textContent = '';
      }
    }
    return;
  }
  if (msg?.type === 'network_online') {
    if (!activeScheduleLock && !activeUpdateLock && (state.batches.length === 0 || !els.viewLoading.classList.contains('hidden'))) {
      loadBootstrap();
    }
    return;
  }
  const resolver = state.pendingRequests.get(msg?.requestId);
  if (resolver) {
    state.pendingRequests.delete(msg.requestId);
    resolver(msg);
  }
});

window.addEventListener('online', () => {
  if (!activeScheduleLock && !activeUpdateLock && (state.batches.length === 0 || !els.viewLoading.classList.contains('hidden'))) {
    loadBootstrap();
  }
});

function showError(message) {
  if (!message) {
    els.alert.classList.add('hidden');
    els.alert.textContent = '';
    return;
  }
  els.alert.textContent = message;
  els.alert.classList.remove('hidden');
}

function showView(viewName) {
  els.viewLoading.classList.toggle('hidden', viewName !== 'loading');
  els.viewBatches.classList.toggle('hidden', viewName !== 'batches');
  els.viewStudents.classList.toggle('hidden', viewName !== 'students');
  els.viewPassword.classList.toggle('hidden', viewName !== 'password');
  els.viewSuspended?.classList.toggle('hidden', viewName !== 'suspended');
  els.loginCard?.classList.toggle('suspended-mode', viewName === 'suspended');
}

function showSuspendedView(suspInfo) {
  forcedSuspendedView = true;
  const studentName = suspInfo?.student_name || suspInfo?.full_name || 'Student Account';
  const roll = suspInfo?.roll_no ? ` (${suspInfo.roll_no})` : '';
  const untilMsg = suspInfo?.is_suspended_indefinitely
    ? 'Suspended until lifted by the lab administrator.'
    : suspInfo?.suspended_until
      ? `Suspended until ${new Date(suspInfo.suspended_until).toLocaleString()}`
      : 'Suspended by lab administrator.';
  const reasonText = suspInfo?.suspension_reason
    ? `Reason: ${suspInfo.suspension_reason}`
    : 'Please contact your lab administrator for assistance.';

  if (els.suspendedStudentName) els.suspendedStudentName.textContent = `${studentName}${roll}`;
  if (els.suspendedUntilText) els.suspendedUntilText.textContent = untilMsg;
  if (els.suspendedReasonText) els.suspendedReasonText.textContent = reasonText;

  els.title.textContent = 'Account Suspended';
  els.subtitle.textContent = 'Access to this workstation is restricted.';
  showError('');
  showView('suspended');
  character3d.playSuspended();
}

function resetToBatches() {
  forcedSuspendedView = false;
  state.selectedBatch = null;
  state.selectedStudent = null;
  els.batchSearch.value = '';
  els.studentSearch.value = '';
  els.passwordInput.value = '';
  els.confirmInput.value = '';
  els.submitBtn.disabled = false;
  showError('');
  els.title.textContent = 'Welcome back, friend.';
  els.subtitle.textContent = 'Select your batch to continue.';
  showView('batches');
}

function renderBatches() {
  const q = els.batchSearch.value.trim().toLowerCase();
  const filtered = state.batches.filter((b) => b.name.toLowerCase().includes(q));
  els.batchList.innerHTML = '';

  if (filtered.length === 0) {
    els.batchList.innerHTML = '<p class="list-item-sub">No matching batches found.</p>';
    return;
  }

  for (const batch of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-item';
    btn.innerHTML = `
      <div>
        <div class="list-item-title">${escapeHtml(batch.name)}</div>
        <div class="list-item-sub">${batch.students.length} students</div>
      </div>
      <span class="list-item-sub">&rarr;</span>
    `;
    btn.addEventListener('click', () => selectBatch(batch));
    els.batchList.appendChild(btn);
  }
}

function selectBatch(batch) {
  state.selectedBatch = batch;
  els.selectedBatchPill.textContent = batch.name;
  els.studentSearch.value = '';
  els.title.textContent = 'Select your name';
  els.subtitle.textContent = `Batch: ${batch.name}`;
  showError('');
  renderStudents();
  showView('students');
}

function renderStudents() {
  const q = els.studentSearch.value.trim().toLowerCase();
  const students = (state.selectedBatch?.students ?? []).filter(
    (s) => s.full_name.toLowerCase().includes(q) || s.roll_no.toLowerCase().includes(q)
  );
  els.studentList.innerHTML = '';

  if (students.length === 0) {
    els.studentList.innerHTML = '<p class="list-item-sub">No matching students found.</p>';
    return;
  }

  for (const student of students) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = student.is_suspended ? 'list-item suspended' : 'list-item';
    const badge = student.is_suspended
      ? '<span class="badge-suspended">Suspended</span>'
      : student.has_password
      ? ''
      : '<span class="badge-new">New password</span>';
    btn.innerHTML = `
      <div>
        <div class="list-item-title">${escapeHtml(student.full_name)}</div>
        <div class="list-item-sub">ID: ${escapeHtml(student.roll_no)}</div>
      </div>
      ${badge}
    `;
    btn.addEventListener('click', () => selectStudent(student));
    els.studentList.appendChild(btn);
  }
}

function selectStudent(student) {
  if (student.is_suspended) {
    showSuspendedView({
      student_name: student.full_name,
      roll_no: student.roll_no,
      is_suspended_indefinitely: student.is_suspended_indefinitely,
      suspended_until: student.suspended_until,
      suspension_reason: student.suspension_reason,
    });
    return;
  }

  state.selectedStudent = student;
  els.selectedStudentPill.textContent = `${student.full_name} (${student.roll_no})`;
  els.passwordInput.value = '';
  els.confirmInput.value = '';
  els.passwordInput.type = 'password';
  els.confirmInput.type = 'password';
  showError('');

  if (student.has_password) {
    els.title.textContent = 'Welcome back, friend.';
    els.subtitle.textContent = 'Sign in to continue.';
    els.passwordLabel.textContent = 'Password';
    els.passwordInput.placeholder = 'Enter your password';
    els.confirmBlock.classList.add('hidden');
    els.confirmInput.required = false;
    els.submitBtn.textContent = 'Sign in';
  } else {
    els.title.textContent = 'Create your password';
    els.subtitle.textContent = 'First-time setup for your lab account.';
    els.passwordLabel.textContent = 'New Password (min 4 characters)';
    els.passwordInput.placeholder = 'Create a password';
    els.confirmBlock.classList.remove('hidden');
    els.confirmInput.required = true;
    els.submitBtn.textContent = 'Create Password & Sign in';
  }

  showView('password');
  els.passwordInput.focus();
}

async function loadBootstrap() {
  if (state.bootstrapLoading) return;
  if (state.bootstrapTimer) {
    clearTimeout(state.bootstrapTimer);
    state.bootstrapTimer = null;
  }

  state.bootstrapLoading = true;
  const preserveOverlay =
    forcedSuspendedView || Boolean(activeScheduleLock) || Boolean(activeUpdateLock);
  if (!preserveOverlay) {
    showView('loading');
    els.loadingText.textContent = 'Connecting to lab server...';
    els.retryBtn.classList.add('hidden');
  }

  try {
    const resp = await sendToHost('bootstrap');
    if (!resp.success || !resp.data) {
      els.connDot.className = 'status-dot offline';
      if (!forcedSuspendedView && !activeScheduleLock && !activeUpdateLock) {
        els.loadingText.textContent = resp.error || 'Waiting for server connection...';
        els.retryBtn.classList.remove('hidden');
      }
      state.bootstrapTimer = setTimeout(loadBootstrap, 4000);
      return;
    }

    els.connDot.className = 'status-dot online';
    els.pcLabel.textContent = resp.data.computer?.pc_name ?? 'LAB-PC';
    state.batches = resp.data.batches ?? [];
    if (!forcedSuspendedView && !activeScheduleLock && !activeUpdateLock) {
      resetToBatches();
    }
    renderBatches();
    syncScheduleLockState();
  } finally {
    state.bootstrapLoading = false;
  }
}

let activeScheduleLock = null;
let activeUpdateLock = null;

function applyLockViews() {
  const viewSched = document.getElementById('view-schedule-lock');
  const viewUpd = document.getElementById('view-update-lock');
  if (!viewSched || !viewUpd) return;

  if (activeUpdateLock && activeUpdateLock.required) {
    forcedSuspendedView = false;
    els.loginCard?.classList.remove('suspended-mode');
    document.getElementById('update-lock-title').textContent = 'System Update In Progress';
    document.getElementById('update-lock-version').textContent =
      `v${activeUpdateLock.current_version || '1.0.0'} → ${activeUpdateLock.target_version || 'latest'}`;
    document.getElementById('update-lock-status').textContent =
      activeUpdateLock.message || 'Downloading and applying mandatory update...';
    const errEl = document.getElementById('update-lock-error');
    if (activeUpdateLock.error) {
      errEl.textContent = activeUpdateLock.error;
      errEl.classList.remove('hidden');
    } else {
      errEl.classList.add('hidden');
    }

    [els.viewLoading, els.viewBatches, els.viewStudents, els.viewPassword, els.viewSuspended, viewSched].forEach((el) =>
      el?.classList.add('hidden')
    );
    els.title.textContent = 'Update Required';
    els.subtitle.textContent = 'Complete this update to continue.';
    showError('');
    viewUpd.classList.remove('hidden');
    return;
  }

  viewUpd.classList.add('hidden');

  if (activeScheduleLock) {
    forcedSuspendedView = false;
    els.loginCard?.classList.remove('suspended-mode');
    document.getElementById('sched-lock-title').textContent = activeScheduleLock.title || 'Scheduled Lock';
    document.getElementById('sched-lock-window').textContent =
      `Locked window: ${activeScheduleLock.start_time} – ${activeScheduleLock.end_time}`;
    [els.viewLoading, els.viewBatches, els.viewStudents, els.viewPassword, els.viewSuspended].forEach((el) =>
      el?.classList.add('hidden')
    );
    els.title.textContent = 'Lab Locked';
    els.subtitle.textContent = 'Scheduled computer lock is active.';
    showError('');
    viewSched.classList.remove('hidden');
  } else {
    viewSched.classList.add('hidden');
  }
}

function applyScheduleLockUi(lockInfo) {
  const wasSchedLocked = Boolean(activeScheduleLock);
  const wasLocked = Boolean(activeScheduleLock || (activeUpdateLock && activeUpdateLock.required));
  activeScheduleLock = lockInfo || null;
  applyLockViews();
  const isSchedNow = Boolean(activeScheduleLock) && !(activeUpdateLock && activeUpdateLock.required);
  if (!wasSchedLocked && isSchedNow) {
    character3d.playScheduleLock();
  } else if (wasLocked && !activeScheduleLock && !(activeUpdateLock && activeUpdateLock.required) && !forcedSuspendedView) {
    resetToBatches();
    renderBatches();
    character3d.resetIntro();
  }
}

function applyUpdateLockUi(updateInfo) {
  const wasUpdateRequired = Boolean(activeUpdateLock && activeUpdateLock.required);
  const wasLocked = Boolean(activeScheduleLock || wasUpdateRequired);
  activeUpdateLock = updateInfo || null;
  applyLockViews();
  const isUpdateRequiredNow = Boolean(activeUpdateLock && activeUpdateLock.required);
  if (wasUpdateRequired && !isUpdateRequiredNow && activeScheduleLock) {
    character3d.playScheduleLock();
  } else if (wasLocked && !activeScheduleLock && !isUpdateRequiredNow && !forcedSuspendedView) {
    resetToBatches();
    renderBatches();
    character3d.resetIntro();
  }
}

async function syncScheduleLockState() {
  const wasSchedLocked = Boolean(activeScheduleLock);
  const resp = await sendToHost('get_session_state');
  if (resp?.success && resp.data) {
    activeScheduleLock = resp.data.active_schedule_lock ?? null;
    activeUpdateLock = resp.data.active_update ?? null;
    applyLockViews();
    const isSchedNow = Boolean(activeScheduleLock) && !(activeUpdateLock && activeUpdateLock.required);
    if (!wasSchedLocked && isSchedNow) {
      character3d.playScheduleLock();
    }
  }
}

window.chrome?.webview?.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg?.type === 'schedule_lock') {
    applyScheduleLockUi(msg.lock ?? null);
  } else if (msg?.type === 'update_lock') {
    applyUpdateLockUi(msg.update ?? null);
  }
});

function wirePasswordToggle(btnId, inputEl) {
  document.getElementById(btnId)?.addEventListener('click', () => {
    inputEl.type = inputEl.type === 'password' ? 'text' : 'password';
  });
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

renderDaisies();
const character3d = new KioskCharacterController(
  document.getElementById('character-canvas'),
  document.getElementById('login-card'),
  document.getElementById('fallback-mascot')
);
character3d.start();

// Trigger "close eyes using hands" whenever a password field is focused
for (const pwInput of [els.passwordInput, els.confirmInput]) {
  pwInput.addEventListener('focus', () => character3d.setCoveringEyes(true));
  pwInput.addEventListener('blur', () => {
    setTimeout(() => {
      const active = document.activeElement;
      if (active !== els.passwordInput && active !== els.confirmInput) {
        character3d.setCoveringEyes(false);
      }
    }, 50);
  });
}

wirePasswordToggle('toggle-pw-1', els.passwordInput);
wirePasswordToggle('toggle-pw-2', els.confirmInput);

els.batchSearch.addEventListener('input', renderBatches);
els.studentSearch.addEventListener('input', renderStudents);
document.getElementById('back-to-batches')?.addEventListener('click', resetToBatches);
els.suspendedBackBtn?.addEventListener('click', () => {
  forcedSuspendedView = false;
  resetToBatches();
  renderBatches();
  character3d.dismissGuardAndReturnToLogin();
});
document.getElementById('back-to-students')?.addEventListener('click', () => {
  showError('');
  showView('students');
});
els.retryBtn.addEventListener('click', loadBootstrap);

els.viewPassword.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedStudent) return;

  const password = els.passwordInput.value;
  if (!state.selectedStudent.has_password) {
    if (password.length < MIN_PASSWORD_LENGTH) {
      showError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== els.confirmInput.value) {
      showError('Passwords do not match.');
      return;
    }
  }

  els.submitBtn.disabled = true;
  showError('');
  const action = state.selectedStudent.has_password ? 'login' : 'set_password';
  const resp = await sendToHost(action, {
    studentId: state.selectedStudent.id,
    password,
  });

  if (!resp.success) {
    els.submitBtn.disabled = false;
    showError(resp.error || 'Authentication failed.');
    character3d.playWrongPassword();
    return;
  }

  // Keep submit button locked during the post-login dance until reset_kiosk resets the form
  els.submitBtn.disabled = true;
  els.submitBtn.textContent = 'Signed in!';
  character3d.playLoginSuccess();
});

// Authorized-input-only & browser-shortcut guard on the Kiosk screen
const AUTHORIZED_INPUT_IDS = new Set([
  'batch-search',
  'student-search',
  'password-input',
  'confirm-input',
]);

document.addEventListener('keydown', (e) => {
  const key = e.key;
  if (
    key === 'F5' ||
    key === 'F11' ||
    key === 'F12' ||
    ((e.ctrlKey || e.metaKey) && ['r', 'R', 'w', 'W', 'n', 'N', 't', 'T', 'p', 'P'].includes(key)) ||
    ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'I', 'j', 'J', 'c', 'C'].includes(key))
  ) {
    e.preventDefault();
    return;
  }

  const active = document.activeElement;
  const inAuthorizedInput = active && AUTHORIZED_INPUT_IDS.has(active.id);
  const isNavKey = ['Tab', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'Shift', 'Control', 'Alt'].includes(key);
  if (!inAuthorizedInput && !isNavKey) {
    e.preventDefault();
  }
});

loadBootstrap();
