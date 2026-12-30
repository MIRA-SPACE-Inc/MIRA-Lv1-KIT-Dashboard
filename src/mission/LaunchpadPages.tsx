import {tx,locale} from '../i18n';
import {useState,useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
import {FiCamera,FiDownload,FiTarget} from 'react-icons/fi';
import SatelliteViewer from '../components/SatelliteViewer';
import type {LedState} from '../components/SatelliteViewer';
import type {MissionSystem} from './useMissionSystem';
import type {Role,Reading,Snapshot,Satellite} from './model';
import {missions,quality,age,fresh,displayOrientation,imuMagnetometerAbsent,imuModelLabel} from './model';
import MiraPic from '../assets/mira-pic.png';
import {exportSession,exportTelemetryJson} from './export';
import {DISPLAY_CAMERA_MODEL, fetchFirmwareExtBleStatus, requestFirmwareExtBleSend, requestFirmwareExtBleClear, requestFirmwareExtBleConnect, requestFirmwareExtBleDisconnect, requestFirmwareExtBleRole, requestFirmwareExtBleName, fetchFirmwareApSettings, requestFirmwareApSettings, requestFirmwareCameraTokenRefill, requestFirmwareSafeMode, buildBlePeerRows, splitBleRxText} from './firmware';
import type {CalibStatus, CalibrationRequest, ExtBleStatus, ExtBleSatelliteRole, ApSettings, BlePeerRow} from './firmware';
import {sunAzimuthDeg} from '../lib/attitude';
import {AckHysteresis,sampleObservation} from '../lib/ackHysteresis';
import {median3Series,recentMedian} from '../lib/despike';
import {chartSegments} from '../lib/chartSegments';
import {relativeAltitudeM,seaLevelAltitudeM,altitudeM,getAltitudeMode,setAltitudeMode,altitudeBaselinePressure,resetAltitudeBaseline} from '../lib/altitude';
import type {AttitudeStreamStatus, AttitudeTransport, AttitudeFrameRef} from '../hooks/useMiraTelemetry';
import {CHARGE_STATE_LABELS} from '../lib/rawProtocol';
import './mission.css';
import OpticalPayload from '../optical/OpticalPayload';
import CalibrationPopup from './CalibrationPopup';
import type {CalibrationPopupProps} from './CalibrationPopup';
/** IMU gyro rates (deg/s, [gx, gy, gz]) for the 3D viewer's gyro dead
 *  reckoning between 50 ms attitude samples. Only live satellite A carries raw IMU
 *  (sat.imu); BLE peer B has none, so the viewer
 *  falls back to interpolation alone there. The bias-corrected gyro
 *  (imu.gyro_dps_corr, firmware AHRS) is preferred: integrating the raw
 *  gyro would re-introduce the uncorrected bias drift the AHRS removes. */
const gyroOf = (sat: Satellite | null | undefined): readonly [number, number, number] | undefined => {
  const g = sat?.imu?.gyroDpsCorr ?? sat?.imu?.gyroDps;
  return g && g.length === 3 && g.every(Number.isFinite) ? [g[0], g[1], g[2]] : undefined;
};
export type MissionPage='overview'|'approach'|'attitude'|'camera'|'spectrum'|'battery'|'environment'|'logs'|'telemetry'|'settings'|'vlop';
export const pageNames:Record<MissionPage,string>={overview:'종합 관제',approach:'접근 · BLE',attitude:'자세 · 광량',camera:'카메라',spectrum:'스펙트럼',battery:'배터리',environment:'환경',logs:'미션 · 기록',telemetry:'전체 텔레메트리',settings:'시스템 설정',vlop:'거리센서'};
export interface LegacyProps{
 calibrate:(command:string)=>Promise<void>; zero:()=>void; rtc:()=>Promise<void>;
 toggleLed:()=>Promise<void>; toggleUnoLed:()=>Promise<void>; grant:()=>Promise<void>;
 tokens:number; command:string; setCommand:(value:string)=>void; sendCommand:()=>Promise<void>;
 busy:boolean; calibration:string; led:boolean; unoLed:boolean; disabled:boolean;
 runLegacy:(action:()=>void|Promise<void>)=>Promise<boolean>;
 /** Live mode: the V1 firmware has no endpoint for these legacy actions. */
 firmwareUnsupported:boolean;
}
export interface PagesProps{
 system:MissionSystem; page:MissionPage; navigate:(p:MissionPage)=>void;
 rtcSync:()=>void; rtcAck:boolean; rtcErr?:string|null; rtcTime:string; rtcStatus?:string;
 ledToggle:()=>void; ledOn:boolean; ledAck:boolean; ledErr:boolean;
 ledCtlToggle:()=>void; ledCtlBusy?:boolean;
 /** Raw 자세 ref (50 ms) — 3D 뷰어가 렌더 프레임마다 직접 읽습니다. */
 attitudeRef?:AttitudeFrameRef|null;
 /** Raw `T` 원문 줄 (1초마다 추가) — 전체 텔레메트리 터미널용. */
 rawLines?:{time:number;line:string}[];
 legacy:LegacyProps; onDisconnect?:()=>void;
 /** Split-stream status from useMiraTelemetry: telemetryStale = no
  *  successful 200 ms telemetry poll for over 1 s; attitudeStatus =
  *  fast 50 ms attitude stream state. */
 telemetryStale?:boolean; attitudeStatus?:AttitudeStreamStatus;
 /** Measured attitude-stream health: transport (50 ms HTTP poll of the
  *  raw `A` line, otherwise the 200 ms telemetry quaternion), the
  *  applied-frame rate, the
  *  new-sample telemetry rate, and the magnetic-interference warning. */
 attitudeTransport?:AttitudeTransport; attitudeRateHz?:number; telemetryRateHz?:number; magInterference?:boolean;
 /** On-demand sensor calibration (attitude page). The V1 firmware
  *  implements POST /api/v1/calib/gyro, /calib/accel (one face per
  *  call, six faces total) and /calib/mag (start/save/reset), with
  *  GET /api/v1/calib/status reporting the stored state; calStatus
  *  carries that state so the page can show per-face progress and
  *  per-sensor results. Old firmware without /calib/* answers 404
  *  and calSupported stays false with a "펌웨어 미지원" note. */
 calSupported?:boolean; calStatus?:CalibStatus|null; calStatusText?:string; calBusy?:boolean;
 requestCalibration?:(req:CalibrationRequest)=>Promise<void>;
 /** VLOP console wiring: satellite base URL for /api/v1/color/* commands,
  *  plus camera capture/image for mission-archive photo linkage. */
 apiBase?:string; capturePhoto?:()=>Promise<void>; photoImage?:string;
}
/** Preview card: h3 + sub, same class names as the redesign preview. */
export function Card({title,kicker,children,action,className=''}:{title:string;kicker?:string;children:ReactNode;action?:ReactNode;className?:string}){return <div className={`card ${className}`}><h3>{tx(title)}</h3>{tx(kicker&&<p className="sub">{tx(kicker)}</p>)}{tx(action&&<div className="btn-row" style={{marginTop:0}}>{tx(action)}</div>)}<div>{tx(children)}</div></div>;}
function PageHead({title,sub}:{title:string;sub:string}){return <div className="page-head"><h2>{tx(title)}</h2><p>{tx(sub)}</p></div>;}
const fmt=(v:number|null|undefined,d=1)=>v===null||v===undefined||!Number.isFinite(v)?'—':v.toFixed(d);
/** Telemetry value display: the last received value stays on screen
 *  until a new one replaces it — a stalled stream must not blank the
 *  readouts to "수신 대기" and back (the ACK/ERR badges already report
 *  the failure after 1 s). "—" only before the first value arrives.
 *  The stale argument is kept so call sites stay unchanged. */
const teleFmt=(_stale:boolean|undefined,v:number|null|undefined,d=1)=>fmt(v,d);
/** Display value for the spiky non-attitude sensors: median of the
 *  newest three valid samples (see lib/despike). Falls back to the
 *  caller's current value before history exists. */
const ledStateOf=(sat:Satellite|null|undefined):LedState=>({builtin:sat?.builtinLed??null,status:sat?.statusLed?{red:sat.statusLed.red,green:sat.statusLed.green,blue:sat.statusLed.blue}:null,rgbPwm:sat?.opticalStatus?.rgbLedPwm??null,ledCtl:sat?.opticalStatus?.ledCtl==='on'?true:sat?.opticalStatus?.ledCtl==='off'?false:null});
const dispMedian=(s:Snapshot,get:(sat:Satellite)=>number|null)=>recentMedian(s.history.filter(h=>h.role==='A'),h=>get(h.satellite));
/** Mean of the valid A samples from the last ~5 s of history. Used
 *  for the battery power readouts (solar/load W): the raw INA power
 *  jumps sample to sample, so the page shows a labelled 5 s average
 *  instead of the instantaneous value. Null before any valid sample
 *  in the window (the caller then falls back to the live value). */
const dispMean5s=(s:Snapshot,get:(sat:Satellite)=>number|null):number|null=>{
 const vals=s.history.filter(h=>h.role==='A'&&h.time>s.now-5000).map(h=>get(h.satellite)).filter((v):v is number=>v!==null&&Number.isFinite(v));
 return vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null;
};
/** Signal-distance estimate from BLE RSSI (log-distance path loss):
 *  d = 10^((-59 - RSSI)/20) metres, i.e. -59 dBm ≈ 1 m and every
 *  -20 dB multiplies the distance by 10. This is an ESTIMATE, not a
 *  measurement — walls, orientation and interference move it a lot,
 *  so the UI always labels it 추정 and shows it next to the ToF
 *  sensor's measured distance. Null RSSI (no signal measured) stays
 *  null; never substitute a made-up RSSI. */
const signalDistanceM=(rssi:number|null|undefined):number|null=>rssi===null||rssi===undefined||!Number.isFinite(rssi)?null:Math.pow(10,(-59-rssi)/20);
const fmtSignalDistance=(d:number|null):string=>d===null?'—':d<10?d.toFixed(2):d.toFixed(1);
/** Relative altitude: connection-time pressure is 0 m (lib/altitude).
 *  Sea-level reference read negative on a desk on high-pressure days. */
const altitudeFromPressure=(p:number)=>altitudeM(p);
const time=(v:number|undefined)=>v?new Date(v).toLocaleTimeString(locale(),{hour12:false}):'—';
const linkNames:Record<Snapshot['link'],string>={idle:'접근 대기',scanning:'등록 위성 탐색',blocked:'미등록 대상 차단',confirm:'시야 대상 확인',connecting:'첫 유효 데이터 대기',receiving:'정상 수신',stale:'오래된 값 · 3초 미수신',timeout:'타임아웃 · 5초 미수신',disconnected:'연결 해제'};
export function DataStamp({r,now,role,usable=true}:{r:Reading<unknown>|null|undefined;now:number;role?:Role;usable?:boolean}){return <div className={`data-stamp ${r&&(!fresh(r,now)||!usable)?'data-warning':''}`}><strong>{tx(role&&`${role} · `)}{tx(r?quality(r,now):'수신 없음')}{tx(r&&!usable?' · 연결 비활성':'')}</strong><span>{tx(r?`${r.satelliteId} · 측정 ${time(r.measuredAt)} · 수신 ${time(r.receivedAt)} · ${(age(r,now)/1000).toFixed(1)}초 전 · #${r.sequence}`:'센서 또는 상대 위성 데이터 대기')}</span></div>;}
/** SVG history chart over the last 60 s. The x axis is real receive
 *  time (now-60 s .. now), NOT sample order: a burst of samples and a
 *  long silence take their true widths. Null values and receive gaps
 *  over 600 ms (3 missed 200 ms telemetry samples) break the line
 *  into segments instead of being bridged (lib/chartSegments). */
function HistoryLines({s,series,min,max,yTop,yBottom,yMid,despike}:{s:Snapshot;series:{label:string;color:string;get:(sat:Satellite)=>number|null;role?:Role}[];min:number;max:number;yTop:string;yBottom:string;yMid?:string;despike?:boolean}){
 const rows=s.history.filter(h=>h.time>s.now-60000);
 if(rows.length<2)return <div className="empty-state">{tx("기록 수신 대기")}</div>;
 const segmentsOf=(get:(sat:Satellite)=>number|null,role?:Role)=>{
  const timed=rows.filter(h=>!role||h.role===role).map(h=>({time:h.time,value:get(h.satellite)}));
  const vals=despike?median3Series(timed.map(t=>t.value)):timed.map(t=>t.value);
  return chartSegments(timed.map((t,i)=>({time:t.time,value:vals[i]})),600)
   .map(seg=>seg.map(pt=>{const x=44+Math.max(0,Math.min(1,(pt.time-(s.now-60000))/60000))*500;const y=200-((Math.max(min,Math.min(max,pt.value))-min)/(max-min))*180;return `${x.toFixed(1)},${y.toFixed(1)}`;}).join(' '));
 };
 return <svg className="chart-svg" viewBox="0 0 560 220" role="img" aria-label={tx("시간 그래프")}>
  <line x1="44" y1="20" x2="544" y2="20" stroke="#525252"/><line x1="44" y1="110" x2="544" y2="110" stroke="#737373" strokeDasharray="5 5"/><line x1="44" y1="200" x2="544" y2="200" stroke="#525252"/>
  <text x="6" y="24" fill="#a3a3a3" fontSize="12">{tx(yTop)}</text><text x="14" y="114" fill="#a3a3a3" fontSize="12">{tx(yMid??'')}</text><text x="2" y="204" fill="#a3a3a3" fontSize="12">{tx(yBottom)}</text>
  {tx(series.flatMap(se=>segmentsOf(se.get,se.role).map((pts,i)=><polyline key={`${se.label}-${i}`} fill="none" stroke={se.color} strokeWidth="2.5" points={pts}/>)))}
 </svg>;
}
/** Time-axis SVG chart for {time,value} points over the last 60 s.
 *  Used side by side on the 접근 · BLE page (ToF measured distance
 *  vs BLE signal-distance estimate) so both graphs share the same
 *  time axis; null values break the line instead of being invented. */
function PointsChart({points,now,min,max,yTop,yBottom,color,maxGapMs=600}:{points:{time:number;value:number|null}[];now:number;min:number;max:number;yTop:string;yBottom:string;color:string;maxGapMs?:number}){
 const rows=points.filter(p=>p.time>now-60000);
 if(rows.filter(p=>p.value!==null).length<2)return <div className="empty-state">{tx("기록 수신 대기")}</div>;
 // Nulls and receive gaps over maxGapMs break the line (chartSegments):
 // 600 ms for the 200 ms ToF telemetry, 2.5 s for the 1 s BLE poll.
 const segments=chartSegments(rows,maxGapMs).map(seg=>seg.map(p=>{
  const x=44+Math.max(0,Math.min(1,(p.time-(now-60000))/60000))*500;
  const y=200-((Math.max(min,Math.min(max,p.value))-min)/(max-min))*180;
  return `${x.toFixed(1)},${y.toFixed(1)}`;
 }).join(' '));
 return <svg className="chart-svg" viewBox="0 0 560 220" role="img" aria-label={tx("시간 그래프")}>
  <line x1="44" y1="20" x2="544" y2="20" stroke="#525252"/><line x1="44" y1="110" x2="544" y2="110" stroke="#737373" strokeDasharray="5 5"/><line x1="44" y1="200" x2="544" y2="200" stroke="#525252"/>
  <text x="6" y="24" fill="#a3a3a3" fontSize="12">{tx(yTop)}</text>
  <text x="2" y="204" fill="#a3a3a3" fontSize="12">{tx(yBottom)}</text>
  {tx(segments.map((pts,i)=><polyline key={i} fill="none" stroke={color} strokeWidth="2.5" points={pts}/>))}
 </svg>;
}
/** Null value = no live reading yet: the bar stays empty and the label
 *  shows "—" instead of a made-up 0 %. */
function Bars({rows}:{rows:{label:string;value:number|null;color:string}[]}){
 return <div className="bars">{tx(rows.map(r=><div className="bar-row" key={r.label}><span>{tx(r.label)}</span><div className="bar-track"><i style={{width:`${r.value===null?0:Math.max(0,Math.min(100,r.value))}%`,background:r.color}}/></div><b>{tx(r.value===null?'—':`${Math.round(r.value)}%`)}</b></div>))}</div>;
}
function faceFill(v:number){const r=Math.round(18+v*1.85),g=Math.round(38+v*1.35),b=Math.round(74+v*.35);return `rgb(${Math.min(r,225)},${Math.min(g,175)},${Math.min(b,110)})`;}
/** Firmware colour names (TCS34725/TCS34727, ColorMap.h) -> display keys. */
const COLOR_NAME_KEY:Record<string,string>={red:'빨강',orange:'주황',yellow:'노랑',green:'초록',cyan:'청록',blue:'파랑',purple:'보라',pink:'분홍',white:'흰색',dark:'어두움'};
function colorSwatchStyle(v:{previewRgb:number[]|null;red:number;green:number;blue:number;clear:number}|null|undefined):string{
 if(!v)return '#1c1c1c';
 if(v.previewRgb)return `rgb(${v.previewRgb[0]},${v.previewRgb[1]},${v.previewRgb[2]})`;
 const m=Math.max(v.red,v.green,v.blue,1);
 return `rgb(${Math.round(v.red/m*255)},${Math.round(v.green/m*255)},${Math.round(v.blue/m*255)})`;
}
/** Live TCS34725 colour-sensor card: swatch, detected colour name, RGBC
 *  counts, sensor model, D7/D8 LED state and LED_CTL illumination state
 *  (+ toggle). The firmware publishes this every sample (200 ms); before
 *  the first colour data the card shows the waiting state instead
 *  of fake values. */
function ColorSensorCard({s,ledCtlToggle,ledCtlBusy}:{s:Snapshot;ledCtlToggle?:()=>void;ledCtlBusy?:boolean;telemetryStale?:boolean}){
 const c=s.A?.color,v=c?.value??null,opt=s.A?.opticalStatus;
 const ledOn=opt?.ledCtl==='on';
 const max=Math.max(v?.red??0,v?.green??0,v?.blue??0,v?.clear??0,1);
 const rows=[
  {label:'R',value:v?.red??0,color:'#f87171'},
  {label:'G',value:v?.green??0,color:'#22c55e'},
  {label:'B',value:v?.blue??0,color:'#4da3ff'},
  {label:'Clear',value:v?.clear??0,color:'#f5f5f4'},
 ];
 return <Card title={tx("색상 센서 TCS3472")} kicker="TYE-CS001 / J18 · TCS34725/TCS34727" action={<span className="tag">{tx(v?.saturated?'포화':'RGBC')}</span>}>
  {tx(!v&&<div className="empty-state">{tx("수신 대기")}</div>)}
  {tx(v&&<div className="swatch-row">
   <div className="swatch" id="colorSwatch" role="img" aria-label={tx("지금 감지된 색 스와치")} style={{background:colorSwatchStyle(v)}}/>
   <div>
    <b style={{fontSize:15}}>{tx("감지된 색")}</b>
    <p className="note" style={{marginTop:4}}><b style={{color:'var(--text)',fontSize:18}}>{tx(v.name?COLOR_NAME_KEY[v.name]??v.name:'—')}</b></p>
    <p className="note">{tx("펌웨어가 RGBC 값에서 판정한 색입니다. 조명을 끄면 어두워질 수 있어요.")}</p>
   </div>
  </div>)}
  {tx(v&&<div className="bars">{tx(rows.map(r=><div className="bar-row" key={r.label}><span>{tx(r.label)}</span><div className="bar-track"><i style={{width:`${Math.max(0,Math.min(100,r.value/max*100))}%`,background:r.color}}/></div><b>{tx(`${r.value}`)}</b></div>))}</div>)}
  <DataStamp r={c} now={s.now}/>
  <div className="kv"><span>{tx("모델")}</span><b>{tx(v?.model??'—')}{tx(v?.chipId!==null&&v?.chipId!==undefined?` (0x${v.chipId.toString(16)})`:'')}</b></div>
  <div className="kv"><span>{tx("측정 조건")}</span><b>Gain {tx(v?.gain??'—')}{tx("× · 적분 ")}{tx(v?.integrationMs??'—')}{tx(" ms · 포화 ")}{tx(v?.saturated?'예':'아니오')}</b></div>
  <div className="kv"><span>{tx("흰색 보정")}</span><b>{tx(v?.whiteCalibrated?'흰색 보정됨':'—')}</b></div>
  <div className="kv"><span>{tx("D7/D8 색상 LED (LP5569)")}</span><b>{tx(opt?.rgbLed??'—')}{tx(opt?.rgbLedPwm?` · PWM ${opt.rgbLedPwm.join(', ')}`:'')}</b></div>
  <div className="kv"><span>{tx("조명 LED")}</span><b><span className={ledOn?'badge ok':'badge err'} style={{marginLeft:0}} id="ledCtlState">{tx(ledOn?'켜짐':opt?.ledCtl==='off'?'꺼짐':'—')}</span>{tx(opt?.ledCtlGpio!==null&&opt?.ledCtlGpio!==undefined?` GPIO${opt.ledCtlGpio}`:'')}</b></div>
  {tx(<div className="btn-row"><button type="button" className="btn primary" id="ledCtlToggleBtn" aria-pressed={ledOn} disabled={ledCtlBusy||!opt} onClick={ledCtlToggle}>{tx(ledOn?'조명 끄기':'조명 켜기')}</button></div>)}
  <p className="mission-note">{tx("색상 센서 모듈(TYE-CS001, J18) 조명 LED_CTL(GPIO15)을 켜고 끕니다. 조명을 끄면 센서가 주변 빛만 재고, 켜면 모듈 조명이 물체를 비춥니다. D7/D8 RGB LED는 색상 측정 결과로 펌웨어가 자동으로 켭니다.")}</p>
 </Card>;
}
function Overview({system,telemetryStale,attitudeRef}:{system:MissionSystem;telemetryStale?:boolean;attitudeRef?:AttitudeFrameRef|null}){
 const {s}=system;
 const [exploded,setExploded]=useState(false);
 const a=s.A;
 const att=a?.attitude?.value??null;
 // Solar current is measured by the solar INA (Raw T 53번 칸).
 const solarMaLive=a?.battery?.value.solarCurrent!=null?Math.round(a.battery.value.solarCurrent*1000):null;
 const solarMaMed=dispMedian(s,sat=>sat.battery?.valid&&sat.battery.value.solarCurrent!=null?sat.battery.value.solarCurrent*1000:null);
 const solarMa=solarMaMed!==null?Math.round(solarMaMed):solarMaLive;
 const battPctDisp=dispMedian(s,sat=>sat.battery?.valid?sat.battery.value.percent:null)??a?.battery?.value.percent??null;
 const battVoltDisp=dispMedian(s,sat=>sat.battery?.valid?sat.battery.value.voltage:null)??a?.battery?.value.voltage??null;
 const distDisp=dispMedian(s,sat=>sat.distance?.valid?sat.distance.value:null)??a?.distance?.value??null;
 const chargeCode=a?.battery?.value.chargeStateCode??null;
 // ACK/ERR hysteresis, time based: one failed I2C read in a single
 // 200 ms sample must not blink a row to ERR. A row flips to ERR
 // only after failures continue for 1 s or more, and back to ACK
 // after 200 ms of good readings (two good samples at 5 Hz) — a
 // detached sensor still shows ERR about a second after it stops
 // answering, and a silent link does the same (sampleObservation).
 const ackHysteresis=useRef(new AckHysteresis());
 const ack=(name:string,rawOk:boolean)=>{const obs=sampleObservation(rawOk,a?.receivedAt,s.now);return ackHysteresis.current.update(name,obs.ok,obs.observedAt,obs.runSince);};
 // Distance: ACK means the sensor answers, not that a target is in
 // range — out_of_range used to read as ERR whenever nothing was in
 // front of the satellite.
 const distStatus=a?.opticalStatus?.distance;
 const distOk=(distStatus==='ok'||distStatus==='out_of_range'||fresh(a?.distance,s.now));
 const ackRows:{name:string;sub:string;ok:boolean;status?:string;statusClass?:string}[]=[
  {name:'ESP32 메인보드',sub:'위성의 두뇌 · 명령 응답',ok:ack('esp32',s.connected)},
  {name:`자세 센서 ${a?.imuModel??'MPU9250'}`,sub:'기울기와 방향 측정',ok:ack('mpu9250',a?.imuStatus==='ok'||fresh(a?.attitude,s.now))},
  {name:`환경 센서 ${a?.environment?.value.sensor??'BME280'}`,sub:a?.environment?.value.sensor==='BMP280'?'온도 · 기압 · 습도 없음':'온도 · 습도 · 기압',ok:ack('bme280',fresh(a?.environment,s.now))},
  {name:'거리 센서 TOF10120',sub:'앞쪽 거리 측정',ok:ack('tof10120',distOk)},
  {name:'색상 센서 TCS3472',sub:'빛의 색깔 분석',ok:ack('tcs3472',fresh(a?.color,s.now))},
  // Camera ACK needs a live satellite reporting a non-error camera.
  // `state !== 'error'` alone is true before any sample arrives
  // (a/camera undefined), which showed ACK while disconnected.
  {name:'카메라 모듈',sub:'사진 촬영',ok:ack('camera',s.connected&&a!==null&&a.camera.state!=='error')},
  {name:'시계 DS3231 RTC',sub:'미션 시간 기록',ok:ack('rtc',s.connected&&a!==null&&a.rtc?.status!=='read_failed')},
  {name:'상태 LED TCA9536',sub:'빨강 카메라 오류 · 초록 AP 접속 · 파랑 AP 활성',ok:ack('tca9536',!!a?.statusLed&&a.statusLed.status!=='write_failed')},
  {name:'BLE 모듈 BoT-nLE523',sub:'모듈 정상 여부 · 연결 상태와 별개',ok:ack('ble',a?.satelliteBle?.ready===true)},
 ];
 return <section className="page on" id="page-overview">
  {/* Hero banner directly below the topbar (title + status chips stay
      outside the banner, in their original separate placement). */}
  <div className="hero-strip hero-top"><img src={MiraPic} alt={tx("조립된 MIRA 큐브 위성")}/><div className="ovl"><h2>Build Your Own Satellite</h2><p>Space, Closer Than Ever.</p></div></div>
  <div className="ov">
   <div className="card viewer-card">
    <div id="scene" role="img" aria-label={tx("MIRA 큐브 위성 3D 미리보기")}><SatelliteViewer large attitude={att??{roll:0,pitch:0,yaw:0}} quaternion={att?.quaternion} gyroDps={gyroOf(a)} still={a?.ahrs?.still??false} attitudeSource={attitudeRef} zeroQuaternion={s.commonZero?.quaternionA??null} valid={fresh(a?.attitude,s.now)} exploded={exploded} onExplodedChange={setExploded} onResetOrientation={()=>system.zeroA()} resetOrientationDisabled={!fresh(a?.attitude,s.now)} showAttitudeReadout ledState={ledStateOf(a)}/></div>
   </div>
   <div style={{display:'grid',gap:14}}>
    <div className="card">
     <h3>{tx("장치 상태 ACK / ERR")}</h3>
     <p className="sub">{tx("각 장치가 응답하면 ")}<b style={{color:'var(--ok)'}}>{tx("ACK 초록")}</b>{tx(", 응답이 없으면 ")}<b style={{color:'var(--err)'}}>{tx("ERR 빨강")}</b>{tx("으로 뜹니다. 실제 위성 관제와 같은 방식입니다.")}</p>
     <div className="ack-list" id="ackList">{tx(ackRows.map(r=><div className="ack-row" key={r.name}><div className="name"><b>{tx(r.name)}</b><span>{tx(r.sub)}</span></div><span className={`badge ${r.statusClass??(r.ok?'ok':'err')}`}>{tx(r.status??(r.ok?'ACK':'ERR'))}</span></div>))}</div>
     
    </div>
   </div>
  </div>
  <div className="grid g4 kpi-compact">
   <div className="card"><h3>{tx("배터리 잔량")}</h3><p className="sub">{tx("위성이 얼마나 오래 버틸 수 있나요?")}</p><div className="big">{tx(teleFmt(telemetryStale,battPctDisp,0))}<small> %</small></div><div className="meter"><i style={{width:`${battPctDisp??0}%`}}/></div><div className="range"><span className="est">{tx("잔량 추정")}</span> · {tx("레일 전압(실측)")} <b>{tx(teleFmt(telemetryStale,battVoltDisp,2))} V</b> · {tx("정상 범위 3.0–4.2 V")}</div></div>
   <div className="card"><h3>{tx("앞쪽 거리")}</h3><p className="sub">{tx("위성 앞에 물체가 얼마나 가까이 있나요?")}</p><div className="big">{tx(teleFmt(telemetryStale,distDisp,2))}<small> m</small></div><div className="range">{tx("거리 센서 TOF10120 · 측정 범위 0.1–1.8 m")}</div></div>
   <div className="card"><h3>{tx("온도")}</h3><p className="sub">{tx("위성 주변은 지금 몇 도인가요?")}</p><div className="big">{tx(teleFmt(telemetryStale,a?.environment?.value.temperature))}<small> °C</small></div><div className="range">{tx("습도")} <b>{tx(`${teleFmt(telemetryStale,a?.environment?.value.humidity,0)} %`)}</b> · {tx("정상 범위 0–50 °C")}</div></div>
   <div className="card"><h3>{tx("태양전지 충전")}</h3><p className="sub">{tx("햇빛으로 배터리를 충전하고 있나요?")}</p><div className="big">{tx(solarMa===null?'—':`+${solarMa}`)}<small> mA</small></div><div className="range"><span className="est">{tx(solarMa===null?'전류 미계측':'솔라 INA 실측값')}</span> · {tx(chargeCode!==null?CHARGE_STATE_LABELS[chargeCode]??'충전 상태 모름':"밝을수록 충전량이 늘어납니다")}</div></div>
  </div>
 </section>;
}

export function NetworkStatus({system}:{system:MissionSystem}){const {s}=system,n=s.network,known=!!n&&s.now-n.reportedAt<3000;return <div className="network-status"><span><i className={`network-led green ${known&&n.staIp?'on':''}`}/>{tx("공유기")}</span><span><i className={`network-led blue ${known&&n.apActive?'on':''}`}/>{tx("자체 AP")}</span><span><i className={`network-led red ${known&&!n.staIp&&n.apClients===0?'on':''}`}/>{tx("미연결")}</span>{tx(!known&&<small>{tx("네트워크 상태 미보고")}</small>)}<span className="tag">BLE · {tx(linkNames[s.link])}</span></div>;}

/** External Bluetooth module (BoT-nLE523) status polling, shared by
 *  the 접근 · BLE page (top cards, peer info, signal-distance graph
 *  and the test card all read the same 1 s poll) and the 시스템 설정
 *  card. GET /api/v1/ble/ext/status once a second while the page is
 *  open; only real firmware answers are shown — before the first
 *  answer the rows stay "—", a failed poll keeps the last values
 *  with a connection note (same pattern as the rest of the
 *  dashboard), and a 404 from old firmware stops polling and shows
 *  the usual "펌웨어 미지원" note. Bluetooth is this external module
 *  only (no ESP32 built-in BLE), so it runs alongside the camera.
 *  The test card sends text through POST /api/v1/ble/ext/send (보낼
 *  문구 | 받은 문구 side by side) and resets counters via
 *  POST /api/v1/ble/ext/clear; it also carries the Bluetooth role
 *  switch (메인 위성 (수집자) / 서브 위성; the wire values stay
 *  mother/slave): POST /api/v1/ble/ext/role {role, name?} stores the
 *  choice on the satellite so it survives reboot, and the name-only
 *  apply (POST /api/v1/ble/ext/name {name}) changes just the
 *  advertised name without touching the role. The current role
 *  comes from the status answer's
 *  satellite_role/collector/desired_name/role_source, and old
 *  firmware without them gets an estimate from the older role
 *  (C/S, client/server) and name fields, with each apply disabled
 *  separately if its endpoint answers 404. The same controls are
 *  reused on the 시스템 설정 page (BleSettingsCard). Link control is
 *  manual (연결 / 연결 끊기 buttons on the 접근 · BLE page, POST
 *  /api/v1/ble/ext/connect|disconnect) — there is no auto-connect.
 *  Connection state is shown neutrally (연결됨/연결 안 됨); ACK/ERR
 *  is only for whether the module itself is healthy. */
/** Role word for the ext-module status: the Client side finds and
 *  connects to the peer; unknown firmware strings pass through as-is. */
const extBleRoleLabel=(role:string|null):string=>{
 if(!role)return '—';
 const r=role.toLowerCase();
 if(r.includes('client')||r.includes('central')||r.includes('collector')||r.includes('master'))return 'Client (연결을 거는 쪽)';
 if(r.includes('server')||r.includes('peripheral')||r.includes('slave'))return 'Server (연결을 받는 쪽)';
 return role;
};
/** Link-state word for the ext-module status; unknown strings pass
 *  through as-is so a new firmware state is never hidden. */
const extBleStateLabel=(state:string|null):string=>{
 if(!state)return '—';
 const labels:Record<string,string>={connected:'연결됨',connecting:'연결 중',scanning:'상대 찾는 중',searching:'상대 찾는 중',advertising:'신호 보내는 중',idle:'대기 중',ready:'준비됨',disconnected:'연결 안 됨',off:'꺼짐',disabled:'꺼짐',error:'오류'};
 return labels[state.toLowerCase()]??state;
};
type ExtBleRole=ExtBleSatelliteRole;
// No default advertised name is suggested here: the old shared
// defaults (MIRA-A01/MIRA-B01) made every satellite share one name.
// With no name reported yet the field stays empty and a role apply
// sends no name, so the firmware keeps its per-satellite auto name.
const extBleRoleName=(role:ExtBleRole):string=>role==='mother'?'메인 위성 (수집자)':'서브 위성';
/** Current role from the status answer. New firmware reports
 *  satellite_role/collector directly; old firmware only has the
 *  module role (C/S, client/server) and the advertised name, so the
 *  role is estimated from those and marked as an estimate. */
const extBleCurrentRole=(status:ExtBleStatus|null):{role:ExtBleRole|null;estimated:boolean}=>{
 if(!status)return {role:null,estimated:false};
 if(status.satelliteRole)return {role:status.satelliteRole,estimated:false};
 if(status.collector!==null)return {role:status.collector?'mother':'slave',estimated:false};
 const r=(status.role??'').trim().toLowerCase();
 if(r==='c'||r.includes('client')||r.includes('central')||r.includes('collector')||r.includes('master')||r.includes('mother'))return {role:'mother',estimated:true};
 if(r==='s'||r.includes('server')||r.includes('peripheral')||r.includes('slave'))return {role:'slave',estimated:true};
 const name=status.desiredName??status.name??'';
 if(/-B\d/.test(name))return {role:'slave',estimated:true};
 if(/-A\d/.test(name))return {role:'mother',estimated:true};
 return {role:null,estimated:false};
};
const extBleCurrentRoleWord=(status:ExtBleStatus|null):string=>{
 if(!status)return '—';
 const current=extBleCurrentRole(status);
 return current.role?`${extBleRoleName(current.role)}${current.estimated?' · 추정':status.roleSource==='nvs'?' · 저장됨':status.roleSource==='default'?' · 기본값':''}`:extBleRoleLabel(status.role);
};
const EXT_BLE_TEST_TEXT='MIRA Launchpad BLE test';
/** 메인/서브 역할 스위치 + 이름 입력, shared by the 접근 · BLE test
 *  card and the 시스템 설정 card so both places behave the same.
 *  이름만 적용 (POST /api/v1/ble/ext/name) changes only the advertised
 *  name; 역할 적용 (POST /api/v1/ble/ext/role) applies the picked role
 *  together with the name in the field. The two applies are separate
 *  buttons with separate notes, and a 404 from old firmware disables
 *  only the apply whose endpoint is missing. */
function ExtBleRoleNameControls({apiBase,status,disabled,onChanged,onFailed}:{apiBase?:string;status:ExtBleStatus|null;disabled?:boolean;onChanged:()=>Promise<void>|void;onFailed?:()=>void}){
 const [selRole,setSelRole]=useState<ExtBleRole|null>(null);
 const [nameDraft,setNameDraft]=useState<string|null>(null);
 const [applying,setApplying]=useState(false);
 const [nameApplying,setNameApplying]=useState(false);
 const [roleNote,setRoleNote]=useState<string|null>(null);
 const [nameNote,setNameNote]=useState<string|null>(null);
 const [roleUnsupported,setRoleUnsupported]=useState(false);
 const [nameUnsupported,setNameUnsupported]=useState(false);
 const current=extBleCurrentRole(status);
 const selectedRole=selRole??current.role;
 const nameValue=nameDraft??status?.desiredName??status?.name??'';
 const busy=applying||nameApplying;
 const pickRole=(role:ExtBleRole)=>{
  if(busy||roleUnsupported)return;
  setSelRole(role);
  setRoleNote(null);
  // Keep the satellite's own (unique) name when only the role
  // changes. Suggesting the old shared defaults (MIRA-A01/MIRA-B01)
  // here made every satellite share one name, and the extra name
  // change meant extra module resets during the role switch.
  setNameDraft(status?.desiredName??status?.name??nameValue);
 };
 const applyRole=async()=>{
  if(!apiBase||busy||disabled||roleUnsupported||!selectedRole)return;
  const target=selectedRole;
  setApplying(true);
  setRoleNote(null);
  try{
   const r=await requestFirmwareExtBleRole(apiBase,target,nameValue.trim()||undefined);
   if(!r.ok||(r.role!==null&&r.role!==target))throw new Error('role not applied');
   // Keep the picked role selected until the satellite itself
   // reports it. Clearing the selection at once flipped the
   // buttons back to the old role on the next status poll, which
   // looked like the apply had failed (and re-applying then sent
   // the old role again). The module also resets while switching,
   // so wait until the desired role matches and the module config
   // is confirmed, up to ~20 s.
   setSelRole(target);
   setNameDraft(null);
   let confirmed=false;
   for(let i=0;i<20;i++){
    await new Promise(resolve=>setTimeout(resolve,1000));
    try{
     const s=await fetchFirmwareExtBleStatus(apiBase);
     if(s.satelliteRole===target&&s.configMatched!==false){confirmed=true;break;}
     if(s.satelliteRole!==null&&s.satelliteRole!==target)throw new Error('role reverted');
    }catch(e){
     if(e instanceof Error&&e.message==='role reverted')throw e;
     // A poll can fail while the module resets; keep waiting.
    }
   }
   await onChanged();
   setRoleNote(confirmed?'역할을 적용했습니다. 재부팅해도 유지됩니다.':'역할은 위성에 저장됐고 모듈에 적용하는 중입니다. 잠시 뒤 현재 역할을 확인해 주세요.');
  }catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){
    setRoleUnsupported(true);
    setRoleNote('구 펌웨어라 역할 전환을 지원하지 않습니다. 펌웨어를 업데이트해 주세요.');
   }else{
    onFailed?.();
    setRoleNote('역할 적용에 실패했습니다. 연결 상태를 확인해 주세요.');
   }
  }finally{setApplying(false);}
 };
 const applyName=async()=>{
  if(!apiBase||busy||disabled||nameUnsupported||!nameValue.trim())return;
  setNameApplying(true);
  setNameNote(null);
  try{
   const r=await requestFirmwareExtBleName(apiBase,nameValue);
   if(!r.ok)throw new Error('name not ok');
   setNameDraft(null);
   setNameNote('이름을 적용했습니다.');
   await onChanged();
  }catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){
    setNameUnsupported(true);
    setNameNote('구 펌웨어라 이름 변경을 지원하지 않습니다. 펌웨어를 업데이트해 주세요.');
   }else{
    onFailed?.();
    setNameNote('이름 적용에 실패했습니다. 연결 상태를 확인해 주세요.');
   }
  }finally{setNameApplying(false);}
 };
 const roleDisabled=!apiBase||disabled||roleUnsupported||busy;
 const nameDisabled=!apiBase||disabled||nameUnsupported||busy;
 return <>
  <p className="sub" style={{marginTop:12}}>{tx("블루투스 역할")}</p>
  <div className="ext-ble-role-seg" role="group" aria-label={tx("블루투스 역할")}>
   <button type="button" className="btn" aria-pressed={selectedRole==='mother'} disabled={roleDisabled} onClick={()=>pickRole('mother')}>{tx("메인 위성 (수집자)")}</button>
   <button type="button" className="btn" aria-pressed={selectedRole==='slave'} disabled={roleDisabled} onClick={()=>pickRole('slave')}>{tx("서브 위성")}</button>
  </div>
  <p className="mission-note">{tx("메인 위성은 서브 위성을 찾아 연결하고, 서브 위성은 신호를 보내며(광고) 기다립니다. 두 위성의 역할이 서로 달라야 연결됩니다. 설정은 위성에 저장되어 재부팅해도 유지됩니다.")}</p>
  <form className="command-form" style={{margin:'12px 0 0'}} onSubmit={e=>{e.preventDefault();void applyName();}}>
   <input aria-label={tx("위성 이름 (최대 8자)")} placeholder={tx("위성 이름 (최대 8자)")} maxLength={8} value={nameValue} disabled={!apiBase||disabled||busy||(nameUnsupported&&roleUnsupported)} onChange={e=>setNameDraft(e.target.value.slice(0,8))}/>
   <button type="submit" className="btn" disabled={nameDisabled||!nameValue.trim()}>{tx(nameApplying?'적용 중…':'이름만 적용')}</button>
  </form>
  {tx(nameNote?<p className="mission-note" aria-live="polite">{tx(nameNote)}</p>:null)}
  <div className="btn-row">
   <button type="button" className="btn primary" disabled={roleDisabled||!selectedRole} onClick={()=>void applyRole()}>{tx(applying?'적용 중…':'역할 적용')}</button>
  </div>
  <p className="mission-note">{tx("역할 적용 시 위에 입력한 이름도 함께 적용됩니다. 이름만 바꾸려면 '이름만 적용'을 누르세요.")}</p>
  {tx(roleNote?<p className="mission-note" aria-live="polite">{tx(roleNote)}</p>:null)}
 </>;
}
interface ExtBlePoll{status:ExtBleStatus|null;unsupported:boolean;failed:boolean;refresh:()=>Promise<void>;markUnsupported:()=>void;markFailed:()=>void;}
function useExtBleStatus(apiBase?:string):ExtBlePoll{
 const [status,setStatus]=useState<ExtBleStatus|null>(null);
 const [unsupported,setUnsupported]=useState(false);
 const [failed,setFailed]=useState(false);
 const inFlight=useRef(false);
 const stopped=useRef(false);
 const refresh=async()=>{
  if(!apiBase||stopped.current||inFlight.current)return;
  inFlight.current=true;
  try{setStatus(await fetchFirmwareExtBleStatus(apiBase));setFailed(false);}
  catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){stopped.current=true;setUnsupported(true);}
   else setFailed(true);
  }finally{inFlight.current=false;}
 };
 useEffect(()=>{
  stopped.current=false;
  void refresh();
  const timer=setInterval(()=>{void refresh();},1000);
  return ()=>clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[apiBase]);
 return {status,unsupported,failed,refresh,markUnsupported:()=>{stopped.current=true;setUnsupported(true);},markFailed:()=>setFailed(true)};
}

