/**
 * background.js — 세션/WebSocket 관리 (MV3 service worker)
 *
 * 팝업에서 '리모트 만들기'를 누르면:
 *  1. 활성 탭에 content script 주입 (activeTab 권한)
 *  2. 릴레이 서버에 WebSocket 연결 후 pr_join (role: display)
 *  3. 리모컨에서 온 pr_command를 탭의 content script로 전달
 */
'use strict';

const DEFAULT_SETTINGS = {
  wsUrl: 'wss://thebull.kr/pparit-ws/',
  remoteBase: 'https://thebull.kr/pparit/',
};

const PING_INTERVAL_MS = 20 * 1000; // WS keepalive + service worker 수명 연장

// 현재 세션 (한 번에 하나만)
let session = null; // { sessionId, tabId, ws, remoteCount, status, remoteUrl, pingTimer }

function getSettings() {
  return chrome.storage.sync.get(DEFAULT_SETTINGS);
}

function genSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function statusPayload() {
  if (!session) return { active: false };
  return {
    active: true,
    status: session.status,
    sessionId: session.sessionId,
    remoteUrl: session.remoteUrl,
    remoteCount: session.remoteCount,
    tabId: session.tabId,
  };
}

function broadcastStatus() {
  // 팝업이 닫혀 있으면 수신자가 없어 에러가 나므로 무시
  chrome.runtime.sendMessage({ evt: 'pr_status', ...statusPayload() }).catch(() => {});
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) chrome.action.setBadgeBackgroundColor({ color });
}

async function startSession(tabId) {
  if (session) stopSession();

  const settings = await getSettings();
  const sessionId = genSessionId();

  // 리모컨 URL 구성 (셀프호스팅 대비 ws 주소도 함께 전달)
  const base = settings.remoteBase.replace(/\/?$/, '/');
  let remoteUrl = `${base}?s=${sessionId}`;
  if (settings.wsUrl !== DEFAULT_SETTINGS.wsUrl) {
    remoteUrl += `&ws=${encodeURIComponent(settings.wsUrl)}`;
  }

  // content script 주입 (이미 주입돼 있으면 내부 가드로 무시됨)
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['content.js'],
  });

  session = {
    sessionId,
    tabId,
    ws: null,
    remoteCount: 0,
    status: 'connecting',
    remoteUrl,
    pingTimer: null,
  };

  connectWs(settings.wsUrl);
  return statusPayload();
}

function connectWs(wsUrl) {
  if (!session) return;
  const mySession = session;
  const ws = new WebSocket(wsUrl);
  mySession.ws = ws;

  ws.onopen = () => {
    if (session !== mySession) return;
    ws.send(JSON.stringify({
      type: 'pr_join',
      sessionId: mySession.sessionId,
      role: 'display',
    }));
    mySession.status = 'waiting'; // 리모컨 접속 대기
    setBadge('ON', '#f59e0b');
    broadcastStatus();
    mySession.pingTimer = setInterval(() => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pr_ping' }));
    }, PING_INTERVAL_MS);
  };

  ws.onmessage = (e) => {
    if (session !== mySession) return;
    let data;
    try { data = JSON.parse(e.data); } catch (err) { return; }
    if (!data || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'pr_command':
        chrome.tabs.sendMessage(mySession.tabId, {
          type: 'pr_key',
          action: data.action,
          key: data.key, // action === 'key'일 때 범용 키 이름
        }).catch(() => {});
        break;
      case 'pr_remote_connected':
      case 'pr_remote_disconnected':
        mySession.remoteCount = data.remoteCount || 0;
        mySession.status = mySession.remoteCount > 0 ? 'paired' : 'waiting';
        setBadge(
          mySession.remoteCount > 0 ? String(mySession.remoteCount) : 'ON',
          mySession.remoteCount > 0 ? '#10b981' : '#f59e0b'
        );
        broadcastStatus();
        break;
      case 'pr_error':
        mySession.status = 'error';
        broadcastStatus();
        break;
      default:
        break;
    }
  };

  ws.onclose = () => {
    if (session !== mySession) return;
    clearInterval(mySession.pingTimer);
    session = null;
    setBadge('');
    broadcastStatus();
  };

  ws.onerror = () => {
    // onclose가 이어서 호출되므로 별도 처리 없음
  };
}

function stopSession() {
  if (!session) return;
  const s = session;
  session = null; // onclose 핸들러가 무시하도록 먼저 비움
  clearInterval(s.pingTimer);
  if (s.ws && s.ws.readyState <= 1) {
    try { s.ws.close(); } catch (e) { /* noop */ }
  }
  setBadge('');
  broadcastStatus();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.cmd) return false;

  if (msg.cmd === 'pr_start') {
    startSession(msg.tabId)
      .then((payload) => sendResponse({ ok: true, ...payload }))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true; // async
  }
  if (msg.cmd === 'pr_stop') {
    stopSession();
    sendResponse({ ok: true });
    return false;
  }
  if (msg.cmd === 'pr_status') {
    sendResponse(statusPayload());
    return false;
  }
  return false;
});

// 세션 탭이 닫히면 세션도 종료
chrome.tabs.onRemoved.addListener((tabId) => {
  if (session && session.tabId === tabId) stopSession();
});
