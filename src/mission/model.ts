export type Role = 'A' | 'B';
/** Attitude IMU fitted to the satellite. MPU9250 is 9-axis (AK8963
 *  magnetometer inside); MPU6500 is the same accel/gyro die family
 *  without a magnetometer (6-axis), so it has no geomagnetic heading. */
export type ImuModel = 'MPU9250' | 'MPU6500';
export type LinkState = 'idle'|'scanning'|'blocked'|'confirm'|'connecting'|'receiving'|'stale'|'timeout'|'disconnected';
export type Quaternion = [number,number,number,number]; // x,y,z,w; right-handed body→world
export type RPY = {roll:number;pitch:number;yaw:number};
export interface Reading<T> { value:T; valid:boolean; measuredAt:number; deviceTime?:number; receivedAt:number; sequence:number; satelliteId:string }
export interface Spectrum { bands:number[]; clear:number; nir:number; gain:number; integrationMs:number; saturated:boolean; source:string; flickerHz:number|null; flickerValid:boolean }
/** Extra fields the ESP32-CAM V1.0 firmware reports in its telemetry sample
 *  (schema mira.cam-v1.sample). The firmware sends no spectrum (AS7341)
 *  data and no epoch measuredAt, so those stay null / browser-received
 *  time. It does send a filtered attitude since the AHRS change
 *  (imu.quat_xyzw + imu.ahrs, Mahony 9-axis @ 100 Hz); the dashboard
 *  prefers that quaternion and falls back to computing roll/pitch/yaw
 *  from raw accel/mag when it is absent (old firmware). Battery percent
 *  is null when the firmware has no voltage calibration table
 *  (BATTERY_LEVEL_V unset). */
export interface ColorValue { red:number; green:number; blue:number; clear:number; previewRgb:number[]|null; name:string|null; gain:number|null; integrationMs:number|null; saturated:boolean; whiteCalibrated:boolean; model:string|null; chipId:number|null;
 /** VLOP extension fields (manual §12; absent on old firmware -> null). */
 gainCode?:number|null; integrationCycles?:number|null; atime?:number|null;
 saturationLimit?:number|null; signalLevelPct?:number|null; clearPerMs?:number|null;
 normalizedClear?:number|null; nearSaturation?:boolean|null; saturatedChannels?:string[]|null;
 configApplied?:boolean|null; configPersisted?:boolean|null; configAppliedUptimeMs?:number|null;
 samplesValid?:number|null; samplesInvalid?:number|null; samplesSaturated?:number|null;
 i2cErrors?:number|null; lastRgbc?:number[]|null; lastSampleUptimeMs?:number|null;
 lastAttemptUptimeMs?:number|null; ledOnDuringSample?:boolean|null }
/** VLOP colour meta present even without a fresh RGBC (TX paused, LED test,
 *  sensor unresponsive): config, counters and last_rgbc (manual §12.2). */
export interface VlopMeta {
 gain:number|null; integrationMs:number|null; gainCode:number|null; integrationCycles:number|null;
 atime:number|null; saturationLimit:number|null; configApplied:boolean|null;
 configPersisted:boolean|null; configAppliedUptimeMs:number|null;
 samplesValid:number|null; samplesInvalid:number|null; samplesSaturated:number|null;
 i2cErrors:number|null; lastRgbc:number[]|null; lastSampleUptimeMs:number|null;
 lastAttemptUptimeMs:number|null; chipId:number|null; model:string|null }
export interface VlopTxStatus { active:boolean; result:string|null; symbolsSent:number|null;
 total:number|null; symbolMs:number|null; startedUptimeMs:number|null; lastDurationMs:number|null }
export interface V1PeerTelemetry { sequence:number; temperature_c?:number; humidity_pct?:number; pressure_hpa?:number; battery_v?:number; distance_mm?:number; rgb?:number[]; camera_ready?:boolean }
export interface V1Peer { address:string; name:string; connected:boolean; rssi_at_scan:number; age_ms?:number; telemetry?:V1PeerTelemetry }
/** External Bluetooth module (BoT-nLE523) status from raw telemetry.
 *  Bluetooth runs on the external module only — the ESP32 built-in BLE
 *  is not used, so the camera and Bluetooth work at the same time.
 *  `name` is the module's advertised name (the satellite name, up to 8
 *  chars); the raw T line carries no name, so it stays null here and the
 *  접근 · BLE card reads it from GET /api/v1/ble/ext/status instead.
 *  `collector` = this satellite is the Client side that finds and
 *  connects to the peer. */
