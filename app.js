/**
 * Daylight Studio — Standalone Static Frontend (app.js)
 * Ready for Firebase Hosting or GitHub Pages.
 */

const APPS_SCRIPT_URL = 'https://script.google.com/a/macros/fcpsschools.net/s/AKfycbxGbcUsiLOtSjQpQzXTpqGj62rWeyTt8hE7RSCQKMp7OoUE_kL0icI3HTKPf4Zjr_tx/exec';
const MAX_SAFE_RAW_BYTES = 35 * 1024 * 1024; // ~35 MB raw -> ~46.6 MB Base64

const state = {
  mode: 'camera',
  facingMode: 'user',
  stream: null,
  recorder: null,
  chunks: [],
  capturedBlob: null,
  capturedMime: 'video/webm',
  capturedName: '',
  capturedDurationSec: 0,
  objectUrl: '',
  countdownTimer: null,
  recordingTimer: null,
  scrollFrameId: null,
  scrollOffsetPx: 0,
  lastFrameTs: 0,
  elapsedSec: 0
};

const el = {
  modeCameraBtn: document.getElementById('modeCameraBtn'),
  modeUploadBtn: document.getElementById('modeUploadBtn'),
  cameraStage: document.getElementById('cameraStage'),
  uploadStage: document.getElementById('uploadStage'),
  cameraControlsBar: document.getElementById('cameraControlsBar'),
  livePreview: document.getElementById('livePreview'),
  playbackPreview: document.getElementById('playbackPreview'),
  cameraPlaceholder: document.getElementById('cameraPlaceholder'),
  cameraStatusText: document.getElementById('cameraStatusText'),
  enableCameraBtn: document.getElementById('enableCameraBtn'),
  flipCameraBtn: document.getElementById('flipCameraBtn'),
  countdownSelect: document.getElementById('countdownSelect'),
  maxDurationSelect: document.getElementById('maxDurationSelect'),
  recordBtn: document.getElementById('recordBtn'),
  stopBtn: document.getElementById('stopBtn'),
  retakeBtn: document.getElementById('retakeBtn'),
  countdownOverlay: document.getElementById('countdownOverlay'),
  countdownNumber: document.getElementById('countdownNumber'),
  recordingHud: document.getElementById('recordingHud'),
  recDot: document.getElementById('recDot'),
  recStateLabel: document.getElementById('recStateLabel'),
  timerReadout: document.getElementById('timerReadout'),
  progressRail: document.getElementById('progressRail'),
  progressFill: document.getElementById('progressFill'),
  teleprompterToggle: document.getElementById('teleprompterToggle'),
  teleprompterOverlay: document.getElementById('teleprompterOverlay'),
  teleprompterTrack: document.getElementById('teleprompterTrack'),
  teleprompterScript: document.getElementById('teleprompterScript'),
  teleprompterSpeed: document.getElementById('teleprompterSpeed'),
  teleprompterSize: document.getElementById('teleprompterSize'),
  speedValue: document.getElementById('speedValue'),
  sizeValue: document.getElementById('sizeValue'),
  videoFileInput: document.getElementById('videoFileInput'),
  nativeCaptureInput: document.getElementById('nativeCaptureInput'),
  chooseFileBtn: document.getElementById('chooseFileBtn'),
  nativeCameraBtn: document.getElementById('nativeCameraBtn'),
  speakerNameInput: document.getElementById('speakerNameInput'),
  videoTitleInput: document.getElementById('videoTitleInput'),
  passcodeInput: document.getElementById('passcodeInput'),
  folderOverrideInput: document.getElementById('folderOverrideInput'),
  payloadEstimate: document.getElementById('payloadEstimate'),
  submitDriveBtn: document.getElementById('submitDriveBtn'),
  downloadLocalLink: document.getElementById('downloadLocalLink'),
  statusBanner: document.getElementById('statusBanner')
};

function formatTime(totalSec) {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return m + ':' + s;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return (val >= 10 || exp === 0 ? val.toFixed(0) : val.toFixed(1)) + ' ' + units[exp];
}

