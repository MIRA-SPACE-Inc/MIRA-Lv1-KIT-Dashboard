<div align="center">

# MIRA-L1-KIT-Dashboard

[![License](https://img.shields.io/badge/License-MS--NC--1.0-121212)]()

![React](https://img.shields.io/badge/React-19.1-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue)
![Vite](https://img.shields.io/badge/Vite-6.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A522.21.x-brightgreen)

> **Mira Space CubeSat Kit Lv.1 (MIRA-Launchpad)** dashboard built with **React 19 + TypeScript 5.8 + Vite 6**.  
> Visualizes sensor telemetry, device/health, and 3D attitude in real time.

**English** · **[한국어](README.ko.md)**

</div>
---

## ✨ Features

- **Live Telemetry**: Wi-Fi/LAN, power (V/I), environment (temp/hum/pressure), system health  
- **3D Attitude**: Orientation cube via `@react-three/fiber` + `three`  
- **Charts**: History plots with `recharts`  
- **Styling/UI**: `styled-components`, `react-icons`  
- **Extensible**: Modular widgets, custom hooks, clean architecture

> Pressure can be **normalized to 1 atm** (1013.25 hPa) in UI:  
> `press_atm = press_hpa / 1013.25` → e.g., `1.01 atm`.

---

## 🚀 Quick Start (Do this first)

> **You must install dependencies and then run the dev server.**  
> **Use exactly one** of the package managers below.

**Yarn (recommended)**
```bash
yarn install
# If your environment complains about the "all" package, ensure it exists:
# yarn add all
yarn dev
```
npm

```bash
npm install
npm run dev
pnpm
```

```bash
pnpm install
pnpm dev
```
• Dev server: http://localhost:5173
• Production build + preview:

```bash
yarn build
yarn preview
```
## ⚙️ Scripts
Script	        What it does
`yarn dev`    	Start Vite dev server
`yarn build`  	Type-check + Vite build (`tsc -b && vite build`)
`yarn preview`	Preview built bundle
`yarn lint`	    Run ESLint 9

## 🧱 Tech Stack & Dependencies
Runtime/Build: Node ≥18, Vite 6

Core: React 19.1, ReactDOM 19.1, TypeScript 5.8

3D: `three@^0.176.0`, `@react-three/fiber@^9.1.2`, `@react-three/drei@^10.0.7`

Charts/UI: `recharts@^2.15.3`, `styled-components@^6.1.18`, `react-icons@^5.5.0`

Linting: ESLint 9, `@eslint/js`, `typescript-eslint@^8.30.1`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`

Note: The dependency `all` is declared in `package.json`. A standard `yarn install` / `npm install` installs it automatically; if not, run `yarn add all` (or `npm i all`) and retry.

## 📦 Project Structure (example)
```csharp
src/
  assets/               # logos/images
  components/
    OrientationCube/    # 3D attitude widget
    TelemetryCards/     # status/health cards
    Charts/             # line charts etc.
  hooks/                # useTelemetry, useSocket, ...
  lib/                  # api client, ws/mqtt clients (optional)
  pages/
  styles/
  App.tsx
  main.tsx
```
  
## 🔧 Configuration (.env)
Create a local env file:

```bash
cp .env.example .env.local
```
`.env.local` example:

```dotenv
VITE_API_BASE=http://192.168.4.1:8080
VITE_WS_URL=ws://192.168.4.1:8081/ws

# (Optional) MQTT
VITE_MQTT_URL=wss://broker.example.com:8083/mqtt
VITE_MQTT_TOPIC=mira/l1/telemetry/#

# Camera/Snapshot
VITE_CAMERA_SNAPSHOT_URL=http://192.168.4.1:8080/cam.jpg

# UI/Refresh
VITE_TELEMETRY_REFRESH_MS=1000
VITE_DEBUG=true
```
> Never commit secrets. Ensure `.env*` are listed in `.gitignore.`

## 🧪 Linting (ESLint 9)
This repo ships with ESLint 9 and TypeScript support out of the box.

• Run lint:
```bash
yarn lint
```

• Suggested `eslint.config.js` (matches installed plugins):

```js
// eslint.config.js
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended, // TS rules (typescript-eslint v8)
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        projectService: true, // TS 5 project service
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

## 📡 Telemetry Contract (sample)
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

## 🧭 Compatibility Matrix
Area	      Minimum	      Recommended
Node.js      	18.x	        20.x
npm          	8.x	          10.x
Yarn	        1.22.x	    1.22.15
Vite        	6.x	       6.x latest
Browsers	Last 2 versions of 
          Chrome/Edge/Firefox/Safari	


## 🧯 Troubleshooting
Module “all” not found / resolution error → run `yarn add all` (or `npm i all`) then `yarn dev`.

Port in use → change Vite port: `vite --port 5174` or set `VITE_PORT` and pass via CLI.

No data → check `VITE_WS_URL` / `VITE_API_BASE`, CORS, and device reachability.

3D widget static → verify attitude source mapping (roll/pitch/yaw or quaternion).

<div align="center">
## 🔐 License
This project is released under Mira Space Non-Commercial License (MS-NC).
Educational and non-commercial use only. Commercial use is prohibited without prior written consent.


See [LICENSE.md](LICENSE.md). 

Commercial licensing: **support@miraspace.ai**

**© 2025 Mira Space Inc. *All Rights Reserved.**
</div>

## Launchpad Level 1 Dashboard

[실행·Demo·ESP32 연동 안내](docs/LAUNCHPAD.md) · [통신 JSON 예시](docs/protocol-examples.json) · [검증 기록](docs/VALIDATION.md)

Run `npm run dev` and open `http://localhost:5173/?demo=1`. Run `npm run test:mission` for deterministic BLE and mission validation.