export interface SatelliteBleStatus { ready:boolean; name:string|null; collector:boolean; peerCount:number|null; peers:V1Peer[] }
/** Firmware AHRS filter status (MiraCamV1.ino, Mahony 9-axis @ 100 Hz).
 *  Null/absent on old firmware. `magCalibrated` is true only after the
 *  satellite has been rotated enough for a per-axis hard-iron span;
 *  `still` reports the filter's own still detector (slow bias re-learn). */
export interface AhrsStatus { filter:string|null; rateHz:number|null; kp:number|null; ki:number|null; gyroBiasDps:number[]|null; accelBiasG:number[]|null; magOffsetCounts:number[]|null; magCalibrated:boolean; still:boolean; ready:boolean }
export interface Satellite {
 id:string; role:Role; firmware:string; uptimeMs:number; sequence:number; measuredAt:number; receivedAt:number; clockSynced:boolean; valid:boolean;
 attitude:Reading<RPY & {quaternion?:Quaternion; calibrated:boolean; source?:'firmware'|'dashboard'}>|null;
 cds:Reading<number[]>|null; distance:Reading<number>|null; spectrum:Reading<Spectrum>|null;
 battery:Reading<{voltage:number;percent:number|null;loadCurrent?:number|null;
  /** Raw 프로토콜 전원 상세 (측정값과 추정값 구분): voltage=레일 전압(측정),
   *  percent=잔량 추정, terminalVoltageEst=단자 전압 추정,
   *  chargeStateCode=충전 상태 코드(추정, 0 모름/1 솔라 충전/2 완료 추정/
   *  3 방전/4 외부 전원 추정). 솔라 전압·전류·전력은 측정값이다. */
  loadPowerW?:number|null;solarVoltage?:number|null;solarCurrent?:number|null;
  solarPowerW?:number|null;terminalVoltageEst?:number|null;
  chargeStateCode?:number|null;mainInaType?:number|null;solarInaType?:number|null;
  mainShuntMv?:number|null;solarShuntMv?:number|null}>|null;
 environment:Reading<{temperature:number;humidity:number|null;pressure:number;sensor:'BME280'|'BMP280'}>|null;
 camera:{state:'idle'|'capturing'|'ready'|'error';capturedAt?:number;fileId?:string}; missionStage:string;
 color?:Reading<ColorValue>|null;
 vlop?:VlopMeta|null;
 imu?:{accelG:number[];gyroDps:number[];magCounts:number[]|null;gyroDpsCorr?:number[]|null;quatXyzw?:Quaternion|null}|null;
 ahrs?:AhrsStatus|null;
 /** IMU state (dashboard-side view of the firmware imu_status field).
  *  'ok' = IMU data present; 'no_ack' = 0x69 did not ACK on the I2C bus;
  *  'init_failed' = WHO_AM_I mismatch / init or read failure (firmware
  *  wrong_id / init_failed / read_failed); null = unknown (old firmware
  *  without a sensor_bus_ack list, or init not started yet). */
 imuStatus?:'ok'|'no_ack'|'init_failed'|null;
 /** Fitted IMU from firmware imu.model. Old firmware sent no model and
  *  only ever supported the MPU9250, so the parser defaults it to
  *  'MPU9250'; null only while the model is genuinely unknown (raw
  *  line with the IMU not answering yet). */
 imuModel?:ImuModel|null;
 /** Firmware imu.has_magnetometer. false = MPU6500 (6-axis): every
  *  magnetometer readout is 해당 없음 (neutral), never ERR — the
  *  sensor is absent by design, not broken. */
 imuHasMagnetometer?:boolean|null;
 /** Firmware imu.who_am_i (WHO_AM_I register value), when reported. */
 imuWhoAmI?:number|null;
 rtc?:{status:string;localTime:string|null}|null;
 opticalStatus?:{rgbLed:string|null;tcs34725:string|null;distance:string|null;ledCtl:string|null;ledCtlGpio:number|null;rgbLedPwm:number[]|null;rgbLedMode?:string|null;rgbLedManualRgb?:number[]|null;rgbLedBlankForSample?:boolean|null;tx?:VlopTxStatus|null}|null;
 whiteCalibration?:{status:string;requestId:number|null;collected?:number|null;target?:number|null;stored?:boolean|null;applied?:boolean|null;whiteRgb?:number[]|null}|null;
 /** ESP32 내장 LED (GPIO4 플래시 LED) 상태. PCB RGB LED D7/D8·상태 LED·
  *  색센서 조명(LED_CTL)과 별개이며 POST /api/v1/led/builtin으로 켜고 끈다. */
 builtinLed?:boolean|null;
 /** IMU 상세 (Raw 텔레메트리): 보정 가속도/자력, 칩 온도, 자기장 세기,
  *  보정 플래그(1 자이로/2 가속도/4 자력), 기각 상태. */
 imuDetail?:{accelGCorr:number[]|null;magUtCorr:number[]|null;magCounts?:number[]|null;chipTempC:number|null;magFieldUt:number|null;calibFlags:number|null;accelRejected:boolean|null;magRejected:boolean|null;magValid?:boolean|null}|null;
 rtcTempC?:number|null;
 /** I2C 응답 개수 (Raw는 목록이 아니라 개수만 보낸다). */
 i2cAckCount?:number|null;
 /** 외장 모듈(BoT-nLE523) 브리지: 수신 바이트 / 연결 핀 (T 148–149). */
 bleBridge?:{rxBytes:number|null;connectedPin:boolean|null}|null;
 ledWhiteBalance?:{green:number;blue:number}|null;
 cameraModel?:string|null; cameraReady?:boolean; cameraEnabled?:boolean;
 /** 촬영 토큰 (Raw T 150–151): 남은 수/전체 수. 구 펌웨어(149칸)는
  *  null(값 없음) — 화면은 동그라미를 만들지 않고 버튼도 막지 않습니다. */
 cameraTokens?:{remaining:number|null;total:number|null}|null;
 /** 안전/저전력 모드 (Raw T 152): true면 CdS·전력 전부·온도·
  *  RTC/가동 시간·지자기 3축만 2초 간격으로 오고 거리·컬러 센서와
  *  카메라는 비활성화됩니다. 구 펌웨어(151·149칸)는 null(값 없음). */
 safeMode?:boolean|null;
 /** 온도 단독 값: 안전 모드 최소 정보에는 온도는 있지만 기압이
  *  없을 수 있어 environment 묶음과 별도로 둡니다(팝업 표시용). */
 temperatureC?:number|null;
 sensorBusReady?:boolean|null; sensorBusStatus?:string|null; sensorBusAck?:number[]|null;
 apClients?:number|null; satelliteBle?:SatelliteBleStatus|null;
 statusLed?:{status:string;red?:boolean;green?:boolean;blue?:boolean}|null;
 distanceRawMm?:number|null; cdsVolts?:(number|null)[]|null; peerAddress?:string|null;
 /** BLE peer RGB preview (0-255 per channel, no Clear/gain/integration):
  *  the only optical data a second ML105 exposes today. */
 peerRgb?:number[]|null;
}
export interface Network {staIp:string|null;apActive:boolean;apClients:number;reportedAt:number}
export type CommandStatus='pending'|'ack'|'complete'|'failed'|'timeout';
export interface Command {missionRun?:string;id:string;action:string;target:Role;args:Record<string,unknown>;status:CommandStatus;requestedAt:number;updatedAt:number;message:string}
export interface Event {id:string;time:number;satelliteId:string;type:string;message:string;commandId?:string}
export interface Photo {id:string;satelliteId:string;capturedAt:number;receivedAt:number;distance:number|null;url:string;resolution:string;missionRun?:string}
export type MissionId='rendezvous'|'dock'|'snapshot'|'spectral'|'formation'|'sun'|'recovery'|'filter';
export interface Mission {id:MissionId;runId:string;status:'running'|'success'|'failed'|'stopped';startedAt:number;endedAt?:number;holdSince:number|null;progress:number;message:string;sawStale:boolean;sawTimeout:boolean;snapshotTriggered:boolean;previousDistance:number|null}
export interface Reference {reading:Reading<Spectrum>;role:Role;storedAt:number}
export interface Snapshot {now:number;A:Satellite|null;B:Satellite|null;link:LinkState;rssi:number|null;network:Network|null;confirmed:boolean;linkEpoch:number;retryAt:number;nearSince:number|null;farSince:number|null;stageSince:number;commands:Command[];events:Event[];photos:Photo[];mission:Mission|null;missions:Mission[];reference:Reference|null;dark:Reference|null;white:Reference|null;commonZero:{A:RPY;B:RPY;quaternionA?:Quaternion;quaternionB?:Quaternion;at:number}|null;history:{time:number;role:Role;satellite:Satellite}[];error:string;connected:boolean;lastSample:number;previewResolution:string;stillResolution:string;previewOn:boolean;peerImageUrl:string;peerPreviewOn:boolean}
export const missions:{id:MissionId;title:string;page:string;condition:string}[]=[
 {id:'rendezvous',title:'근접 통신 랑데부',page:'approach',condition:'등록 위성 연결 후 신선하고 유효한 데이터 3초 수신'},
 {id:'dock',title:'도킹 접근 연습',page:'approach',condition:'유효 거리 0.20–0.30 m를 3초 유지'},
 {id:'snapshot',title:'접근 순간 포착',page:'camera',condition:'0.50 m 바깥에서 안으로 진입 후 사진 1장 수신'},
 {id:'spectral',title:'빛의 지문 수집',page:'spectrum',condition:'같은 Gain·적분시간에서 서로 다른 광원 비교'},
 {id:'formation',title:'두 위성 자세 맞추기',page:'attitude',condition:'공통 영점·보정 후 각 축 오차 5° 이하 3초 유지'},
 {id:'sun',title:'태양 방향 찾기',page:'attitude',condition:'CdS 4방향 차이 8%p 이하, 밝기 10% 이상 3초 유지'},
 {id:'recovery',title:'통신 장애 복구',page:'approach',condition:'3초 경고·5초 타임아웃을 거친 후 새 패킷으로 재연결'},
 {id:'filter',title:'색 필터·반사 비교',page:'spectrum',condition:'미션 시작 후 암전 → 흰색 기준판 → 색 필터 측정·사진 기록'},
];
export function initialSnapshot(now=Date.now()):Snapshot{return {now,A:null,B:null,link:'idle',rssi:null,network:null,confirmed:false,linkEpoch:now,retryAt:0,nearSince:null,farSince:null,stageSince:now,commands:[],events:[],photos:[],mission:null,missions:[],reference:null,dark:null,white:null,commonZero:null,history:[],error:'',connected:false,lastSample:0,previewResolution:'320×240',stillResolution:'1024×768',previewOn:false,peerImageUrl:'',peerPreviewOn:false};}
export const age=(r:{receivedAt:number}|null|undefined,now:number)=>r?Math.max(0,now-r.receivedAt):Infinity;
export function fresh(r:Reading<unknown>|null|undefined,now:number){return !!r&&r.valid&&age(r,now)<3000;}
export function peerFresh(s:Snapshot){return s.link==='receiving'&&!!s.B&&s.B.valid&&s.B.receivedAt>=s.linkEpoch&&age(s.B,s.now)<3000;}
export function quality(r:{valid:boolean;receivedAt:number}|null|undefined,now:number){return !r?'미수신':!r.valid?'무효':age(r,now)>=5000?'타임아웃 · 마지막 값':age(r,now)>=3000?'오래된 값':'정상';}
export function spectralReason(a:Reading<Spectrum>|null|undefined,b:Reading<Spectrum>|null|undefined,now:number){if(!fresh(a,now)||!fresh(b,now))return '무효 또는 3초 이상 오래된 측정';if(a!.value.saturated||b!.value.saturated)return '포화 측정';if(a!.value.gain!==b!.value.gain||a!.value.integrationMs!==b!.value.integrationMs)return 'Gain 또는 적분시간 불일치';return '';}
export const angle=(v:number)=>((v+180)%360+360)%360-180;
export function relative(v:RPY,z:RPY):RPY{return {roll:angle(v.roll-z.roll),pitch:angle(v.pitch-z.pitch),yaw:angle(v.yaw-z.yaw)};}
export function attitudeErrors(s:Snapshot){if(!s.commonZero)return null;const a=displayOrientation(s,'A'),b=displayOrientation(s,'B');return a&&b?[angle(a.roll-b.roll),angle(a.pitch-b.pitch),angle(a.yaw-b.yaw)]:null;}

