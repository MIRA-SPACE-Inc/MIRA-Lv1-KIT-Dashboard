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