function showBanner(message, type, linkUrl, linkLabel) {
  el.statusBanner.hidden = false;
  el.statusBanner.className = 'status-banner ' + (type === 'success' ? 'is-success' : type === 'error' ? 'is-error' : '');
  el.statusBanner.textContent = '';

  const textNode = document.createTextNode(message);
  el.statusBanner.appendChild(textNode);

  if (linkUrl) {
    el.statusBanner.appendChild(document.createTextNode(' '));
    const anchor = document.createElement('a');
    anchor.href = linkUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = linkLabel || linkUrl;
    el.statusBanner.appendChild(anchor);
  }
}

function clearBanner() {
  el.statusBanner.hidden = true;
  el.statusBanner.textContent = '';
}

function syncTeleprompter() {
  const enabled = el.teleprompterToggle.checked && !state.capturedBlob && state.mode === 'camera';
  el.teleprompterOverlay.hidden = !enabled;
  el.teleprompterTrack.textContent = el.teleprompterScript.value;
  el.teleprompterTrack.style.fontSize = el.teleprompterSize.value + 'px';
  el.speedValue.textContent = el.teleprompterSpeed.value;
  el.sizeValue.textContent = el.teleprompterSize.value;
}

function startTeleprompterScroll() {
  stopTeleprompterScroll();
  state.scrollOffsetPx = 0;
  state.lastFrameTs = performance.now();

  const step = (ts) => {
    const dt = (ts - state.lastFrameTs) / 1000;
    state.lastFrameTs = ts;
    const speed = Number(el.teleprompterSpeed.value) || 28;
    state.scrollOffsetPx += speed * dt;
    el.teleprompterTrack.style.transform = 'translateY(-' + state.scrollOffsetPx + 'px)';
    state.scrollFrameId = requestAnimationFrame(step);
  };

  state.scrollFrameId = requestAnimationFrame(step);
}

function stopTeleprompterScroll() {
  if (state.scrollFrameId) {
    cancelAnimationFrame(state.scrollFrameId);
    state.scrollFrameId = null;
  }
  state.scrollOffsetPx = 0;
  el.teleprompterTrack.style.transform = 'translateY(0px)';
}

function stopCameraStream() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  el.livePreview.srcObject = null;
}

async function startCamera() {
  clearBanner();
  stopCameraStream();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: true
    });
    state.stream = stream;
    el.livePreview.srcObject = stream;
    el.livePreview.classList.toggle('mirrored', state.facingMode === 'user');
    el.livePreview.hidden = false;
    el.playbackPreview.hidden = true;
    el.cameraPlaceholder.hidden = true;
    el.recordingHud.hidden = false;
    el.progressRail.hidden = false;
    el.recDot.hidden = true;
    el.recStateLabel.textContent = 'Ready';
    el.recordBtn.disabled = false;
    updateTimerDisplay(0);
    syncTeleprompter();
  } catch (err) {
    el.cameraPlaceholder.hidden = false;
    el.cameraStatusText.textContent = err && err.message ? err.message : 'Camera permission denied.';
    el.recordBtn.disabled = true;
  }
}

function updateTimerDisplay(elapsedSec) {
  const maxSec = Number(el.maxDurationSelect.value) || 120;
  el.timerReadout.textContent = formatTime(elapsedSec) + ' / ' + formatTime(maxSec);
  const pct = Math.min(100, (elapsedSec / maxSec) * 100);
  el.progressFill.style.width = pct + '%';
}

function detectMimeType() {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/mp4',
    'video/webm'
  ];
  return candidates.find((c) => window.MediaRecorder && MediaRecorder.isTypeSupported(c)) || '';
}