export function inverseQuaternion(q:Quaternion):Quaternion {const n=q.reduce((sum,v)=>sum+v*v,0);return [-q[0]/n,-q[1]/n,-q[2]/n,q[3]/n];}
export function multiplyQuaternion(a:Quaternion,b:Quaternion):Quaternion {const [x,y,z,w]=a,[X,Y,Z,W]=b;return [w*X+x*W+y*Z-z*Y,w*Y-x*Z+y*W+z*X,w*Z+x*Y-y*X+z*W,w*W-x*X-y*Y-z*Z];}
export function quaternionRPY(q:Quaternion):RPY {const length=Math.hypot(...q),[x,y,z,w]=q.map(v=>v/length);return {roll:Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y))*180/Math.PI,pitch:Math.asin(Math.max(-1,Math.min(1,2*(w*y-z*x))))*180/Math.PI,yaw:Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))*180/Math.PI};}
export function displayOrientation(s:Snapshot,role:Role):(RPY & {quaternion?:Quaternion})|null{const v=s[role]?.attitude?.value;if(!v)return null;const zero=s.commonZero?.[role];const q0=s.commonZero?.[role==='A'?'quaternionA':'quaternionB'];if(v.quaternion){const q=q0?multiplyQuaternion(inverseQuaternion(q0),v.quaternion):v.quaternion;return {...quaternionRPY(q),quaternion:q};}return zero?relative(v,zero):v;}

