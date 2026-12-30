import {tx,useLanguage,languages} from '../i18n';
import type {Language} from '../i18n';
import {useEffect,useRef,useState} from 'react';
import {useMiraTheme} from '../theme';
import {FiSun,FiMoon,FiGlobe,FiWifi,FiCheck} from 'react-icons/fi';
import type {Attitude} from '../lib/attitude';
import type {MiraTelemetryFrame,MiraTelemetrySample,TelemetryConnectionState,MiraHealthData,AttitudeFrameRef,AttitudeStreamStatus,AttitudeTransport} from '../hooks/useMiraTelemetry';
import type {V1Sample, CalibStatus, CalibrationRequest} from '../mission/firmware';
import {requestFirmwareSafeMode} from '../mission/firmware';
import {useMissionSystem} from '../mission/useMissionSystem';
import LaunchpadPages,{pageNames} from '../mission/LaunchpadPages';
import type {MissionPage} from '../mission/LaunchpadPages';
import {fresh,missions,imuMagnetometerAbsent} from '../mission/model';
import type {Satellite} from '../mission/model';
import {AckHysteresis,sampleObservation} from '../lib/ackHysteresis';
import {recentMedian} from '../lib/despike';
import './MissionConsole.css';
import '../mission/preview.css';
interface Props {
 health?:MiraHealthData|null;
 onDisconnect?:()=>void;
 zeroOffset:Attitude; data:MiraTelemetryFrame|null; samples:MiraTelemetrySample[]; attitude:Attitude; v1?:V1Sample|null; connection:TelemetryConnectionState; device:string;
 attitudeRef?:AttitudeFrameRef|null; rawLines?:{time:number;line:string}[]; attitudeStatus?:AttitudeStreamStatus; attitudeTransport?:AttitudeTransport; attitudeRateHz?:number; telemetryRateHz?:number; magInterference?:boolean; telemetryStale?:boolean;
 calSupported?:boolean; calStatus?:CalibStatus|null; calStatusText?:string; calBusy?:boolean; requestCalibration?:(req:CalibrationRequest)=>Promise<void>;
 events:{t:string;tag:string;msg:string}[]; image:string; apiBase?:string; tokens:number; busy:boolean; led:boolean; unoLed:boolean; calibration:string;
 capture:()=>Promise<void>; toggleLed:()=>Promise<void>; toggleUnoLed:()=>Promise<void>; toggleLedCtl:()=>Promise<void>; zero:()=>void; calibrate:(command:string)=>Promise<void>; rtc:()=>Promise<void>; grant:()=>Promise<void>;
 exportMission:()=>void; exportEvents:()=>void; exportImage:()=>Promise<void>; command:string; setCommand:(value:string)=>void; sendCommand:()=>Promise<void>;
}
/** Menu order (2026-12-12): overview, attitude/light, camera, environment,
 *  approach/BLE, spectrum, mission/records, all telemetry, system settings.
 *  Battery stays right after environment and the optical payload (VLOP)
 *  right after spectrum: merging spectrum + VLOP into one simpler page is
 *  planned separately, so both pages keep working until then. */
const PAGES:[MissionPage,string][]=[['overview','01'],['attitude','02'],['camera','03'],['environment','04'],['battery','05'],['approach','06'],['spectrum','07'],['vlop','08'],['logs','09'],['telemetry','10'],['settings','11']];
/** Small inline-SVG flags for the language button/menu (no emoji, no
 *  external flag assets). Simplified at icon size, but each flag keeps its identifying marks (taegeuk + trigrams, chakra spokes, stars). */
