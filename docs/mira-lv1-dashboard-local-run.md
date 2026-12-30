# MIRA Launchpad 대시보드 로컬 실행 가이드

## 1. 미리보기(리디자인)를 로컬에서 열기 — 가장 빠름

파일: `mira-launchpad-daesibodeu-ridijain-miribogi.html` (3.0MB, 단일 HTML, 자산 내장)

1. 파일을 맥북에 내려받는다.
2. 더블클릭해서 브라우저로 연다. 인터넷이 없어도 열린다.
3. 데모 데이터로 동작한다. 실제 위성과는 연결되지 않는다.

> 주의: 이 파일은 미리보기(데모)이다. 실제 ESP32와 연결하려면 아래 2번, 실제 대시보드 코드를 로컬에서 실행해야 한다.

## 2. 실제 대시보드 코드를 로컬에서 실행하기 — 실물 테스트용

저장소: `https://github.com/damons-kim/MIRA-Lv1-Dashboard` (비공개, main 브랜치)

### 준비물

- Node.js 22 이상
- Git
- 맥북 터미널

### 실행 순서

```sh
git clone https://github.com/damons-kim/MIRA-Lv1-Dashboard
cd MIRA-Lv1-Dashboard
npm install
npm run dev -- --host 127.0.0.1
```

브라우저에서 열기:

- `http://127.0.0.1:5173/` → 로그인 화면에서 위성 ID·비밀번호만 입력하면 연결된다. IP 입력란은 없다.

### 실물 연결 순서

1. 맥북(또는 폰)을 위성의 와이파이 AP(`MIRA-SAT`)에 연결한다.
2. 로컬 대시보드를 열고 위성 ID·비밀번호를 입력한 뒤 "위성에 연결"을 누른다. IP를 입력할 필요는 없다. 브라우저가 위성 주소를 스스로 찾는다: 마지막으로 연결에 성공해 기억된 주소가 있으면 그 주소를 가장 먼저 시도하고, 다음으로 위성 AP의 예시 주소 192.168.4.1을 시도한다. 각 후보에는 `GET /api/v1/session`으로 2초 안에 응답이 오는지 확인한다(기존 세션이 있으면 204, 아니면 ID·비밀번호로 `POST /api/v1/session`을 보내 세션을 만든다). `/health` 엔드포인트는 펌웨어에 없다.
3. 연결에 실패하면 "위성을 찾지 못했습니다. 위성 와이파이에 연결되어 있는지, 위성 전원이 켜져 있는지 확인한 뒤 다시 시도해 주세요."라는 안내가 나온다. IP 입력란은 나오지 않는다.
4. 대시보드는 `GET /api/v1/telemetry`를 100 ms마다 조회한다(새 샘플은 200 ms마다, WebSocket `/ws`와 `/data` 폴링은 펌웨어에 없다). 사진은 `GET /api/v1/photo`로 JPEG 한 장씩 받는다. 펌웨어는 CORS 헤더를 보내지 않으므로, `npm run dev`의 Vite 프록시(`/api/v1` → `VITE_MIRA_TARGET`, 기본 `http://192.168.4.1`)를 경유한다. 세션은 30분 미사용 시 만료되며, 만료되면 다시 로그인한다.

### 확인 사항

- 펌웨어 연동 계약은 `docs/mira-lv1-firmware-protocol-manual.md` v1.6(실제 MiraCamV1 소스 기준)을 따른다. `led.set`, `rtc.sync`, `ble.connect`/`ble.disconnect`, `attitude.zero`, `capture` 명령과 WebSocket `/ws`, `/data`, `/health`, `/capture` 엔드포인트는 펌웨어에 없으므로 대시보드에서 비활성화된다. 스펙트럼(AS7341) 데이터도 오지 않는다. RTC 동기화는 `POST /api/v1/rtc`로 존재한다.
- 인터넷에 배포된 대시보드 주소로는 집 안 IP(192.168.x.x)에 직접 닿지 않을 수 있다. 로컬 실행이 가장 확실하다.
- 빌드 확인: `npm run test:mission` → `npm run test:i18n` → `npm run build` → `npm run preview`

## 3. 둘의 차이

| 구분 | 미리보기 HTML | 실제 코드 로컬 실행 |
|---|---|---|
| 목적 | 디자인·기능 확인 | 실물 테스트 |
| 데이터 | 데모 | 실제 위성 |
| 실행 | 파일 더블클릭 | Node.js + npm run dev |
| LED·RTC 등 명령 | 데모 동작 | 실물에서는 RTC 동기화는 `POST /api/v1/rtc`로 동작하고, LED 켜기/끄기 등은 펌웨어 미지원으로 비활성화된다. 색상 LED 테스트·보정(`/api/v1/color/*`)은 별도 기능 |