function beginCountdownThenRecord() {
  clearBanner();
  const countdown = Number(el.countdownSelect.value) || 0;
  if (countdown <= 0) {
    startRecording();
    return;
  }

  let remaining = countdown;
  el.recordBtn.disabled = true;
  el.countdownOverlay.hidden = false;
  el.countdownNumber.textContent = String(remaining);

  state.countdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
      el.countdownOverlay.hidden = true;
      startRecording();
    } else {
      el.countdownNumber.textContent = String(remaining);
    }
  }, 1000);
}

function startRecording() {
  if (!state.stream) return;
  state.chunks = [];
  state.elapsedSec = 0;

  const mimeType = detectMimeType();
  const options = mimeType ? { mimeType, videoBitsPerSecond: 1800000 } : { videoBitsPerSecond: 1800000 };
  const recorder = new MediaRecorder(state.stream, options);
  state.recorder = recorder;
  state.capturedMime = recorder.mimeType || mimeType || 'video/webm';

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) state.chunks.push(ev.data);
  };

  recorder.onstop = () => {
    const blob = new Blob(state.chunks, { type: state.capturedMime });
    setCapturedVideo(blob, state.capturedMime, '', state.elapsedSec);
    stopTeleprompterScroll();
  };

  recorder.start(500);
  el.recordBtn.hidden = true;
  el.stopBtn.hidden = false;
  el.recDot.hidden = false;
  el.recStateLabel.textContent = 'Recording';
  startTeleprompterScroll();

  const maxSec = Number(el.maxDurationSelect.value) || 120;
  state.recordingTimer = setInterval(() => {
    state.elapsedSec += 1;
    updateTimerDisplay(state.elapsedSec);
    if (state.elapsedSec >= maxSec) {
      stopRecording();
    }
  }, 1000);
}

function stopRecording() {
  if (state.recordingTimer) {
    clearInterval(state.recordingTimer);
    state.recordingTimer = null;
  }
  if (state.recorder && state.recorder.state !== 'inactive') {
    state.recorder.stop();
  }
  el.stopBtn.hidden = true;
  el.recDot.hidden = true;
}

function setCapturedVideo(blob, mimeType, fileName, durationSec) {
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.capturedBlob = blob;
  state.capturedMime = mimeType || blob.type || 'video/webm';
  state.capturedName = fileName;
  state.capturedDurationSec = durationSec || 0;
  state.objectUrl = URL.createObjectURL(blob);

  el.cameraStage.hidden = false;
  el.uploadStage.hidden = true;
  el.cameraControlsBar.hidden = false;
  el.livePreview.hidden = true;
  el.cameraPlaceholder.hidden = true;
  el.recordingHud.hidden = true;
  el.progressRail.hidden = true;
  el.playbackPreview.hidden = false;
  el.playbackPreview.src = state.objectUrl;
  el.retakeBtn.hidden = false;
  el.recordBtn.hidden = true;
  el.stopBtn.hidden = true;

  const estBase64 = Math.ceil(blob.size / 3) * 4;
  el.payloadEstimate.textContent = formatBytes(blob.size) + ' (~' + formatBytes(estBase64) + ' Base64)';
  el.submitDriveBtn.disabled = false;
  el.downloadLocalLink.hidden = false;
  el.downloadLocalLink.href = state.objectUrl;
  el.downloadLocalLink.download = fileName || 'studio-recording.webm';

  if (blob.size > MAX_SAFE_RAW_BYTES) {
    showBanner('Heads up: this video is larger than 35 MB and may exceed the 50 MB Google Apps Script POST ceiling once Base64-encoded.', 'error');
  }
  syncTeleprompter();
}

function resetCapture() {
  clearBanner();
  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = '';
  }
  state.capturedBlob = null;
  el.playbackPreview.pause();
  el.playbackPreview.removeAttribute('src');
  el.playbackPreview.hidden = true;
  el.retakeBtn.hidden = true;
  el.submitDriveBtn.disabled = true;
  el.downloadLocalLink.hidden = true;
  el.payloadEstimate.textContent = 'No video ready';

  if (state.mode === 'camera') {
    el.cameraStage.hidden = false;
    el.uploadStage.hidden = true;
    el.cameraControlsBar.hidden = false;
    el.recordBtn.hidden = false;
    startCamera();
  } else {
    el.cameraStage.hidden = true;
    el.uploadStage.hidden = false;
    el.cameraControlsBar.hidden = true;
    stopCameraStream();
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      if (idx === -1) return reject(new Error('Invalid Data URL encoding.'));
      resolve(res.slice(idx + 1));
    };
    reader.onerror = () => reject(new Error('Could not read video file.'));
    reader.readAsDataURL(blob);
  });
}

