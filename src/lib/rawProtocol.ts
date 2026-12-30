/** MIRA Launchpad Level 1 — Raw 통신 프로토콜 파서 (raw v1, 2026-12-12).
 *
 *  순서표·샘플·코드표의 원본은 ~/workspace/mira-lv1-raw-protocol.md 입니다.
 *  텔레메트리는 JSON이 아니라 측정값만 정해진 순서대로 콤마로 이어 보낸
 *  숫자열입니다. 규칙은 네 가지뿐입니다:
 *
 *  1. 값은 정해진 순서대로, 이름 없이 보냅니다. 순서표가 곧 이름표입니다.
 *  2. 첫 칸은 패킷 종류입니다. `T` = 전체 텔레메트리(152칸,
 *     구 펌웨어는 안전 모드 칸이 없는 151칸, 토큰 칸도 없는
 *     149칸도 보냅니다),
 *     `A` = 빠른 자세(24칸).
 *  3. 값이 없으면(센서 없음, 읽기 실패) 그 칸을 비웁니다. 칸 수는 항상
 *     같으므로 순서가 밀리지 않습니다. 빈 칸은 null("값 없음")입니다.
 *  4. 참/거짓은 1/0, 상태는 코드표의 숫자입니다.
 *
 *  명령(보정·VLOP·LED·RTC·사진)은 기존 HTTP + JSON 그대로이고, 바뀐 것은
 *  텔레메트리 데이터 경로뿐입니다. 이 모듈은 순수 TypeScript라
 *  scripts/check-raw.mjs에서 단위 테스트합니다.
 *
 *  측정값과 추정값 구분 (프로토콜 문서 §5): 전압·전류·온도 등 센서가 직접
 *  잰 값은 측정값, 배터리 잔량 %·단자 전압·충전 상태·쿼터니언·색 이름은
 *  추정값입니다. 화면에서는 추정값에 "추정" 표시를 붙입니다.
 */

export const RAW_ATTITUDE_FIELDS = 24;
export const RAW_TELEMETRY_FIELDS = 152;
/** 구 펌웨어 T줄 칸 수(촬영 토큰까지): 152번 안전 모드 칸이
 *  없습니다(safeMode null). */
export const RAW_TELEMETRY_FIELDS_NO_SAFE_MODE = 151;
/** 더 구 펌웨어 T줄 칸 수: 150–151번 촬영 토큰 칸도 없습니다(토큰 null). */
export const RAW_TELEMETRY_FIELDS_LEGACY = 149;

/** 한 칸의 숫자값. 빈 칸·숫자가 아닌 칸은 null(값 없음). */
type Num = number | null;
/** 1/0 칸. 빈 칸은 null. */
type Bool = boolean | null;
type Vec3 = [Num, Num, Num];

export interface RawAttitude {
  /** 원문 한 줄 (개행 제거). */
  line: string;
  /** 2번 칸: 계산할 때마다 +1. mutex가 바쁘면 직전 줄이 재전송돼 순번이 같습니다. */
  sequence: number;
  /** 3번 칸: 계산 시각 (부팅 후 ms). 예측 보간(데드레커닝)의 기준입니다. */
  uptimeMs: number;
  /** 4번 칸: 0이면 뒤 칸은 비어 있습니다. */
  ready: boolean;
  /** 5–8번 칸: 쿼터니언 [x, y, z, w] (Fusion 계산값 = 추정). */
  quatXyzw: [Num, Num, Num, Num];
  /** 9–11번 칸: 보정된 자이로 (°/s). 예측 보간에 씁니다. */
  gyroDpsCorr: Vec3;
  /** 12–14번 칸: 보정된 가속도 (g). */
  accelGCorr: Vec3;
  /** 15–17번 칸: 보정된 자력 (µT). */
  magUtCorr: Vec3;
  /** 18번 칸: 자력 유효. */
  magValid: Bool;
  /** 19번 칸: 정지 상태. */
  still: Bool;
  /** 20번 칸: 자력 보정됨. */
  magCalibrated: Bool;
  /** 21번 칸: 융합 속도 실측 (Hz). */
  fusionRateHz: Num;
  /** 22번 칸: 가속도 기각. */
  accelRejected: Bool;
  /** 23번 칸: 자력 기각. */
  magRejected: Bool;
  /** 24번 칸: 보정 플래그 (1=자이로, 2=가속도, 4=자력). */
  calibFlags: Num;
}