function starPoints(cx:number,cy:number,r:number){const pts:string[]=[];for(let i=0;i<10;i++){const rad=i%2?r*.45:r;const a=-Math.PI/2+i*Math.PI/5;pts.push(`${(cx+rad*Math.cos(a)).toFixed(2)},${(cy+rad*Math.sin(a)).toFixed(2)}`);}return pts.join(' ');}
function FlagIcon({language}:{language:Language}){
 const common={className:'flag-icon',viewBox:'0 0 24 16','aria-hidden':true,focusable:false} as const;
 switch(language){
  case 'ko':{
   // Taegeuk (red over blue, S-curve from two offset half-discs) plus the
   // four trigrams in their proper patterns, each rotated toward the
   // centre like the real flag: geon (3 solid) top-left, gam
   // (broken/solid/broken) top-right, ri (solid/broken/solid)
   // bottom-left, gon (3 broken) bottom-right.
   const trigram=(cx:number,cy:number,angle:number,bars:boolean[])=>(
    <g key={`${cx}-${cy}`} transform={`rotate(${angle} ${cx} ${cy})`}>
     {bars.map((solid,i)=>{const y=cy-1.85+i*1.45;return solid
      ?<rect key={i} x={cx-1.8} y={y} width="3.6" height=".85"/>
      :<g key={i}><rect x={cx-1.8} y={y} width="1.45" height=".85"/><rect x={cx+.35} y={y} width="1.45" height=".85"/></g>;})}
    </g>);
   return <svg {...common}><rect width="24" height="16" fill="#fff"/><path d="M8.1 8a3.9 3.9 0 0 1 7.8 0z" fill="#cd2e3a"/><path d="M8.1 8a3.9 3.9 0 0 0 7.8 0z" fill="#0047a0"/><circle cx="10.05" cy="8" r="1.95" fill="#0047a0"/><circle cx="13.95" cy="8" r="1.95" fill="#cd2e3a"/><g fill="#000">{trigram(4.1,3.7,-33.7,[true,true,true])}{trigram(19.9,3.7,33.7,[false,true,false])}{trigram(4.1,12.3,33.7,[true,false,true])}{trigram(19.9,12.3,-33.7,[false,false,false])}</g></svg>;
  }
  case 'ja':return <svg {...common}><rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="3.4" fill="#bc002d"/></svg>;
  case 'zh':return <svg {...common}><rect width="24" height="16" fill="#de2910"/><polygon points={starPoints(5,4.6,2.6)} fill="#ffde00"/><polygon points={starPoints(10,2.2,1)} fill="#ffde00"/><polygon points={starPoints(11.4,4.4,1)} fill="#ffde00"/><polygon points={starPoints(11.4,7.4,1)} fill="#ffde00"/><polygon points={starPoints(10,9.4,1)} fill="#ffde00"/></svg>;
  case 'fr':return <svg {...common}><rect width="8" height="16" fill="#0055a4"/><rect x="8" width="8" height="16" fill="#fff"/><rect x="16" width="8" height="16" fill="#ef4135"/></svg>;
  case 'hi':return <svg {...common}><rect width="24" height="5.34" fill="#ff9933"/><rect y="5.34" width="24" height="5.33" fill="#fff"/><rect y="10.67" width="24" height="5.33" fill="#138808"/><circle cx="12" cy="8" r="2.1" fill="none" stroke="#000080" strokeWidth=".7"/><g stroke="#000080" strokeWidth=".45">{[0,30,60,90,120,150].map(a=><line key={a} x1={12-1.95*Math.cos(a*Math.PI/180)} y1={8-1.95*Math.sin(a*Math.PI/180)} x2={12+1.95*Math.cos(a*Math.PI/180)} y2={8+1.95*Math.sin(a*Math.PI/180)}/>)}</g><circle cx="12" cy="8" r=".5" fill="#000080"/></svg>;
  case 'ru':return <svg {...common}><rect width="24" height="5.34" fill="#fff"/><rect y="5.34" width="24" height="5.33" fill="#0039a6"/><rect y="10.67" width="24" height="5.33" fill="#d52b1e"/></svg>;
  default:return <svg {...common}><rect width="24" height="16" fill="#fff"/><g fill="#b22234">{[0,2,4,6,8,10,12].map(i=><rect key={i} y={i*16/13} width="24" height={16/13}/>)}</g><rect width="10.5" height={16*7/13} fill="#3c3b6e"/><g fill="#fff">{[1.8,4.4,7,9].map(x=>[1.8,4.4,7].map(y=><circle key={`${x}-${y}`} cx={x} cy={y} r=".62"/>))}</g></svg>;
 }
}
/** Safe/low-power mode panel: while raw telemetry field 152 reports
 *  safe_mode=1 this non-modal panel sits on the RIGHT side with the
 *  minimal safe-mode info (battery/power, CdS, geomagnetic 3-axis,
 *  temperature, uptime/RTC) and the release button, while the rest
 *  of the dashboard stays visible and usable on the left — pages can
 *  still be opened and other values checked during safe mode. No
 *  roll/pitch/yaw, gyro or accelerometer: attitude in safe mode is
 *  geomagnetic only. There is no close button; the panel stays
 *  until safe mode is released with the button inside it (telemetry
 *  then reports safe_mode=0 and the panel unmounts).
 *  Old firmware has no field 152 (safeMode null) and never shows it. */
