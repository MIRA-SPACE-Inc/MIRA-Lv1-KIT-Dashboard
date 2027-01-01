<div align="center">

# MIRA-Lv1-KIT-Dashboard

[![License](https://img.shields.io/badge/License-MS--NC--1.0-121212)]()

![React](https://img.shields.io/badge/React-19.2-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue)
![Vite](https://img.shields.io/badge/Vite-7.x-blue)
![Node](https://img.shields.io/badge/Node-%E2%89%A522-brightgreen)

> **Mira Space CubeSat Kit Lv.1 (MIRA Launchpad)** mission-control dashboard built with **React 19 + TypeScript 5.8 + Vite 7**.
> Visualizes sensor telemetry, device health, camera captures, and 3D attitude in real time.

**English** · **[한국어](README.ko.md)**

</div>
---

## ✨ Features

- **Mission control overview**: attitude, environment, power, and device status in one screen
- **Attitude sensor**: ships with **MPU9250 (9-axis, magnetometer included)**; MPU6500 (6-axis) is also auto-detected and supported
- **Distance sensor page**: ToF distance, color sensor (RGB/Clear), illuminance and color temperature
- **Camera**: capture with camera tokens (10 at power-on, refillable), mirrored preview
- **Bluetooth (external BoT-nLE523)**: main satellite (collector) / sub satellite roles, peer list and detail popup, RSSI distance estimate
- **Safe mode**: minimal telemetry with restricted functions, released from the right-side panel
- **Sensor calibration**: gyro, accelerometer (six-face), magnetometer, color white, ToF offset, CdS dark baseline, altitude reference, RTC
- **Auto IP discovery**: sign in with ID and password only — the satellite address is found automatically (no IP input)
- **6 languages**: English, Japanese, Chinese, French, Hindi, Russian (plus Korean source)
- **3D attitude**: satellite model with explode view and coordinate axes via `@react-three/fiber` + `three`
- **Charts**: telemetry history plots with `recharts` (latest 1 minute retained, CSV/JSON download)

---

## 🚀 Quick Start (Do this first)

> **You must install dependencies and then run the dev server.**
> **Use exactly one** of the package managers below.

**npm (recommended)**
```bash
npm install
npm run dev
```

**Yarn**
```bash
yarn install
yarn dev
```

- Dev server: http://localhost:5173
Install first while connected to the internet. The satellite Wi-Fi has no internet, so cloning and `npm install` will fail if you join it first.

1. Install Node.js 22 or later
2. While online: `git clone https://github.com/MIRA-SPACE-Inc/MIRA-Lv1-KIT-Dashboard.git`, then `cd MIRA-Lv1-KIT-Dashboard` and `npm install`
3. Then switch the PC Wi-Fi to the satellite AP (`MIRA-SAT-XXX`) and run `npm run dev`
4. Open http://localhost:5173 and sign in with the satellite ID and password (address is found automatically)
- Production build + preview:

```bash
npm run build
npm run preview
```

> ⚠️ **Password caution**: the dashboard password (`HTTP_PASSWORD`) must be **different from the Wi-Fi password (`AP_PASSWORD`)** and **at least 8 characters**. Otherwise Wi-Fi works but the dashboard login does not.
>
> Firmware: **Mira-Launchpad-v1.0.5**. A PC without Wi-Fi needs a USB Wi-Fi dongle to join the satellite AP.

## ⚙️ Scripts
| Script | What it does |
|---|---|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Type-check + Vite build (`tsc -b && vite build`) |
| `npm run preview` | Preview built bundle |
| `npm run lint` | Run ESLint 9 |
| `npm run test:mission` | Mission/attitude/distance-sensor/raw-protocol checks |
| `npm run test:i18n` | Full-source i18n audit (6 languages) |

## 🧱 Tech Stack & Dependencies
Runtime/Build: Node ≥22, Vite 7.3

Core: React 19.2, ReactDOM 19.2, TypeScript 5.8

3D: `three@^0.176.0`, `@react-three/fiber@^9.1.2`, `@react-three/drei@^10.0.7`

Charts/UI: `recharts@^2.15.3`, `styled-components@^6.1.18`, `react-icons@^5.5.0`

Linting: ESLint 9, `@eslint/js`, `typescript-eslint@^8.30.1`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`

## 📦 Project Structure (example)
```text
src/
  assets/               # logos/images
  components/           # shared UI
  lib/                  # session, i18n, helpers
  mission/              # mission-control pages and widgets
  App.tsx
  main.tsx
scripts/                # mission / i18n / protocol checks
public/                 # static assets (branding, models)
```

## 🔧 Configuration
No `.env` file is required for normal use. The dev server proxies `/api/v1/*` to the satellite (default `http://192.168.4.1`, override with `VITE_MIRA_TARGET`). Firmware v1.0.5 reflects CORS for allowed origins (localhost, private IP, file://) and supports `X-Mira-Token` authentication, so the single-file HTML dashboard can also connect directly.

> Never commit secrets. Ensure `.env*` are listed in `.gitignore`.

## 🧪 Linting (ESLint 9)
This repo ships with ESLint 9 and TypeScript support out of the box.

```bash
npm run lint
```

## 📡 Telemetry Contract (sample)
The satellite serves a session-cookie HTTP API under `/api/v1/*`. Fast attitude lines carry 24 fields (A) and full telemetry lines 152 fields (T), including camera tokens (fields 150–151) and safe mode (field 152).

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
| Area | Minimum | Recommended |
|---|---|---|
| Node.js | 22.x | 22.x latest |
| npm | 10.x | 10.x latest |
| Vite | 7.x | 7.x latest |
| Browsers | Last 2 versions of Chrome/Edge/Firefox/Safari | |

## 🧯 Troubleshooting
- **Satellite not found** → check the PC is joined to the satellite Wi-Fi AP and the satellite is powered on. The dashboard probes the remembered address, then 192.168.4.1 / 3.1 / 5.1 / 2.1 / 10.1.
- **Wi-Fi connects but login fails** → the dashboard password must differ from the Wi-Fi password and be at least 8 characters.
- **Port in use** → change the Vite port: `npm run dev -- --port 5174`.
- **3D widget static** → verify the attitude source mapping (roll/pitch/yaw or quaternion) and that telemetry is arriving.

<div align="center">

## 🔐 License
This project is released under Mira Space Non-Commercial License (MS-NC).
Educational and non-commercial use only. Commercial use is prohibited without prior written consent.

See [LICENSE.md](LICENSE.md).

Commercial licensing: **support@miraspace.ai**

**© 2027 Mira Space Inc. *All Rights Reserved.***
</div>

## Launchpad Level 1 Dashboard

Run `npm run dev` and open `http://localhost:5173/`, then sign in with the satellite ID and password. Run `npm run test:mission` and `npm run test:i18n` for deterministic validation.
