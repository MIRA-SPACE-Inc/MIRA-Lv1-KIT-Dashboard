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

---

```md
<!-- CODE_OF_CONDUCT.md -->
# Mira Space Community Code of Conduct

우리는 누구나 안전하고 환영받는 환경을 조성하기 위해 노력합니다. 본 프로젝트에 참여하는 모든 분(기여자, 이슈 작성자, 리뷰어, 유지보수자 등)은 아래 규범을 준수해야 합니다.

## Our Pledge

다음과 같은 속성과 무관하게 모든 구성원이 괴롭힘 없이 참여할 수 있는 커뮤니티를 약속합니다:  
**나이, 체형, 장애, 민족, 성 정체성/표현, 경력, 국적, 외모, 인종, 종교, 성적 지향**.

## Our Standards

긍정적 행동의 예:
- 환영하고 포괄적인 언어 사용
- 다양한 관점과 경험을 존중
- 건설적 피드백의 우아한 수용
- 커뮤니티의 이익에 집중
- 공감과 배려

용납되지 않는 행동의 예:
- 성적 표현 또는 원치 않는 성적 관심
- 트롤링, 모욕/비방, 인신공격/정치적 공격
- 공개/비공개 괴롭힘
- 동의 없는 개인정보(우편/이메일 주소 등) 공개
- 전문 환경에서 부적절하다고 합리적으로 판단되는 기타 행동

## Maintainers’ Responsibilities

유지보수자는 수용 가능한 행동 기준을 명확히 하고, 부적절한 행동에 대해 공정하고 적절한 조치를 취할 수 있습니다.  
가이드라인과 일치하지 않는 댓글/커밋/코드/이슈/PR 등을 편집, 제거, 혹은 일시적/영구적으로 참여 제한할 수 있습니다.

## Scope

본 규범은 프로젝트 공간 내에서뿐 아니라 프로젝트를 대표하는 상황의 공공 공간에도 적용됩니다(예: 공식 이메일/소셜 계정 사용, 오프라인 이벤트 등).

## Reporting

위반 사례는 **support@miraspace.ai** 로 신고해 주세요.  
모든 신고는 검토/조사되며, 신고자의 신원은 가능한 한 보호됩니다.

## Enforcement Guidelines

1. **Correction (수정 요청)** – 문제 행동 설명 및 즉시 중단 요청  
2. **Warning (경고)** – 계속될 경우 제재 가능성 고지  
3. **Temporary Ban (일시적 제한)** – 일정 기간 참여 제한  
4. **Permanent Ban (영구 제한)** – 반복적/심각한 위반 시 적용

유지보수자는 상황에 따라 합리적이고 비례적인 조치를 선택합니다.

## Attribution

이 문서는 [Contributor Covenant](https://www.contributor-covenant.org/)의 정신을 바탕으로 하였고,  
커뮤니티 운영 모범사례(예: Jay Maynard의 기여 정책 논의 등)를 참고하여 Mira Space에 맞게 조정했습니다
