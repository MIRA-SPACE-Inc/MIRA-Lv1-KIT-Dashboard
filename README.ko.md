[English](README.md) | [한국어](README.ko.md)

# MIRA-L1-KIT-Dashboard

![License: MS-NC](https://img.shields.io/badge/License-MS--NC-lightgrey?style=for-the-badge)
![React](https://img.shields.io/badge/React-18-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)
![Vite](https://img.shields.io/badge/Vite-5.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A518.x-brightgreen)
![Yarn](https://img.shields.io/badge/Yarn-1.22.15-informational)

> **Mira Space CubeSat Kit Lv.1 (MIRA-Launchpad)** 학습·실습 대시보드.  
> React + TypeScript + Vite 기반으로 센서 텔레메트리, 장치 상태, 3D 자세(Orientation)를 실시간 시각화합니다.

## ✨ 주요 기능

- **실시간 텔레메트리**: Wi-Fi/LAN, 전원(전압/전류), 환경(온도/습도/기압), 시스템 헬스  
- **3D 자세 시각화**: `@react-three/fiber` + `three` 기반 오리엔테이션 큐브  
- **차트**: `recharts` 기반 히스토리 플롯  
- **장치 제어(옵션)**: 재부팅/스냅샷 등 훅  
- **확장성**: 모듈형 위젯/커스텀 훅/클린 아키텍처

> UI에서 기압을 **1기압(1013.25 hPa) 기준 정규화** 옵션으로 표기할 수 있습니다.  
> `press_atm = press_hpa / 1013.25` → 예: `1.01 atm`.

## 🧱 기술 스택

- **프론트엔드**: React 18, TypeScript, Vite  
- **3D/차트/UI**: @react-three/fiber, three, recharts, styled-components, react-icons  
- **상태/유틸**: React Hooks, (옵션) SWR, axios/fetch  
- **품질**: ESLint(타입 인지), Prettier, Vitest/Jest(옵션)

> 로컬 툴체인: Yarn **1.22.15**, npm **8.19.1**, Node **≥18** 권장

## 🚀 빠른 시작

```bash
yarn install
# 또는
npm i -g pnpm && pnpm install

cp .env.example .env.local   # 환경값 설정
yarn dev                     # http://localhost:5173

yarn build && yarn preview   # 빌드 & 미리보기
```


## ⚙️ 환경 변수 (.env)
```
VITE_API_BASE=http://192.168.4.1:8080
VITE_WS_URL=ws://192.168.4.1:8081/ws

# (옵션) MQTT
VITE_MQTT_URL=wss://broker.example.com:8083/mqtt
VITE_MQTT_TOPIC=mira/l1/telemetry/#

# 카메라/스냅샷
VITE_CAMERA_SNAPSHOT_URL=http://192.168.4.1:8080/cam.jpg

# UI/리프레시
VITE_TELEMETRY_REFRESH_MS=1000
VITE_DEBUG=true
```
비밀값/토큰은 절대 커밋 금지. .env*는 반드시 .gitignore에 포함하세요.


## 📦 디렉터리 구조 (예시)

```
src/
  assets/
  components/
    OrientationCube/
    TelemetryCards/
    Charts/
  hooks/
  lib/
  pages/
  styles/
  App.tsx
  main.tsx
```


## 📡 텔레메트리 계약 (샘플)

```
{
  "deviceId": "mira-l1-001",
  "ts": 1730000000000,
  "wifi": { "rssi": -62, "ip": "192.168.4.1" },
  "power": { "v": 4.98, "i_mA": 320 },
  "env": { "temp_c": 24.2, "hum_pct": 45.1, "press_hpa": 1010.2 },
  "att": { "roll": 2.1, "pitch": -1.3, "yaw": 180.4 },
  "health": { "uptime_s": 123456, "heap_free": 140000 }
}
```


## 🖼️ 스크린샷

이미지는 docs/screenshots/ 폴더에 넣고 아래처럼 README에 참조하세요.

![Overview](docs/screenshots/overview.png)
![Orientation](docs/screenshots/orientation.png)
![Charts](docs/screenshots/charts.png)


## 🧪 테스트 & 🧹 린트
```
yarn test
yarn lint
yarn format
```

타입 인지 ESLint(권장) 설정 예시는 영문 README 또는 .eslint.config.js 샘플을 참고하세요.



## 🧭 로드맵 (발췌)

 MQTT 수집 & 오프라인 캐시

 차트 CSV/PNG 내보내기

 위젯 레이아웃/테마 커스터마이즈

 디바이스 커맨드 팔레트(안전 제어)


## ❓ 자주 묻는 질문

Q. 상업적 목적으로 써도 되나요?
A. 아니요. 본 프로젝트는 MS-NC 라이선스로 배포되며 비영리/교육 목적에 한합니다. 상업 라이선스는 별도 문의가 필요합니다.

Q. 전송 방식을 바꿔도 되나요?
A. 가능합니다. src/lib/에 새 클라이언트를 구현하고 useTelemetry에 연결하세요.



## 🧯 문제 해결

차트에 값이 없음: VITE_WS_URL/VITE_API_BASE/CORS/장치 연결 상태 점검

3D 위젯이 고정됨: roll/pitch/yaw(또는 quaternion) 공급 및 매핑 확인

기압이 이상함: 1기압 정규화 옵션 활성화/검증


## 🤝 기여

PR 제출 전 다음 문서를 읽어주세요.

Code of Conduct

Contributing Guide


## 🔐 보안

취약점을 발견했다면 공개 이슈로 등록하지 마세요.
Security Policy
의 절차에 따라 책임 있는 공개를 진행해 주세요.


## 🔒 라이선스

본 프로젝트는 Mira Space Non-Commercial License (MS-NC License) 하에 배포됩니다.
교육/비영리 목적에 한해 사용/수정/배포가 가능하며, 상업적 사용은 금지됩니다.
자세한 내용은 LICENSE
를 참고하세요.


상업 라이선스 문의: support@miraspace.ai

© 2025 Mira Space Inc. All Rights Reserved.