export interface RawPeer {
  /** 신호세기 (dBm). 비어 있으면 그 슬롯에 상대 위성이 없습니다. */
  rssiDbm: Num;
  /** 데이터 나이 (ms). */
  ageMs: Num;
  temperatureC: Num;
  humidityPct: Num;
  pressureHpa: Num;
  voltageV: Num;
  distanceMm: Num;
  /** 색 미리보기 R/G/B (0–255). */
  rgb: Vec3;
  cameraReady: Bool;
}

export interface RawTelemetry {
  /** 원문 한 줄 (개행 제거). 원문 표시는 1초마다 갱신합니다. */
  line: string;
  sequence: number;
  uptimeMs: number;
  environment: { temperatureC: Num; humidityPct: Num; pressureHpa: Num };
  imu: {
    accelGRaw: Vec3;
    gyroDpsRaw: Vec3;
    gyroDpsCorr: Vec3;
    magCountsRaw: Vec3;
    accelGCorr: Vec3;
    magUtCorr: Vec3;
    quatXyzw: [Num, Num, Num, Num];
    chipTempC: Num;
    ahrsReady: Bool;
    still: Bool;
    fusionRateHz: Num;
    magFieldUt: Num;
    calibFlags: Num;
    accelRejected: Bool;
    magRejected: Bool;
  };
  rtc: {
    year: Num; month: Num; day: Num; hour: Num; minute: Num; second: Num;
    tempC: Num;
    /** 44번 칸 코드: 0 정상, 1 읽기 실패, 2 시간 설정 필요, 3 잘못된 시간. */
    statusCode: Num;
    clockSynced: Bool;
  };
  power: {
    /** 46번 칸: 배터리 레일 전압 (측정값, V). 단자 전압이 아닙니다. */
    batteryRailV: Num;
    /** 47번 칸: 배터리 잔량 추정 (%, LiPo 방전 곡선 표). 추정값입니다. */
    batteryLevelEstPct: Num;
    /** 48번 칸: 부하 전류 (측정값, A). */
    loadA: Num;
    /** 49번 칸: 부하 전력 (측정값 기반, W). */
    loadW: Num;
    /** 50번 칸: 메인 션트 전압 (mV). */
    mainShuntMv: Num;
    /** 51번 칸: 메인 INA 종류 (219/226, 0=모름). */
    mainInaType: Num;
    /** 52–54번 칸: 솔라 전압/전류/전력 (측정값). */
    solarV: Num;
    solarA: Num;
    solarW: Num;
    /** 55번 칸: 솔라 션트 전압 (mV). */
    solarShuntMv: Num;
    /** 56번 칸: 솔라 INA 종류 (219/226, 0=모름). */
    solarInaType: Num;
    /** 57번 칸: 배터리 단자 전압 추정 (레일 + 전류×션트저항, V). 추정값입니다. */
    batteryTerminalVEst: Num;
    /** 58번 칸: 충전 상태 코드 (0 모름/1 솔라 충전/2 완료 추정/3 방전/4 외부 전원 추정). 추정값입니다. */
    chargeStateCode: Num;
  };
  /** 59–62번 칸: CdS 1–4 전압 (V). 어느 면인지는 실물 확인이 필요합니다. */
  cdsV: [Num, Num, Num, Num];
  color: {
    clear: Num; red: Num; green: Num; blue: Num;
    gain: Num;
    integrationMs: Num;
    saturated: Bool;
    /** 70번 칸: 색 이름 코드 (분류 결과 = 추정). */
    nameCode: Num;
    previewRgb: Vec3;
    whiteCalibrated: Bool;
    /** 75번 칸: 칩 ID (68=TCS34725, 77=TCS34727). */
    chipId: Num;
    signalLevelPct: Num;
    nearSaturation: Bool;
    ledOnDuringSample: Bool;
  };
  optical: {
    /** 79번 칸: 색센서 상태 코드 (12 = disabled, 안전 모드). */
    tcsStatusCode: Num;
    /** 80번 칸: RGB LED 상태 코드 (7 = disabled, 안전 모드). */
    rgbLedCode: Num;
    rgbLedPwm: Vec3;
    /** 84번 칸: RGB 모드 (0 자동/1 수동/2 송신). */
    rgbModeCode: Num;
    manualRgb: Vec3;
    blankForSample: Bool;
    /** 89번 칸: 색센서 조명 LED_CTL (GPIO15). */
    ledCtl: Bool;
    /** 90번 칸: ESP32 내장 LED (GPIO4 플래시 LED). PCB RGB LED와 별개입니다. */
    builtinLed: Bool;
    txActive: Bool;
    /** 92번 칸: 송신 결과 코드. */
    txResultCode: Num;
    symbolsSent: Num;
    symbolsTotal: Num;
    symbolMs: Num;
  };
  distance: {
    rawMm: Num;
    validMm: Num;
    /** 98번 칸: 거리 상태 코드 (4 = disabled, 안전 모드). */
    statusCode: Num;
    tofAck: Bool;
  };
  whiteCalibration: {
    /** 100번 칸: 보정 상태 코드. */
    statusCode: Num;
    requestId: Num;
    collected: Num;
    target: Num;
    stored: Bool;
    applied: Bool;
    whiteRgb: Vec3;
    /** 109–110번 칸: LED 흰색 밸런스 G/B (R은 255 고정). */
    ledWhiteG: Num;
    ledWhiteB: Num;
  };
  statusLed: { red: Bool; green: Bool; blue: Bool };
  system: {
    cameraReady: Bool;
    /** 115번 칸: 카메라 모델 코드 (2640/3660, 0=모름). */
    cameraModelCode: Num;
    cameraEnabled: Bool;
    apReady: Bool;
    apClients: Num;
    sensorBusReady: Bool;
    /** 120번 칸: 센서 버스 상태 코드. */
    sensorBusStatusCode: Num;
    /** 121번 칸: IMU 상태 코드. */
    imuStatusCode: Num;
    /** 122번 칸: I2C 응답 개수 (목록이 아니라 개수만 옵니다). */
    i2cAckCount: Num;
    /** 123번 칸: 외장 블루투스 모듈(BoT-nLE523) 준비됨. ESP32 내장 BLE는
     *  사용하지 않습니다(카메라와 동시 사용을 위해 외장 모듈만 씁니다). */
    extBleReady: Bool;
    /** 124번 칸: 이 위성이 연결을 거는 쪽(Client)인지 여부. */
    extBleCollector: Bool;
    /** 125번 칸: 상대 위성 수. */
    peerCount: Num;
  };
  /** 126–136, 137–147번 칸: 외장 모듈로 받은 상대 위성 2슬롯 (고정).
   *  슬롯 순서: RSSI, 나이, 온도, 습도, 기압, 전압, 거리, R, G, B, 카메라. */
  peers: [RawPeer, RawPeer];
  /** 148–149번 칸: 외장 모듈 브리지 수신 바이트 / 연결 핀. */
  bleBridge: { rxBytes: Num; connectedPin: Bool };
  /** 150–151번 칸: 촬영 토큰 남은 수 / 전체 수. 부팅 시 10개로
   *  시작해 촬영 성공마다 1개씩 줄고, 0이면 펌웨어가 촬영 요청을
   *  403 camera_tokens_exhausted로 거부합니다. 구 펌웨어(149칸)는
   *  두 값 모두 null(값 없음)입니다. */
  cameraTokens: { remaining: Num; total: Num };
  /** 152번 칸: 안전/저전력 모드 0/1. 구 펌웨어(151·149칸)는
   *  칸이 없어 null(값 없음)입니다. */
  safeMode: Bool;
}

