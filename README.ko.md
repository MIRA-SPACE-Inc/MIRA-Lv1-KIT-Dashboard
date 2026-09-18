<div align="center">

# MIRA-L1-KIT-Dashboard

[![License](https://img.shields.io/badge/License-MS--NC--1.0-121212)]()

![React](https://img.shields.io/badge/React-19.1-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue)
![Vite](https://img.shields.io/badge/Vite-6.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A518.x-brightgreen)

> **Mira Space CubeSat Kit Lv.1 (MIRA-Launchpad)** 대시보드.  
> **React 19 + TypeScript 5.8 + Vite 6** 기반으로 텔레메트리/헬스/3D 자세를 실시간 시각화합니다.

**[English](README.md)** · **한국어**

</div>
---

## ✨ 특징

- **실시간 텔레메트리**: Wi-Fi/LAN, 전원(전압/전류), 환경(온도/습도/기압), 시스템 헬스  
- **3D 자세**: `@react-three/fiber` + `three` 기반 오리엔테이션 큐브  
- **차트**: `recharts` 히스토리 플롯  
- **스타일/UI**: `styled-components`, `react-icons`  
- **확장성**: 모듈형 위젯, 커스텀 훅, 클린 아키텍처

> UI에서 기압을 **1기압(1013.25 hPa) 기준 정규화**로 표시하는 옵션 제공:  
> `press_atm = press_hpa / 1013.25` → 예: `1.01 atm`.

---

## 🚀 빠른 시작 (중요)

> **반드시 의존성 설치 후 개발 서버를 실행하세요.**  
> 아래 패키지 매니저 중 **하나만** 사용하세요.

**Yarn (권장)**
```bash
yarn install
# 환경에 따라 "all" 패키지 관련 오류가 뜨면 다음을 실행 후 재시도:
# yarn add all
yarn dev
```

npm

```bash
npm install
npm run dev
```

pnpm

```bash
pnpm install
pnpm dev
```

• 개발 서버: http://localhost:5173
• 프로덕션 빌드 & 미리보기:

```bash
yarn build
yarn preview
```

## ⚙️ 스크립트
스크립트	      설명
`yarn dev`	      Vite 개발 서버 시작
`yarn build`	    타입체크 + Vite 빌드 (`tsc -b && vite build`)
`yarn preview`    빌드 결과 미리보기
`yarn lint`	      ESLint 9 실행


## 🧱 기술 스택 & 의존성
런타임/빌드: Node ≥18, Vite 6

코어: React 19.1, ReactDOM 19.1, TypeScript 5.8

3D: `three@^0.176.0`, `@react-three/fiber@^9.1.2`, `@react-three/drei@^10.0.7`

차트/UI: `recharts@^2.15.3`, `styled-components@^6.1.18`, `react-icons@^5.5.0`

린트: `ESLint 9`, `@eslint/js`, `typescript-eslint@^8.30.1`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`

참고: `package.json`에 `all` 패키지가 선언되어 있습니다. 일반적으로 `yarn install` / `npm install`로 함께 설치되며, 환경 문제로 누락되면 `yarn add all`(또는 `npm i all`) 실행 후 재시도하세요.


## 📦 디렉터리 구조 (예시)
```css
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

## 🔧 환경 변수 (.env)
로컬 환경 파일 생성:

```bash
cp .env.example .env.local
```

.env.local 예시:

```dotenv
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
> 비밀값은 커밋하지 마세요. `.env*`는 반드시 `.gitignore`에 포함합니다.



## 🧪 린트 (ESLint 9)
이 리포지토리는 ESLint 9 + TypeScript 설정을 포함합니다.

• 실행:
```bash
yarn lint
```

• 설치된 플러그인에 맞춘 eslint.config.js 예시:
```js
// eslint.config.js
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  }
)
```


## 📡 텔레메트리 계약 (샘플)
```json
{
  "schema": "1.0.0",
  "deviceId": "mira-l1-001",
  "ts": 1730000000000,
  "wifi": { "rssi": -62, "ip": "192.168.4.1" },
  "power": { "v": 4.98, "i_mA": 320 },
  "env": { "temp_c": 24.2, "hum_pct": 45.1, "press_hpa": 1010.2 },
  "att": { "roll": 2.1, "pitch": -1.3, "yaw": 180.4 },
  "health": { "uptime_s": 123456, "heap_free": 140000 }
}
```


## 🧭 호환성 매트릭스
  항목	    최소	                              권장
Node.js  	18.x	                            20.x
npm	      8.x    	                          10.x
Yarn    	1.22.x	                          1.22.15
Vite	    6.x	                              6.x 최신
브라우저	Chrome/Edge/Firefox/Safari 최신 2버전	


## 🧯 문제 해결
“all” 모듈을 찾을 수 없음 / 해상도 오류 → `yarn add all`(또는 `npm i all`) 후 `yarn dev` 재시도

포트 충돌 → `vite --port 5174` 실행 또는 환경변수/CLI로 포트 변경

데이터 미표시 → `VITE_WS_URL` / `VITE_API_BASE` / `CORS` / 네트워크 연결 확인

3D 위젯이 움직이지 않음 → 자세 소스(roll/pitch/yaw 또는 quaternion) 매핑 확인
<div align="center">
## 🔐 라이선스
본 프로젝트는 Mira Space Non-Commercial License (MS-NC) 하에 배포됩니다.
교육/비영리 목적에 한해 사용할 수 있으며, 상업적 사용은 사전 서면 동의 없이 금지됩니다.
자세한 내용은 [LICENSE.md](LICENSE.md)를 참고하세요. 

상업 라이선스: support@miraspace.ai

**© 2025 Mira Space Inc. *All Rights Reserved.**
</div>

## Launchpad Level 1 Dashboard

[실행·Demo·ESP32 연동 안내](docs/LAUNCHPAD.md) · [통신 JSON 예시](docs/protocol-examples.json) · [검증 기록](docs/VALIDATION.md)

Run `npm run dev` and open `http://localhost:5173/?demo=1`. Run `npm run test:mission` for deterministic BLE and mission validation.
