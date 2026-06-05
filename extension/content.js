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

  function dispatchKey(action) {
    const k = KEYS[action];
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
      dispatchKey(msg.action);
    }
  });
})();