async function handleSubmit() {
  if (!state.capturedBlob) return;
  if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.indexOf('PASTE_YOUR_') === 0) {
    showBanner('Configure APPS_SCRIPT_URL in app.js before uploading.', 'error');
    return;
  }

  el.submitDriveBtn.disabled = true;
  el.submitDriveBtn.textContent = 'Encoding Base64...';
  clearBanner();

  try {
    const base64Data = await blobToBase64(state.capturedBlob);
    el.submitDriveBtn.textContent = 'Uploading to Google Drive...';

    const payload = {
      fileName: state.capturedName,
      mimeType: state.capturedMime.split(';')[0] || 'video/webm',
      base64Data,
      speakerName: el.speakerNameInput ? el.speakerNameInput.value.trim() : '',
      videoTitle: el.videoTitleInput ? el.videoTitleInput.value.trim() : '',
      passcode: el.passcodeInput ? el.passcodeInput.value.trim() : '',
      folderId: el.folderOverrideInput ? el.folderOverrideInput.value.trim() : '',
      durationSec: Math.round(state.capturedDurationSec)
    };

    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const data = await response.json();
    if (!data.ok) {
      throw new Error(data.message || 'Upload failed.');
    }

    if (data.fileUrl) {
      showBanner('Saved to Google Drive:', 'success', data.fileUrl, data.fileName || 'Open in Drive');
    } else {
      showBanner('Upload complete! Saved as ' + (data.fileName || 'your video') + '.', 'success');
    }
  } catch (err) {
    showBanner(err && err.message ? err.message : 'Upload failed.', 'error');
  } finally {
    el.submitDriveBtn.disabled = false;
    el.submitDriveBtn.textContent = 'Submit to Google Drive';
  }
}

el.modeCameraBtn.addEventListener('click', () => {
  state.mode = 'camera';
  el.modeCameraBtn.classList.add('is-active');
  el.modeUploadBtn.classList.remove('is-active');
  resetCapture();
});

el.modeUploadBtn.addEventListener('click', () => {
  state.mode = 'upload';
  el.modeUploadBtn.classList.add('is-active');
  el.modeCameraBtn.classList.remove('is-active');
  resetCapture();
});

el.enableCameraBtn.addEventListener('click', startCamera);
el.flipCameraBtn.addEventListener('click', () => {
  state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
  startCamera();
});
el.recordBtn.addEventListener('click', beginCountdownThenRecord);
el.stopBtn.addEventListener('click', stopRecording);
el.retakeBtn.addEventListener('click', resetCapture);
el.maxDurationSelect.addEventListener('change', () => updateTimerDisplay(state.elapsedSec));
el.teleprompterToggle.addEventListener('change', syncTeleprompter);
el.teleprompterScript.addEventListener('input', syncTeleprompter);
el.teleprompterSpeed.addEventListener('input', syncTeleprompter);
el.teleprompterSize.addEventListener('input', syncTeleprompter);

el.chooseFileBtn.addEventListener('click', () => el.videoFileInput.click());
el.nativeCameraBtn.addEventListener('click', () => el.nativeCaptureInput.click());

const handleFileSelected = (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  setCapturedVideo(file, file.type, file.name, 0);
};
el.videoFileInput.addEventListener('change', handleFileSelected);
el.nativeCaptureInput.addEventListener('change', handleFileSelected);
el.submitDriveBtn.addEventListener('click', handleSubmit);

syncTeleprompter();