/** 받은 텔레메트리 상자: MIRA1 줄만 따로, 새 줄이 오면 아래로
 *  자동 스크롤합니다. 위로 올려 읽는 중이면(바닥에서 떨어져 있으면)
 *  강제로 끌어내리지 않습니다. */
function ReceivedTelemetryBox({telemetry}:{telemetry:string}){
 const boxRef=useRef<HTMLDivElement|null>(null);
 const stickRef=useRef(true);
 useEffect(()=>{
  const box=boxRef.current;
  if(box&&stickRef.current)box.scrollTop=box.scrollHeight;
 },[telemetry]);
 return <div style={{marginTop:14}}>
  <p className="sub">{tx("받은 텔레메트리")}</p>
  <div className="ext-ble-rx ext-ble-rx-telemetry" ref={boxRef} aria-live="off"
   onScroll={e=>{const box=e.currentTarget;stickRef.current=box.scrollHeight-box.scrollTop-box.clientHeight<40;}}>
   {telemetry||tx("아직 받은 텔레메트리가 없습니다.")}
  </div>
 </div>;
}

function ExtBleCard({apiBase,poll}:{apiBase?:string;poll:ExtBlePoll}){
 const {status,unsupported,failed,refresh}=poll;
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState<string|null>(null);
 const [text,setText]=useState('');
 const run=async(action:()=>Promise<string>)=>{
  if(!apiBase||busy||unsupported)return;
  setBusy(true);
  try{setNote(await action());await refresh();}
  catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){poll.markUnsupported();setNote(null);}
   else{poll.markFailed();setNote('실패했습니다. 연결 상태를 확인해 주세요.');}
  }finally{setBusy(false);}
 };
 const send=(value:string,doneNote:string)=>run(async()=>{
  const r=await requestFirmwareExtBleSend(apiBase!,value);
  if(!r.ok)throw new Error('send not ok');
  return doneNote;
 });
 const currentRoleWord=extBleCurrentRoleWord(status);
 const disabled=!apiBase||unsupported||busy;
 const moduleWord=!status?'—':!status.enabled?'꺼짐':status.ready?'켜짐 · 준비됨':'켜짐 · 준비 안 됨';
 const linkWord=!status?'—':status.connected===true?'연결됨':'연결 안 됨';
 // ACK/ERR is only about the module itself being healthy; whether a
 // peer is connected is shown neutrally (연결됨/연결 안 됨) above.
 const moduleBadge=!status?{cls:'neutral',word:'—'}:status.ready?{cls:'ok',word:'ACK'}:{cls:'err',word:'ERR'};
 // 받은 문구 = 상대 텍스트만, 받은 텔레메트리 = MIRA1 줄만 따로.
 // 구 펌웨어는 섞여 오므로 splitBleRxText로 나눕니다.
 const rxSplit=status?.lastRxTelemetryText
  ?{text:splitBleRxText(status.lastRxText).text,telemetry:status.lastRxTelemetryText}
  :splitBleRxText(status?.lastRxText??'');
 return <div className="card" style={{marginTop:14}} id="extBleCard">
  <div style={{display:'flex',alignItems:'flex-start',gap:10}}>
   <div><h3>{tx("외장 블루투스 모듈 테스트")}</h3>
   <p className="sub">{tx("외장 모듈 BoT-nLE523로 문구를 보내고, 모듈이 받은 내용을 확인합니다. 카메라와 동시에 사용할 수 있어요.")}</p></div>
   <span className="badge neutral" style={{marginLeft:'auto'}}>{tx(linkWord)}</span>
  </div>
  <div className="kv"><span>{tx("모듈 이름")}</span><b>{tx(status?.name??'—')}</b></div>
  <div className="kv"><span>{tx("내 위성 ID")}</span><b>{tx(status?.satelliteId??'—')}</b></div>
  <div className="kv"><span>{tx("내 BLE 주소")}</span><b>{tx(status?.moduleAddress??'—')}</b></div>
  <div className="kv"><span>{tx("내 위성 고유번호")}</span><b>{tx(status?.satelliteUid??'—')}</b></div>
  <div className="kv"><span>{tx("현재 역할")}</span><b>{tx(currentRoleWord)}</b></div>
  <div className="kv"><span>{tx("링크 상태")}</span><b>{tx(status?extBleStateLabel(status.state):'—')}</b></div>
  <div className="kv"><span>{tx("모듈 상태")}</span><b>{tx(moduleWord)}</b></div>
  <div className="kv"><span>{tx("모듈 정상 여부")}</span><b><span className={`badge ${moduleBadge.cls}`} style={{marginLeft:0}}>{tx(moduleBadge.word)}</span></b></div>
  <div className="kv"><span>{tx("수신 바이트")}</span><b>{tx(status?String(status.rxBytes):'—')}</b></div>
  <div className="kv"><span>{tx("송신 바이트")}</span><b>{tx(status?String(status.txBytes):'—')}</b></div>
  <ExtBleRoleNameControls apiBase={apiBase} status={status} disabled={unsupported} onChanged={refresh} onFailed={poll.markFailed}/>
  <div className="grid g2" style={{marginTop:14}}>
   <div>
    <p className="sub">{tx("보낼 문구")}</p>
    <form className="command-form" style={{margin:0}} onSubmit={e=>{e.preventDefault();if(text.trim())void send(text,'문구를 보냈습니다.');}}>
     <input aria-label={tx("보낼 문구")} placeholder={tx("보낼 문구를 입력하세요")} value={text} disabled={disabled} onChange={e=>setText(e.target.value)}/>
     <button type="submit" className="btn primary" disabled={disabled||!text.trim()}>{tx("보내기")}</button>
    </form>
    <div className="btn-row">
     <button type="button" className="btn" disabled={disabled} onClick={()=>void send(EXT_BLE_TEST_TEXT,'테스트 문구를 보냈습니다.')}>{tx("테스트 문구 보내기")}</button>
     <button type="button" className="btn" disabled={disabled} onClick={()=>void run(async()=>{await requestFirmwareExtBleClear(apiBase!);return '초기화했습니다.';})}>{tx("초기화")}</button>
    </div>
   </div>
   <div>
    <p className="sub">{tx("받은 문구")}</p>
    <div className="ext-ble-rx" aria-live="polite">{rxSplit.text||tx("아직 받은 텍스트가 없습니다.")}</div>
   </div>
  </div>
  <ReceivedTelemetryBox telemetry={rxSplit.telemetry}/>
  {tx(status&&!unsupported&&status.name===null&&status.role===null&&status.state===null?<p className="mission-note">{tx("구 펌웨어라 모듈 이름·역할·링크 상태를 받지 못했습니다. 펌웨어를 업데이트하면 표시됩니다.")}</p>:null)}
  {tx(unsupported?<p className="mission-note">{tx("펌웨어 미지원: 외장 블루투스 모듈 엔드포인트가 없습니다. 펌웨어를 업데이트해 주세요.")}</p>
   :failed?<p className="mission-note">{tx("연결에 실패했습니다. 위성 와이파이에 연결되어 있는지 확인해 주세요.")}</p>
   :note?<p className="mission-note">{tx(note)}</p>
   :!status?<p className="mission-note">{tx("모듈 상태를 확인하는 중입니다.")}</p>:null)}
 </div>;
}

