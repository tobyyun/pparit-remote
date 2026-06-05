/**
 * options.js — 릴레이 서버 / 리모컨 페이지 주소 설정
 */
'use strict';

const DEFAULT_SETTINGS = {
  wsUrl: 'wss://thebull.kr/pparit-ws/',
  remoteBase: 'https://thebull.kr/pparit/',
};

const wsUrlEl = document.getElementById('wsUrl');
const remoteBaseEl = document.getElementById('remoteBase');
const savedEl = document.getElementById('saved');

function load() {
  chrome.storage.sync.get(DEFAULT_SETTINGS).then((st) => {
    wsUrlEl.value = st.wsUrl;
    remoteBaseEl.value = st.remoteBase;
  });
}

function flashSaved() {
  savedEl.hidden = false;
  setTimeout(() => { savedEl.hidden = true; }, 1500);
}

document.getElementById('btn-save').addEventListener('click', async () => {
  const wsUrl = wsUrlEl.value.trim() || DEFAULT_SETTINGS.wsUrl;
  const remoteBase = remoteBaseEl.value.trim() || DEFAULT_SETTINGS.remoteBase;
  if (!/^wss?:\/\//.test(wsUrl)) {
    alert('WebSocket 주소는 ws:// 또는 wss:// 로 시작해야 합니다.');
    return;
  }
  if (!/^https?:\/\//.test(remoteBase)) {
    alert('리모컨 페이지 주소는 http(s):// 로 시작해야 합니다.');
    return;
  }
  await chrome.storage.sync.set({ wsUrl, remoteBase });
  flashSaved();
});

document.getElementById('btn-reset').addEventListener('click', async () => {
  await chrome.storage.sync.set(DEFAULT_SETTINGS);
  load();
  flashSaved();
});

load();
