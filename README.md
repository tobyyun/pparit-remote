# 빠릿 폰 리모콘 (Pparit Phone Remote)

스마트폰으로 QR 코드를 찍으면 폰이 즉시(빠릿!) 프레젠테이션 리모컨이 됩니다. 앱 설치, 로그인, 블루투스 페어링이 필요 없습니다.

> Scan a QR code with your phone — it instantly becomes a presentation remote for Google Slides and web slides. (Korean-first project)

## 동작 방식

```
[PC 크롬: 슬라이드 탭]                     [스마트폰]
  크롬 익스텐션                              리모컨 페이지 (웹)
  ├ "리모트 만들기" 버튼                     ├ 이전 / 다음 버튼
  ├ 세션 생성 + QR 표시                      ├ 처음 / 블랙 / 끝
  └ 페이지에 키 이벤트 주입                  └ 발표 타이머
        │                                        │
        └────────── WebSocket 릴레이 ────────────┘
                  (pparit-relay.js)
```

1. 크롬에서 슬라이드를 열고 익스텐션 클릭 → **리모트 만들기**
2. 팝업에 QR 코드가 표시됨
3. 폰 카메라로 스캔 — 폰 브라우저에 리모컨 페이지가 열림
4. 폰에서 **다음/이전** 터치 → 릴레이가 명령 전달 → 익스텐션이 슬라이드 탭에 화살표 키 입력

릴레이 서버는 순수 메시지 중계기입니다. 아무것도 저장하지 않고, 랜덤 세션ID와 키 명령(`next`, `prev`, `first`, `last`, `blank`)만 지나갑니다. **슬라이드 내용은 브라우저 밖으로 나가지 않습니다.**

## 기능

- 다음 / 이전 / 처음 / 끝 슬라이드 이동
- 블랙스크린 토글 (`b` 키 — 구글 슬라이드, reveal.js 등 지원)
- 발표 타이머 (폰에서 로컬 동작)
- 폰 화면 꺼짐 방지 (Wake Lock)
- 구글 슬라이드(발표 모드) 및 화살표 키에 반응하는 모든 웹 슬라이드 지원 (reveal.js, Inspire.js, Marp 등)
- 셀프호스팅 가능 — 익스텐션 옵션에서 자체 서버 지정

## 저장소 구성

| 경로 | 내용 |
|------|------|
| `extension/` | 크롬 익스텐션 (Manifest V3) |
| `remote/` | 모바일 리모컨 웹페이지 (정적 HTML, 어디든 호스팅 가능) |
| `relay/` | WebSocket 릴레이 서버 (Node.js, 무상태) |

## 개발 환경 구성

### 1. 릴레이 서버

```bash
cd relay
npm install
npm start            # 포트 3002 (PR_PORT 환경변수로 변경)
```

### 2. 리모컨 페이지

아무 정적 서버로 `remote/`를 서빙:

```bash
cd remote
python3 -m http.server 8080
```

### 3. 익스텐션

1. `chrome://extensions` 접속, **개발자 모드** 켜기
2. **압축해제된 확장 프로그램을 로드합니다** → `extension/` 폴더 선택
3. 익스텐션 **옵션**에서 로컬 환경 지정:
   - 릴레이 서버 WebSocket 주소: `ws://localhost:3002`
   - 리모컨 페이지 주소: `http://localhost:8080/`
4. 슬라이드를 열고 익스텐션 클릭 → **리모트 만들기** → 폰으로 QR 스캔
   (폰에서 접속하려면 `localhost` 대신 **PC의 LAN IP**를 사용해야 합니다)

## 셀프호스팅 (프로덕션)

1. `relay/pparit-relay.js`를 프로세스 매니저로 실행 (PM2, systemd 등):
   ```bash
   pm2 start pparit-relay.js --name pparit-relay
   ```
2. 웹서버에서 WebSocket 프록시 설정. Apache 예시:
   ```apache
   # mod_proxy + mod_proxy_wstunnel 필요
   ProxyPass "/pparit-ws/" "ws://127.0.0.1:3002/"
   ```
   nginx 예시:
   ```nginx
   location /pparit-ws/ {
       proxy_pass http://127.0.0.1:3002/;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
   }
   ```
3. `remote/index.html`을 정적 경로에 복사 (예: `https://example.com/pparit/`)
4. 익스텐션 옵션에서 설정:
   - 릴레이 서버 WebSocket 주소: `wss://example.com/pparit-ws/`
   - 리모컨 페이지 주소: `https://example.com/pparit/`

QR 코드에 커스텀 릴레이 주소가 자동으로 포함되므로, 폰도 자동으로 내 서버에 접속합니다.

## 프로토콜

모든 메시지는 `pr_` 접두사가 붙은 JSON입니다.

| 타입 | 방향 | 용도 |
|------|------|------|
| `pr_join` | 클라이언트 → 릴레이 | `{sessionId, role: display\|remote}` 등록 |
| `pr_joined` | 릴레이 → 클라이언트 | 조인 확인 |
| `pr_command` | remote → display | `{action: next\|prev\|first\|last\|blank}` |
| `pr_remote_connected` / `pr_remote_disconnected` | 릴레이 → display | 리모컨 연결 상태 |
| `pr_display_connected` / `pr_display_disconnected` | 릴레이 → remote | 익스텐션 연결 상태 |
| `pr_error` | 릴레이 → 클라이언트 | `{code, message}` |
| `pr_ping` / `pr_pong` | 양방향 | keepalive (서비스워커 수명 유지 + 죽은 연결 감지) |

제한: 세션당 리모컨 5대, 메시지 최대 2KB, 세션 유효시간 6시간.

## 개인정보

- 익스텐션은 **리모트 만들기**를 누른 탭에서만 동작합니다 (`activeTab` 권한 — 광역 사이트 접근 없음)
- 릴레이를 거치는 데이터: 랜덤 세션ID + 키 명령. 그 외 아무것도 없음
- 분석 도구, 계정, 쿠키 없음

## 로드맵

- [ ] 리모컨에 현재 슬라이드 위치 표시
- [ ] 폰에서 발표자 노트 보기 (플랫폼별 대응)
- [ ] 스와이프 제스처
- [ ] 다국어 지원 (한국어/영어)

## 라이선스

MIT
