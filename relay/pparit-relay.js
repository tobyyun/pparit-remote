#!/usr/bin/env node
/**
 * pparit-relay.js — 빠릿 폰 리모콘 WebSocket 릴레이 서버
 *
 * 역할: 크롬 익스텐션(display)과 스마트폰 리모컨 페이지(remote) 사이의
 * 메시지를 세션 단위로 중계한다. 상태는 저장하지 않는 순수 릴레이.
 *
 * 실행: node pparit-relay.js  (기본 포트 3002, PR_PORT 환경변수로 변경)
 * 프록시 예시(Apache): wss://example.com/pparit-ws/ → ws://127.0.0.1:3002
 */
'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = parseInt(process.env.PR_PORT, 10) || 3002;
const MAX_REMOTES_PER_SESSION = 5;
const MAX_MESSAGE_BYTES = 2048;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000; // 6시간
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;

// sessionId -> { display: ws|null, remotes: Set<ws>, createdAt: number }
const sessions = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, sessions: sessions.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(obj));
  }
}

function sendError(ws, code, message) {
  send(ws, { type: 'pr_error', code, message });
}

function getSession(id) {
  return sessions.get(id) || null;
}

function remoteCount(session) {
  return session ? session.remotes.size : 0;
}

function handleJoin(ws, data) {
  const { sessionId, role } = data;
  if (!SESSION_ID_RE.test(String(sessionId || ''))) {
    sendError(ws, 'bad_session', 'Invalid session id');
    ws.close();
    return;
  }
  if (role !== 'display' && role !== 'remote') {
    sendError(ws, 'bad_role', 'Role must be display or remote');
    ws.close();
    return;
  }

  if (role === 'display') {
    let session = getSession(sessionId);
    if (!session) {
      session = { display: null, remotes: new Set(), createdAt: Date.now() };
      sessions.set(sessionId, session);
    }
    // 재접속 시 기존 display 교체
    if (session.display && session.display !== ws) {
      try { session.display.close(); } catch (e) { /* noop */ }
    }
    session.display = ws;
    ws.prSessionId = sessionId;
    ws.prRole = 'display';
    send(ws, { type: 'pr_joined', role, remoteCount: remoteCount(session) });
    session.remotes.forEach((r) => send(r, { type: 'pr_display_connected' }));
    console.log(`[PR] display joined ${sessionId}`);
    return;
  }

  // role === 'remote'
  const session = getSession(sessionId);
  if (!session) {
    sendError(ws, 'no_session', 'Session not found. Open the extension first.');
    ws.close();
    return;
  }
  if (session.remotes.size >= MAX_REMOTES_PER_SESSION) {
    sendError(ws, 'session_full', 'Too many remotes for this session');
    ws.close();
    return;
  }
  session.remotes.add(ws);
  ws.prSessionId = sessionId;
  ws.prRole = 'remote';
  send(ws, {
    type: 'pr_joined',
    role,
    displayConnected: !!(session.display && session.display.readyState === 1),
  });
  send(session.display, { type: 'pr_remote_connected', remoteCount: remoteCount(session) });
  console.log(`[PR] remote joined ${sessionId} (${remoteCount(session)})`);
}

function handleRelay(ws, data) {
  const session = getSession(ws.prSessionId);
  if (!session) return;

  if (ws.prRole === 'remote') {
    // 리모컨 → 디스플레이 (명령)
    send(session.display, data);
  } else {
    // 디스플레이 → 모든 리모컨 (상태 공유)
    session.remotes.forEach((r) => send(r, data));
  }
}

function cleanup(ws) {
  const session = getSession(ws.prSessionId);
  if (!session) return;

  if (ws.prRole === 'display' && session.display === ws) {
    session.display = null;
    session.remotes.forEach((r) => send(r, { type: 'pr_display_disconnected' }));
    console.log(`[PR] display left ${ws.prSessionId}`);
  } else if (ws.prRole === 'remote' && session.remotes.delete(ws)) {
    send(session.display, {
      type: 'pr_remote_disconnected',
      remoteCount: remoteCount(session),
    });
    console.log(`[PR] remote left ${ws.prSessionId} (${remoteCount(session)})`);
  }

  // 빈 세션 제거
  if (!session.display && session.remotes.size === 0) {
    sessions.delete(ws.prSessionId);
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }
    if (!data || typeof data.type !== 'string' || !data.type.startsWith('pr_')) return;

    if (data.type === 'pr_join') {
      handleJoin(ws, data);
      return;
    }
    if (data.type === 'pr_ping') {
      send(ws, { type: 'pr_pong' });
      return;
    }
    if (!ws.prSessionId) return; // join 전 메시지는 무시
    handleRelay(ws, data);
  });

  ws.on('close', () => cleanup(ws));
  ws.on('error', () => cleanup(ws));
});

// 죽은 연결 정리 + 만료 세션 청소
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) { ws.terminate(); return; }
    ws.isAlive = false;
    ws.ping();
  });
  const now = Date.now();
  sessions.forEach((session, id) => {
    if (now - session.createdAt > SESSION_TTL_MS) {
      if (session.display) { try { session.display.close(); } catch (e) { /* noop */ } }
      session.remotes.forEach((r) => { try { r.close(); } catch (e) { /* noop */ } });
      sessions.delete(id);
      console.log(`[PR] session expired ${id}`);
    }
  });
}, HEARTBEAT_INTERVAL_MS);

server.listen(PORT, () => {
  console.log(`[PR] pparit-relay listening on :${PORT}`);
});