/** Hold-last-value merge: a sample where a sensor did not answer carries
 *  null for that sensor, which used to blank its readouts until the next
 *  good sample — values flickered in and out. Instead the previous
 *  reading's value stays on screen and is only replaced when a new value
 *  actually arrives. A held reading keeps its original receivedAt and is
 *  marked valid:false, so fresh()/ACK hysteresis still see the failure
 *  immediately (ERR after 1 s of no response, unchanged) and missions
 *  never pass on held data — only the display holds. Null fields inside
 *  a present reading (e.g. battery percent while voltage arrived) are
 *  filled from the previous reading the same way. */
function fillNulls(next:unknown,prev:unknown):void{
 if(!next||!prev||typeof next!=='object'||typeof prev!=='object'||Array.isArray(next)||Array.isArray(prev))return;
 const n=next as Record<string,unknown>,pr=prev as Record<string,unknown>;
 for(const k of Object.keys(pr)){
  if(n[k]==null&&pr[k]!=null)n[k]=structuredClone(pr[k]);
  else fillNulls(n[k],pr[k]);
 }
}
export function holdLastValues(next:Satellite,prev:Satellite|null|undefined):Satellite{
 if(!prev)return next;
 for(const f of ['attitude','cds','distance','spectrum','battery','environment','color'] as const){
  if(!next[f]&&prev[f])next[f]={...structuredClone(prev[f]),valid:false} as never;
  else if(next[f]&&prev[f])fillNulls(next[f]!.value,prev[f]!.value);
 }
 for(const f of ['imu','ahrs','opticalStatus','statusLed','rtc','imuDetail','vlop'] as const){
  if(!next[f]&&prev[f])next[f]=structuredClone(prev[f]) as never;
  else if(next[f]&&prev[f])fillNulls(next[f],prev[f]);
 }
 for(const f of ['rtcTempC','distanceRawMm','cdsVolts','peerRgb','apClients','i2cAckCount','builtinLed','imuStatus','imuModel','imuHasMagnetometer','imuWhoAmI'] as const){
  if(next[f]==null&&prev[f]!=null)next[f]=structuredClone(prev[f]) as never;
 }
 return next;
}