/* ---------------- 코드표 (프로토콜 문서 §4) ----------------
 * 숫자 코드를 기존 화면이 쓰던 상태 문자열로 되돌리는 표입니다.
 * 펌웨어가 문자열을 코드로 바꿀 때 쓴 목록과 순서가 같습니다. */

export const RTC_STATUS_BY_CODE = ["ok", "read_failed", "clock_needs_setting", "invalid_time"] as const;
export const COLOR_NAME_BY_CODE = ["dark", "white", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "manual"] as const;
export const TCS_STATUS_BY_CODE = ["ok", "tx_paused", "rgb_blank_failed", "optical_busy", "led_test", "saturated", "warming_up", "no_ack", "read_failed", "conversion_timeout", "wrong_device", "init_failed", "disabled"] as const;
export const RGB_LED_BY_CODE = ["applied", "manual", "tx", "test", "white_preview", "off_dark", "off_invalid_sample", "disabled", "driver_unavailable", "write_failed", "busy"] as const;
export const RGB_MODE_BY_CODE = ["auto", "manual", "tx"] as const;
/** 9 = 기타 (목록에 없는 상태). */
export const TX_RESULT_BY_CODE: Record<number, string> = { 0: "idle", 1: "running", 2: "completed", 3: "stopped", 4: "error", 9: "other" };
export const DISTANCE_STATUS_BY_CODE = ["ok", "out_of_range", "no_ack", "read_failed", "disabled"] as const;
/** 9 = 기타. */
export const WHITE_STATUS_BY_CODE: Record<number, string> = { 0: "idle", 1: "measuring", 2: "saved", 3: "saturated", 4: "sensor_error", 5: "led_blank_failed", 6: "storage_error", 9: "other" };
/** 9 = 기타. */
export const SENSOR_BUS_STATUS_BY_CODE: Record<number, string> = { 0: "ok", 1: "disabled", 2: "wire_begin_failed", 3: "bus_lines_low", 4: "scan_timeout", 5: "scan_error", 6: "no_ack", 7: "not_started", 9: "other" };
/** 9 = 기타. */
export const IMU_STATUS_BY_CODE: Record<number, string> = { 0: "ok", 1: "not_started", 2: "no_ack", 3: "wrong_id", 4: "init_failed", 5: "read_failed", 9: "other" };