/** 시스템 설정 블루투스 카드: 현재 이름·역할 표시와 이름/역할 수정.
 *  접근 · BLE 테스트 카드와 같은 ExtBleRoleNameControls를 쓰므로
 *  이름만 적용과 역할 적용이 여기서도 분리되어 동작합니다. 상태는
 *  1초마다 조회하고, 구 펌웨어(404)에서는 안내만 남기고 멈춥니다. */
function BleSettingsCard({apiBase}:{apiBase?:string}){
 const poll=useExtBleStatus(apiBase);
 const {status,unsupported,failed,refresh}=poll;
 return <div className="card" id="bleSettingsCard">
  <h3>{tx("블루투스 이름 · 역할")}</h3>
  <p className="sub">{tx("외장 모듈 BoT-nLE523의 광고 이름과 메인/서브 역할을 바꿉니다. 카메라와 동시에 사용할 수 있어요.")}</p>
  <div className="kv"><span>{tx("현재 이름")}</span><b>{tx(status?.name??'—')}</b></div>
  <div className="kv"><span>{tx("현재 역할")}</span><b>{tx(extBleCurrentRoleWord(status))}</b></div>
  <ExtBleRoleNameControls apiBase={apiBase} status={status} disabled={unsupported} onChanged={refresh} onFailed={poll.markFailed}/>
  {tx(unsupported?<p className="mission-note">{tx("펌웨어 미지원: 외장 블루투스 모듈 엔드포인트가 없습니다. 펌웨어를 업데이트해 주세요.")}</p>
   :failed?<p className="mission-note">{tx("연결에 실패했습니다. 위성 와이파이에 연결되어 있는지 확인해 주세요.")}</p>
   :!status?<p className="mission-note">{tx("모듈 상태를 확인하는 중입니다.")}</p>:null)}
 </div>;
}

/** 시스템 설정 위성 와이파이(AP) 카드: GET /api/v1/system/ap로 현재
 *  이름을 보여주고, POST /api/v1/system/ap로 이름·비밀번호를 바꿉니다.
 *  비밀번호를 비우면 기존 비밀번호 유지. 비밀번호는 8자리 이상이고
 *  대시보드 로그인 비밀번호와 달라야 하며(영문·숫자 조합 무관), 조건을
 *  못 맞추면 와이파이는 되는데 HTTP API가 꺼져 대시보드 로그인이
 *  안 됩니다. 적용하면 위성이 재부팅되어 지금 연결이 끊기므로 적용
 *  전 확인 단계를 거치고, 성공하면 새 와이파이 이름으로 다시 접속해
 *  대시보드에 로그인하라고 안내합니다(주소 192.168.4.1). 구 펌웨어는
 *  404로 안내만 남깁니다. */
function ApSettingsCard({apiBase}:{apiBase?:string}){
 const [settings,setSettings]=useState<ApSettings|null>(null);
 const [unsupported,setUnsupported]=useState(false);
 const [failed,setFailed]=useState(false);
 const [ssidDraft,setSsidDraft]=useState<string|null>(null);
 const [password,setPassword]=useState('');
 const [confirming,setConfirming]=useState(false);
 const [applying,setApplying]=useState(false);
 const [appliedSsid,setAppliedSsid]=useState<string|null>(null);
 const [note,setNote]=useState<string|null>(null);
 useEffect(()=>{
  if(!apiBase)return;
  let live=true;
  void (async()=>{
   try{const next=await fetchFirmwareApSettings(apiBase);if(live){setSettings(next);setFailed(false);}}
   catch(e){
    if(!live)return;
    if(e instanceof Error&&e.name==='FirmwareEndpointMissingError')setUnsupported(true);
    else setFailed(true);
   }
  })();
  return ()=>{live=false;};
 },[apiBase]);
 const ssidValue=ssidDraft??settings?.ssid??'';
 const validation=!ssidValue.trim()?'와이파이 이름을 입력해 주세요.'
  :password&&password.length<8?'새 비밀번호는 8자리 이상이어야 합니다. 비워 두면 기존 비밀번호가 유지됩니다.':null;
 const disabled=!apiBase||unsupported||applying||appliedSsid!==null;
 const sourceWord=!settings?'—':settings.source==='nvs'?'저장됨':settings.source==='default'?'기본값':settings.source??'—';
 const passwordWord=!settings||settings.passwordSet===null?'—':settings.passwordSet?'설정됨':'설정 안 됨';
 const apply=async()=>{
  if(!apiBase||applying||unsupported)return;
  if(validation){setNote(validation);setConfirming(false);return;}
  setApplying(true);
  setNote(null);
  try{
   const r=await requestFirmwareApSettings(apiBase,ssidValue,password||undefined);
   if(!r.ok)throw new Error('ap settings not ok');
   setAppliedSsid(r.ssid??ssidValue.trim());
   setPassword('');
   setConfirming(false);
  }catch(e){
   setConfirming(false);
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){
    setUnsupported(true);
    setNote('구 펌웨어라 와이파이 설정을 지원하지 않습니다. 펌웨어를 업데이트해 주세요.');
   }else if(e instanceof Error&&e.name==='FirmwareHttpError'&&(e as {status?:number}).status===400){
    setNote('와이파이 설정 적용에 실패했습니다. 입력값을 확인해 주세요. 비밀번호는 8자리 이상이고 대시보드 비밀번호와 달라야 합니다.');
   }else{
    setFailed(true);
    setNote('연결에 실패했습니다. 위성 와이파이에 연결되어 있는지 확인해 주세요.');
   }
  }finally{setApplying(false);}
 };
 return <div className="card" id="apSettingsCard">
  <h3>{tx("위성 와이파이 (AP) 설정")}</h3>
  <p className="sub">{tx("위성 와이파이 이름과 비밀번호를 바꿉니다. 적용하면 위성이 재부팅됩니다.")}</p>
  <div className="kv"><span>{tx("현재 와이파이 이름")}</span><b>{tx(settings?.ssid??'—')}</b></div>
  <div className="kv"><span>{tx("와이파이 비밀번호")}</span><b>{tx(passwordWord)}</b></div>
  <div className="kv"><span>{tx("설정 출처")}</span><b>{tx(sourceWord)}</b></div>
  <form onSubmit={e=>{e.preventDefault();if(validation){setNote(validation);return;}setNote(null);setConfirming(true);}}>
   <p className="sub" style={{marginTop:12}}>{tx("새 와이파이 이름")}</p>
   <div className="command-form" style={{margin:'8px 0 0'}}>
    <input aria-label={tx("새 와이파이 이름")} placeholder={tx("새 와이파이 이름")} maxLength={32} value={ssidValue} disabled={disabled} onChange={e=>{setSsidDraft(e.target.value.slice(0,32));setConfirming(false);}}/>
   </div>
   <p className="sub" style={{marginTop:12}}>{tx("새 와이파이 비밀번호")}</p>
   <div className="command-form" style={{margin:'8px 0 0'}}>
    <input type="password" aria-label={tx("새 와이파이 비밀번호")} placeholder={tx("비우면 기존 비밀번호 유지")} maxLength={63} value={password} disabled={disabled} onChange={e=>{setPassword(e.target.value.slice(0,63));setConfirming(false);}}/>
   </div>
   <p className="mission-note">{tx("비밀번호를 비워 두면 기존 비밀번호가 유지됩니다.")}</p>
   <p className="mission-note">{tx("비밀번호는 8자리 이상이어야 하고, 대시보드 로그인 비밀번호와 달라야 합니다. 영문·숫자 조합은 상관없습니다.")}</p>
   <p className="mission-note">{tx("조건을 맞추지 못하면 와이파이는 되는데 대시보드 로그인이 안 될 수 있습니다.")}</p>
   {tx(confirming?<>
    <p className="mission-note" aria-live="polite">{tx("적용하면 위성이 재부팅되고 지금 연결이 끊깁니다. 정말 적용할까요?")}</p>
    <div className="btn-row">
     <button type="button" className="btn primary" disabled={disabled} onClick={()=>void apply()}>{tx(applying?'적용 중…':'확인하고 적용')}</button>
     <button type="button" className="btn" disabled={applying} onClick={()=>setConfirming(false)}>{tx("취소")}</button>
    </div>
   </>:<div className="btn-row"><button type="submit" className="btn primary" disabled={disabled}>{tx("와이파이 설정 적용")}</button></div>)}
  </form>
  {tx(appliedSsid!==null?<>
   <div className="kv"><span>{tx("새 와이파이 이름")}</span><b>{tx(appliedSsid)}</b></div>
   <p className="mission-note" aria-live="polite">{tx("적용했습니다. 위성이 재부팅됩니다. 새 와이파이 이름으로 다시 접속한 뒤 대시보드에 로그인해 주세요. 주소는 192.168.4.1입니다.")}</p>
  </>:null)}
  {tx(unsupported&&appliedSsid===null?<p className="mission-note">{tx("구 펌웨어라 와이파이 설정을 지원하지 않습니다. 펌웨어를 업데이트해 주세요.")}</p>
   :note?<p className="mission-note" aria-live="polite">{tx(note)}</p>
   :failed?<p className="mission-note">{tx("연결에 실패했습니다. 위성 와이파이에 연결되어 있는지 확인해 주세요.")}</p>
   :!settings?<p className="mission-note">{tx("현재 와이파이 설정을 확인하는 중입니다.")}</p>:null)}
 </div>;
}


/** One row of the 상대 위성 목록: a peer from the raw telemetry
 *  satelliteBle.peers list merged with the ext-status peer by
 *  buildBlePeerRows (firmware.ts) — the same satellite must never
 *  appear as two rows. */
type PeerRow=BlePeerRow;
/** 상대 위성 상세 팝업: every field the peer reports, no image.
 *  Fields the peer did not send stay "—" instead of invented values. */
function PeerDetailModal({peer,onClose}:{peer:PeerRow;onClose:()=>void}){
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};
  window.addEventListener('keydown',onKey);
  return ()=>window.removeEventListener('keydown',onKey);
 },[onClose]);
 const t=peer.telemetry;
 const rgb=t?.rgb&&t.rgb.length>=3?t.rgb:null;
 const clamp255=(v:number)=>Math.max(0,Math.min(255,Math.round(v)));
 return <div className="ble-popup" role="dialog" aria-modal="true" aria-label={tx("상대 위성 상세 정보")} onClick={onClose}>
  <div className="ble-popup-card" onClick={e=>e.stopPropagation()}>
   <div className="ble-popup-head">
    <div><h3>{peer.name}</h3><p className="sub">{tx("상대 위성 상세 정보")}</p></div>
    <button type="button" className="btn" onClick={onClose}>{tx("닫기")}</button>
   </div>
   <div className="kv"><span>{tx("위성 이름")}</span><b>{peer.name}</b></div>
   <div className="kv"><span>{tx("BLE 주소")}</span><b>{peer.address}</b></div>
   <div className="kv"><span>{tx("연결 상태")}</span><b><span className="badge neutral" style={{marginLeft:0}}>{tx(peer.connected?'연결됨':'연결 안 됨')}</span></b></div>
   <div className="kv"><span>{tx(peer.rssiIsScan?'신호 세기 RSSI (스캔 시)':'신호 세기 RSSI')}</span><b>{peer.rssi===null?'—':`${peer.rssi} dBm`}</b></div>
   <div className="kv"><span>{tx("마지막 수신")}</span><b>{peer.ageMs===null?'—':tx(`${(peer.ageMs/1000).toFixed(1)}초 전`)}</b></div>
   {t?<>
    <div className="kv"><span>{tx("텔레메트리 순번")}</span><b>{t.sequence}</b></div>
    <div className="kv"><span>{tx("온도")}</span><b>{fmt(t.temperature_c)} °C</b></div>
    <div className="kv"><span>{tx("습도")}</span><b>{fmt(t.humidity_pct,0)} %</b></div>
    <div className="kv"><span>{tx("기압")}</span><b>{fmt(t.pressure_hpa,0)} hPa</b></div>
    <div className="kv"><span>{tx("배터리 전압")}</span><b>{fmt(t.battery_v,2)} V</b></div>
    <div className="kv"><span>{tx("거리")}</span><b>{t.distance_mm===undefined?'—':`${fmt(t.distance_mm,0)} mm (${fmt(t.distance_mm/1000,2)} m)`}</b></div>
    <div className="kv"><span>{tx("색상 RGB")}</span><b>{rgb?<><span className="peer-rgb-swatch" style={{background:`rgb(${clamp255(rgb[0])},${clamp255(rgb[1])},${clamp255(rgb[2])})`}}/>{`${rgb[0]} / ${rgb[1]} / ${rgb[2]}`}</>:'—'}</b></div>
    <div className="kv"><span>{tx("카메라 상태")}</span><b>{tx(t.camera_ready===undefined?'—':t.camera_ready?'준비됨':'준비 안 됨')}</b></div>
   </>:<p className="mission-note">{tx("아직 상대 위성 텔레메트리를 받지 못했습니다.")}</p>}
  </div>
 </div>;
}

/** 접근 · BLE page, kept deliberately simple: three top cards (BLE
 *  signal-distance ESTIMATE, BLE signal strength, ToF measured
 *  distance), peer satellite info with manual 연결 / 연결 끊기
 *  buttons (no auto-connect), the ToF and signal-distance graphs
 *  side by side on the same 60 s time axis, then the ext-module
 *  test card. RSSI comes from the 1 s ext-status poll shared with
 *  ExtBleCard; the signal-distance history is accumulated locally
 *  from that poll (telemetry history carries no RSSI). A null RSSI
 *  shows "—" everywhere — no made-up default. Connection state is
 *  neutral (연결됨/연결 안 됨); ACK/ERR is only module health. */
