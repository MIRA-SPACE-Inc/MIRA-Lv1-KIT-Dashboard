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
```

### ⚙️ Configuration (.env)
```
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

Do not commit secrets. Ensure .env* are in .gitignore.



### 📦 Project Structure (example)
```
src/
  assets/               # logos/images
  components/
    OrientationCube/    # 3D attitude widget
    TelemetryCards/     # device/health cards
    Charts/             # line charts etc.
  hooks/                # useTelemetry, useSocket, ...
  lib/                  # api client, ws/mqtt clients
  pages/
  styles/
  App.tsx
  main.tsx
```


### 📡 Telemetry Contract (sample)
```json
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


### 🖼️ Screenshots

Place images in docs/screenshots/ and reference here:

Dashboard Overview — docs/screenshots/overview.png

3D Orientation — docs/screenshots/orientation.png

Telemetry Charts — docs/screenshots/charts.png

![Overview](docs/screenshots/overview.png)
![Orientation](docs/screenshots/orientation.png)
![Charts](docs/screenshots/charts.png)

### 🧪 Tests & 🧹 Lint
```
yarn test      # unit/component tests
yarn lint      # ESLint
yarn format    # Prettier (if configured)
```

Type-Aware ESLint (recommended):

```
// eslint.config.js
import tseslint from 'typescript-eslint'
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default tseslint.config({
  extends: [
    ...tseslint.configs.recommendedTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
  ],
  plugins: { 'react-x': reactX, 'react-dom': reactDom },
  languageOptions: {
    parserOptions: {
      project: ['./tsconfig.node.json', './tsconfig.app.json'],
      tsconfigRootDir: import.meta.dirname,
    },
  },
  rules: {
    ...reactX.configs['recommended-typescript'].rules,
    ...reactDom.configs.recommended.rules,
  },
})
```


### 🧭 Roadmap (excerpt)

 MQTT ingest & offline cache

 Export CSV/PNG from charts

 Configurable widget layout & theming

 Device command palette (safe actions)



### ❓ FAQ

Q. Can I use this for commercial products?
A. No. This repository is licensed under MS-NC License (non-commercial only). Contact us for commercial licensing.

Q. Can I replace the transport?
A. Yes. Implement a new client in src/lib/ and wire into useTelemetry.



### 🧯 Troubleshooting

No data on charts: Check VITE_WS_URL / VITE_API_BASE, CORS, and device connectivity.

3D widget not moving: Confirm attitude source emits roll/pitch/yaw or quaternion and mapping matches.

Pressure looks “off”: Enable/verify normalization to 1 atm (1013.25 hPa).



### 🤝 Contributing

We welcome contributions! Before opening a PR, please read:

Code of Conduct

Contributing Guide



### 🔐 Security

If you discover a vulnerability, please do not open a public issue.
Follow our Security Policy
 for responsible disclosure.



### 🔒 License

This project is released under Mira Space Non-Commercial License (MS-NC License).
Educational and non-commercial use only. Commercial use is prohibited without prior written consent.
See LICENSE
 for full terms.



Commercial licensing: support@miraspace.ai

© 2025 Mira Space Inc. All Rights Reserved.
