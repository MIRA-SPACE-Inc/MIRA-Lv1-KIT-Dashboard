[English](README.md) | [한국어](README.ko.md)

# MIRA-L1-KIT-Dashboard

![License: MS-NC](https://img.shields.io/badge/License-MS--NC-lightgrey?style=for-the-badge)
![React](https://img.shields.io/badge/React-18-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)
![Vite](https://img.shields.io/badge/Vite-5.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A518.x-brightgreen)
![Yarn](https://img.shields.io/badge/Yarn-1.22.15-informational)

> **Mira Space CubeSat Kit Lv.1 (MIRA-Launchpad)** learning & practice dashboard built with React + TypeScript + Vite.  
> Visualizes sensor telemetry, device status, and 3D attitude (orientation) in real time.

---

## 🇺🇸 English

### ✨ Features

- **Live Telemetry**: Wi-Fi/LAN, power (V/I), environment (temp/hum/pressure), system health  
- **3D Attitude**: Orientation cube via `@react-three/fiber` + `three`  
- **Charts**: History plots with `recharts`  
- **Device Controls**: Reboot/Snapshot hooks (optional)  
- **Extensible**: Modular widgets, custom hooks, clean architecture

> Atmospheric pressure can be **normalized to 1 atm** (1013.25 hPa) in UI:  
> `press_atm = press_hpa / 1013.25` → e.g. `1.01 atm`.

### 🧱 Tech Stack

- **Frontend**: React 18, TypeScript, Vite  
- **3D/Charts/UI**: @react-three/fiber, three, recharts, styled-components, react-icons  
- **State/Utils**: React Hooks, optional SWR, axios/fetch  
- **Quality**: ESLint (type-aware), Prettier, Vitest/Jest (optional)

> Toolchain reference: Yarn **1.22.15**, npm **8.19.1**, Node **≥18** recommended.

### 🚀 Quick Start

```bash
# 1) Install
yarn install
# or
npm i -g pnpm && pnpm install

# 2) Env
cp .env.example .env.local
# Edit .env.local to match your device/backend

# 3) Dev server
yarn dev
# http://localhost:5173

# 4) Build & Preview
yarn build
yarn preview