/** 충전 상태 코드 → 화면 문구. TP4056의 CHRG/STDBY가 ESP32에 연결돼 있지
 *  않아 솔라 전류(측정값)와 전압 추세로 판단한 추정값입니다. */
export const CHARGE_STATE_LABELS: Record<number, string> = {
  0: "충전 상태 모름",
  1: "솔라 충전 중 (추정)",
  2: "충전 완료 추정",
  3: "방전 중 (입력 없음)",
  4: "외부 전원 추정 (USB 등)",
};

export const codeName = (
  table: readonly string[] | Record<number, string>,
  code: Num,
): string | null => {
  if (code === null || !Number.isInteger(code)) return null;
  const name = (table as Record<number, string>)[code];
  return typeof name === "string" ? name : null;
};

/* ---------------- 파싱 ---------------- */

const splitLine = (line: string, kind: "A" | "T", fields: number): string[] => {
  const text = line.trim();
  const parts = text.split(",");
  if (parts[0] !== kind || parts.length !== fields) {
    throw new Error(
      `Raw ${kind} 패킷 형식이 올바르지 않습니다 (칸 수 ${parts.length}/${fields}).`,
    );
  }
  return parts;
};

/** T줄은 새 펌웨어 152칸과 구 펌웨어 151칸(안전 모드 칸 없음)·
 *  149칸(토큰 칸도 없음)을 모두 받습니다. */
const splitTelemetryLine = (line: string): string[] => {
  const parts = line.trim().split(",");
  if (
    parts[0] !== "T" ||
    (parts.length !== RAW_TELEMETRY_FIELDS &&
      parts.length !== RAW_TELEMETRY_FIELDS_NO_SAFE_MODE &&
      parts.length !== RAW_TELEMETRY_FIELDS_LEGACY)
  ) {
    throw new Error(
      `Raw T 패킷 형식이 올바르지 않습니다 (칸 수 ${parts.length}/${RAW_TELEMETRY_FIELDS}).`,
    );
  }
  return parts;
};