function SafeModeOverlay({sat,apiBase}:{sat:Satellite;apiBase?:string}){
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState<string|null>(null);
 const retryTimer=useRef<number|null>(null);
 useEffect(()=>()=>{if(retryTimer.current!==null)window.clearTimeout(retryTimer.current);},[]);
 const release=async()=>{
  if(!apiBase||busy)return;
  setBusy(true);
  setNote(null);
  try{
   await requestFirmwareSafeMode(apiBase,false);
   // Keep the button busy until telemetry confirms safe_mode=0
   // (within one 2 s poll) and this popup unmounts; if that never
   // arrives, re-enable so the user can retry.
   retryTimer.current=window.setTimeout(()=>{
    setBusy(false);
    setNote('안전 모드 변경에 실패했습니다. 위성 연결과 세션을 확인해 주세요.');
   },6000);
  }catch{
   setBusy(false);
   setNote('안전 모드 변경에 실패했습니다. 위성 연결과 세션을 확인해 주세요.');
  }
 };
 const fmt=(v:number|null|undefined,d=1)=>v===null||v===undefined||!Number.isFinite(v)?'—':v.toFixed(d);
 const batt=sat.battery?.value;
 const cdsVolts=sat.cdsVolts??[null,null,null,null];
 const mag=sat.imuDetail?.magUtCorr??sat.imuDetail?.magCounts??sat.imu?.magCounts??null;
 const magUnit=sat.imuDetail?.magUtCorr?'µT':'counts';
 const temp=sat.temperatureC??sat.environment?.value.temperature??null;
 const upSec=Math.floor(sat.uptimeMs/1000);
 const uptime=`${Math.floor(upSec/3600)}:${String(Math.floor(upSec%3600/60)).padStart(2,'0')}:${String(upSec%60).padStart(2,'0')}`;
 return <div className="safe-mode-overlay" role="dialog" aria-modal="false" aria-labelledby="safeModeTitle">
  <div className="safe-mode-panel">
   <h2 id="safeModeTitle">{tx("안전 모드 (저전력)")} <span className="badge err">ON</span></h2>
   <p className="sub">{tx("최소 정보만 2초 간격으로 표시합니다. 거리·컬러 센서와 카메라는 비활성화됐습니다.")}</p>
   <div className="safe-mode-grid">
    <div className="card safe-mode-card">
     <h3>{tx("배터리 · 전력")}</h3>
     <div className="big">{fmt(batt?.percent,0)}<small> %</small></div>
     <div className="kv"><span>{tx("배터리 잔량")}</span><b>{fmt(batt?.percent,0)} %</b></div>
     <div className="kv"><span>{tx("배터리 전압")}</span><b>{fmt(batt?.voltage,2)} V</b></div>
     <div className="kv"><span>{tx("부하 전력")}</span><b>{fmt(batt?.loadCurrent,2)} A · {fmt(batt?.loadPowerW,2)} W</b></div>
     <div className="kv"><span>{tx("솔라 전압 / 전력 (실측)")}</span><b>{fmt(batt?.solarVoltage,2)} V · {fmt(batt?.solarPowerW,2)} W</b></div>
     <div className="kv"><span>{tx("솔라 전류 (실측)")}</span><b>{fmt(batt?.solarCurrent,2)} A</b></div>
    </div>
    <div className="card safe-mode-card">
     <h3>{tx("CdS 조도 4채널")}</h3>
     {cdsVolts.map((v,i)=><div className="kv" key={i}><span>CdS{i+1}</span><b>{v===null?'—':`${Math.max(0,Math.min(100,v/4.096*100)).toFixed(0)} % · ${v.toFixed(2)} V`}</b></div>)}
    </div>
    <div className="card safe-mode-card">
     <h3>{tx("지자기 3축")}</h3>
     {imuMagnetometerAbsent(sat)
      ?<div className="kv"><span>{tx("지자기")}</span><b>{tx("지자기 없음 (MPU6500)")}</b></div>
      :['X','Y','Z'].map((axis,i)=><div className="kv" key={axis}><span>{axis}</span><b>{fmt(mag?.[i],1)} {magUnit}</b></div>)}
    </div>
    <div className="card safe-mode-card">
     <h3>{tx("온도")}</h3>
     <div className="big">{fmt(temp,1)}<small> °C</small></div>
     <div className="kv"><span>{tx("가동 시간")}</span><b>{uptime}</b></div>
     <div className="kv"><span>RTC</span><b>{sat.rtc?.localTime?sat.rtc.localTime.slice(11,19):'—'}</b></div>
     <div className="kv"><span>{tx("촬영 토큰")}</span><b>{sat.cameraTokens?.remaining??'—'} / {sat.cameraTokens?.total??'—'}</b></div>
    </div>
   </div>
   {tx(note&&<p className="comparison-hold" role="alert">{tx(note)}</p>)}
   <div className="btn-row safe-mode-actions">
    <button type="button" className="btn primary" id="safeModeReleaseBtn" disabled={busy||!apiBase} onClick={()=>void release()}>{tx(busy?'적용 중…':'안전모드 해제')}</button>
   </div>
  </div>
 </div>;
}

