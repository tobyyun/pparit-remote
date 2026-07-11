/**
 * content.js — 리모컨 명령을 키보드 이벤트로 변환해 페이지에 주입
 *
 * background.js가 chrome.scripting.executeScript(allFrames: true)로 주입.
 * 같은 탭의 모든 프레임에서 실행되므로, 프레임별로 자신이 처리할지 판단한다.
 */
'use strict';

(() => {
  if (window.__prRemoteInjected) return;
  window.__prRemoteInjected = true;

  const KEYS = {
    next:  { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    prev:  { key: 'ArrowLeft',  code: 'ArrowLeft',  keyCode: 37 },
    first: { key: 'Home',       code: 'Home',       keyCode: 36 },
    last:  { key: 'End',        code: 'End',        keyCode: 35 },
    blank: { key: 'b',          code: 'KeyB',       keyCode: 66 },
  };

  // 키패드(action: 'key')에서 허용하는 범용 키 화이트리스트
  const GENERIC_KEYS = {
    ArrowUp:    { key: 'ArrowUp',    code: 'ArrowUp',    keyCode: 38 },
    ArrowDown:  { key: 'ArrowDown',  code: 'ArrowDown',  keyCode: 40 },
    ArrowLeft:  { key: 'ArrowLeft',  code: 'ArrowLeft',  keyCode: 37 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    Enter:      { key: 'Enter',      code: 'Enter',      keyCode: 13 },
    Escape:     { key: 'Escape',     code: 'Escape',     keyCode: 27 },
    '0': { key: '0', code: 'Digit0', keyCode: 48 },
    '1': { key: '1', code: 'Digit1', keyCode: 49 },
    '2': { key: '2', code: 'Digit2', keyCode: 50 },
    '3': { key: '3', code: 'Digit3', keyCode: 51 },
    '4': { key: '4', code: 'Digit4', keyCode: 52 },
    '5': { key: '5', code: 'Digit5', keyCode: 53 },
    '6': { key: '6', code: 'Digit6', keyCode: 54 },
    '7': { key: '7', code: 'Digit7', keyCode: 55 },
    '8': { key: '8', code: 'Digit8', keyCode: 56 },
    '9': { key: '9', code: 'Digit9', keyCode: 57 },
  };

  const isGoogleSlides =
    location.hostname === 'docs.google.com' &&
    location.pathname.indexOf('/presentation/') !== -1;

  /**
   * 이 프레임에서 키를 주입할지 판단:
   * - 구글 슬라이드: 발표 화면 iframe(punch-present-iframe)을 "포함한" 프레임은
   *   건너뛰고, iframe 내부(또는 iframe 없이 직접 렌더링된 프레임)에서 주입
   * - 그 외 일반 페이지: 최상위 프레임에서만 주입
   */
  function shouldHandle() {
    if (isGoogleSlides) {
      return !document.querySelector('iframe.punch-present-iframe');
    }
    return window === window.top;
  }

  function dispatchKey(action, genericKey) {
    const k = action === 'key' ? GENERIC_KEYS[genericKey] : KEYS[action];
    if (!k) return;
    const target = document.activeElement || document.body || document.documentElement;
    ['keydown', 'keyup'].forEach((type) => {
      const ev = new KeyboardEvent(type, {
        key: k.key,
        code: k.code,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      // 구글 슬라이드 등 레거시 keyCode/which를 참조하는 사이트 호환
      Object.defineProperty(ev, 'keyCode', { get: () => k.keyCode });
      Object.defineProperty(ev, 'which', { get: () => k.keyCode });
      target.dispatchEvent(ev);
    });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'pr_key' && shouldHandle()) {
      dispatchKey(msg.action, msg.key);
    }
  });
})();
