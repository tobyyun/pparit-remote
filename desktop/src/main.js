/**
 * main.js — 빠릿 데스크톱 리모트 프론트엔드
 *
 * 1. 앱 실행 시 랜덤 세션 생성 → QR 표시
 * 2. 릴레이 서버에 WebSocket 연결 (role: display)
 * 3. 폰에서 온 pr_command를 invoke("press_key")로 Rust에 전달
 *    → OS 키보드 이벤트로 주입 (포커스된 어떤 앱이든 제어)
 */
'use strict';

const invoke = window.__TAURI__.core.invoke;

const DEFAULT_SETTINGS = {
  wsUrl: 'wss://thebull.kr/pparit-ws/',
  remoteBase: 'https://thebull.kr/pparit/',
};

const PING_INTERVAL_MS = 20 * 1000;
const MAX_RETRIES = 10;

const dot = document.getElementById('dot');
const statusText = document.getElementById('status-text');
const qrEl = document.getElementById('qr');
const remoteUrlEl = document.getElementById('remote-url');
const remoteCountEl = document.getElementById('remote-count');

// ===== 설정 =====
function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('pr_settings') || '{}') };
  } catch (e) {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s) {
  localStorage.setItem('pr_settings', JSON.stringify(s));
}

let settings = loadSettings();

// ===== 세션 =====
function genSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let sessionId = null;
let remoteUrl = null;
let ws = null;
let pingTimer = null;
let retries = 0;
let generation = 0; // 재연결/새 세션 시 이전 소켓 콜백 무시용

function buildRemoteUrl() {
  const base = settings.remoteBase.replace(/\/?$/, '/');
  // m=key: 리모컨 페이지에 키패드 기본 표시 (데스크톱은 모든 키 주입 가능)
  let url = `${base}?s=${sessionId}&m=key`;
  if (settings.wsUrl !== DEFAULT_SETTINGS.wsUrl) {
    url += `&ws=${encodeURIComponent(settings.wsUrl)}`;
  }
  return url;
}

function renderQr(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  qrEl.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0 });
}

function setStatus(state, text) {
  dot.className = state;
  statusText.textContent = text;
}

function setRemoteCount(n) {
  remoteCountEl.textContent = n > 0 ? `리모컨 ${n}대 연결됨` : '';
}

// ===== WebSocket =====
function connect() {
  const myGen = ++generation;
  clearInterval(pingTimer);
  if (ws && ws.readyState <= 1) {
    try { ws.close(); } catch (e) { /* noop */ }
  }

  setStatus('', '서버 연결 중...');
  ws = new WebSocket(settings.wsUrl);
  const myWs = ws;

  myWs.onopen = () => {
    if (myGen !== generation) return;
    retries = 0;
    myWs.send(JSON.stringify({ type: 'pr_join', sessionId, role: 'display' }));
    setStatus('', '리모컨 접속 대기 중 — QR을 스캔하세요');
    pingTimer = setInterval(() => {
      if (myWs.readyState === 1) myWs.send(JSON.stringify({ type: 'pr_ping' }));
    }, PING_INTERVAL_MS);
  };

  myWs.onmessage = (e) => {
    if (myGen !== generation) return;
    let data;
    try { data = JSON.parse(e.data); } catch (err) { return; }
    if (!data || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'pr_command':
        invoke('press_key', { action: data.action, key: data.key || null })
          .catch((err) => console.error('press_key failed:', err));
        break;
      case 'pr_remote_connected':
      case 'pr_remote_disconnected': {
        const n = data.remoteCount || 0;
        setRemoteCount(n);
        if (n > 0) setStatus('ok', '연결됨 — 폰으로 제어하세요');
        else setStatus('', '리모컨 접속 대기 중 — QR을 스캔하세요');
        break;
      }
      case 'pr_error':
        setStatus('bad', `서버 오류: ${data.message || data.code}`);
        break;
      default:
        break;
    }
  };

  myWs.onclose = () => {
    if (myGen !== generation) return;
    clearInterval(pingTimer);
    setRemoteCount(0);
    if (retries < MAX_RETRIES) {
      retries++;
      setStatus('bad', `연결 끊김 — 재연결 중 (${retries}/${MAX_RETRIES})`);
      setTimeout(() => { if (myGen === generation) connect(); }, Math.min(1000 * Math.pow(2, retries), 15000));
    } else {
      setStatus('bad', '서버에 연결할 수 없습니다 — 설정을 확인하세요');
    }
  };
}

function newSession() {
  sessionId = genSessionId();
  remoteUrl = buildRemoteUrl();
  remoteUrlEl.value = remoteUrl;
  renderQr(remoteUrl);
  setRemoteCount(0);
  retries = 0;
  connect();
}

// ===== 접근성 권한 (macOS) =====
const axBanner = document.getElementById('ax-banner');
let axPollTimer = null;

async function checkAccessibility() {
  try {
    const ok = await invoke('check_accessibility');
    axBanner.hidden = ok;
    if (ok && axPollTimer) {
      clearInterval(axPollTimer);
      axPollTimer = null;
    }
    return ok;
  } catch (e) {
    return true; // 확인 실패 시 배너로 방해하지 않음
  }
}

document.getElementById('btn-ax-request').addEventListener('click', async () => {
  await invoke('request_accessibility').catch(() => {});
  if (!axPollTimer) axPollTimer = setInterval(checkAccessibility, 2000);
});

document.getElementById('btn-ax-open').addEventListener('click', () => {
  invoke('open_accessibility_settings').catch(() => {});
  if (!axPollTimer) axPollTimer = setInterval(checkAccessibility, 2000);
});

// ===== UI =====
document.getElementById('btn-new').addEventListener('click', newSession);

document.getElementById('btn-copy').addEventListener('click', () => {
  remoteUrlEl.select();
  navigator.clipboard.writeText(remoteUrl || '').catch(() => {});
});

const settingsEl = document.getElementById('settings');
const inWs = document.getElementById('in-ws');
const inRemote = document.getElementById('in-remote');

document.getElementById('btn-settings').addEventListener('click', () => {
  settingsEl.hidden = !settingsEl.hidden;
  if (!settingsEl.hidden) {
    inWs.value = settings.wsUrl;
    inRemote.value = settings.remoteBase;
  }
});

document.getElementById('btn-save').addEventListener('click', () => {
  const wsUrl = inWs.value.trim() || DEFAULT_SETTINGS.wsUrl;
  const remoteBase = inRemote.value.trim() || DEFAULT_SETTINGS.remoteBase;
  if (!/^wss?:\/\//.test(wsUrl)) {
    setStatus('bad', 'WebSocket 주소는 ws:// 또는 wss://로 시작해야 합니다');
    return;
  }
  settings = { wsUrl, remoteBase };
  saveSettings(settings);
  settingsEl.hidden = true;
  newSession(); // 새 주소로 새 세션
});

document.getElementById('btn-reset-settings').addEventListener('click', () => {
  inWs.value = DEFAULT_SETTINGS.wsUrl;
  inRemote.value = DEFAULT_SETTINGS.remoteBase;
});

// ===== 시작 =====
checkAccessibility();
newSession();