export default function MissionConsole(p:Props){
 const {theme,toggleTheme}=useMiraTheme();
 const {language,setLanguage,languageSource,setBrowserLanguage}=useLanguage();
 const [languageOpen,setLanguageOpen]=useState(false);
 const [errorDismissed,setErrorDismissed]=useState(false);
 const languageRef=useRef<HTMLDivElement>(null);
 const [page,setPage]=useState<MissionPage>('overview');
 const [notice,setNotice]=useState('');
 const [rtcAck,setRtcAck]=useState(false);
 const [rtcErr,setRtcErr]=useState<string|null>(null);
 const [ledAck,setLedAck]=useState(true); // Preview initial state: LED ACK badge is shown before any toggle.
 const [ledErr,setLedErr]=useState(false);
 const [working,setWorking]=useState(false);
 const [nowTick,setNowTick]=useState(0);
 const system=useMissionSystem({data:p.data,receivedAt:p.samples[p.samples.length-1]?.time??0,device:p.device,health:p.health,connection:p.connection,capture:p.capture,image:p.image,v1:p.v1,attitudeRef:p.attitudeRef,imuIdentity:p.calStatus?{model:p.calStatus.imuModel,hasMagnetometer:p.calStatus.imuHasMagnetometer,whoAmI:p.calStatus.imuWhoAmI,filter:p.calStatus.imuFilter,status:p.calStatus.imuStatus}:null});
 const {s}=system;
 useEffect(()=>{const t=window.setInterval(()=>setNowTick(v=>v+1),1000);return()=>window.clearInterval(t);},[]);
 useEffect(()=>{if(!languageOpen)return;const close=(e:MouseEvent)=>{if(!languageRef.current?.contains(e.target as Node))setLanguageOpen(false);};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setLanguageOpen(false);};document.addEventListener('mousedown',close);document.addEventListener('keydown',esc);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',esc);};},[languageOpen]);
 useEffect(()=>{if(!system.s.error)setErrorDismissed(false);},[system.s.error]);
 void nowTick;
 function navigate(next:MissionPage){setPage(next);window.scrollTo({top:0,behavior:'instant'});}
 async function legacy(action:()=>void|Promise<void>):Promise<boolean>{setWorking(true);try{await action();setNotice('기존 장비 응답을 받았습니다.');return true;}catch(e){setNotice('실패: '+String(e));return false;}finally{setWorking(false);}}
 async function doRtcSync(){
  if(working)return;
  setWorking(true);
  try{
   {
    // POST /api/v1/rtc with the browser's current Unix epoch (seconds).
    // The firmware stores the UTC wall clock of that epoch in the DS3231
    // and reports rtc.clock_synced=true in telemetry afterwards.
    await p.rtc();
    setRtcAck(true);setRtcErr(null);
    setNotice('RTC SYNC ACK — DS3231을 지금 시간으로 맞췄습니다. (DS3231에는 UTC로 저장됩니다)');
   }
  }catch(e){
   const msg=e instanceof Error?e.message:String(e);
   setRtcAck(false);setRtcErr(msg);
   setNotice('RTC 동기화 실패: '+msg);
  }finally{setWorking(false);}
 }
 async function doLedToggle(){
  // ESP32 내장 LED (GPIO4 플래시 LED): POST /api/v1/led/builtin (Host).
  // PCB RGB LED D7/D8·상태 LED 3색은 펌웨어 자동 구동이라 토글이 없고,
  // 색센서 조명 LED_CTL은 별도 버튼(doLedCtlToggle)입니다. 상태는 Raw
  // 텔레메트리 90번 칸으로 200 ms 안에 확인됩니다.
  if(working)return;
   setWorking(true);
   try{
    await p.toggleLed();
    setLedAck(true);setLedErr(false);
    setNotice('ESP32 내장 LED를 바꿨습니다. 텔레메트리에서 상태를 확인하세요. (PCB RGB LED와 별개)');
   }catch(e){
    const msg=e instanceof Error?e.message:String(e);
    setLedAck(false);setLedErr(true);
    setNotice('ESP32 내장 LED 전환 실패: '+msg);
   }finally{setWorking(false);}
 }
 async function doLedCtlToggle(){
  // LED_CTL (GPIO15, TYE-CS001 module light) is the only LED the
  // dashboard can switch: POST /api/v1/color/led-ctl (Host). It flips
  // the state the firmware last reported; the 200 ms telemetry poll
  // shows the new state within ~200 ms.
  if(working)return;
  setWorking(true);
  try{
   await p.toggleLedCtl();
   setNotice('LED_CTL — 색상 센서 모듈 조명을 바꿨습니다. 텔레메트리에서 상태를 확인하세요.');
  }catch(e){
   const msg=e instanceof Error?e.message:String(e);
   setNotice('조명 LED 전환 실패: '+msg);
  }finally{setWorking(false);}
 }
 const disabled=working||p.busy||!fresh(s.A?.attitude,s.now);
 // Same hysteresis as the overview list: OFF only after failures
 // continue for 1 s or more, so a single bad sample never blinks
 // the topbar status. ON means the distance sensor answers
 // (out_of_range counts), not that a target is in range.
 const tofHysteresis=useRef(new AckHysteresis());
 const tofStatus=s.A?.opticalStatus?.distance;
 const tofOkRaw=(tofStatus==='ok'||tofStatus==='out_of_range'||fresh(s.A?.distance,s.now));
 const tofObs=sampleObservation(tofOkRaw,s.A?.receivedAt,s.now);
 const tofErr=!tofHysteresis.current.update('tof10120',tofObs.ok,tofObs.observedAt,tofObs.runSince);
 // Topbar satellite status, three states: ON = normal, SM = safe /
 // low-power mode (orange; the distance sensor is inactive then, so
 // its ERR must not mask the mode), OFF = no response.
 const safeModeOn=s.A?.safeMode===true;
 const linkState=safeModeOn?'SM':tofErr?'OFF':'ON';
 const utc=new Date(s.now).toISOString().slice(11,19);
 // Show the DS3231 time the firmware reports (rtc.local_time),
 // not the browser clock. The firmware stores the UTC wall clock of the
 // synced epoch, so the RTC time reads up to the local UTC offset behind
 // the browser's wall clock. rtcClockSynced comes from telemetry
 // (rtc.clock_synced), set by POST /api/v1/rtc and cleared on OSF.
 const rtcTime=p.data?.rtcLocalTime ? p.data.rtcLocalTime.slice(11,19) : '—';
 const rtcSynced=rtcAck||p.data?.rtcClockSynced===true;
 // Topbar battery %: median of the newest three valid samples so a
 // one-sample rail-voltage sag does not bounce the chip (lib/despike).
 const battPct=recentMedian(s.history.filter(h=>h.role==='A'),h=>h.satellite.battery?.valid?h.satellite.battery.value.percent:null)??s.A?.battery?.value.percent;
 const builtinLedOn=s.A?.builtinLed??p.led;
 const legacyProps={
  calibrate:p.calibrate,zero:p.zero,rtc:p.rtc,toggleLed:p.toggleLed,toggleUnoLed:p.toggleUnoLed,grant:p.grant,
  tokens:p.tokens,command:p.command,setCommand:p.setCommand,sendCommand:p.sendCommand,busy:p.busy,
  calibration:p.calibration,led:p.led,unoLed:p.unoLed,disabled,runLegacy:legacy,firmwareUnsupported:true,
 };
 return <div className="app">
 <aside className="side">
  <div className="brand">
   <img className="brand-logo" src={`/branding/MIRA_${theme==='dark'?'W':'B'}.png`} alt="MIRA SPACE"/>
   <div className="brand-launchpad">MIRA LAUNCHPAD</div>
   <div className="brand-mission">Mission Control Center</div>
  </div>
  <nav id="nav" aria-label={tx("카테고리 메뉴")}>{PAGES.map(([key,no])=><button key={key} data-page={key} aria-current={page===key?'page':undefined} className={page===key?'active':''} onClick={()=>navigate(key)}><span className="no">{no}</span><span className="nav-label">{tx(pageNames[key])}</span></button>)}</nav>
  <div className="side-foot"><span aria-hidden="true">©</span> {new Date().getFullYear()} MIRA SPACE Inc.</div>
 </aside>
 <main>
  <div className="topbar">
   <div className="crumb">MIRA EduSAT Lv.1 · <b id="crumb">{tx(pageNames[page])}</b></div>
   <div className="top-actions">
    <span className="chip chip-status" role="status" aria-label={tx(safeModeOn?'위성상태 SM · 안전 모드':tofErr?'위성상태 OFF · 거리 센서 무응답':'위성상태 ON · 정상')}><span className={safeModeOn?'dot safe':tofErr?'dot err':'dot'} id="linkDot"></span><span className="chip-label">{tx("위성상태")}</span><b id="linkState" className={safeModeOn?'link-safe':undefined}>{linkState}</b></span>
    <span className="chip chip-clock">UTC <b id="utcClock">{utc}</b></span>
    <button className="chip chip-clock chip-button" type="button" onClick={()=>navigate('settings')} title={tx("시스템 설정에서 RTC 시간 맞추기")} aria-label={tx("시스템 설정에서 RTC 시간 맞추기")}>RTC <b id="rtcClock">{rtcTime}</b></button>
    <button className={`btn small led-toggle top-fixed-led ${builtinLedOn?'on':'off'}`} id="ledToggleTop" type="button" aria-pressed={builtinLedOn} aria-label={tx("ESP32 내장 LED 켜기 끄기 토글")} disabled={working} title={tx("ESP32 내장 LED (GPIO4 플래시) — PCB RGB LED와 별개")} onClick={()=>void doLedToggle()}><span className="led-dot" aria-hidden="true"></span><span id="ledToggleLabel">{tx(builtinLedOn?'내장 LED 켜짐':'내장 LED 꺼짐')}</span></button>
    <span className="chip chip-battery"><span className="chip-label">{tx("배터리")}</span><b data-bind="battPct">{tx(Number.isFinite(battPct)?`${Math.round(battPct!)}%`:'—')}</b></span>
    <button className="btn small top-fixed-connect" type="button" onClick={p.onDisconnect}><FiWifi aria-hidden="true"/><span>{tx('장치 연결')}</span></button>
    <button className="btn small icon-only" type="button" onClick={toggleTheme} aria-label={tx(theme==='dark'?'라이트 모드':'다크 모드')} title={tx(theme==='dark'?'라이트 모드':'다크 모드')}>{theme==='dark'?<FiSun aria-hidden="true"/>:<FiMoon aria-hidden="true"/>}</button>
    <div className="language-menu-wrap" ref={languageRef}>
     <button className="btn small icon-only" type="button" aria-haspopup="menu" aria-expanded={languageOpen} aria-label={tx('언어 선택')} title={tx('언어 선택')} onClick={()=>setLanguageOpen(v=>!v)}>{languageSource==='local'?<FiGlobe aria-hidden="true"/>:<FlagIcon language={language}/>}</button>
     {languageOpen&&<div className="language-menu" role="menu" aria-label={tx('언어 선택')}>
      <button type="button" role="menuitemradio" aria-checked={languageSource==='local'} onClick={()=>{setBrowserLanguage();setLanguageOpen(false);}}><FiGlobe aria-hidden="true"/><span>{tx('브라우저 언어 사용')}</span>{languageSource==='local'&&<FiCheck aria-hidden="true"/>}</button>
      {languages.map(([code,name])=><button key={code} type="button" role="menuitemradio" aria-checked={languageSource==='user'&&language===code} onClick={()=>{setLanguage(code);setLanguageOpen(false);}}><FlagIcon language={code}/><span>{name}</span>{languageSource==='user'&&language===code&&<FiCheck aria-hidden="true"/>}</button>)}
     </div>}
    </div>
   </div>
  </div>
  {s.A?.safeMode===true&&<SafeModeOverlay sat={s.A} apiBase={p.apiBase}/>}
  {tx(s.error&&!errorDismissed&&<div className="modal-overlay open conn-error-overlay" role="alertdialog" aria-modal="true" aria-labelledby="connErrorTitle" onClick={e=>{if(e.target===e.currentTarget)setErrorDismissed(true);}}><div className="modal conn-error-modal"><h3 id="connErrorTitle">{tx(s.error)}</h3><p className="sub">{tx("위성과 연결되면 마지막으로 받은 값부터 이어서 표시됩니다. 연결을 확인한 뒤 다시 시도해 주세요.")}</p><div className="btn-row"><button className="btn primary" onClick={p.onDisconnect}>{tx("위성 연결 재시도")}</button><button className="btn" onClick={()=>setErrorDismissed(true)}>{tx("닫기")}</button></div></div></div>)}
  {tx(s.mission?.status==='running'&&page!=='logs'&&<div className="active-mission-strip"><span>{tx(missions.find(m=>m.id===s.mission!.id)?.title)} · {tx(s.mission.progress.toFixed(0))}%<small>{tx(s.mission.message)}</small></span><button onClick={system.stop}>{tx("미션 중지")}</button></div>)}
  <LaunchpadPages system={system} page={page} navigate={navigate} rtcSync={()=>void doRtcSync()} rtcAck={rtcSynced} rtcErr={rtcErr} rtcTime={rtcTime} rtcStatus={p.data?.rtcStatus} ledToggle={()=>void doLedToggle()} ledOn={builtinLedOn} attitudeRef={p.attitudeRef} rawLines={p.rawLines} ledAck={ledAck} ledErr={ledErr} ledCtlToggle={()=>void doLedCtlToggle()} ledCtlBusy={working} legacy={legacyProps} telemetryStale={p.telemetryStale} attitudeStatus={p.attitudeStatus} attitudeTransport={p.attitudeTransport} attitudeRateHz={p.attitudeRateHz} telemetryRateHz={p.telemetryRateHz} magInterference={p.magInterference} calSupported={p.calSupported} calStatus={p.calStatus} calStatusText={p.calStatusText} calBusy={p.calBusy} requestCalibration={p.requestCalibration} apiBase={p.apiBase} capturePhoto={p.capture} photoImage={p.image}/>
  <footer className="mc-footer"><span>MIRA LAUNCHPAD LEVEL 1</span><span>{tx("A / B 장치 시각 동기화 ")}{tx(s.A?.clockSynced&&s.B?.clockSynced?'확인':'미확인')}{tx(" · 저장 ")}{tx(s.history.length)}{tx(" 프레임")}</span></footer>
 </main>
 {tx(notice&&<div className="mc-toast" role="status"><FiCheck/>{tx(notice)}<button aria-label={tx("알림 닫기")} onClick={()=>setNotice('')}>×</button></div>)}
 </div>;
}