/** 순서표 번호(1부터)로 칸을 읽습니다. 빈 칸·숫자 아님은 null. */
const numAt = (parts: string[], order: number): Num => {
  const raw = parts[order - 1];
  if (raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};

const boolAt = (parts: string[], order: number): Bool => {
  const value = numAt(parts, order);
  return value === null ? null : value !== 0;
};

/** 토큰 칸: 0 이상의 정수만 인정하고, 빈 칸·그 외 값은 null(값 없음). */
const tokenAt = (parts: string[], order: number): Num => {
  const value = numAt(parts, order);
  return value !== null && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
};

const vec3At = (parts: string[], firstOrder: number): Vec3 => [
  numAt(parts, firstOrder),
  numAt(parts, firstOrder + 1),
  numAt(parts, firstOrder + 2),
];

const requiredInt = (parts: string[], order: number, label: string): number => {
  const value = numAt(parts, order);
  if (value === null || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Raw 패킷의 ${label} 값이 올바르지 않습니다.`);
  }
  return value;
};

/** 빠른 자세 `A` 한 줄 파싱 (24칸). 형식이 틀리면 throw — 호출 쪽은
 *  마지막 자세를 유지하세요. ready=0이면 뒤 칸이 비어 있을 수 있습니다. */
export const parseRawAttitude = (line: string): RawAttitude => {
  const p = splitLine(line, "A", RAW_ATTITUDE_FIELDS);
  return {
    line: line.trim(),
    sequence: requiredInt(p, 2, "순번"),
    uptimeMs: requiredInt(p, 3, "계산 시각"),
    ready: boolAt(p, 4) === true,
    quatXyzw: [numAt(p, 5), numAt(p, 6), numAt(p, 7), numAt(p, 8)],
    gyroDpsCorr: vec3At(p, 9),
    accelGCorr: vec3At(p, 12),
    magUtCorr: vec3At(p, 15),
    magValid: boolAt(p, 18),
    still: boolAt(p, 19),
    magCalibrated: boolAt(p, 20),
    fusionRateHz: numAt(p, 21),
    accelRejected: boolAt(p, 22),
    magRejected: boolAt(p, 23),
    calibFlags: numAt(p, 24),
  };
};

const peerAt = (p: string[], firstOrder: number): RawPeer => ({
  rssiDbm: numAt(p, firstOrder),
  ageMs: numAt(p, firstOrder + 1),
  temperatureC: numAt(p, firstOrder + 2),
  humidityPct: numAt(p, firstOrder + 3),
  pressureHpa: numAt(p, firstOrder + 4),
  voltageV: numAt(p, firstOrder + 5),
  distanceMm: numAt(p, firstOrder + 6),
  rgb: vec3At(p, firstOrder + 7),
  cameraReady: boolAt(p, firstOrder + 10),
});

/** 전체 텔레메트리 `T` 한 줄 파싱 (152칸, 구 펌웨어 151·149칸도 허용). */
export const parseRawTelemetry = (line: string): RawTelemetry => {
  const p = splitTelemetryLine(line);
  return {
    line: line.trim(),
    sequence: requiredInt(p, 2, "순번"),
    uptimeMs: requiredInt(p, 3, "부팅 후 시간"),
    environment: {
      temperatureC: numAt(p, 4),
      humidityPct: numAt(p, 5),
      pressureHpa: numAt(p, 6),
    },
    imu: {
      accelGRaw: vec3At(p, 7),
      gyroDpsRaw: vec3At(p, 10),
      gyroDpsCorr: vec3At(p, 13),
      magCountsRaw: vec3At(p, 16),
      accelGCorr: vec3At(p, 19),
      magUtCorr: vec3At(p, 22),
      quatXyzw: [numAt(p, 25), numAt(p, 26), numAt(p, 27), numAt(p, 28)],
      chipTempC: numAt(p, 29),
      ahrsReady: boolAt(p, 30),
      still: boolAt(p, 31),
      fusionRateHz: numAt(p, 32),
      magFieldUt: numAt(p, 33),
      calibFlags: numAt(p, 34),
      accelRejected: boolAt(p, 35),
      magRejected: boolAt(p, 36),
    },
    rtc: {
      year: numAt(p, 37), month: numAt(p, 38), day: numAt(p, 39),
      hour: numAt(p, 40), minute: numAt(p, 41), second: numAt(p, 42),
      tempC: numAt(p, 43),
      statusCode: numAt(p, 44),
      clockSynced: boolAt(p, 45),
    },
    power: {
      batteryRailV: numAt(p, 46),
      batteryLevelEstPct: numAt(p, 47),
      loadA: numAt(p, 48),
      loadW: numAt(p, 49),
      mainShuntMv: numAt(p, 50),
      mainInaType: numAt(p, 51),
      solarV: numAt(p, 52),
      solarA: numAt(p, 53),
      solarW: numAt(p, 54),
      solarShuntMv: numAt(p, 55),
      solarInaType: numAt(p, 56),
      batteryTerminalVEst: numAt(p, 57),
      chargeStateCode: numAt(p, 58),
    },
    cdsV: [numAt(p, 59), numAt(p, 60), numAt(p, 61), numAt(p, 62)],
    color: {
      clear: numAt(p, 63), red: numAt(p, 64), green: numAt(p, 65), blue: numAt(p, 66),
      gain: numAt(p, 67),
      integrationMs: numAt(p, 68),
      saturated: boolAt(p, 69),
      nameCode: numAt(p, 70),
      previewRgb: vec3At(p, 71),
      whiteCalibrated: boolAt(p, 74),
      chipId: numAt(p, 75),
      signalLevelPct: numAt(p, 76),
      nearSaturation: boolAt(p, 77),
      ledOnDuringSample: boolAt(p, 78),
    },
    optical: {
      tcsStatusCode: numAt(p, 79),
      rgbLedCode: numAt(p, 80),
      rgbLedPwm: vec3At(p, 81),
      rgbModeCode: numAt(p, 84),
      manualRgb: vec3At(p, 85),
      blankForSample: boolAt(p, 88),
      ledCtl: boolAt(p, 89),
      builtinLed: boolAt(p, 90),
      txActive: boolAt(p, 91),
      txResultCode: numAt(p, 92),
      symbolsSent: numAt(p, 93),
      symbolsTotal: numAt(p, 94),
      symbolMs: numAt(p, 95),
    },
    distance: {
      rawMm: numAt(p, 96),
      validMm: numAt(p, 97),
      statusCode: numAt(p, 98),
      tofAck: boolAt(p, 99),
    },
    whiteCalibration: {
      statusCode: numAt(p, 100),
      requestId: numAt(p, 101),
      collected: numAt(p, 102),
      target: numAt(p, 103),
      stored: boolAt(p, 104),
      applied: boolAt(p, 105),
      whiteRgb: vec3At(p, 106),
      ledWhiteG: numAt(p, 109),
      ledWhiteB: numAt(p, 110),
    },
    statusLed: { red: boolAt(p, 111), green: boolAt(p, 112), blue: boolAt(p, 113) },
    system: {
      cameraReady: boolAt(p, 114),
      cameraModelCode: numAt(p, 115),
      cameraEnabled: boolAt(p, 116),
      apReady: boolAt(p, 117),
      apClients: numAt(p, 118),
      sensorBusReady: boolAt(p, 119),
      sensorBusStatusCode: numAt(p, 120),
      imuStatusCode: numAt(p, 121),
      i2cAckCount: numAt(p, 122),
      extBleReady: boolAt(p, 123),
      extBleCollector: boolAt(p, 124),
      peerCount: numAt(p, 125),
    },
    peers: [peerAt(p, 126), peerAt(p, 137)],
    bleBridge: { rxBytes: numAt(p, 148), connectedPin: boolAt(p, 149) },
    cameraTokens: { remaining: tokenAt(p, 150), total: tokenAt(p, 151) },
    safeMode: boolAt(p, 152),
  };
};

/** 세 칸이 모두 있는 벡터만 숫자 배열로. 하나라도 비면 null —
 *  반쪽 벡터로 자세·색을 만들지 않습니다. */
export const vec3Numbers = (v: Vec3): [number, number, number] | null =>
  v[0] !== null && v[1] !== null && v[2] !== null ? [v[0], v[1], v[2]] : null;

export const quatNumbers = (
  q: [Num, Num, Num, Num],
): [number, number, number, number] | null =>
  q[0] !== null && q[1] !== null && q[2] !== null && q[3] !== null
    ? [q[0], q[1], q[2], q[3]]
    : null;