/** True only on positive evidence the fitted IMU has no magnetometer
 *  (MPU6500): firmware said has_magnetometer=false or named the model.
 *  Unknown / old firmware keeps the MPU9250 magnetometer UI. */
export function imuMagnetometerAbsent(sat:Satellite|null|undefined):boolean{
 return sat?.imuHasMagnetometer===false||sat?.imuModel==='MPU6500';
}
/** Display label for the fitted IMU. The 6-axis part is named as such
 *  ("MPU6500 · 6축") so the missing magnetometer is visible wherever
 *  the model appears; MPU9250 keeps its existing plain label. */
export function imuModelLabel(sat:Satellite|null|undefined):string{
 if(sat?.imuModel==='MPU6500')return 'MPU6500 · 6축';
 // Before identification the label defaults to the shipping part,
 // MPU9250 (confirmed for production units). An identified MPU6500
 // still shows dynamically above; only the unidentified / not yet
 // answering state uses this default.
 return sat?.imuModel??'MPU9250';
}
/** Debounce for the raw-line IMU identity inference. The fitted chip
 *  cannot change between samples, but one transient blank-mag sample
 *  on an MPU9250 infers MPU6500 (and vice versa), which flipped the
 *  whole magnetometer UI for a sample. A differing inferred model is
 *  accepted only after `needed` consecutive samples agree (10 samples
 *  at the 200 ms telemetry cadence is about 2 s; the authoritative
 *  calib/status identity bypasses this and applies at once). */
export function stableImuModel(prev:ImuModel|null|undefined,inferred:ImuModel|null|undefined,streak:number,needed=10):{model:ImuModel|null;streak:number}{
 if(!inferred)return {model:prev??null,streak:0};
 if(!prev||inferred===prev)return {model:inferred,streak:0};
 const next=streak+1;
 return next>=needed?{model:inferred,streak:0}:{model:prev,streak:next};
}