function Approach({system,telemetryStale,apiBase}:{system:MissionSystem;telemetryStale?:boolean;apiBase?:string}){
 const {s}=system;
 const poll=useExtBleStatus(apiBase);
 const status=poll.status;
 const rssi=status?.rssi??null;
 const signalDist=signalDistanceM(rssi);
 const tofDist=dispMedian(s,sat=>sat.distance?.valid?sat.distance.value:null)??s.A?.distance?.value??null;
 const connected=status?.connected===true;
 const connectRequested=status?.connectRequested??null;
 const linkWord=!status?'—':connected?'연결됨':connectRequested?'연결 요청됨 · 상대 찾는 중':'연결 안 됨';
 const moduleBadge=!status?{cls:'neutral',word:'—'}:status.ready?{cls:'ok',word:'ACK'}:{cls:'err',word:'ERR'};
 const [linkBusy,setLinkBusy]=useState(false);
 const [selectedPeerKey,setSelectedPeerKey]=useState<string|null>(null);
 const [linkUnsupported,setLinkUnsupported]=useState(false);
 const [linkNote,setLinkNote]=useState<string|null>(null);
 const [signalHistory,setSignalHistory]=useState<{time:number;value:number|null}[]>([]);
 useEffect(()=>{
  if(!status)return;
  const nowMs=Date.now();
  setSignalHistory(prev=>[...prev.filter(p=>p.time>nowMs-60000),{time:nowMs,value:signalDistanceM(status.rssi)}]);
 },[status]);
 const tofPoints=s.history.filter(h=>h.role==='A').map(h=>({time:h.time,value:h.satellite.distance?.valid?h.satellite.distance.value:null}));
 const signalMax=(()=>{const m=Math.max(0,...signalHistory.map(p=>p.value??0));return [2,5,10,20,50,100].find(v=>m<=v)??100;})();
 const linkAction=async(kind:'connect'|'disconnect')=>{
  if(!apiBase||linkBusy||linkUnsupported||poll.unsupported)return;
  setLinkBusy(true);
  setLinkNote(null);
  try{
   const r=kind==='connect'?await requestFirmwareExtBleConnect(apiBase):await requestFirmwareExtBleDisconnect(apiBase);
   if(!r.ok)throw new Error('link action not ok');
   setLinkNote(kind==='connect'?'연결 요청을 보냈습니다.':'연결 끊기를 보냈습니다.');
   await poll.refresh();
  }catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError')setLinkUnsupported(true);
   else{poll.markFailed();setLinkNote('실패했습니다. 연결 상태를 확인해 주세요.');}
  }finally{setLinkBusy(false);}
 };
 // One row per physical peer: buildBlePeerRows merges the raw
 // telemetry slot (no name/address in the T line) with the ext-status
 // peer (real name/address) instead of listing the same satellite
 // twice. See firmware.ts.
 const peerRows:PeerRow[]=buildBlePeerRows(s.A?.satelliteBle?.peers??[],status);
 const selectedPeer=peerRows.find(peer=>peer.key===selectedPeerKey)??null;
 const linkDisabled=!apiBase||linkBusy||linkUnsupported||poll.unsupported;
 return <section className="page on" id="page-approach">
  <PageHead title="접근 · BLE" sub="외장 블루투스 모듈(BoT-nLE523)로 상대 위성과의 신호 거리(추정)와 거리센서 실측 거리를 비교합니다. 카메라와 동시에 사용할 수 있어요."/>
  <div className="grid g3">
   <div className="card"><h3>{tx("신호 거리 추정")}</h3><p className="sub">{tx("블루투스 신호 세기로 계산한 추정값입니다. 실측 거리가 아니에요.")}</p><div className="big">{tx(fmtSignalDistance(signalDist))}<small> m</small></div><div className="range"><span className="est">{tx("추정값")}</span> · {tx(rssi===null?'신호가 없어 추정할 수 없습니다':'RSSI -59 dBm을 1 m로 보는 로그거리 경로손실 추정입니다.')}</div></div>
   <div className="card"><h3>{tx("BLE 신호 세기")}</h3><p className="sub">{tx("숫자가 0에 가까울수록 연결이 강합니다.")}</p><div className="big">{tx(fmt(rssi,0))}<small> dBm</small></div><div className="range">{tx("-70 dBm보다 크면 안정적 · 상태 ")}<b>{tx(linkWord)}</b></div></div>
   <div className="card"><h3>{tx("거리센서 거리")}</h3><p className="sub">{tx("앞쪽 거리 센서(ToF10120)가 잰 실측값입니다.")}</p><div className="big">{tx(teleFmt(telemetryStale,tofDist,2))}<small> m</small></div><div className="range"><span className="est">{tx("실측값")}</span> · {tx("측정 범위 0.1–1.8 m")}</div></div>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("상대 위성 목록")}</h3>
   <p className="sub">{tx("블루투스로 찾은 상대 위성입니다. 항목을 누르면 자세한 정보를 볼 수 있습니다. 연결 상태는 ACK/ERR이 아니며, 모듈 정상 여부만 ACK/ERR로 표시합니다.")}</p>
   {peerRows.length?<div className="peer-list">{peerRows.map(peer=><button type="button" className="peer-list-item" key={peer.key} onClick={()=>setSelectedPeerKey(peer.key)}>
     <span className="peer-list-main"><b>{peer.name}</b><small>{peer.address}</small></span>
     <span className="peer-list-meta"><small>{peer.rssi===null?'—':`${peer.rssi} dBm`}{peer.ageMs!==null?tx(` · ${(peer.ageMs/1000).toFixed(1)}초 전`):''}</small><span className="badge neutral">{tx(peer.connected?'연결됨':'연결 안 됨')}</span></span>
    </button>)}</div>
   :<div className="empty-state">{tx(status?.collector===false
     ?"서브 위성은 광고하며 기다립니다. 연결 전에는 상대 목록이 비어 있는 것이 정상입니다. 두 위성의 역할이 서로 달라야 합니다(한쪽 메인 위성, 다른 쪽 서브 위성)."
     :"찾은 상대 위성이 없습니다. 상대 위성이 서브 위성으로 광고 중인지 확인하세요. 두 위성의 역할이 서로 달라야 합니다(한쪽 메인 위성, 다른 쪽 서브 위성).")}</div>}
   {status?.configMatched===false&&<p className="mission-note" aria-live="polite">{tx("모듈 역할이 원하는 역할과 달라 스캔/광고가 안 되고 있습니다. 위성이 자동으로 다시 적용하는 중입니다.")}</p>}
   <div className="kv" style={{marginTop:12}}><span>{tx("연결 상태")}</span><b><span className="badge neutral" style={{marginLeft:0}}>{tx(linkWord)}</span></b></div>
   <div className="kv"><span>{tx("모듈 정상 여부")}</span><b><span className={`badge ${moduleBadge.cls}`} style={{marginLeft:0}}>{tx(moduleBadge.word)}</span></b></div>
   <div className="btn-row">
    <button type="button" className="btn primary" disabled={linkDisabled||connected||connectRequested===true} onClick={()=>void linkAction('connect')}>{tx("연결하기")}</button>
    <button type="button" className="btn" disabled={linkDisabled||(!connected&&connectRequested!==true)} onClick={()=>void linkAction('disconnect')}>{tx("연결 끊기")}</button>
   </div>
   <p className="mission-note">{tx("자동 연결은 하지 않습니다. 버튼을 눌러 연결하고, 끊을 때도 버튼을 누르세요.")}</p>
   {tx(linkUnsupported?<p className="mission-note">{tx("구 펌웨어라 연결/연결 끊기 버튼을 지원하지 않습니다. 펌웨어를 업데이트해 주세요.")}</p>
    :linkNote?<p className="mission-note" aria-live="polite">{tx(linkNote)}</p>:null)}
  </div>
  <div className="grid g2" style={{marginTop:14}}>
   <div className="card">
    <h3>{tx("거리센서 거리 그래프")}</h3>
    <p className="sub">{tx("최근 60초 · 실측값")}</p>
    <PointsChart points={tofPoints} now={s.now} min={0} max={1.8} yTop="1.8 m" yBottom="0 m" color="#f59e0b"/>
    <div className="range">{tx("지금")} <b>{tx(teleFmt(telemetryStale,tofDist,2))} m</b> · {tx("TOF10120 실측")}</div>
   </div>
   <div className="card">
    <h3>{tx("신호 거리 추정 그래프")}</h3>
    <p className="sub">{tx("최근 60초 · 추정값")}</p>
    <PointsChart points={signalHistory} now={s.now} min={0} max={signalMax} yTop={`${signalMax} m`} yBottom="0 m" color="#3b82f6" maxGapMs={2500}/>
    <div className="range">{tx("지금")} <b>{tx(fmtSignalDistance(signalDist))} m</b> · {tx("신호 세기 기반 추정 · 실측 아님")}</div>
   </div>
  </div>
  <ExtBleCard apiBase={apiBase} poll={poll}/>
  {selectedPeer&&<PeerDetailModal peer={selectedPeer} onClose={()=>setSelectedPeerKey(null)}/>}
 </section>;
}

/** Artificial horizon (자세 지시계): the sky/ground disc rolls with the
 *  live roll and slides with the live pitch — IMU attitude computed
 *  on the dashboard from raw accel/gyro/mag (the firmware sends no
 *  roll/pitch/yaw). Parked with a wait note until the first fresh
 *  attitude sample arrives; no simulated needle. */
function ArtificialHorizon({att,attFresh}:{att:{roll:number;pitch:number;yaw:number}|null;attFresh:boolean}){
 if(!attFresh||!att)return <div><div className="empty-state">{tx("첫 유효 자세 데이터 대기")}</div><div className="instrument-readout"><span>ROLL <b>—</b></span><span>PITCH <b>—</b></span></div></div>;
 const roll=att.roll,shift=Math.max(-45,Math.min(45,att.pitch))*2; // 2 px per degree, ±45° clamp
 const ladder=[-30,-20,-10,10,20,30];
 const scale=[-60,-45,-30,-20,-10,0,10,20,30,45,60];
 const tick=(deg:number,r1:number,r2:number)=>{const a=deg*Math.PI/180;return {x1:130+r1*Math.sin(a),y1:130-r1*Math.cos(a),x2:130+r2*Math.sin(a),y2:130-r2*Math.cos(a)};};
 return <div>
  <svg className="instrument-svg" viewBox="0 0 260 260" role="img" aria-label={tx("자세 지시계")}>
   <defs><clipPath id="horizonClip"><circle cx="130" cy="130" r="100"/></clipPath>
    <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1d4ed8"/><stop offset="100%" stopColor="#3b82f6"/></linearGradient>
    <linearGradient id="groundGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8a5a33"/><stop offset="100%" stopColor="#4a3220"/></linearGradient></defs>
   <circle cx="130" cy="130" r="108" fill="#0a0a0a" stroke="#404040" strokeWidth="2"/>
   <g clipPath="url(#horizonClip)">
    <g transform={`rotate(${-roll} 130 130)`}>
     <g transform={`translate(0 ${shift})`}>
      <rect x="30" y="-170" width="200" height="300" fill="url(#skyGrad)"/>
      <rect x="30" y="130" width="200" height="300" fill="url(#groundGrad)"/>
      <line x1="30" y1="130" x2="230" y2="130" stroke="#ffffff" strokeWidth="2.5"/>
      {tx(ladder.map(d=>{const w=d%20===0?64:44;return <g key={d}><line x1={130-w/2} y1={130-d*2} x2={130+w/2} y2={130-d*2} stroke="#ffffff" strokeWidth="1.5"/><text x={130+w/2+6} y={130-d*2+4} fill="#ffffff" fontSize="11">{`${Math.abs(d)}`}</text></g>;}))}
     </g>
     <polygon points="124,42 136,42 130,30" fill="#f59e0b"/>
    </g>
   </g>
   {tx(scale.map(d=>{const long=d%30===0;const p=tick(d,100,long?86:92);return <line key={d} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke="#f5f5f4" strokeWidth={long?2.5:1.5}/>; }))}
   <circle cx="130" cy="130" r="100" fill="none" stroke="#404040" strokeWidth="2"/>
   <path d="M56 130 H112 M148 130 H208" stroke="#f59e0b" strokeWidth="5" strokeLinecap="round"/>
   <circle cx="130" cy="130" r="4.5" fill="#f59e0b"/>
  </svg>
  <div className="instrument-readout"><span>ROLL <b>{tx(`${fmt(att.roll)}°`)}</b></span><span>PITCH <b>{tx(`${fmt(att.pitch)}°`)}</b></span></div>
 </div>;
}

/** Heading indicator (방향 지시계): the compass rose turns with the live
 *  yaw; the amber lubber line at the top is the heading. Yaw is shown
 *  0–360° (0° = north) to match the yaw card. On the 6-axis MPU6500
 *  there is no magnetometer, so yaw is relative to the start/reset
 *  direction: the N/E/S/W cardinals are hidden and the readout says
 *  상대 요 instead of pretending to be a compass heading. Parked
 *  until the first fresh attitude sample. */
