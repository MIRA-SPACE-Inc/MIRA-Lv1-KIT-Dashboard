<div align="center">

# MIRA-Lv1-KIT-Dashboard

[![License](https://img.shields.io/badge/License-MS--NC--1.0-121212)]()

![React](https://img.shields.io/badge/React-19.2-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue)
![Vite](https://img.shields.io/badge/Vite-7.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A522-brightgreen)

> **미라스페이스 큐브위성 키트 Lv.1 (MIRA Launchpad)** 미션 컨트롤 대시보드입니다. **React 19 + TypeScript 5.8 + Vite 7**로 만들었습니다.
> 센서 텔레메트리, 장치 상태, 카메라 촬영, 3D 자세를 실시간으로 보여줍니다.

**[English](README.md)** · **한국어**

</div>
---

## ✨ 특징

- **종합관제**: 자세·환경·전력·장치 상태를 한 화면에서 확인
- **자세 센서**: 출고 사양은 **MPU9250(9축, 지자기 포함)**이며, MPU6500(6축)도 자동 판별해 지원
- **거리센서 페이지**: ToF 거리, 컬러센서(RGB/Clear), 조도·색온도
- **카메라**: 촬영 토큰(전원 시 10개, 재부여 가능), 좌우 반전 프리뷰
- **블루투스(외장 BoT-nLE523)**: 메인 위성(수집자)/서브 위성 역할, 상대 위성 리스트·상세 팝업, RSSI 거리 추정
- **안전모드**: 최소 텔레메트리와 기능 제한, 오른쪽 패널에서 해제
- **센서 보정**: 자이로, 가속도(6면), 지자기, 컬러 화이트, ToF 오프셋, CdS 암전류, 고도 기준, RTC
- **IP 자동 탐색**: ID와 비밀번호만으로 로그인 — 위성 주소는 자동으로 찾습니다(IP 입력란 없음)
- **6개 언어**: 영어·일본어·중국어·프랑스어·힌디어·러시아어(한국어 원본 포함)
- **3D 자세**: 분해 뷰와 좌표축을 갖춘 위성 모델 (`@react-three/fiber` + `three`)
- **차트**: 텔레메트리 추이 그래프 (`recharts`, 최근 1분 유지, CSV/JSON 다운로드)

---

## 🚀 빠른 시작 (중요)

> **의존성을 설치한 뒤 개발 서버를 실행해야 합니다.**
> 아래 패키지 매니저 중 **하나만** 사용하세요.

**npm (권장)**
```bash
npm install
npm run dev
```

**Yarn**
```bash
yarn install
yarn dev
```

- 개발 서버: http://localhost:5173
설치는 평소 인터넷에 연결된 상태에서 먼저 끝내세요. 위성 와이파이는 인터넷이 없어서, 먼저 연결하면 클론과 `npm install`이 실패합니다.

1. Node.js 22 이상 설치
2. 인터넷 연결 상태에서 `git clone https://github.com/MIRA-SPACE-Inc/MIRA-Lv1-KIT-Dashboard.git` → `cd MIRA-Lv1-KIT-Dashboard` → `npm install`
3. 그 다음 PC 와이파이를 위성 AP(`MIRA-SAT-XXX`)로 바꾸고 `npm run dev` 실행
4. 브라우저에서 http://localhost:5173 을 열어 위성 ID와 비밀번호로 로그인 (주소는 자동 탐색)
- 프로덕션 빌드 + 미리보기:

```bash
npm run build
npm run preview
```

> ⚠️ **비밀번호 주의**: 대시보드 비밀번호(`HTTP_PASSWORD`)는 **와이파이 비밀번호(`AP_PASSWORD`)와 달라야 하고 8자리 이상**이어야 합니다. 조건을 못 맞추면 와이파이는 되는데 대시보드 로그인이 안 됩니다.
>
> 펌웨어: **Mira-Launchpad-v1.0.5**. 와이파이 기능이 없는 PC는 별도로 USB 와이파이 동글을 구매해 장착해야 합니다.

## ⚙️ 스크립트
| 스크립트 | 설명 |
|---|---|
| `npm run dev` | Vite 개발 서버 실행 |
| `npm run build` | 타입 검사 + Vite 빌드 (`tsc -b && vite build`) |
| `npm run preview` | 빌드 결과 미리보기 |
| `npm run lint` | ESLint 9 실행 |
| `npm run test:mission` | 미션·자세·거리센서·원문 프로토콜 검사 |
| `npm run test:i18n` | 전체 소스 다국어 검사(6개 언어) |

## 🧱 기술 스택 & 의존성
런타임/빌드: Node ≥22, Vite 7.3

코어: React 19.2, ReactDOM 19.2, TypeScript 5.8

3D: `three@^0.176.0`, `@react-three/fiber@^9.1.2`, `@react-three/drei@^10.0.7`

차트/UI: `recharts@^2.15.3`, `styled-components@^6.1.18`, `react-icons@^5.5.0`

린트: ESLint 9, `@eslint/js`, `typescript-eslint@^8.30.1`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`

## 📦 디렉터리 구조 (예시)
```text
src/
  assets/               # 로고/이미지
  components/           # 공용 UI
  lib/                  # 세션, 다국어, 헬퍼
  mission/              # 미션 컨트롤 페이지와 위젯
  App.tsx
  main.tsx
scripts/                # 미션·다국어·프로토콜 검사
public/                 # 정적 자산(브랜딩, 모델)
```

## 🔧 환경 변수
일반 사용에는 `.env` 파일이 필요 없습니다. 개발 서버는 `/api/v1/*` 요청을 위성으로 프록시합니다(기본 `http://192.168.4.1`, `VITE_MIRA_TARGET`으로 변경 가능). 펌웨어 v1.0.5는 허용 출처(localhost·사설 IP·file://)에 CORS를 반영하고 `X-Mira-Token` 토큰 인증도 지원하므로, 단일 HTML 대시보드도 직접 연결할 수 있습니다.

> 비밀값은 절대 커밋하지 마세요. `.env*`가 `.gitignore`에 있는지 확인하세요.

## 🧪 린트 (ESLint 9)
ESLint 9와 TypeScript 지원을 기본으로 포함합니다.

```bash
npm run lint
```

## 📡 텔레메트리 계약 (샘플)
위성은 `/api/v1/*` 아래 세션 쿠키 HTTP API를 제공합니다. 빠른 자세 줄(A)은 24칸, 전체 텔레메트리 줄(T)은 152칸이며, 카메라 토큰(150–151칸)과 안전모드(152칸)를 포함합니다.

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
| 항목 | 최소 | 권장 |
|---|---|---|
| Node.js | 22.x | 22.x 최신 |
| npm | 10.x | 10.x 최신 |
| Vite | 7.x | 7.x 최신 |
| 브라우저 | Chrome/Edge/Firefox/Safari 최근 2개 버전 | |

## 🧯 문제 해결
- **위성을 찾지 못함** → PC가 위성 와이파이 AP에 연결됐는지, 위성 전원이 켜졌는지 확인하세요. 대시보드는 기억된 주소 → 192.168.4.1 / 3.1 / 5.1 / 2.1 / 10.1 순서로 탐색합니다.
- **와이파이는 되는데 로그인 실패** → 대시보드 비밀번호가 와이파이 비밀번호와 다르고 8자리 이상인지 확인하세요.
- **포트 사용 중** → Vite 포트를 바꾸세요: `npm run dev -- --port 5174`.
- **3D 위젯이 멈춤** → 자세 값 매핑(roll/pitch/yaw 또는 쿼터니언)과 텔레메트리 수신을 확인하세요.

<div align="center">

## 🔐 라이선스
이 프로젝트는 Mira Space Non-Commercial License(MS-NC)로 배포됩니다.
교육 및 비영리 사용만 허용되며, 사전 서면 동의 없는 상업적 사용은 금지됩니다.

[LICENSE.md](LICENSE.md)를 참고하세요.

상업 라이선스 문의: **support@miraspace.ai**

**© 2027 Mira Space Inc. *All Rights Reserved.***
</div>

## Launchpad Level 1 Dashboard

`npm run dev`를 실행해 `http://localhost:5173/`을 열고, 위성 ID와 비밀번호로 로그인하세요. 검증은 `npm run test:mission`과 `npm run test:i18n`으로 합니다.
