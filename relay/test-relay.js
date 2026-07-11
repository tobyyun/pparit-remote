#!/usr/bin/env node
/**
 * test-relay.js — 릴레이 서버 통합 테스트
 *
 * 릴레이를 자식 프로세스로 띄우고 가짜 display/remote 클라이언트로
 * 조인, 명령 중계(키패드 key 필드 포함), 연결 상태 알림을 검증한다.
 *
 * 실행: node test-relay.js  (또는 npm test)
 */
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const PORT = 3999;
const URL = `ws://127.0.0.1:${PORT}`;
let failures = 0;

function assert(cond, label) {
  if (cond) {
    console.log(`  ok - ${label}`);
  } else {
    failures++;
    console.error(`  FAIL - ${label}`);
  }
}

function once(ws, type, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), timeoutMs);
    function onMsg(raw) {
      const data = JSON.parse(raw.toString());
      if (data.type === type) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(data);
      }
    }
    ws.on('message', onMsg);
  });
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

async function main() {
  const relay = spawn(process.execPath, [path.join(__dirname, 'pparit-relay.js')], {
    env: { ...process.env, PR_PORT: String(PORT) },
    stdio: 'ignore',
  });
  await new Promise((r) => setTimeout(r, 400)); // 서버 기동 대기

  try {
    const sid = 'test-session-01';

    console.log('# display 조인');
    const display = await connect();
    const joinedP = once(display, 'pr_joined');
    display.send(JSON.stringify({ type: 'pr_join', sessionId: sid, role: 'display' }));
    const joined = await joinedP;
    assert(joined.role === 'display', 'display pr_joined');
    assert(joined.remoteCount === 0, 'remoteCount 0');

    console.log('# remote 조인 → display에 알림');
    const notifyP = once(display, 'pr_remote_connected');
    const remote = await connect();
    const rJoinedP = once(remote, 'pr_joined');
    remote.send(JSON.stringify({ type: 'pr_join', sessionId: sid, role: 'remote' }));
    const rJoined = await rJoinedP;
    assert(rJoined.displayConnected === true, 'remote가 display 접속 상태 확인');
    const notify = await notifyP;
    assert(notify.remoteCount === 1, 'display가 pr_remote_connected 수신');

    console.log('# 기본 명령 중계 (next)');
    const cmdP = once(display, 'pr_command');
    remote.send(JSON.stringify({ type: 'pr_command', sessionId: sid, action: 'next' }));
    const cmd = await cmdP;
    assert(cmd.action === 'next', 'pr_command action=next 중계');

    console.log('# 키패드 명령 중계 (action=key, key=ArrowUp)');
    const keyP = once(display, 'pr_command');
    remote.send(JSON.stringify({ type: 'pr_command', sessionId: sid, action: 'key', key: 'ArrowUp' }));
    const keyCmd = await keyP;
    assert(keyCmd.action === 'key' && keyCmd.key === 'ArrowUp', 'key 필드 그대로 통과');

    console.log('# 숫자 키 중계 (key=7)');
    const digitP = once(display, 'pr_command');
    remote.send(JSON.stringify({ type: 'pr_command', sessionId: sid, action: 'key', key: '7' }));
    const digit = await digitP;
    assert(digit.key === '7', '숫자 키 통과');

    console.log('# 없는 세션에 remote 조인 → 오류');
    const orphan = await connect();
    const errP = once(orphan, 'pr_error');
    orphan.send(JSON.stringify({ type: 'pr_join', sessionId: 'no-such-session1', role: 'remote' }));
    const err = await errP;
    assert(err.code === 'no_session', 'no_session 오류');

    console.log('# remote 종료 → display에 알림');
    const discP = once(display, 'pr_remote_disconnected');
    remote.close();
    const disc = await discP;
    assert(disc.remoteCount === 0, 'pr_remote_disconnected 수신');

    display.close();
  } catch (e) {
    failures++;
    console.error('FAIL -', e.message);
  } finally {
    relay.kill();
  }

  console.log(failures === 0 ? '\n모든 테스트 통과' : `\n실패 ${failures}건`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