function HeadingIndicator({yaw,yawFresh,relativeYaw=false}:{yaw:number|null;yawFresh:boolean;relativeYaw?:boolean}){
 const heading=yaw===null?null:((yaw%360)+360)%360;
 if(!yawFresh||heading===null)return <div><div className="empty-state">{tx("첫 유효 자세 데이터 대기")}</div><div className="instrument-readout"><span>{relativeYaw?'YAW':'HDG'} <b>—</b></span></div></div>;
 const ticks=[];for(let d=0;d<360;d+=10)ticks.push(d);
 const cardinals:[number,string][]=[[0,'N'],[90,'E'],[180,'S'],[270,'W']];
 const pos=(deg:number,r:number)=>{const a=deg*Math.PI/180;return {x:130+r*Math.sin(a),y:130-r*Math.cos(a)};};
 return <div>
  <svg className="instrument-svg" viewBox="0 0 260 260" role="img" aria-label={tx("방향 지시계")}>
   <circle cx="130" cy="130" r="108" fill="#0a0a0a" stroke="#404040" strokeWidth="2"/>
   <g transform={`rotate(${-heading} 130 130)`}>
    {tx(ticks.map(d=>{const long=d%30===0;const p1=pos(d,100),p2=pos(d,long?86:92);return <line key={d} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#f5f5f4" strokeWidth={long?2.5:1.5}/>; }))}
    {tx(!relativeYaw&&cardinals.map(([d,label])=>{const p=pos(d,70);return <text key={d} x={p.x} y={p.y+6} textAnchor="middle" fill={d===0?'#f59e0b':'#f5f5f4'} fontSize="17" fontWeight="800">{label}</text>; }))}
    {tx(ticks.filter(d=>d%30===0&&d%90!==0).map(d=>{const p=pos(d,52);return <text key={d} x={p.x} y={p.y+4} textAnchor="middle" fill="#a3a3a3" fontSize="11">{`${d}`}</text>; }))}
   </g>
   <polygon points="121,12 139,12 130,30" fill="#f59e0b"/>
   <circle cx="130" cy="130" r="4.5" fill="#f59e0b"/>
  </svg>
  <div className="instrument-readout"><span>{relativeYaw?'YAW':'HDG'} <b>{tx(`${Math.round(heading)}°`)}</b></span><span>{tx(relativeYaw?'상대 요 · 0° = 시작 방향 기준 (지자기 없음)':'0° = 북쪽 기준 · 범위 0–360°')}</span></div>
 </div>;
}

/** Live values + handlers for the shared sensor-calibration popup,
 *  built the same way for the attitude page and system settings so
 *  both entry points open an identical popup. */
function calibPopupProps(s:Snapshot,cal:{calSupported?:boolean;calStatus?:CalibStatus|null;calStatusText?:string;calBusy?:boolean;requestCalibration?:(req:CalibrationRequest)=>Promise<void>},rtc:{rtcSync?:()=>void;rtcAck?:boolean;rtcErr?:string|null;rtcTime?:string;rtcStatus?:string}):Omit<CalibrationPopupProps,'onClose'>{
 const env=s.A?.environment?.value??null,batt=s.A?.battery?.value??null;
 const rtcStatusText=rtc.rtcErr?'RTC SYNC ERR':rtc.rtcAck?'RTC SYNC ACK'
  :(rtc.rtcStatus==='ok'?'RTC 정상':rtc.rtcStatus==='clock_needs_setting'?'RTC 설정 필요':rtc.rtcStatus==='read_failed'?'RTC 읽기 실패':rtc.rtcStatus==='invalid_time'?'RTC 시간 무효':'RTC 상태 미수신');
 return {
  connected:s.connected,
  calSupported:cal.calSupported,calStatus:cal.calStatus,calStatusText:cal.calStatusText,calBusy:cal.calBusy,requestCalibration:cal.requestCalibration,
  whiteCalibrated:s.A?.color?.value.whiteCalibrated??null,
  whiteStatus:s.A?.whiteCalibration?.status??null,
  distanceMm:s.A?.distance?.value!=null?s.A.distance.value*1000:null,
  distanceRawMm:s.A?.distanceRawMm??null,
  cdsVolts:s.A?.cdsVolts??null,
  envSensor:env?.sensor??null,temperature:env?.temperature??null,humidity:env?.humidity??null,pressure:env?.pressure??null,
  inaMain:batt?.mainInaType??null,inaSolar:batt?.solarInaType??null,voltage:batt?.voltage??null,
  rtcTime:rtc.rtcTime,rtcStatusText,rtcSync:rtc.rtcSync,safeMode:s.A?.safeMode??null,
  imuModel:s.A?.imuModel??null,imuHasMagnetometer:s.A?.imuHasMagnetometer??null,
 };
}

function Attitude({system,telemetryStale,attitudeStatus,attitudeTransport,attitudeRateHz,telemetryRateHz,magInterference,calSupported,calStatus,calStatusText,calBusy,requestCalibration,attitudeRef,rtcSync,rtcAck,rtcErr,rtcTime,rtcStatus}:{system:MissionSystem;telemetryStale?:boolean;attitudeStatus?:AttitudeStreamStatus;attitudeTransport?:AttitudeTransport;attitudeRateHz?:number;telemetryRateHz?:number;magInterference?:boolean;calSupported?:boolean;calStatus?:CalibStatus|null;calStatusText?:string;calBusy?:boolean;requestCalibration?:(req:CalibrationRequest)=>Promise<void>;attitudeRef?:AttitudeFrameRef|null;rtcSync?:()=>void;rtcAck?:boolean;rtcErr?:string|null;rtcTime?:string;rtcStatus?:string}){
 const {s}=system;
 const sat=s.A,r=sat?.attitude,zero=s.commonZero?.A,v=displayOrientation(s,'A');
 const noMag=imuMagnetometerAbsent(sat);
 const imuLabel=imuModelLabel(sat);
 const imuName=sat?.imuModel??'MPU9250';
 const imuNote=!r?(sat?.imuStatus==='no_ack'?`${imuName} 응답 없음 (0x69 ACK 없음) — 모듈 장착·전원을 확인하세요`:sat?.imuStatus==='init_failed'?`${imuName} 초기화 실패 — WHO_AM_I/주소 확인 필요`:null):null;
 const cds=s.A?.cds?.value??null;
 const cdsFresh=fresh(s.A?.cds,s.now);
 // Real readings only — no invented values when CdS has not arrived yet.
 const cdsDisp=[0,1,2,3].map(i=>dispMedian(s,sat=>sat.cds?.valid?sat.cds.value[i]:null)??cds?.[i]??null);
 const axes=[
  {key:'PX',label:'+X면(동쪽)',short:'+X면 (동쪽)',base:cdsDisp[0],color:'#f59e0b'},
  {key:'NX',label:'-X면(서쪽)',short:'-X면 (서쪽)',base:cdsDisp[1],color:'#3b82f6'},
  {key:'PY',label:'+Y면(남쪽)',short:'+Y면 (남쪽)',base:cdsDisp[2],color:'#3b82f6'},
  {key:'NY',label:'-Y면(북쪽)',short:'-Y면 (북쪽)',base:cdsDisp[3],color:'#3b82f6'},
 ];
 // Brightest face only from fresh live readings — with no CdS data there
 // is no brightest face and no Sun direction.
 const hasCds=cdsFresh&&axes.some(a=>a.base!==null);
 const brightest=!hasCds?-1:axes.reduce((best,_,i)=>(axes[i].base??-1)>(axes[best].base??-1)?i:best,0);
 const att=s.A?.attitude?.value??null;
 const attFresh=fresh(s.A?.attitude,s.now);
 const ahrs=s.A?.ahrs??null;
 const sunDeg=sunAzimuthDeg(cdsFresh&&cdsDisp.every(v=>v!==null)?cdsDisp as number[]:null);
 // Rendering FPS of the A 3D viewer (reported by SatelliteViewer,
 // at most twice a second). 60 FPS is the target; under ~30 FPS the
 // motion visibly steps even with perfect samples.
 const [fps,setFps]=useState(0);
 // Sensor calibration lives in the shared popup (CalibrationPopup),
 // opened from here and from system settings.
 const [calOpen,setCalOpen]=useState(false);
 const accelFacesDone=calStatus?calStatus.accel.facesDone.filter(Boolean).length:0;
 const relativeMode=s.commonZero!==null;
 const transportLabel=attitudeTransport==='polling'?'Raw A · HTTP 폴링 50ms':attitudeTransport==='telemetry-fallback'?'텔레메트리 폴백 200ms':'대기 중';
 return <section className="page on" id="page-attitude">
  {tx(attitudeStatus==='stale'&&<p className="mission-note" role="status">{tx("자세 스트림 끊김 — 마지막 자세를 유지하고 있습니다.")}</p>)}
  {tx(attitudeStatus==='waiting'&&<p className="mission-note" role="status">{tx("자세 고속 스트림 대기 중…")}</p>)}
  {tx(magInterference&&!noMag&&<p className="comparison-hold" role="alert">{tx("자기장 간섭 경고 — 자석·모터·금속 물체를 위성에서 멀리 두고 위성을 천천히 한 바퀴 돌려 주세요. 간섭이 있으면 요(Yaw)가 틀어질 수 있습니다.")}</p>)}
  {/* Top row: my satellite 3D (left ~60%) and the two instruments
      stacked on the right (~40%), above the control card. No A/B
      distinction on this page — only my satellite. */}
  <div className="att-top">
   <Card title={tx(`내 위성 · ${sat?.id??'수신 대기'}`)} kicker={`${imuLabel} / ESP32 DIRECT`}>
    <div className="att-scene">{tx(r?<SatelliteViewer attitude={v??{roll:0,pitch:0,yaw:0}} quaternion={v?.quaternion} gyroDps={gyroOf(sat)} still={sat?.ahrs?.still??false} attitudeSource={attitudeRef} zeroQuaternion={s.commonZero?.quaternionA??null} onFps={setFps} valid={fresh(r,s.now)} ledState={ledStateOf(sat)}/>:<div className="empty-state">{tx(imuNote??"첫 유효 자세 데이터 대기")}</div>)}</div>
    <DataStamp r={r} now={s.now}/>
    <div className="mission-three" style={{marginTop:0}}>{tx((['roll','pitch','yaw'] as const).map(k=><div key={k}><span style={{color:'var(--muted)',fontSize:12}}>{tx(k.toUpperCase())}</span><strong style={{display:'block',fontSize:24}}>{tx(`${fmt(v?.[k])}°`)}</strong><small style={{color:'var(--muted)',fontSize:11}}>{tx(zero?'공통 영점 대비':noMag&&k==='yaw'?'상대 요 · 지자기 없음':'장치 기준')}</small></div>))}</div>
    <p className="mission-note">{tx(r?.value.quaternion?'Quaternion 기반 렌더링':'Roll/Pitch/Yaw 기반 렌더링')}{tx(" · 보정 ")}{tx(r?.value.calibrated?'완료':noMag?'미확인':'미확인 / 자기장 보정 필요')}</p>
    <div className="cds-grid">{tx(['+X','−X','+Y','−Y'].map((dir,i)=><div key={dir}><span>CdS {tx(dir)}</span><strong>{tx(teleFmt(telemetryStale,cdsDisp[i],0))}%</strong><div className="cds-track"><i style={{width:`${cdsDisp[i]??0}%`}}/></div></div>))}</div>
    <DataStamp r={sat?.cds} now={s.now}/>
   </Card>
   <div className="att-instruments">
    <div className="card"><h3>{tx("자세 지시계")}</h3><p className="sub">{tx("인공 수평선 — 롤과 피치")}</p><ArtificialHorizon att={att} attFresh={attFresh}/></div>
    <div className="card"><h3>{tx("방향 지시계")}</h3><p className="sub">{tx(noMag?'상대 요 — 지자기 없음 (MPU6500)':'나침반 — 요와 방향')}</p><HeadingIndicator yaw={att?.yaw??null} yawFresh={attFresh} relativeYaw={noMag}/></div>
   </div>
  </div>
  {/* Control & status, simplified: direction reset + calibration on
      the left, transport / fusion / telemetry rates on the right. */}
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("자세 제어 · 상태")}</h3><p className="sub">{tx("방향 초기화와 보정, 그리고 자세 스트림이 지금 얼마나 빠른지 봅니다.")}</p>
   <div className="att-control">
    <div>
     <div className="action-row" style={{paddingTop:0}}>
      <button disabled={!attFresh} onClick={()=>system.zeroA()}><FiTarget/>{tx("방향 초기화")}</button>
      <button disabled={!attFresh} onClick={()=>{if(relativeMode)system.clearZero();else system.zeroA();}}>{tx(relativeMode?'상대 자세':noMag?'상대 요':'절대 방위각')}</button>
     </div>
     <p className="mission-note">{tx(relativeMode?'상대 자세 — 방향 초기화 때의 자세를 0으로 봅니다. 다시 누르면 절대 방위각으로 돌아갑니다.':noMag?'상대 요 — MPU6500은 지자기가 없어 북쪽 기준 절대 방위를 잴 수 없습니다. 요는 시작·초기화 방향을 0으로 본 상대값이라 시간이 지나면 조금씩 틀어질 수 있습니다.':'절대 방위각 — 위성이 보고 있는 실제 방향입니다. 방향 초기화를 누르면 지금 자세가 0이 됩니다.')}</p>
     <div className="action-row" style={{marginTop:6}}>
      <button type="button" onClick={()=>setCalOpen(true)}>{tx("센서 보정 열기")}</button>
     </div>
     <p className="mission-note">{tx(noMag?'자이로·가속도·컬러·거리·CdS 보정을 팝업에서 한 번에 진행합니다. 지자기 보정은 해당 없습니다 (MPU6500).':'자이로·가속도·자기계·컬러·거리·CdS 보정을 팝업에서 한 번에 진행합니다.')}</p>
     <div className="kv"><span>{tx("자이로")}</span><b>{tx(calStatus?(calStatus.gyro.calibrated?'보정됨':'보정되지 않음'):'대기 중')}{calStatus?.gyro.calibrated?' · '+calStatus.gyro.biasDps.map(v=>fmt(v,2)).join(' / ')+' °/s':''}</b></div>
     <div className="kv"><span>{tx("가속도")}</span><b>{calStatus?accelFacesDone+'/6':''} {tx(calStatus?(calStatus.accel.calibrated?'보정됨':accelFacesDone>0?'진행 중':'보정되지 않음'):'대기 중')}</b></div>
     <div className="kv"><span>{tx("자기계")}</span><b>{tx(noMag?'지자기 없음 (MPU6500)':calStatus?(calStatus.mag.calibrated?'보정됨':calStatus.mag.collecting?'수집 중':'보정되지 않음'):'대기 중')}</b></div>
     <div className="kv"><span>{tx("보정 상태")}</span><b>{tx(calStatusText??'펌웨어 미지원')}</b></div>
     {tx(!calSupported&&<p className="mission-note">{tx(noMag?'펌웨어 미지원: 이 펌웨어에는 보정 엔드포인트가 없습니다. 구 펌웨어에서는 부팅 자이로 보정만 동작합니다.':'펌웨어 미지원: 이 펌웨어에는 보정 엔드포인트가 없습니다. 구 펌웨어에서는 부팅 자이로 보정과 실행 중 hard-iron 자기계 보정만 동작합니다.')}</p>)}
     {calOpen&&<CalibrationPopup {...calibPopupProps(s,{calSupported,calStatus,calStatusText,calBusy,requestCalibration},{rtcSync,rtcAck,rtcErr,rtcTime,rtcStatus})} onClose={()=>setCalOpen(false)}/>}
    </div>
    <div className="att-rates">
     <div className="kv"><span>{tx("전송 방식")}</span><b>{tx(transportLabel)}</b></div>
     <div className="kv"><span>{tx("센서 퓨전 속도")}</span><b>{tx(attitudeRateHz?`${attitudeRateHz.toFixed(1)} Hz · AHRS 100 Hz`:'—')}</b></div>
     <div className="kv"><span>{tx("텔레메트리 속도")}</span><b>{tx(telemetryRateHz?`${telemetryRateHz.toFixed(1)} Hz`:'—')}</b></div>
     <div className="kv"><span>{tx("렌더링 FPS")}</span><b>{tx(fps?`${fps} FPS`:'—')}</b></div>
     <div className="kv"><span>{tx("정지 상태")}</span><b>{tx(ahrs?(ahrs.still?'정지 상태':'움직이는 중'):'대기 중')}</b></div>
     <div className="kv"><span>{tx("자기장 간섭 경고")}</span><b>{tx(noMag?'해당 없음 (지자기 없음)':magInterference?'경고 — 간섭 의심':'없음')}</b></div>
    </div>
   </div>
  </div>
  {/* Light per face (left half) + which face sees the Sun (right half). */}
  <div className="grid g2" style={{marginTop:14}}>
   <div className="card">
    <h3>{tx("면별 빛의 양")}</h3><p className="sub">{tx("네 방향 광센서(CdS)가 잰 밝기입니다. 가장 밝은 면 쪽으로 태양전지를 돌리면 충전이 잘 됩니다.")}</p>
    <Bars rows={axes.map(a=>({label:a.short,value:a.base,color:a.color}))}/>
    <div className="range">{tx("단위 % · 0 = 어두움, 100 = 아주 밝음")}</div>
    <DataStamp r={s.A?.cds} now={s.now}/>
   </div>
   <div className="card att-sun">
    <h3>{tx("어느 면이 태양을 보고 있나요?")}</h3>
    <p className="sub">{tx("위성을 위에서 내려다본 그림입니다. 네 면(+X 동쪽, -X 서쪽, +Y 남쪽, -Y 북쪽)에 붙은 조도 센서(CdS)가 각 방향의 밝기를 잽니다. 밝을수록 면이 환하게 빛나고, 가장 밝은 면은 금색 테두리로 표시됩니다.")}</p>
    <div className="cube-layout">
     <svg className="cube-svg" viewBox="0 0 380 340" role="img" aria-label={tx("위에서 본 위성 큐브 도식 — 네 면의 조도 값과 태양 방향")}>
      <defs><marker id="sunArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#f59e0b"/></marker></defs>
      {sunDeg!==null&&<g transform={`rotate(${sunDeg+45} 190 170)`}>
      <line x1="352" y1="18" x2="292" y2="66" stroke="#f59e0b" strokeWidth="3" markerEnd="url(#sunArrow)"/>
      <text x="330" y="16" fill="#f59e0b" fontSize="15" fontWeight="800">SUN</text>
      <text x="296" y="42" fill="#a3a3a3" fontSize="11">{tx("햇빛 방향")}</text>
      </g>}
      <rect id="faceNY" x="140" y="34" width="100" height="54" rx="8" fill={faceFill(axes[3].base ?? 0)} stroke={brightest===3?'#f59e0b':'#525252'} strokeWidth={brightest===3?4:2}/>
      <text x="190" y="58" textAnchor="middle" fill="#f5f5f4" fontSize="14" fontWeight="800">{tx("-Y · 북쪽")}</text>
      <text id="faceNYv" x="190" y="78" textAnchor="middle" fill="#f5f5f4" fontSize="13">{tx(axes[3].base===null?'—':`${Math.round(axes[3].base)}%`)}</text>
      <rect id="facePY" x="140" y="252" width="100" height="54" rx="8" fill={faceFill(axes[2].base ?? 0)} stroke={brightest===2?'#f59e0b':'#525252'} strokeWidth={brightest===2?4:2}/>
      <text x="190" y="276" textAnchor="middle" fill="#f5f5f4" fontSize="14" fontWeight="800">{tx("+Y · 남쪽")}</text>
      <text id="facePYv" x="190" y="296" textAnchor="middle" fill="#f5f5f4" fontSize="13">{tx(axes[2].base===null?'—':`${Math.round(axes[2].base)}%`)}</text>
      <rect id="faceNX" x="34" y="120" width="58" height="100" rx="8" fill={faceFill(axes[1].base ?? 0)} stroke={brightest===1?'#f59e0b':'#525252'} strokeWidth={brightest===1?4:2}/>
      <text x="63" y="164" textAnchor="middle" fill="#f5f5f4" fontSize="14" fontWeight="800">-X</text>
      <text x="63" y="184" textAnchor="middle" fill="#f5f5f4" fontSize="12">{tx("서쪽")}</text>
      <text id="faceNXv" x="63" y="204" textAnchor="middle" fill="#f5f5f4" fontSize="13">{tx(axes[1].base===null?'—':`${Math.round(axes[1].base)}%`)}</text>
      <rect id="facePX" x="288" y="120" width="58" height="100" rx="8" fill={faceFill(axes[0].base ?? 0)} stroke={brightest===0?'#f59e0b':'#525252'} strokeWidth={brightest===0?4:2}/>
      <text x="317" y="164" textAnchor="middle" fill="#f5f5f4" fontSize="14" fontWeight="800">+X</text>
      <text x="317" y="184" textAnchor="middle" fill="#f5f5f4" fontSize="12">{tx("동쪽")}</text>
      <text id="facePXv" x="317" y="204" textAnchor="middle" fill="#f5f5f4" fontSize="13">{tx(axes[0].base===null?'—':`${Math.round(axes[0].base)}%`)}</text>
      <rect x="140" y="120" width="100" height="100" rx="10" fill="#161616" stroke="#f59e0b" strokeWidth="2"/>
      <text x="190" y="164" textAnchor="middle" fill="#f5f5f4" fontSize="17" fontWeight="800">ML 105</text>
      <text x="190" y="186" textAnchor="middle" fill="#a3a3a3" fontSize="11">{tx("위성 몸체")}</text>
      <text x="190" y="202" textAnchor="middle" fill="#a3a3a3" fontSize="11">{tx("(위에서 본 모습)")}</text>
      <line x1="190" y1="88" x2="190" y2="120" stroke="#525252" strokeWidth="2"/><line x1="190" y1="220" x2="190" y2="252" stroke="#525252" strokeWidth="2"/>
      <line x1="92" y1="170" x2="140" y2="170" stroke="#525252" strokeWidth="2"/><line x1="240" y1="170" x2="288" y2="170" stroke="#525252" strokeWidth="2"/>
     </svg>
     <div>
      <div className="kv"><span>{tx("+X면 (동쪽) 조도")}</span><b id="axisPX">{tx(`${teleFmt(telemetryStale,axes[0].base,0)} %`)}</b></div>
      <div className="kv"><span>{tx("-X면 (서쪽) 조도")}</span><b id="axisNX">{tx(`${teleFmt(telemetryStale,axes[1].base,0)} %`)}</b></div>
      <div className="kv"><span>{tx("+Y면 (남쪽) 조도")}</span><b id="axisPY">{tx(`${teleFmt(telemetryStale,axes[2].base,0)} %`)}</b></div>
      <div className="kv"><span>{tx("-Y면 (북쪽) 조도")}</span><b id="axisNY">{tx(`${teleFmt(telemetryStale,axes[3].base,0)} %`)}</b></div>
      {hasCds&&brightest>=0?<div className="bright-note" id="brightNote">{tx("지금은 ")}<b>{tx(axes[brightest].label)}</b>{tx(`이 가장 밝아요 (${Math.round(axes[brightest].base ?? 0)}%). 태양전지가 빛을 가장 잘 받는 면입니다.`)}</div>:<div className="bright-note" id="brightNote">{tx(cdsFresh?'태양 방향 판정 대기':'수신 대기')}</div>}
      <p className="note">{tx("단위 % · 0 = 어두움, 100 = 아주 밝음. 가장 밝은 면 쪽으로 위성을 돌리면 충전이 잘 됩니다.")}</p>
     </div>
    </div>
   </div>
  </div>
  {/* Four half-width history graphs: attitude, magnetometer, gyro,
      CdS. Attitude/mag/gyro are raw (no despike — the attitude path
      stays as-is); CdS keeps its median despike. On the 6-axis
      MPU6500 the magnetometer card is a neutral 해당 없음 note, not
      an empty graph. */}
  <div className="grid g2" style={{marginTop:14}}>
   <div className="card">
    <h3>{tx("자세는 시간에 따라 어떻게 변하나요?")}</h3>
    <p className="sub">{tx("최근 약 1분 동안 롤·피치·요가 어떻게 움직였는지 보여주는 그래프입니다.")}</p>
    <HistoryLines s={s} series={[{label:'롤 Roll',color:'#f59e0b',get:sat=>sat.attitude?.valid?sat.attitude.value.roll:null,role:'A'},{label:'피치 Pitch',color:'#3b82f6',get:sat=>sat.attitude?.valid?sat.attitude.value.pitch:null,role:'A'},{label:'요 Yaw',color:'#22c55e',get:sat=>sat.attitude?.valid?sat.attitude.value.yaw:null,role:'A'}]} min={-60} max={60} yTop="60°" yBottom="-60°" yMid="0°"/>
    <div className="legend"><span><i style={{background:'#f59e0b'}}/>{tx("롤 Roll ")}<b>{tx(fmt(att?.roll))}°</b></span><span><i style={{background:'#3b82f6'}}/>{tx("피치 Pitch ")}<b>{tx(fmt(att?.pitch))}°</b></span><span><i style={{background:'#22c55e'}}/>{tx("요 Yaw ")}<b>{tx(fmt(att?.yaw))}°</b></span></div>
    <div className="range">{tx("단위 °(도) · 정상 범위 롤 -180–180°, 피치 -90–90°, 요 0–360° · 그래프 세로축 -60–60°")}</div>
   </div>
   <div className="card">
    <h3>{tx("자력계는 시간에 따라 어떻게 변하나요?")}</h3>
    {noMag?<>
    <p className="sub">{tx("지자기 없음 (MPU6500) — 이 센서는 6축이라 자기장을 재지 않습니다.")}</p>
    <div className="empty-state">{tx("해당 없음 · 지자기 없음 (MPU6500)")}</div>
    </>:<>
    <p className="sub">{tx("보정된 자기장 세기(자력계)를 최근 약 1분 동안 보여줍니다. 위성을 돌리면 세 축 값이 서로 바뀝니다.")}</p>
    <HistoryLines s={s} series={[{label:'자기장 X',color:'#f59e0b',get:sat=>sat.imuDetail?.magUtCorr?.[0]??null,role:'A'},{label:'자기장 Y',color:'#3b82f6',get:sat=>sat.imuDetail?.magUtCorr?.[1]??null,role:'A'},{label:'자기장 Z',color:'#22c55e',get:sat=>sat.imuDetail?.magUtCorr?.[2]??null,role:'A'}]} min={-80} max={80} yTop="80 µT" yBottom="-80 µT" yMid="0"/>
    <div className="legend"><span><i style={{background:'#f59e0b'}}/>X <b>{tx(fmt(s.A?.imuDetail?.magUtCorr?.[0]))} µT</b></span><span><i style={{background:'#3b82f6'}}/>Y <b>{tx(fmt(s.A?.imuDetail?.magUtCorr?.[1]))} µT</b></span><span><i style={{background:'#22c55e'}}/>Z <b>{tx(fmt(s.A?.imuDetail?.magUtCorr?.[2]))} µT</b></span></div>
    <div className="range">{tx("단위 µT · 지구 자기장은 약 25–65 µT입니다")}</div>
    </>}
   </div>
   <div className="card">
    <h3>{tx("자이로는 시간에 따라 어떻게 변하나요?")}</h3>
    <p className="sub">{tx(`${imuName} 자이로 각속도(보정값)를 최근 약 1분 동안 보여줍니다. 위성을 돌릴 때만 값이 커집니다.`)}</p>
    <HistoryLines s={s} series={[{label:'자이로 X',color:'#f59e0b',get:sat=>(sat.imu?.gyroDpsCorr??sat.imu?.gyroDps)?.[0]??null,role:'A'},{label:'자이로 Y',color:'#3b82f6',get:sat=>(sat.imu?.gyroDpsCorr??sat.imu?.gyroDps)?.[1]??null,role:'A'},{label:'자이로 Z',color:'#22c55e',get:sat=>(sat.imu?.gyroDpsCorr??sat.imu?.gyroDps)?.[2]??null,role:'A'}]} min={-180} max={180} yTop="180 °/s" yBottom="-180 °/s" yMid="0"/>
    <div className="legend"><span><i style={{background:'#f59e0b'}}/>X <b>{tx(fmt((s.A?.imu?.gyroDpsCorr??s.A?.imu?.gyroDps)?.[0]))} °/s</b></span><span><i style={{background:'#3b82f6'}}/>Y <b>{tx(fmt((s.A?.imu?.gyroDpsCorr??s.A?.imu?.gyroDps)?.[1]))} °/s</b></span><span><i style={{background:'#22c55e'}}/>Z <b>{tx(fmt((s.A?.imu?.gyroDpsCorr??s.A?.imu?.gyroDps)?.[2]))} °/s</b></span></div>
    <div className="range">{tx("단위 °/s · 가만히 두면 0 근처입니다")}</div>
   </div>
   <div className="card">
    <h3>{tx("빛의 양은 시간에 따라 어떻게 변하나요?")}</h3>
    <p className="sub">{tx("네 면 조도 센서(CdS) 값이 최근 약 1분 동안 어떻게 변했는지 보여줍니다.")}</p>
    <HistoryLines s={s} series={[{label:'+X 동쪽',color:'#f59e0b',get:sat=>sat.cds?.valid?sat.cds.value[0]:null,role:'A'},{label:'-X 서쪽',color:'#3b82f6',get:sat=>sat.cds?.valid?sat.cds.value[1]:null,role:'A'},{label:'+Y 남쪽',color:'#4ade80',get:sat=>sat.cds?.valid?sat.cds.value[2]:null,role:'A'},{label:'-Y 북쪽',color:'#8b5cf6',get:sat=>sat.cds?.valid?sat.cds.value[3]:null,role:'A'}]} despike min={0} max={100} yTop="100" yBottom="0"/>
    <div className="legend"><span><i style={{background:'#f59e0b'}}/>{tx("+X 동쪽")} <b id="legPX">{tx(`${teleFmt(telemetryStale,axes[0].base,0)}%`)}</b></span><span><i style={{background:'#3b82f6'}}/>{tx("-X 서쪽")} <b id="legNX">{tx(`${teleFmt(telemetryStale,axes[1].base,0)}%`)}</b></span><span><i style={{background:'#4ade80'}}/>{tx("+Y 남쪽")} <b id="legPY">{tx(`${teleFmt(telemetryStale,axes[2].base,0)}%`)}</b></span><span><i style={{background:'#8b5cf6'}}/>{tx("-Y 북쪽")} <b id="legNY">{tx(`${teleFmt(telemetryStale,axes[3].base,0)}%`)}</b></span></div>
    <div className="range">{tx("단위 % · 정상 범위 0–100% (0 = 어두움, 100 = 아주 밝음)")}</div>
   </div>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("자세 필터")}</h3><p className="sub">{tx("펌웨어 AHRS가 자세를 계산합니다. 필터 자세가 없으면 대시보드가 직접 계산합니다.")}</p>
   <div className="kv"><span>{tx("필터 종류")}</span><b>{ahrs?.filter?`${ahrs.filter} · ${ahrs.rateHz??100} Hz`:'—'}</b></div>
   <div className="kv"><span>{tx("자이로 바이어스 (°/s)")}</span><b>{ahrs?.gyroBiasDps?ahrs.gyroBiasDps.map(v=>fmt(v,2)).join(' / '):'—'}</b></div>
   <div className="kv"><span>{tx("자력계 hard-iron 보정")}</span><b>{tx(noMag?'해당 없음 (지자기 없음)':ahrs?(ahrs.magCalibrated?'보정됨':'수집 중'):'대기 중')}</b></div>
   <div className="kv"><span>{tx("정지 재보정")}</span><b>{tx(ahrs?(ahrs.still?'정지 상태':'움직이는 중'):'대기 중')}</b></div>
   <div className="kv"><span>{tx(noMag?'보정 플래그 (자이로/가속도)':'보정 플래그 (자이로/가속도/자력)')}</span><b>{tx(s.A?.imuDetail?.calibFlags!=null?`${(s.A.imuDetail.calibFlags&1)?'자이로 ✓':'자이로 —'} · ${(s.A.imuDetail.calibFlags&2)?'가속도 ✓':'가속도 —'}${noMag?'':` · ${(s.A.imuDetail.calibFlags&4)?'자력 ✓':'자력 —'}`}`:'—')}</b></div>
   <div className="kv"><span>{tx("자기장 세기 (실측)")}</span><b>{tx(noMag?'지자기 없음 (MPU6500)':s.A?.imuDetail?.magFieldUt!=null?`${fmt(s.A.imuDetail.magFieldUt)} µT`:'—')}</b></div>
   <div className="kv"><span>{tx("IMU 칩 온도")}</span><b>{tx(s.A?.imuDetail?.chipTempC!=null?`${fmt(s.A.imuDetail.chipTempC)} °C`:'—')}</b></div>
   <div className="kv"><span>{tx(noMag?'센서 기각 (가속도)':'센서 기각 (가속도/자력)')}</span><b>{tx(s.A?.imuDetail?`${s.A.imuDetail.accelRejected?'가속도 기각 중':'가속도 정상'}${noMag?'':` · ${s.A.imuDetail.magRejected?'자력 기각 중':'자력 정상'}`}`:'—')}</b></div>
   <p className="mission-note">{tx(att?.source==='firmware'?'펌웨어 자세 사용 중':'대시보드 계산 자세 사용 중')}</p>
   <p className="note">{tx(noMag?'지자기가 없어 요는 상대값입니다. 바이어스가 크면(수 °/s) 전원을 껐다가 위성을 가만히 두고 다시 켜 주세요.':"자력계 보정이 '수집 중'이면 위성을 천천히 한 바퀴 돌려 주세요. 바이어스가 크면(수 °/s) 전원을 껐다가 위성을 가만히 두고 다시 켜 주세요.")}</p>
  </div>
  <p className="mission-note">{tx(`주의: ${imuName} 장착 방향은 스키매틱으로 확정할 수 없어, 표시되는 자세는 센서 프레임이 본체 프레임과 같다는 가정입니다. 실물 중력 검증이 필요합니다.`)}</p>
  <p className="mission-note">{tx("CdS 방향은 CdS1 +X · CdS2 +Y · CdS3 -X · CdS4 -Y 순서로 표시합니다. 스키매틱에 면 표기가 없어 실물 확인이 필요합니다.")}</p>
 </section>;
}

/** 카메라 page, kept to the essentials: preview area (the latest
 *  captured photo — the firmware has no preview stream), still
 *  resolution, capture button and the photo archive. Peer (B)
 *  camera content lives on the 접근 · BLE page only. */
function Camera({system,telemetryStale,apiBase}:{system:MissionSystem;telemetryStale?:boolean;apiBase?:string}){
 const {s}=system;
 const [downloadError,setDownloadError]=useState('');
 const [camNote,setCamNote]=useState('');
 const [refillBusy,setRefillBusy]=useState(false);
 const [refillNote,setRefillNote]=useState('');
 const pending=s.commands.some(c=>c.action==='capture'&&['pending','ack'].includes(c.status));
 // 촬영 토큰 (Raw T 150–151): 남은 만큼 채워진 동그라미, 쓴 만큼 빈
 // 동그라미. 구 펌웨어(149칸)는 값이 없어(null) 동그라미를 만들지
 // 않고 값 없음으로 표시하며, 버튼은 기존 동작을 유지합니다.
 const tokenRemaining=s.A?.cameraTokens?.remaining??null;
 const tokenTotal=s.A?.cameraTokens?.total??null;
 const tokensExhausted=tokenRemaining===0;
 // 안전/저전력 모드 (Raw T 152): 촬영은 펌웨어가 409로 거부하므로
 // 버튼을 막고 안내합니다. 구 펌웨어(null)는 기존 동작 유지.
 const safeMode=s.A?.safeMode===true;
 const lastCapture=s.commands.find(c=>c.action==='capture')??null;
 const captureFailed=lastCapture?.status==='failed';
 const captureTokensRejected=captureFailed&&lastCapture.message.includes('camera_tokens_exhausted');
 async function savePhoto(photo:Snapshot['photos'][number]){try{const response=await fetch(photo.url);if(!response.ok)throw new Error('사진 다운로드 응답 오류');const blob=await response.blob();const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=`${photo.id}.jpg`;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}catch{setDownloadError('사진 다운로드에 실패했습니다. 위성 연결과 세션을 확인해 주세요.');}}
 async function refillTokens(){if(!apiBase||refillBusy)return;setRefillBusy(true);setRefillNote('');try{const r=await requestFirmwareCameraTokenRefill(apiBase);setRefillNote(`토큰 ${r.remaining}개가 다시 부여됐습니다.`);}catch{setRefillNote('토큰 재부여에 실패했습니다. 위성 연결과 펌웨어 버전을 확인해 주세요.');}finally{setRefillBusy(false);}}
 const dist=dispMedian(s,sat=>sat.distance?.valid?sat.distance.value:null)??s.A?.distance?.value??null;
 const latest=s.photos[0]??null;
 return <section className="page on" id="page-camera">
  <PageHead title="카메라" sub="위성이 본 장면 위에 거리와 온습도를 함께 표시합니다."/>
  <div className="card">
   <div style={{display:'flex',alignItems:'flex-start',gap:10}}>
    <div><h3>{tx("카메라 프리뷰")}</h3>
    <p className="sub">{tx("펌웨어 미지원: 프리뷰 스트림은 없습니다. 정지사진 촬영(/api/v1/photo)을 사용하세요.")}</p></div>
    <span className="tag" style={{marginLeft:'auto'}}>{tx(DISPLAY_CAMERA_MODEL)}</span>
   </div>
   <div className="cam-wrap" id="camWrap">
    {latest?<>
     <img src={latest.url} alt={tx("마지막 촬영 사진")}/>
     <div className="hud" aria-hidden="true">
      <span className="corner tl"></span><span className="corner tr"></span><span className="corner bl"></span><span className="corner br"></span>
      <div className="tag tag-dist">{tx("거리 ")}<b id="hudDist">{tx(`${fmt(dist,2)} m`)}</b></div>
      <div className="tag tag-env"><span className="env-row">{tx("온도 ")}<b>{tx(teleFmt(telemetryStale,s.A?.environment?.value.temperature))} °C</b></span><span className="env-row">{tx("습도 ")}<b>{tx(teleFmt(telemetryStale,s.A?.environment?.value.humidity,0))} %</b></span></div>
     </div>
    </>:<div className="empty-state"><FiCamera/><strong>{tx("아직 수신한 사진이 없습니다.")}</strong></div>}
   </div>
   <div className="camera-tokens" role="img" aria-label={tokenRemaining!==null&&tokenTotal!==null?`${tx("촬영 토큰")} ${tokenRemaining} / ${tokenTotal}`:tx("촬영 토큰 값 없음")}>
    <span className="camera-tokens-label">TOKENS :</span>
    {tokenRemaining!==null&&tokenTotal!==null&&tokenTotal>0?<>
     <span className="camera-token-dots" aria-hidden="true">{Array.from({length:tokenTotal},(_,i)=><span key={i} className={`camera-token-dot${i<tokenRemaining?' filled':''}`}/>)}</span>
     <b className="camera-tokens-count">{tokenRemaining} / {tokenTotal}</b>
    </>:tokenRemaining!==null?<b className="camera-tokens-count">{tokenRemaining}</b>:<span className="camera-tokens-none">{tx("값 없음")}</span>}
   </div>
   <div className="spectrum-toolbar" style={{marginTop:14}}>
    <label>{tx("사진 해상도")}<select value={s.stillResolution} onChange={e=>system.set({stillResolution:e.target.value})}>{tx(['640×480','1024×768','2048×1536'].map(v=><option key={v}>{tx(v)}</option>))}</select></label>
    <button type="button" className="btn primary" id="captureBtn" disabled={pending||!s.connected||tokensExhausted||safeMode} onClick={()=>{system.command('capture','A',{resolution:s.stillResolution,reason:'manual'});setCamNote('캡처했습니다. 미션 · 기록 페이지에서 확인할 수 있어요.');}}><FiCamera/>{tx(pending?'사진 응답 대기':'지금 장면 캡처')}</button>
   </div>
   {tx(safeMode&&<p className="comparison-hold" role="alert">{tx("안전 모드 중이라 촬영할 수 없습니다. 시스템 설정에서 안전 모드를 끄세요.")}</p>)}
   {tx(tokensExhausted&&<div className="comparison-hold" role="alert"><p>{tx("촬영 토큰이 모두 소진됐습니다. 토큰 재부여 버튼을 눌러 다시 채워 주세요.")}</p><button type="button" className="btn primary" id="refillTokensBtn" disabled={refillBusy||!s.connected||!apiBase} onClick={()=>void refillTokens()}>{tx(refillBusy?'토큰 재부여 중':'토큰 재부여')}</button></div>)}
   {tx(refillNote&&<p className="note" aria-live="polite">{tx(refillNote)}</p>)}
   {tx(captureFailed&&!tokensExhausted&&!safeMode&&<p className="comparison-hold" role="alert">{tx(captureTokensRejected?"촬영 토큰 소진으로 촬영 요청이 거부됐습니다 (HTTP 403 · camera_tokens_exhausted).":lastCapture.message)}</p>)}
   <div className="kv"><span>{tx("카메라 상태")}</span><b>{s.A?.camera.state??'—'}</b></div>
   <div className="kv"><span>{tx("마지막 사진")}</span><b>{tx(time(s.A?.camera.capturedAt))} / {s.A?.camera.fileId??'—'}</b></div>
   {tx(camNote&&!captureFailed&&<p className="note" aria-live="polite">{tx(camNote)}</p>)}
  </div>
  <Card title={tx(`사진 기록 · ${s.photos.length}`)} kicker="CAPTURE ARCHIVE">{tx(downloadError&&<p role="alert">{tx(downloadError)}</p>)}<div className="photo-grid">{tx(s.photos.map(p=><article key={p.id}><img src={p.url} alt={tx(`${p.satelliteId} ${time(p.capturedAt)} 촬영`)} onError={e=>{e.currentTarget.alt=tx('이미지 수신 실패 · 장치 경로 확인');}}/><strong>{tx(p.satelliteId)}</strong><small>{tx("촬영 ")}{tx(time(p.capturedAt))}{tx(" · 수신 ")}{tx(time(p.receivedAt))}</small><small>{tx(fmt(p.distance,2))} m · {tx(p.resolution)} · {tx(p.id)}</small><button onClick={()=>void savePhoto(p)}><FiDownload/>{tx("사진 다운로드")}</button></article>))}</div>{tx(!s.photos.length&&<div className="empty-state">{tx("아직 수신한 사진이 없습니다.")}</div>)}</Card>
 </section>;
}

/** 스펙트럼 page, simplified: the firmware sends no AS7341 spectrum,
 *  so only the real TCS3472 colour-sensor values are shown — no
 *  simulated bands and no A/B comparison (peer content is on the
 *  접근 · BLE page only). */
function SpectrumPage({system,ledCtlToggle,ledCtlBusy,telemetryStale}:{system:MissionSystem;ledCtlToggle?:()=>void;ledCtlBusy?:boolean;telemetryStale?:boolean}){
 const {s}=system;
 return <section className="page on" id="page-spectrum">
  <PageHead title="스펙트럼" sub="실제 색상 센서(TCS3472) 값만 간략히 보여줍니다."/>
  <ColorSensorCard s={s} ledCtlToggle={ledCtlToggle} ledCtlBusy={ledCtlBusy} telemetryStale={telemetryStale}/>
  <p className="mission-note" style={{marginTop:14}}>{tx("펌웨어 미지원: 이 펌웨어는 스펙트럼(AS7341) 데이터를 보내지 않습니다. 실제 색상 값은 위 색상 센서 카드에서 확인하세요.")}</p>
 </section>;
}

function Battery({system,telemetryStale}:{system:MissionSystem;telemetryStale?:boolean}){
 const {s}=system;
 // 측정값: 레일 전압·부하 전류/전력·솔라 전압/전류/전력 (INA 메인·솔라,
 // 종류는 자동 판별 219/226). 추정값: 잔량 %(LiPo 방전 곡선 표), 단자
 // 전압(레일+전류×션트저항), 충전 상태 코드(TP4056 CHRG/STDBY 미연결이라
 // 솔라 전류와 전압 추세로 판단). 레일 전압은 킬스위치·션트 후단이라
 // 배터리 단자 전압과 다릅니다.
 const batt=s.A?.battery?.value??null;
 const loadA=batt?.loadCurrent??null;
 const solarMaLive=batt?.solarCurrent!=null?Math.round(batt.solarCurrent*1000):null;
 const solarMaMed=dispMedian(s,sat=>sat.battery?.valid&&sat.battery.value.solarCurrent!=null?sat.battery.value.solarCurrent*1000:null);
 const solarMa=solarMaMed!==null?Math.round(solarMaMed):solarMaLive;
 const loadMaMed=dispMedian(s,sat=>sat.battery?.valid&&sat.battery.value.loadCurrent!=null?sat.battery.value.loadCurrent*1000:null);
 const loadMa=loadMaMed!==null?Math.round(loadMaMed):loadA!==null?Math.round(loadA*1000):null;
 const net=solarMa!==null&&loadMa!==null?solarMa-loadMa:null;
 const pct=dispMedian(s,sat=>sat.battery?.valid?sat.battery.value.percent:null)??batt?.percent??null;
 const volt=dispMedian(s,sat=>sat.battery?.valid?sat.battery.value.voltage:null)??batt?.voltage??null;
 const etaH=pct!==null&&loadMa?Math.max(1,Math.round(3000*pct/100/loadMa)):null;
 // Power readouts (solar/load W) are shown as a labelled ~5 s mean:
 // the instantaneous INA power jumps sample to sample and is hard
 // to read. Falls back to the live value before history exists.
 const solarPowerAvg=dispMean5s(s,sat=>sat.battery?.valid?sat.battery.value.solarPowerW??null:null)??batt?.solarPowerW??null;
 const loadPowerAvg=dispMean5s(s,sat=>sat.battery?.valid?sat.battery.value.loadPowerW??null:null)??batt?.loadPowerW??null;
 const chargeCode=batt?.chargeStateCode??null;
 const chargeState=chargeCode!==null?CHARGE_STATE_LABELS[chargeCode]??'충전 상태 모름':'—';
 const charging=chargeCode===1||chargeCode===4||chargeCode===2;
 const low=pct!==null&&pct<=20;
 return <section className="page on" id="page-battery">
  <PageHead title="배터리 · 전력" sub={"배터리가 얼마나 남았고, 얼마나 전기를 쓰는지 봅니다. 전압·전류는 INA 실측값, 잔량과 충전 상태는 추정치입니다."}/>
  <div className="grid g4">
   <div className="card"><h3>{tx("배터리 잔량")}</h3><p className="sub">{tx("지금 얼마나 남았나요?")}</p><div className="big">{tx(teleFmt(telemetryStale,pct,0))}<small> %</small></div><div className="meter"><i style={{width:`${pct??0}%`}}/></div><div className="range"><span className="est">{tx("추정값")}</span> · {tx(pct===null?'잔량 추정 없음 · 전압만 표시':'리튬폴리머 3000 mAh · 방전 곡선 추정')}</div></div>
   <div className="card"><h3>{tx("배터리 전압")}</h3><p className="sub">{tx("잔량을 판단하는 기준 값입니다.")}</p><div className="big">{tx(teleFmt(telemetryStale,volt,2))}<small> V</small></div><div className="range">{tx("레일 전압 실측 · 정상 범위 3.0–4.2 V · 3.3 V 이하면 충전 필요")}</div></div>
   <div className="card"><h3>{tx("소비 전류")}</h3><p className="sub">{tx("위성이 지금 쓰는 전기의 양입니다.")}</p><div className="big">{tx(loadMa===null?'—':String(loadMa))}<small> mA</small></div><div className="range"><span className="est">{tx(loadMa===null?'전류 미계측':'실측값')}</span> · {tx('INA 전류 센서 실측')}</div></div>
   <div className="card"><h3>{tx("태양전지 충전")}</h3><p className="sub">{tx("햇빛으로 들어오는 전기의 양입니다.")}</p><div className="big">{tx(solarMa===null?'—':`+${solarMa}`)}<small> mA</small></div><div className="range"><span className="est">{tx('솔라 INA 실측값')}</span> · {tx("순전류(솔라-소비) ")}<b id="netMa">{tx(net===null?'—':`${net>=0?'+':''}${net} mA`)}</b></div></div>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("전력 흐름 한눈에")}</h3><p className="sub">{tx("들어오는 전기(태양전지)가 쓰는 전기보다 많으면 배터리가 차오릅니다.")}</p>
   <div className="kv"><span>{tx("태양전지 전류 (실측)")}</span><b>{tx(solarMa===null?'—':`+${solarMa} mA`)}</b></div>
   <div className="kv"><span>{tx("위성 소비 전류 (실측)")}</span><b>{tx(loadMa===null?'—':`-${loadMa} mA`)}</b></div>
   {tx(<div className="kv"><span>{tx("솔라 전압 (실측) / 전력 (최근 5초 평균)")}</span><b>{tx(batt?.solarVoltage!=null?`${fmt(batt.solarVoltage,2)} V · ${fmt(solarPowerAvg,2)} W`:'—')}</b></div>)}
   {tx(<div className="kv"><span>{tx("부하 전력 (최근 5초 평균)")}</span><b>{tx(loadPowerAvg!=null?`${fmt(loadPowerAvg,2)} W`:'—')}</b></div>)}
   {tx(<div className="kv"><span>{tx("배터리 단자 전압 (추정)")}</span><b>{tx(batt?.terminalVoltageEst!=null?`${fmt(batt.terminalVoltageEst,3)} V (추정)`:'—')}</b></div>)}
   {tx(<div className="kv"><span>{tx("INA 칩 (메인 / 솔라, 자동 판별)")}</span><b>{tx(batt?.mainInaType?`INA${batt.mainInaType}`:'모름')}{tx(" / ")}{tx(batt?.solarInaType?`INA${batt.solarInaType}`:'모름')}</b></div>)}
   <div className="kv"><span>{tx("순전류 (충전 - 소비)")}</span><b id="netMa2">{tx(net===null?'—':`${net>=0?'+':''}${net} mA · ${net>=0?'충전 중':'방전 중'}`)}</b></div>
   <div className="kv"><span>{tx("예상 사용 시간")}</span><b>{tx(etaH===null?'—':`약 ${etaH}시간 (현재 소비 기준, 추정)`)}</b></div>
   <p className="note">{tx("전압·전류는 INA 실측값이고, 전력(W)은 최근 약 5초 평균으로 표시합니다. 잔량·단자 전압·충전 상태는 추정값이라 표시를 구분했습니다.")}</p>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("배터리가 얼마나 남았나요?")}</h3>
   <p className="sub">{tx("잔량과 전압이 시간에 따라 어떻게 변했는지 보여줍니다. 올라가는 구간은 충전 중, 내려가는 구간은 사용 중(방전)이에요.")}</p>
   <div className="grid g2">
    <div>
     <HistoryLines s={s} series={[{label:'배터리 잔량',color:'#f59e0b',get:sat=>sat.battery?.valid?sat.battery.value.percent:null,role:'A'}]} despike min={0} max={100} yTop="100%" yBottom="0%"/>
     <div className="legend"><span><i style={{background:'#f59e0b'}}/>{tx("배터리 잔량 ")}<b>{tx(teleFmt(telemetryStale,pct,0))}%</b></span></div>
     <div className="range">{tx("단위 % · 정상 범위 20–100% · 20% 이하이면 주의 표시가 뜹니다")}</div>
    </div>
    <div>
     <HistoryLines s={s} series={[{label:'배터리 전압',color:'#3b82f6',get:sat=>sat.battery?.valid?sat.battery.value.voltage:null,role:'A'}]} despike min={3.0} max={4.2} yTop="4.2V" yBottom="3.0V"/>
     <div className="legend"><span><i style={{background:'#3b82f6'}}/>{tx("배터리 전압 ")}<b>{tx(teleFmt(telemetryStale,volt,2))} V</b></span></div>
     <div className="range">{tx("단위 V · 전압 정상 범위 3.0–4.2 V · 3.3 V 이하면 충전 필요")}</div>
    </div>
   </div>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("충전 상태 한눈에")}</h3>
   <p className="sub">{tx("충전 상태는 솔라 전류(실측)와 전압 추세로 판단한 추정입니다. TP4056 충전 핀이 ESP32에 연결돼 있지 않아 직접 읽을 수 없습니다.")}<span className="est">{tx('')}</span>{tx('')}</p>
   <div className="kv"><span>{tx("충전 상태")}</span><b><span className={charging?'badge ok':'badge rtc-ack wait'} id="chargeState" style={{marginLeft:0}}>{tx(chargeState)}</span></b></div>
   <div className="kv"><span>{tx("예상 남은 사용 시간")}</span><b>{tx(etaH===null?'—':`약 ${etaH}시간 (`)}<span className="est">{tx("추정치")}</span>{tx(etaH===null?'':')')}</b></div>
   <div className="kv"><span>{tx("태양전지 충전 전류 / 충전량")}</span><b>{tx(solarMa===null?'—':`+${solarMa} mA (${'실측'})`)}</b></div>
   <div className="kv"><span>{tx("소비 전류")}</span><b>{tx(loadMa===null?'—':`-${loadMa} mA (${'실측'})`)}</b></div>
   <div className="kv"><span>{tx("전압 정상 범위")}</span><b>{tx("3.0–4.2 V · 지금 ")}<span data-bind="battV">{tx(teleFmt(telemetryStale,volt,2))} V</span></b></div>
   <div className="kv"><span>{tx("잔량 주의 기준")}</span><b id="battWarnState">{tx(low?'20% 이하 주의 · 지금 주의 상태':'20% 이하 주의 · 지금은 정상')}</b></div>
   <p className="mission-note">{tx("INA 칩은 펌웨어가 실장 칩을 자동 판별합니다(INA219/INA226). 위에 표시된 종류가 실물 마킹과 같은지 확인해 주세요.")}</p>
   <p className="mission-note">{tx("표시되는 전압은 배터리 단자 전압이 아니라 킬스위치·션트 후단 부하 레일 전압(실측)입니다. 단자 전압은 레일 전압에 전류×션트저항을 더한 추정값으로 따로 표시합니다.")}</p>
   {tx(low&&<div className="bright-note" id="battWarn" style={{borderColor:'rgba(248,113,113,.7)',background:'rgba(248,113,113,.1)'}}><b style={{color:'#fca5a5'}}>{tx("주의: 배터리 잔량이 20% 이하입니다.")}</b> {tx("태양전지 쪽으로 위성을 돌려 충전해 주세요.")}</div>)}
  </div>
  
 </section>;
}

