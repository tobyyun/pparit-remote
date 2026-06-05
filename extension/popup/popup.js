/**
 * popup.js — 팝업 UI: 세션 시작/종료, QR 표시, 연결 상태 표시
 */
'use strict';

const viewIdle = document.getElementById('view-idle');
const viewActive = document.getElementById('view-active');
const viewError = document.getElementById('view-error');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const qrEl = document.getElementById('qr');
const remoteUrlEl = document.getElementById('remote-url');
const errorText = document.getElementById('error-text');

function showView(view) {
  [viewIdle, viewActive, viewError].forEach((v) => { v.hidden = v !== view; });
}

function renderQr(url) {
  // qrcode-generator: typeNumber 0 = 자동, 오류정정 레벨 M
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  qrEl.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0 });
}

function renderStatus(payload) {
  if (!payload.active) {
    showView(viewIdle);
    return;
  }
  showView(viewActive);
  remoteUrlEl.value = payload.remoteUrl || '';
  if (payload.remoteUrl && !qrEl.dataset.url) {
    renderQr(payload.remoteUrl);
    qrEl.dataset.url = payload.remoteUrl;
  }
  const paired = payload.status === 'paired';
  statusDot.classList.toggle('paired', paired);
  if (payload.status === 'connecting') {
    statusText.textContent = '서버 연결 중...';
  } else if (paired) {
    statusText.textContent = `리모컨 연결됨 (${payload.remoteCount}대)`;
  } else if (payload.status === 'error') {
    statusText.textContent = '서버 오류 — 세션을 다시 만들어주세요';
  } else {
    statusText.textContent = '리모컨 접속 대기 중...';
  }
}

function showError(message) {
  errorText.textContent = message;
  showView(viewError);
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    showError('활성 탭을 찾을 수 없습니다.');
    return;
  }
  // chrome:// 등 주입 불가 페이지 사전 안내
  if (!/^(https?|file):/.test(tab.url || '')) {
    showError('이 페이지에서는 사용할 수 없습니다.\n슬라이드가 열린 탭에서 실행해주세요.');
    return;
  }
  const res = await chrome.runtime.sendMessage({ cmd: 'pr_start', tabId: tab.id });
  if (!res || !res.ok) {
    showError(`세션 시작 실패: ${res && res.error || '알 수 없는 오류'}`);
    return;
  }
  delete qrEl.dataset.url;
  renderStatus(res);
}

document.getElementById('btn-start').addEventListener('click', start);
document.getElementById('btn-retry').addEventListener('click', start);
document.getElementById('btn-stop').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ cmd: 'pr_stop' });
  delete qrEl.dataset.url;
  showView(viewIdle);
});

// 백그라운드의 상태 변경 실시간 반영
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.evt === 'pr_status') renderStatus(msg);
});

// 팝업 열릴 때 현재 상태 조회
chrome.runtime.sendMessage({ cmd: 'pr_status' }).then(renderStatus).catch(() => {
  showView(viewIdle);
});