function Environment({system,telemetryStale}:{system:MissionSystem;telemetryStale?:boolean}){
 const {s}=system;
 const env=s.A?.environment?.value??null;
 const [,setAltTick]=useState(0);const altBaseline=altitudeBaselinePressure();const altMode=getAltitudeMode();
 const altRel=s.A?.environment?.valid?relativeAltitudeM(s.A.environment.value.pressure):null;
 const altSea=s.A?.environment?.valid?seaLevelAltitudeM(s.A.environment.value.pressure):null;
 const altA=altMode==='seaLevel'?altSea:altRel;
 const alt=altA??38;
 const frac=Math.sqrt(Math.max(0,Math.min(12000,alt))/12000);
 const cy=280-frac*250;
 const envCards:{title:string;unit:string;min:number;max:number;color:string;range:string;get:(sat:Satellite)=>number|null}[]=[
  {title:'온도는 어떻게 변하나요?',unit:'°C',min:20,max:30,color:'#f59e0b',range:'정상 범위 0–50 °C',get:sat=>sat.environment?.valid?sat.environment.value.temperature:null},
  {title:'습도는 어떻게 변하나요?',unit:'%',min:20,max:60,color:'#3b82f6',range:'쾌적 범위 30–60 %',get:sat=>sat.environment?.valid?sat.environment.value.humidity:null},
  {title:'기압은 어떻게 변하나요?',unit:'hPa',min:1004,max:1022,color:'#2fd4c4',range:'해수면 표준 1013 hPa 부근',get:sat=>sat.environment?.valid?sat.environment.value.pressure:null},
  {title:'추정 고도는 어떻게 변하나요?',unit:'m',min:altMode==='seaLevel'?-200:0,max:altMode==='seaLevel'?200:80,color:'#22c55e',range:altMode==='seaLevel'?'추정치 · 해발 기준':'추정치 · 연결 시점 0 m 기준',get:sat=>sat.environment?.valid?altitudeFromPressure(sat.environment.value.pressure):null},
 ];
 return <section className="page on" id="page-environment">
  <PageHead title="환경" sub="위성 주변의 온도, 습도, 기압을 봅니다. 실험 조건을 기록할 때 함께 적어 두면 좋아요."/>
  <div className="grid g4">
   <div className="card"><h3>{tx("온도")}</h3><p className="sub">{tx("지금 몇 도인가요?")}</p><div className="big">{tx(teleFmt(telemetryStale,env?.temperature))}<small> °C</small></div><div className="range">{tx(`정상 범위 0–50 °C (${env?.sensor??'BME280'})`)}</div></div>
   <div className="card"><h3>{tx("습도")}</h3><p className="sub">{tx("공기가 얼마나 촉촉한가요?")}</p><div className="big">{tx(teleFmt(telemetryStale,env?.humidity,0))}<small> %</small></div><div className="range">{tx("쾌적 범위 30–60 %")}</div></div>
   <div className="card"><h3>{tx("기압")}</h3><p className="sub">{tx("공기가 누르는 힘입니다.")}</p><div className="big">{tx(teleFmt(telemetryStale,env?.pressure,0))}<small> hPa</small></div><div className="range">{tx("해수면 표준 1013 hPa 부근")}</div></div>
   <div className="card"><h3>{tx("추정 고도")}</h3><p className="sub">{tx("기압으로 계산한 높이입니다.")}</p><div className="big">{tx(teleFmt(telemetryStale,altA,0))}<small> m</small></div><div style={{display:'flex',gap:6,margin:'6px 0'}}><button className="btn" aria-pressed={altMode==='relative'} style={altMode==='relative'?{borderColor:'#f59e0b',color:'#f59e0b'}:undefined} onClick={()=>{setAltitudeMode('relative');setAltTick(x=>x+1);}}>{tx("시작점 기준")}</button><button className="btn" aria-pressed={altMode==='seaLevel'} style={altMode==='seaLevel'?{borderColor:'#f59e0b',color:'#f59e0b'}:undefined} onClick={()=>{setAltitudeMode('seaLevel');setAltTick(x=>x+1);}}>{tx("해발 기준")}</button></div><div className="range"><span className="est">{tx("추정치")}</span> · {tx(altMode==='seaLevel'?"해수면 표준 기압 1013.25 hPa 기준 해발 고도입니다.":"연결 시점 기압을 0 m 기준으로 잡은 상대 고도입니다.")}</div><div className="range">{tx("시작점 기준")} {tx(teleFmt(telemetryStale,altRel,0))} m · {tx("해발 기준")} {tx(teleFmt(telemetryStale,altSea,0))} m</div></div>
  </div>
  <div className="grid g2" style={{marginTop:14}} id="envCharts">
   {tx(envCards.map(e=><div className="card" key={e.title}><h3>{tx(e.title)}</h3><p className="sub">{tx("최근 약 1분 동안의 변화입니다.")}</p><HistoryLines s={s} series={[{label:e.title,color:e.color,get:e.get,role:'A'}]} min={e.min} max={e.max} yTop={`${e.max}${e.unit}`} yBottom={`${e.min}${e.unit}`}/><div className="legend"><span><i style={{background:e.color}}/>{tx("현재 값 ")}<b>{tx(e.unit==='°C'?`${teleFmt(telemetryStale,env?.temperature)} ${e.unit}`:e.unit==='%'?`${teleFmt(telemetryStale,env?.humidity,0)} ${e.unit}`:e.unit==='hPa'?`${teleFmt(telemetryStale,env?.pressure,0)} ${e.unit}`:`${teleFmt(telemetryStale,altA,0)} ${e.unit}`)}</b></span></div><div className="range">{tx(`단위 ${e.unit} · ${e.range}`)}</div></div>))}
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("위성이 지금 어느 높이에 있나요?")}</h3>
   <p className="sub">{tx("기압으로 추정한 고도를 세로 게이지로 보여줍니다. 점이 위성의 현재 위치예요. 낮은 높이가 잘 보이도록 축척을 조정했습니다.")}</p>
   <div className="alt-layout">
    <svg className="cube-svg" viewBox="0 0 360 320" role="img" aria-label={tx("고도 게이지와 대기층 도식")} style={{maxHeight:340}}>
     <defs><linearGradient id="sky" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#2a2a2a"/><stop offset=".55" stopColor="#1a1a1a"/><stop offset="1" stopColor="#0a0a0a"/></linearGradient></defs>
     <rect x="120" y="20" width="90" height="260" rx="12" fill="url(#sky)" stroke="#525252"/>
     <line x1="120" y1="280" x2="210" y2="280" stroke="#f59e0b" strokeWidth="3"/>
     <text x="222" y="284" fill="#f5f5f4" fontSize="13" fontWeight="700">{tx("지상 0 m")}</text>
     <text x="222" y="196" fill="#a3a3a3" fontSize="12">1 km</text>
     <text x="222" y="116" fill="#a3a3a3" fontSize="12">5 km</text>
     <text x="222" y="34" fill="#a3a3a3" fontSize="12">{tx("대류권 상단 약 12 km")}</text>
     <text x="34" y="160" fill="#a3a3a3" fontSize="12">{tx("대류권")}</text>
     <circle id="altDot" cx="165" cy={cy.toFixed(1)} r="10" fill="#f59e0b" stroke="#0a0a0a" strokeWidth="2"/>
     <text id="altLabel" x="165" y={(cy-18).toFixed(1)} textAnchor="middle" fill="#f59e0b" fontSize="14" fontWeight="800">{tx(`${Math.round(alt)} m`)}</text>
    </svg>
    <div>
     <div className="kv"><span>{tx("현재 추정 고도")}</span><b>{tx(`${teleFmt(telemetryStale,altA,0)} m (`)}<span className="est">{tx("추정치")}</span>)</b></div>
     <div className="kv"><span>{tx("지금 있는 층")}</span><b>{tx("지상 가까이 · 대류권 아래쪽")}</b></div>
     <div className="kv"><span>{tx("기압")}</span><b>{tx(`${teleFmt(telemetryStale,env?.pressure,0)} hPa`)}</b></div>
     <div className="kv"><span>{tx("시작점 기준 고도")}</span><b>{tx(`${teleFmt(telemetryStale,altRel,0)} m`)}</b></div>
     <div className="kv"><span>{tx("해발 기준 고도")}</span><b>{tx(`${teleFmt(telemetryStale,altSea,0)} m`)}</b></div>
     <div className="kv"><span>{tx("기준 기압 (0 m)")}</span><b>{tx(altBaseline===null?'—':`${altBaseline.toFixed(1)} hPa`)}</b></div>
     <button className="btn" onClick={()=>{resetAltitudeBaseline();setAltTick(t=>t+1);}}>{tx("현재 위치를 0 m로")}</button>
     <p className="note">{tx("고도가 높아질수록 기압이 낮아집니다. 그 관계를 이용해 높이를 추정해요. 로켓·기구 실험에서는 이 점이 위로 올라가는 것을 볼 수 있습니다.")}</p>
    </div>
   </div>
  </div>
  
 </section>;
}

function MissionProgress({s}:{s:Snapshot}){const m=s.mission;return <div className="mission-progress"><strong>{tx(m?missions.find(x=>x.id===m.id)?.title:'진행 중인 미션 없음')}</strong>{tx(m&&<><span className="tag">{tx({running:'진행',success:'성공',failed:'실패',stopped:'중단'}[m.status])}</span><p>{tx(m.message)}</p><div className="mission-progress-track"><i style={{width:`${m.progress}%`}}/></div><small>{tx(m.progress.toFixed(0))}{tx("% · 시작 ")}{tx(time(m.startedAt))}{tx(m.id==='recovery'?` / 3초 경고 ${m.sawStale?'확인':'대기'} / 타임아웃 ${m.sawTimeout?'확인':'대기'}`:'')}</small></>)}</div>;}
function Logs({system,navigate}:{system:MissionSystem;navigate:(p:MissionPage)=>void}){
 const {s}=system,[search,setSearch]=useState('');
 return <section className="page on" id="page-logs">
  <PageHead title="미션 · 기록" sub="위성에서 일어난 일을 시간 순서로 남깁니다. 도킹이나 센서 오류 같은 사건이 여기에 쌓여요."/>
  <div className="card">
   <h3>{tx("이벤트 로그")}</h3><p className="sub">{tx("최신 기록이 위에 옵니다. 이 미리보기에서 토글을 눌러 보면 기록이 추가됩니다.")}</p>
   <ul className="log-list" id="logList">
    {tx(s.events.slice().reverse().map(e=><li key={e.id}><time>{tx(time(e.time))}</time><span>{tx(e.message)}</span></li>))}
   </ul>
   {tx(!s.events.length&&<div className="empty-state">{tx("아직 기록된 이벤트가 없습니다.")}</div>)}
  </div>
  <Card title={tx("교육 미션")} kicker="LEARN BY OBSERVING" action={<button disabled={s.mission?.status!=='running'} onClick={system.stop}>{tx("미션 중지")}</button>}><MissionProgress s={s}/><div className="education-grid">{tx(missions.map((m,i)=><article key={m.id}><small>MISSION 0{tx(i+1)}</small><h3>{tx(m.title)}</h3><p>{tx(m.condition)}</p><button disabled={s.mission?.status==='running'} onClick={()=>system.start(m.id)}>{tx("미션 시작 · ")}{tx(i+1)}</button><button onClick={()=>navigate(m.page as MissionPage)}>{tx("실험 화면 열기")}</button></article>))}</div><p className="mission-note">{tx("물리적인 이동은 사용자가 수행합니다. 모터·자동 도킹 기능은 없습니다. 무효·오래된 값으로 성공 판정하지 않습니다.")}</p></Card>
  <Card title={tx("명령 요청과 응답")} kicker="COMMAND LIFECYCLE"><div className="mission-table"><table><thead><tr><th>{tx("명령 ID / 대상")}</th><th>{tx("요청")}</th><th>{tx("상태")}</th><th>{tx("응답")}</th></tr></thead><tbody>{tx(s.commands.map(c=><tr key={c.id}><td>{tx(c.id)}<small>{tx(c.target)} · {tx(time(c.requestedAt))}</small></td><td>{tx(c.action)}</td><td>{tx(c.status)}</td><td>{tx(c.message)}</td></tr>))}</tbody></table></div>{tx(!s.commands.length&&<p>{tx("아직 명령이 없습니다.")}</p>)}</Card>
  <Card title={tx("미션·연결·오류 이벤트")} kicker="RECEIVED LOG" action={<button onClick={()=>exportSession(s)}><FiDownload/>{tx("통합 CSV")}</button>}><input aria-label={tx("이벤트 검색")} placeholder={tx("이벤트 검색")} value={search} onChange={e=>setSearch(e.target.value)}/><div className="mission-table"><table><thead><tr><th>{tx("시각 / 위성")}</th><th>{tx("유형")}</th><th>{tx("내용")}</th></tr></thead><tbody>{tx(s.events.filter(e=>(e.message+e.type).includes(search)).map(e=><tr key={e.id}><td>{tx(time(e.time))}<small>{tx(e.satelliteId)}</small></td><td>{tx(e.type)}</td><td>{tx(e.message)}<small>{tx(e.commandId)}</small></td></tr>))}</tbody></table></div></Card>
  <Card title={tx("미션 결과 이력")} kicker="MISSION ARCHIVE">{tx(s.missions.length?s.missions.map(m=><p key={m.runId}>{tx(missions.find(x=>x.id===m.id)?.title)} · {tx(m.status)} · {tx(time(m.endedAt))}</p>):<p>{tx("완료 또는 중단한 미션이 없습니다.")}</p>)}</Card>
 </section>;
}


/** One mini chart of the 전체 텔레메트리 "전체 값 그래프" grid:
 *  reuses HistoryLines over the last ~60 s of A history. Fixed
 *  min/max when the sensor has a natural range; otherwise the axis
 *  auto-scales to the values actually received (never invented). */
type TeleSeries={label:string;color:string;unit:string;decimals?:number;get:(sat:Satellite)=>number|null};
function TelemetryChart({s,title,series,min,max,despike}:{s:Snapshot;title:string;series:TeleSeries[];min?:number;max?:number;despike?:boolean}){
 let lo=min,hi=max;
 if(lo===undefined||hi===undefined){
  const vals=s.history.filter(h=>h.role==='A'&&h.time>s.now-60000)
   .flatMap(h=>series.map(se=>se.get(h.satellite)))
   .filter((v):v is number=>v!==null&&Number.isFinite(v));
  if(vals.length){
   const a=Math.min(...vals),b=Math.max(...vals),span=b-a;
   const pad=span>0?span*0.2:Math.max(Math.abs(b)*0.01,0.5);
   lo=a-pad;hi=b+pad;
  }else{lo=0;hi=1;}
 }
 const axisDecimals=Math.max(...series.map(se=>se.decimals??1));
 return <div className="telemetry-chart-card">
  <h3>{tx(title)}</h3>
  <HistoryLines s={s} series={series.map(se=>({label:se.label,color:se.color,get:se.get,role:'A' as Role}))} min={lo} max={hi} yTop={fmt(hi,axisDecimals)} yBottom={fmt(lo,axisDecimals)} despike={despike}/>
  <div className="legend">{series.map(se=>{const cur=s.A?se.get(s.A):null;return <span key={se.label}><i style={{background:se.color}}/>{tx(se.label)} <b>{fmt(cur,se.decimals??1)}{se.unit?` ${se.unit}`:''}</b></span>;})}</div>
 </div>;
}

export function TelemetryTable({s,rawLines}:{s:Snapshot;rawLines?:{time:number;line:string}[]}){
 const [paused,setPaused]=useState(false);
 const [autoScroll,setAutoScroll]=useState(true);
 const [cleared,setCleared]=useState(false);
 const termRef=useRef<HTMLDivElement|null>(null);
 // Preview: new packets append at the bottom and the terminal follows them while auto-scroll is on.
 useEffect(()=>{const el=termRef.current;if(el&&autoScroll&&!paused)el.scrollTop=el.scrollHeight;},[s.history,rawLines,autoScroll,paused]);
 const tofErr=!fresh(s.A?.distance,s.now);
 // Live: the TCA9536 status LEDs are reported by the firmware (red = camera
 // error, green = AP clients, blue = AP ready). There is no led.set.
 const statusLed=s.A?.statusLed??null;
 const ledRowValue=statusLed?`빨강 ${statusLed.red?'켜짐':'꺼짐'} · 초록 ${statusLed.green?'켜짐':'꺼짐'} · 파랑 ${statusLed.blue?'켜짐':'꺼짐'}`:'—';
 const ledRowOk=!!statusLed;
 const solarMa=s.A?.battery?.value.solarCurrent!=null?Math.round(s.A.battery.value.solarCurrent*1000):null;
 const bleModuleReady=s.A?.satelliteBle?.ready===true;
 const noMag=imuMagnetometerAbsent(s.A);
 const colorVal=s.A?.color?.value??null;
 const rows:{sensor:string;what:string;value:string;unit:string;ok:boolean;status?:string;statusClass?:string}[]=[
  {sensor:`자세 ${imuModelLabel(s.A)}`,what:noMag?'롤 / 피치 / 상대 요':'롤 / 피치 / 요',value:`${fmt(s.A?.attitude?.value.roll)}° / ${fmt(s.A?.attitude?.value.pitch)}° / ${fmt(s.A?.attitude?.value.yaw)}°`,unit:'° · -180–180',ok:fresh(s.A?.attitude,s.now)},
  {sensor:'거리 TOF10120',what:'앞쪽 거리',value:tofErr?'—':`${fmt(s.A?.distance?.value,2)} m`,unit:'m · 0.1–1.8',ok:!tofErr},
  {sensor:`환경 ${s.A?.environment?.value.sensor??'BME280'}`,what:'온도 / 습도',value:`${fmt(s.A?.environment?.value.temperature)} °C / ${fmt(s.A?.environment?.value.humidity,0)}`,unit:'°C · %',ok:fresh(s.A?.environment,s.now)},
  {sensor:'배터리',what:'전압 / 잔량',value:`${fmt(s.A?.battery?.value.voltage,2)} / ${fmt(s.A?.battery?.value.percent,0)}`,unit:'V · 3.0–4.2',ok:fresh(s.A?.battery,s.now)},
  {sensor:'태양전지',what:'솔라 전류 (실측)',value:solarMa!==null?`+${solarMa} mA`:'—',unit:'mA · 실측값',ok:solarMa!==null},
  {sensor:'충전 상태',what:'솔라 전류·전압 추세 판단 (추정)',value:s.A?.battery?.value.chargeStateCode!=null?CHARGE_STATE_LABELS[s.A.battery.value.chargeStateCode]??'충전 상태 모름':'—',unit:'추정값',ok:s.A?.battery?.value.chargeStateCode!=null},
  {sensor:'ESP32 내장 LED',what:'GPIO4 플래시 LED (PCB RGB LED와 별개)',value:s.A?.builtinLed==null?'—':s.A.builtinLed?'켜짐':'꺼짐',unit:'—',ok:s.A?.builtinLed!=null},
  {sensor:'색상 TCS3472',what:'감지된 색 / RGBC',value:colorVal?`${colorVal.name?COLOR_NAME_KEY[colorVal.name]??colorVal.name:'—'} · ${colorVal.red}/${colorVal.green}/${colorVal.blue}/${colorVal.clear}`:'—',unit:'RGBC counts',ok:fresh(s.A?.color,s.now)},
  {sensor:'카메라',what:'캡처 상태',value:s.A?.camera.state??'—',unit:'—',ok:s.connected&&s.A!==null&&s.A.camera.state!=='error'},
  {sensor:'상태 LED TCA9536',what:'빨강 카메라 오류 · 초록 AP 접속 · 파랑 AP 활성',value:ledRowValue,unit:'—',ok:ledRowOk},
  {sensor:'BLE 모듈 BoT-nLE523',what:'모듈 정상 여부',value:bleModuleReady?'모듈 정상':'모듈 응답 없음',unit:'—',ok:bleModuleReady,status:s.A?(bleModuleReady?'ACK':'ERR'):'—',statusClass:s.A?(bleModuleReady?'ok':'err'):'neutral'},
 ];
 return <section className="page on" id="page-telemetry">
  <PageHead title="전체 텔레메트리" sub="모든 센서 값을 한 표로 봅니다. 실험 데이터를 정리할 때 이 화면을 기준으로 삼으세요."/>
  <div className="card" style={{overflowX:'auto'}}>
   <table>
    <thead><tr><th>{tx("센서")}</th><th>{tx("무엇을 재나요?")}</th><th className="num">{tx("현재 값")}</th><th className="hide-m">{tx("단위 · 정상 범위")}</th><th>{tx("상태")}</th></tr></thead>
    <tbody id="teleBody">{tx(rows.map(r=><tr key={r.sensor}><td><b>{tx(r.sensor)}</b></td><td>{tx(r.what)}</td><td className="num">{tx(r.value)}</td><td className="hide-m">{tx(r.unit)}</td><td><span className={`badge ${r.statusClass??(r.ok?'ok':'err')}`}>{tx(r.status??(r.ok?'ACK':'ERR'))}</span></td></tr>))}</tbody>
   </table>
   <p className="note">{tx("장비 연결 시 같은 표에 실시간 값이 들어갑니다.")}</p>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("전체 값 그래프")}</h3>
   <p className="sub">{tx("최근 약 1분 동안의 측정값 변화입니다.")}</p>
   <div className="telemetry-chart-grid">
    <TelemetryChart s={s} title="자세 롤·피치·요" min={-180} max={180} series={[
     {label:'롤 Roll',color:'#f59e0b',unit:'°',get:sat=>sat.attitude?.valid?sat.attitude.value.roll:null},
     {label:'피치 Pitch',color:'#3b82f6',unit:'°',get:sat=>sat.attitude?.valid?sat.attitude.value.pitch:null},
     {label:'요 Yaw',color:'#22c55e',unit:'°',get:sat=>sat.attitude?.valid?sat.attitude.value.yaw:null}]}/>
    <TelemetryChart s={s} title="가속도 3축" min={-2} max={2} series={[0,1,2].map(i=>({label:`가속도 ${'XYZ'[i]}`,color:['#f59e0b','#3b82f6','#22c55e'][i],unit:'g',decimals:2,get:(sat:Satellite)=>(sat.imuDetail?.accelGCorr??sat.imu?.accelG)?.[i]??null}))}/>
    <TelemetryChart s={s} title="자이로 3축" min={-180} max={180} series={[0,1,2].map(i=>({label:`자이로 ${'XYZ'[i]}`,color:['#f59e0b','#3b82f6','#22c55e'][i],unit:'°/s',get:(sat:Satellite)=>(sat.imu?.gyroDpsCorr??sat.imu?.gyroDps)?.[i]??null}))}/>
    {noMag?<div className="telemetry-chart-card"><h3>{tx("지자기 3축")}</h3><div className="empty-state">{tx("해당 없음 · 지자기 없음 (MPU6500)")}</div></div>
    :<TelemetryChart s={s} title="지자기 3축" min={-80} max={80} series={[0,1,2].map(i=>({label:`자기장 ${'XYZ'[i]}`,color:['#f59e0b','#3b82f6','#22c55e'][i],unit:'µT',get:(sat:Satellite)=>sat.imuDetail?.magUtCorr?.[i]??null}))}/>}
    <TelemetryChart s={s} title="CdS 조도 4채널" min={0} max={100} despike series={[
     {label:'+X 동쪽',color:'#f59e0b',unit:'%',decimals:0,get:sat=>sat.cds?.valid?sat.cds.value[0]:null},
     {label:'-X 서쪽',color:'#3b82f6',unit:'%',decimals:0,get:sat=>sat.cds?.valid?sat.cds.value[1]:null},
     {label:'+Y 남쪽',color:'#4ade80',unit:'%',decimals:0,get:sat=>sat.cds?.valid?sat.cds.value[2]:null},
     {label:'-Y 북쪽',color:'#8b5cf6',unit:'%',decimals:0,get:sat=>sat.cds?.valid?sat.cds.value[3]:null}]}/>
    <TelemetryChart s={s} title="온도 · 습도" series={[
     {label:'온도',color:'#f59e0b',unit:'°C',get:sat=>sat.environment?.valid?sat.environment.value.temperature:null},
     {label:'습도',color:'#3b82f6',unit:'%',decimals:0,get:sat=>sat.environment?.valid?sat.environment.value.humidity:null}]}/>
    <TelemetryChart s={s} title="기압" series={[
     {label:'기압',color:'#2fd4c4',unit:'hPa',get:sat=>sat.environment?.valid?sat.environment.value.pressure:null}]}/>
    <TelemetryChart s={s} title="추정 고도" series={[
     {label:'추정 고도',color:'#22c55e',unit:'m',decimals:0,get:sat=>sat.environment?.valid?altitudeFromPressure(sat.environment.value.pressure):null}]}/>
    <TelemetryChart s={s} title="거리" min={0} max={1.8} despike series={[
     {label:'거리',color:'#f59e0b',unit:'m',decimals:2,get:sat=>sat.distance?.valid?sat.distance.value:null}]}/>
    <TelemetryChart s={s} title="배터리 잔량" min={0} max={100} despike series={[
     {label:'배터리 잔량',color:'#f59e0b',unit:'%',decimals:0,get:sat=>sat.battery?.valid?sat.battery.value.percent:null}]}/>
    <TelemetryChart s={s} title="전력" series={[
     {label:'솔라 전력',color:'#f59e0b',unit:'W',decimals:2,get:sat=>sat.battery?.valid?sat.battery.value.solarPowerW??null:null},
     {label:'부하 전력',color:'#3b82f6',unit:'W',decimals:2,get:sat=>sat.battery?.valid?sat.battery.value.loadPowerW??null:null},
     {label:'배터리 전압',color:'#22c55e',unit:'V',decimals:2,get:sat=>sat.battery?.valid?sat.battery.value.voltage:null}]}/>
    <TelemetryChart s={s} title="컬러 RGBC" series={[
     {label:'R',color:'#f87171',unit:'',decimals:0,get:sat=>sat.color?.valid?sat.color.value.red:null},
     {label:'G',color:'#22c55e',unit:'',decimals:0,get:sat=>sat.color?.valid?sat.color.value.green:null},
     {label:'B',color:'#4da3ff',unit:'',decimals:0,get:sat=>sat.color?.valid?sat.color.value.blue:null},
     {label:'Clear',color:'#f5f5f4',unit:'',decimals:0,get:sat=>sat.color?.valid?sat.color.value.clear:null}]}/>
   </div>
  </div>
  <div className="card" style={{marginTop:14}}>
   <h3>{tx("위성이 보낸 원문 그대로 보기")}</h3>
   <p className="sub">{tx("위성이 보내는 Raw 텔레메트리(T, 152칸) 원문이 1초마다 한 줄씩 쌓입니다. 그래프와 측정값은 200ms 데이터로 더 빠르게 갱신됩니다.")}</p>
   <div className="terminal" id="termBody" ref={termRef} aria-label={tx("텔레메트리 원문 터미널")}>
    {tx(!cleared&&(rawLines??[]).map(r=><div key={r.time} className="line"><span className="ts">{tx(`[${time(r.time)}] `)}</span>{tx(r.line)}</div>))}
    {tx((cleared||!(rawLines??[]).length)&&<div className="line">{tx(paused?'일시정지 중입니다.':'기록 수신 대기')}</div>)}
   </div>
   <div className="btn-row">
    <button className="btn" id="termPause" aria-pressed={paused} onClick={()=>setPaused(v=>!v)}>{tx(paused?'다시 시작':'일시정지')}</button>
    <button className="btn" id="termClear" onClick={()=>setCleared(true)}>{tx("지우기")}</button>
    <button className="btn" id="termScroll" aria-pressed={autoScroll} onClick={()=>setAutoScroll(v=>!v)}>{tx(autoScroll?'자동 스크롤 켜짐':'자동 스크롤 꺼짐')}</button>
   </div>
   <div className="btn-row">
    <button className="btn primary" id="dlCsv" onClick={()=>exportSession(s)}>{tx("텔레메트리 다운로드 (CSV)")}</button>
    <button className="btn primary" id="dlJson" onClick={()=>exportTelemetryJson(s)}>{tx("텔레메트리 다운로드 (JSON)")}</button>
   </div>
   <p className="note">{tx("지금까지 쌓인 텔레메트리를 파일로 내려받습니다. 엑셀에서 열려면 CSV, 프로그램에서 쓰려면 JSON을 고르세요.")}</p>
  </div>
 </section>;
}

/** 시스템 설정 안전/저전력 모드 카드: 현재 상태는 Raw 텔레메트리
 *  152번 칸(safeMode)으로 표시하고, 버튼은 확인 없이 바로
 *  POST /api/v1/system/safe-mode로 토글합니다(진행 중 비활성화,
 *  실패 시 오류 표시). 응답으로 받은 상태는 텔레메트리가 같은
 *  값을 보고할 때까지 우선 표시합니다(켜는 순간 텔레메트리 간격이
 *  2초로 늘어나 화면이 잠깐 옛 상태로 돌아가는 것을 막습니다).
 *  구 펌웨어는 상태 칸이 없어 값 없음으로 보이고, 토글하면 404로
 *  미지원 안내가 남습니다. */
function SafeModeCard({apiBase,safeMode,connected,noMag=false}:{apiBase?:string;safeMode:boolean|null;connected:boolean;noMag?:boolean}){
 const [busy,setBusy]=useState(false);
 const [unsupported,setUnsupported]=useState(false);
 const [note,setNote]=useState<string|null>(null);
 const [override,setOverride]=useState<boolean|null>(null);
 useEffect(()=>{if(override!==null&&safeMode===override)setOverride(null);},[safeMode,override]);
 const current=override??safeMode;
 const toggle=async()=>{
  if(!apiBase||busy||unsupported)return;
  setBusy(true);
  setNote(null);
  try{
   const r=await requestFirmwareSafeMode(apiBase,current!==true);
   setOverride(r.safeMode);
  }catch(e){
   if(e instanceof Error&&e.name==='FirmwareEndpointMissingError'){
    setUnsupported(true);
    setNote('구 펌웨어라 안전 모드를 지원하지 않습니다. 펌웨어를 업데이트해 주세요.');
   }else{
    setNote('안전 모드 변경에 실패했습니다. 위성 연결과 세션을 확인해 주세요.');
   }
  }finally{setBusy(false);}
 };
 return <div className="card" id="safeModeCard">
  <h3>{tx("안전 모드 (저전력)")}</h3>
  <p className="sub">{tx("주요 기능을 끄고 최소 정보만 2초 간격으로 보냅니다.")}</p>
  <div className="kv"><span>{tx("현재 상태")}</span><b><span className={current===null?'badge wait':current?'badge err':'badge ok'} style={{marginLeft:0}} id="safeModeState">{tx(current===null?"값 없음":current?'ON':'OFF')}</span></b></div>
  <p className="mission-note">{tx(noMag?'안전 모드에서는 CdS 값, 전력 전부(배터리 전압/잔량, 솔라, 부하 등), 온도, RTC·가동 시간만 2초 간격으로 보냅니다. MPU6500은 지자기가 없어 자세 값은 표시하지 않습니다.':'안전 모드에서는 CdS 값, 전력 전부(배터리 전압/잔량, 솔라, 부하 등), 온도, RTC·가동 시간, 지자기 3축만 2초 간격으로 보냅니다. 자세는 지자기만 표시하고 롤/피치/요·자이로·가속도는 표시하지 않습니다.')}</p>
  <p className="mission-note">{tx("거리센서와 컬러센서(LED 포함)는 비활성화되고, 카메라 촬영도 할 수 없습니다.")}</p>
  <p className="mission-note">{tx("모든 LED가 꺼지고, 상태 LED 빨간불만 1초마다 빠르게 두 번 깜빡입니다.")}</p>
  <p className="mission-note">{tx("켜면 최소 정보만 보여주는 팝업이 화면 전체에 뜨고 해제할 때까지 유지됩니다. 해제하려면 팝업의 안전모드 해제 버튼을 누르세요.")}</p>
  <div className="btn-row"><button type="button" className="btn primary" id="safeModeToggleBtn" aria-pressed={current===true} disabled={busy||unsupported||!apiBase||!connected} onClick={()=>void toggle()}>{tx(busy?'적용 중…':current?'안전 모드 끄기':'안전 모드 켜기')}</button></div>
  {tx(note&&<p className="mission-note" role="alert">{tx(note)}</p>)}
 </div>;
}

export function ConnectionSettings({system}:{system:MissionSystem}){const {s}=system;return <Card title={tx("위성 연결 방식")} kicker="ESP32-CAM V1.0 / RAW PROTOCOL"><p className="mission-note">{tx("Raw 프로토콜: 텔레메트리는 이름 없이 값만 순서대로 보내는 숫자열입니다. 자세(A, 24칸)는 /api/v1/attitude를 50ms마다, 전체 텔레메트리(T, 152칸)는 /api/v1/telemetry를 200ms마다 조회합니다. 안전 모드에서는 자세 조회를 멈추고 텔레메트리를 2초마다 조회합니다. 원문 표시는 1초마다 갱신되고, 명령(보정·LED·RTC·사진)은 기존 HTTP+JSON 그대로입니다. WebSocket 서버는 없습니다.")}</p><div className="kv"><span>{tx("연결")}</span><b>{tx(s.connected?'LIVE · 자세 Raw A 50ms 폴링 / 텔레메트리 Raw T 200ms 폴링':'연결 안 됨')}</b></div><div className="kv"><span>{tx("세션")}</span><b>{tx("30분 미사용 시 만료 · 다시 로그인")}</b></div>{tx(s.error&&<p className="comparison-hold" role="alert">{tx(s.error)}</p>)}</Card>;}

function Settings(p:PagesProps){
 const {system:sys,s}= {system:p.system,s:p.system.s};
 const [calOpen,setCalOpen]=useState(false);
 const L=p.legacy;
 const localTime=new Date(s.now).toLocaleTimeString(locale(),{hour12:false});
 const unsupported=L.firmwareUnsupported;
 const rtcStatusText=p.rtcAck?'RTC SYNC ACK'
  : (p.rtcStatus==='ok'?'RTC 정상':p.rtcStatus==='clock_needs_setting'?'RTC 설정 필요':p.rtcStatus==='read_failed'?'RTC 읽기 실패':p.rtcStatus==='invalid_time'?'RTC 시간 무효':'RTC 상태 미수신');
 return <section className="page on" id="page-settings">
  <PageHead title="시스템 설정" sub="자주 쓰는 설정만 모았습니다. 장비 연결은 여기서 합니다."/>
  <div className="grid g2">
   <div className="card">
    <h3>{tx("연결 · 표시")}</h3><p className="sub">{tx("연결·표시 설정은 여기서 바꿉니다.")}</p>
    <div className="switch-row"><div><b>{tx("장비 연결")}</b><span>{tx("연결 화면으로 돌아가 위성에 다시 연결합니다.")}</span></div><button className="btn" onClick={p.onDisconnect}>{tx("연결하기")}</button></div>
    <div className="switch-row"><div><b>{tx("센서 보정")}</b><span>{tx(imuMagnetometerAbsent(s.A)?'자이로·가속도 보정은 선생님과 함께 진행하세요. 지자기 보정은 해당 없습니다 (MPU6500).':'자이로·가속도·자기계 보정은 선생님과 함께 진행하세요.')}</span></div><button className="btn" onClick={()=>setCalOpen(true)}>{tx("보정 열기")}</button></div>
    {calOpen&&<CalibrationPopup {...calibPopupProps(s,p,p)} onClose={()=>setCalOpen(false)}/>}
   </div>
   <div className="card">
    <h3>{tx("RTC 시간 맞추기 (DS3231)")}</h3>
    <p className="sub">{tx("위성의 시계(RTC)를 지금 이 컴퓨터의 로컬 시간에 맞춥니다. 미션 기록 시간이 정확해져요.")}</p>
    <div className="kv"><span>{tx("RTC / 장치 시간")}</span><b id="rtcClockBig">{tx(p.rtcTime)}</b></div>
    <div className="kv"><span>{tx("컴퓨터 로컬 시간")}</span><b id="localClock">{tx(localTime)}</b></div>
    <div className="kv"><span>{tx("동기화 상태")}</span><b><span className={p.rtcAck?'badge rtc-ack ok':p.rtcErr?'badge err':'badge rtc-ack wait'} id="rtcAckBig">{tx(p.rtcErr?'RTC SYNC ERR':rtcStatusText)}</span></b></div>
    <div className="btn-row"><button className="btn primary" id="rtcSyncBtnBig" type="button" style={{fontSize:15,padding:'12px 18px'}} disabled={L.disabled} onClick={p.rtcSync}>{tx("RTC 초기화 · 현재 시간으로 맞추기")}</button></div>
    <p className="note" id="rtcNote">{tx(p.rtcErr?`RTC 동기화 실패: ${p.rtcErr}`:p.rtcAck?'RTC가 지금 시간으로 맞춰졌습니다. DS3231에는 UTC(협정 세계시)로 저장되므로, 한국에서는 RTC 표시 시간이 9시간 느리게 보입니다.':'버튼을 누르면 지금 이 컴퓨터의 시간(Unix epoch, 초)을 위성에 보내 DS3231에 저장합니다. 펌웨어는 받은 epoch을 UTC 그대로 저장합니다.')}</p>
   </div>
   <div className="card" id="ledCard">
    <h3>{tx("ESP32 LED 제어")}</h3>
    <p className="sub">{tx("ESP32 내장 LED(GPIO4 플래시)와 색상 센서 조명(LED_CTL)은 대시보드에서 켜고 끌 수 있습니다. 상태 LED 3색(TCA9536)과 PCB RGB LED 2개(D7/D8, LP5569)는 펌웨어가 자동으로 구동합니다.")}</p>
    <div className="kv"><span>{tx("ESP32 내장 LED (GPIO4 플래시)")}</span><b><span className={p.ledOn?'badge ok':'badge err'} style={{marginLeft:0}} id="builtinLedState">{tx(p.ledOn?'켜짐':'꺼짐')}</span></b></div>
    <div className="kv"><span>{tx("상태 LED (TCA9536)")}</span><b id="ledStateVal">{tx(s.A?.statusLed?`빨강 ${s.A.statusLed.red?'켜짐':'꺼짐'} · 초록 ${s.A.statusLed.green?'켜짐':'꺼짐'} · 파랑 ${s.A.statusLed.blue?'켜짐':'꺼짐'}`:'—')}</b></div>
    <div className="kv"><span>{tx("D7/D8 색상 LED (LP5569)")}</span><b>{tx(s.A?.opticalStatus?.rgbLed??'—')}{tx(s.A?.opticalStatus?.rgbLedPwm?` · PWM ${s.A.opticalStatus.rgbLedPwm.join(', ')}`:'')}</b></div>
    <div className="kv"><span>{tx("조명 LED")}</span><b><span className={s.A?.opticalStatus?.ledCtl==='on'?'badge ok':'badge err'} style={{marginLeft:0}} id="ledCtlStateSettings">{tx(s.A?.opticalStatus?.ledCtl==='on'?'켜짐':s.A?.opticalStatus?.ledCtl==='off'?'꺼짐':'—')}</span>{tx(s.A?.opticalStatus?.ledCtlGpio!==null&&s.A?.opticalStatus?.ledCtlGpio!==undefined?` GPIO${s.A.opticalStatus.ledCtlGpio}`:'')}</b></div>
    <div className="btn-row"><button type="button" className="btn primary" id="ledToggleBtn" aria-pressed={p.ledOn} disabled={p.ledCtlBusy} onClick={p.ledToggle}>{tx(p.ledOn?'내장 LED 끄기':'내장 LED 켜기')}</button><button type="button" className="btn primary" id="ledCtlToggleBtnSettings" aria-pressed={s.A?.opticalStatus?.ledCtl==='on'} disabled={p.ledCtlBusy||!s.A?.opticalStatus} onClick={p.ledCtlToggle}>{tx(s.A?.opticalStatus?.ledCtl==='on'?'조명 끄기':'조명 켜기')}</button></div>
    <p className="note">{tx("ESP32 내장 LED는 모듈의 플래시 LED(GPIO4)입니다. PCB RGB LED(D7/D8)와 별개이며, 밝고 전류를 많이 써서 오래 켜 두면 뜨거워지고 배터리가 빨리 닳습니다. 상태는 Raw 텔레메트리 90번 칸으로 확인합니다.")}</p>
    <p className="note">{tx("색상 센서 모듈 조명(LED_CTL, GPIO15)은 펌웨어가 구동합니다(기본 켜짐, POST /api/v1/color/led-ctl). 극성(active-high)은 실물 확인이 필요합니다.")}</p>
   </div>
   <div className="card photo-card">
    <img src={MiraPic} alt={tx("조립된 MIRA 큐브 위성")} style={{height:'auto',objectFit:'contain',background:'#111111'}}/>
    <div className="cap"><b>{tx("중앙 3D 모델")}</b><p>{tx("블렌더 모델(Structure.blend)에서 변환한 레이저 각인 외관 모델(/models/mira-lv1.glb)로 새 샘플마다 즉시 따라가는 움직임을 보여줍니다.")}</p></div>
   </div>
  </div>
  <div className="grid g2" style={{marginTop:14}}>
   <BleSettingsCard apiBase={p.apiBase}/>
   <ApSettingsCard apiBase={p.apiBase}/>
  </div>
  <div style={{marginTop:14}}><SafeModeCard apiBase={p.apiBase} safeMode={s.A?.safeMode??null} connected={s.connected} noMag={imuMagnetometerAbsent(s.A)}/></div>
  <div style={{marginTop:14}}><ConnectionSettings system={sys}/></div>
  <div style={{marginTop:14}}><NetworkStatus system={sys}/></div>
  <div className="grid g2" style={{marginTop:14}}>
   <Card title={tx("기존 장비 센서 보정")} kicker={`LEGACY / ${imuModelLabel(s.A)}`}><p>{tx(imuMagnetometerAbsent(s.A)?'자이로는 정지 상태에서, 가속도는 수평으로 보정하세요. 지자기 보정은 해당 없습니다 (MPU6500).':'자이로는 정지 상태에서, 가속도는 수평으로, 자기계는 여러 방향으로 회전시켜 보정하세요.')}</p><div className="action-row">{tx([['CAL_GYRO','자이로'],['CAL_ACCEL','가속도'],['CAL_MAG','자기장'],['CAL_FULL','전체'],['CAL_RESET','보정 초기화']].map(([cmd,label])=><button key={cmd} disabled={unsupported||L.disabled||(imuMagnetometerAbsent(s.A)&&(cmd==='CAL_MAG'||cmd==='CAL_FULL'))} onClick={()=>void L.runLegacy(()=>L.calibrate(cmd))}>{tx(label)}</button>))}<button disabled={L.disabled} onClick={()=>void L.runLegacy(L.zero)}>{tx("기존 A 영점")}</button></div><p>{tx("보고된 보정 상태: ")}{tx(L.calibration)}</p>{tx(unsupported&&<p className="mission-note">{tx("펌웨어 미지원: 보정 명령 엔드포인트가 없습니다. 영점 설정은 화면 표시용으로만 동작합니다.")}</p>)}</Card>
   <Card title={tx("기존 장비 관리")} kicker="LEGACY DEVICE"><div className="action-row"><button disabled={L.disabled} onClick={()=>void L.runLegacy(L.rtc)}>{tx("RTC 동기화")}</button><button disabled={unsupported||L.disabled} onClick={()=>void L.runLegacy(L.toggleLed)}>ESP32 LED {tx(L.led?'끄기':'켜기')}</button><button disabled={unsupported||L.disabled} onClick={()=>void L.runLegacy(L.toggleUnoLed)}>UNO LED {tx(L.unoLed?'끄기':'켜기')}</button><button disabled={L.disabled} onClick={()=>void L.runLegacy(L.grant)}>{tx("촬영 토큰 충전 (")}{tx(L.tokens)}/10)</button></div><p className="mission-note">{tx(unsupported?"RTC 동기화는 POST /api/v1/rtc, 촬영 토큰 충전은 POST /api/v1/camera/tokens/refill로 동작합니다. LED 켜기/끄기 엔드포인트는 이 펌웨어에 없습니다.":"LED 보조 제어는 기존 펌웨어 명령입니다. 상단 네트워크 LED의 상태 보고와는 별개입니다.")}</p></Card>
  </div>
  <Card title={tx("기존 펌웨어 명령")} kicker="LEGACY CONSOLE"><form className="command-form" onSubmit={e=>{e.preventDefault();void L.runLegacy(L.sendCommand);}}><input aria-label={tx("위성 명령")} value={L.command} onChange={e=>L.setCommand(e.target.value)} placeholder="CAL_GYRO"/><button disabled={unsupported||L.disabled||!L.command.trim()}>{tx("전송")}</button></form><p className="mission-note">{tx(unsupported?"펌웨어 미지원: 임의 명령(/cmd) 엔드포인트가 없습니다.":"이 경로는 기존 프로토콜을 그대로 사용합니다. 확장 명령 ID·ACK 상태는 미션·기록 화면에 별도 표시됩니다.")}</p></Card>
 </section>;
}

export default function LaunchpadPages(props:PagesProps){
 const {system,page,navigate}=props;
 if(page==='overview')return <Overview system={system} telemetryStale={props.telemetryStale} attitudeRef={props.attitudeRef}/>;
 if(page==='approach')return <Approach system={system} telemetryStale={props.telemetryStale} apiBase={props.apiBase}/>;
 if(page==='attitude')return <Attitude system={system} telemetryStale={props.telemetryStale} attitudeStatus={props.attitudeStatus} attitudeTransport={props.attitudeTransport} attitudeRateHz={props.attitudeRateHz} telemetryRateHz={props.telemetryRateHz} magInterference={props.magInterference} calSupported={props.calSupported} calStatus={props.calStatus} calStatusText={props.calStatusText} calBusy={props.calBusy} requestCalibration={props.requestCalibration} attitudeRef={props.attitudeRef} rtcSync={props.rtcSync} rtcAck={props.rtcAck} rtcErr={props.rtcErr} rtcTime={props.rtcTime} rtcStatus={props.rtcStatus}/>;
 if(page==='camera')return <Camera system={system} telemetryStale={props.telemetryStale} apiBase={props.apiBase}/>;
 if(page==='spectrum')return <SpectrumPage system={system} ledCtlToggle={props.ledCtlToggle} ledCtlBusy={props.ledCtlBusy} telemetryStale={props.telemetryStale}/>;
 if(page==='battery')return <Battery system={system} telemetryStale={props.telemetryStale}/>;
 if(page==='environment')return <Environment system={system} telemetryStale={props.telemetryStale}/>;
 if(page==='logs')return <Logs system={system} navigate={navigate}/>;
 if(page==='telemetry')return <TelemetryTable s={system.s} rawLines={props.rawLines}/>;
 if(page==='settings')return <Settings {...props}/>;
 if(page==='vlop')return <OpticalPayload s={system.s} live={true} apiBase={props.apiBase} telemetryStale={props.telemetryStale} capture={props.capturePhoto} image={props.photoImage} ledCtlToggle={props.ledCtlToggle} ledCtlBusy={props.ledCtlBusy}/>;
 return null;
}
