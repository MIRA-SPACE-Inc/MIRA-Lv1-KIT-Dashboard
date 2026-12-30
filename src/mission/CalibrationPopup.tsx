import {tx} from '../i18n';
import {useEffect,useState} from 'react';
import type {ReactNode} from 'react';
import {CALIB_FACES,CALIB_FACE_LABELS} from './firmware';
import type {CalibFace,CalibStatus,CalibrationRequest} from './firmware';
import {altitudeBaselinePressure,resetAltitudeBaseline} from '../lib/altitude';
import './mission.css';

/** 센서 보정 팝업: every user-calibratable module in one modal.
 *  Opened from the attitude page and from system settings; both
 *  entry points render this same component. Firmware commands go
 *  through requestCalibration (MissionConsoleHost), which polls
 *  GET /api/v1/calib/status and reports progress/failure in
 *  calStatusText. Factory-calibrated modules (BME280, INA) are
 *  shown as status only — there is no user calibration for them
 *  and the popup says so instead of inventing one. */
export interface CalibrationPopupProps{
 onClose:()=>void;
 connected:boolean;
 calSupported?:boolean; calStatus?:CalibStatus|null; calStatusText?:string; calBusy?:boolean;
 requestCalibration?:(req:CalibrationRequest)=>Promise<void>;
 whiteCalibrated?:boolean|null; whiteStatus?:string|null;
 distanceMm?:number|null; distanceRawMm?:number|null;
 cdsVolts?:(number|null)[]|null;
 envSensor?:string|null; temperature?:number|null; humidity?:number|null; pressure?:number|null;
 inaMain?:number|null; inaSolar?:number|null; voltage?:number|null;
 rtcTime?:string; rtcStatusText?:string; rtcSync?:()=>void; rtcBusy?:boolean;
 /** Safe mode from telemetry field 152 (null on old firmware);
  *  calib/status safe_mode is the fallback. */
 safeMode?:boolean|null;
 /** Fitted IMU identity (telemetry/calib-status). MPU6500 is 6-axis:
  *  the magnetometer section is disabled with the reason shown. */
 imuModel?:'MPU9250'|'MPU6500'|null;
 imuHasMagnetometer?:boolean|null;
}
const fmt=(v:number|null|undefined,d=1)=>v===null||v===undefined||!Number.isFinite(v)?'—':v.toFixed(d);
function Section({title,sub,children}:{title:string;sub:string;children:ReactNode}){
 return <section className="calib-section"><h4>{tx(title)}</h4><p className="sub">{tx(sub)}</p>{children}</section>;
}
export default function CalibrationPopup(p:CalibrationPopupProps){
 const [accelFace,setAccelFace]=useState<CalibFace>('nz');
 const [tofReference,setTofReference]=useState('');
 const [,setAltTick]=useState(0);
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')p.onClose();};
  window.addEventListener('keydown',onKey);
  return ()=>window.removeEventListener('keydown',onKey);
 },[p]);
 const st=p.calStatus??null;
 const safeMode=p.safeMode===true||st?.safeMode===true;
 const busy=p.calBusy===true;
 // Firmware calibration commands need a live connection and are
 // rejected with 409 safe_mode in safe mode; mirror that here.
 const cmdDisabled=!p.connected||safeMode||busy||!p.requestCalibration;
 const ahrsDisabled=cmdDisabled||!p.calSupported;
 // Old firmware answers calib/status without tof/cds fields (or
 // 404s the new endpoints): those two sections then ask for a
 // firmware update while the rest keep working.
 const imuModel=p.imuModel??st?.imuModel??null;
 const noMag=p.imuHasMagnetometer===false||st?.imuHasMagnetometer===false||imuModel==='MPU6500';
 const imuLabel=imuModel==='MPU6500'?'MPU6500 · 6축':imuModel??'MPU9250';
 const tofOldFw=st!==null&&st.tof===null;
 const cdsOldFw=st!==null&&st.cds===null;
 const facesDone=st?st.accel.facesDone.filter(Boolean).length:0;
 const tofRefNum=Number(tofReference);
 const tofRefValid=tofReference.trim()!==''&&Number.isFinite(tofRefNum)&&tofRefNum>=0&&tofRefNum<=3000;
 const altBaseline=altitudeBaselinePressure();
 const run=(req:CalibrationRequest)=>{void p.requestCalibration?.(req);};
 return <div className="ble-popup calib-popup" role="dialog" aria-modal="true" aria-label={tx("센서 보정")} onClick={p.onClose}>
  <div className="ble-popup-card calib-popup-card" onClick={e=>e.stopPropagation()}>
   <div className="ble-popup-head">
    <div><h3>{tx("센서 보정")}</h3><p className="sub">{tx("보정이 필요한 모듈을 한곳에서 보정합니다. 선생님과 함께 진행하세요.")}</p></div>
    <button type="button" className="btn" onClick={p.onClose}>{tx("닫기")}</button>
   </div>
   <div className="kv"><span>{tx("보정 상태")}</span><b>{tx(p.calStatusText??'펌웨어 미지원')}</b></div>
   {!p.connected&&<p className="mission-note" role="alert">{tx("연결 안 됨: 위성에 연결한 뒤 보정할 수 있습니다.")}</p>}
   {safeMode&&<p className="mission-note" role="alert">{tx("안전모드 중에는 보정할 수 없습니다. 안전모드를 끈 뒤 다시 시도해 주세요.")}</p>}
   {p.connected&&!p.calSupported&&<p className="mission-note">{tx(noMag?'펌웨어 미지원: 이 펌웨어에는 보정 엔드포인트가 없습니다. 구 펌웨어에서는 부팅 자이로 보정만 동작합니다.':'펌웨어 미지원: 이 펌웨어에는 보정 엔드포인트가 없습니다. 구 펌웨어에서는 부팅 자이로 보정과 실행 중 hard-iron 자기계 보정만 동작합니다.')}</p>}

   <Section title={`자이로 (${imuLabel})`} sub="위성을 가만히 두고 누르세요. 약 3초 동안 바이어스를 다시 잽니다.">
    <div className="kv"><span>{tx("자이로")}</span><b>{tx(st?(st.gyro.calibrated?'보정됨':'보정되지 않음'):'대기 중')}{st?.gyro.calibrated?' · '+st.gyro.biasDps.map(v=>fmt(v,2)).join(' / ')+' °/s':''}</b></div>
    <div className="kv"><span>{tx("정지 상태")}</span><b>{tx(st?(st.still?'정지 상태':'움직이는 중'):'대기 중')}</b></div>
    <div className="action-row"><button type="button" disabled={ahrsDisabled} onClick={()=>run({kind:'gyro'})}>{tx("자이로 보정")}</button></div>
   </Section>

   <Section title={`가속도 6면 (${imuLabel})`} sub="고른 면이 아래로 가게 위성을 두고 가만히 누르세요. 6개 면을 모두 마치면 오프셋·스케일이 저장됩니다.">
    <div className="kv"><span>{tx("가속도")}</span><b>{st?facesDone+'/6 ':''}{tx(st?(st.accel.calibrated?'보정됨':facesDone>0?'진행 중':'보정되지 않음'):'대기 중')}</b></div>
    <div className="kv"><span>{tx("오프셋 / 스케일")}</span><b>{st?st.accel.offsetG.map(v=>fmt(v,3)).join(' / ')+' g · '+st.accel.scale.map(v=>fmt(v,3)).join(' / '):'—'}</b></div>
    <div className="action-row"><span style={{color:'var(--muted)',fontSize:12}}>{tx("아래로 둘 면")}</span>{CALIB_FACES.map(face=><button key={face} type="button" aria-pressed={accelFace===face} disabled={ahrsDisabled} onClick={()=>setAccelFace(face)}>{CALIB_FACE_LABELS[face]}{st?.accel.facesDone[CALIB_FACES.indexOf(face)]?' ✓':''}</button>)}</div>
    <div className="action-row"><button type="button" disabled={ahrsDisabled} onClick={()=>run({kind:'accel',face:accelFace})}>{tx("가속도 보정")}</button></div>
   </Section>

   <Section title={`지자기 (${imuLabel})`} sub={noMag?'MPU6500은 지자기 센서가 없는 6축 IMU라 자기계 보정이 해당 없습니다. 요(Yaw)는 상대값으로만 표시됩니다.':'수집 시작을 누른 뒤 위성을 천천히 모든 방향으로 돌려 주세요. 충분히 돌린 뒤 저장을 누르면 보정이 저장됩니다.'}>
    {noMag?<>
    <div className="kv"><span>{tx("자기계")}</span><b>{tx("지자기 없음 (MPU6500)")}</b></div>
    <p className="mission-note">{tx("해당 없음: 지자기 센서가 없어 보정할 수 없습니다. 고장이 아닙니다.")}</p>
    </>:<>
    <div className="kv"><span>{tx("자기계")}</span><b>{tx(st?(st.mag.calibrated?'보정됨':st.mag.collecting?'수집 중':'보정되지 않음'):'대기 중')}</b></div>
    <div className="kv"><span>{tx("수집 범위 (span)")}</span><b>{st?st.mag.spanCounts.map(v=>fmt(v,0)).join(' / ')+' counts':'—'}</b></div>
    <div className="kv"><span>{tx("오프셋 / 스케일")}</span><b>{st?st.mag.offsetCounts.map(v=>fmt(v,1)).join(' / ')+' · '+st.mag.scale.map(v=>fmt(v,3)).join(' / '):'—'}</b></div>
    </>}
    <div className="action-row">
     <button type="button" disabled={ahrsDisabled||noMag} onClick={()=>run({kind:'mag',action:'start'})}>{tx("자기계 수집 시작")}</button>
     <button type="button" disabled={ahrsDisabled||noMag||!st?.mag.collecting} onClick={()=>run({kind:'mag',action:'save'})}>{tx("자기계 보정 저장")}</button>
     <button type="button" disabled={ahrsDisabled||noMag} onClick={()=>run({kind:'mag',action:'reset'})}>{tx("자기계 보정 초기화")}</button>
    </div>
   </Section>

   <Section title="컬러센서 흰색 보정 (TCS34725/27)" sub="센서 앞에 흰 종이를 대고 실행하세요. 흰색 기준이 저장돼 색 판정에 쓰입니다.">
    <div className="kv"><span>{tx("흰색 보정")}</span><b>{tx(p.whiteCalibrated?'흰색 보정됨':'보정되지 않음')}</b></div>
    <div className="kv"><span>{tx("측정 상태")}</span><b>{p.whiteStatus??'—'}</b></div>
    <div className="action-row">
     <button type="button" disabled={cmdDisabled} onClick={()=>run({kind:'white'})}>{tx("흰색 보정 실행")}</button>
     <button type="button" disabled={cmdDisabled} onClick={()=>run({kind:'white-reset'})}>{tx("흰색 보정 초기화")}</button>
    </div>
   </Section>

   <Section title="거리센서 오프셋 (ToF10120)" sub="자로 잰 실제 거리(mm)를 입력하고 저장하면, 지금 센서값과의 차이를 오프셋으로 저장합니다.">
    <div className="kv"><span>{tx("지금 거리 (보정 적용)")}</span><b>{p.distanceMm===null||p.distanceMm===undefined?'—':fmt(p.distanceMm,0)+' mm'}</b></div>
    <div className="kv"><span>{tx("센서 원값")}</span><b>{p.distanceRawMm===null||p.distanceRawMm===undefined?'—':fmt(p.distanceRawMm,0)+' mm'}</b></div>
    <div className="kv"><span>{tx("저장된 오프셋")}</span><b>{st?.tof?(st.tof.calibrated?(st.tof.offsetMm>=0?'+':'')+st.tof.offsetMm+' mm':tx('보정되지 않음')):'—'}</b></div>
    {tofOldFw
     ?<p className="mission-note">{tx("펌웨어 업데이트 필요: 거리센서·CdS 보정은 새 펌웨어에서만 동작합니다.")}</p>
     :<div className="action-row">
       <label className="calib-field">{tx("실제 거리 (mm)")}<input type="number" min={0} max={3000} inputMode="numeric" value={tofReference} disabled={cmdDisabled} onChange={e=>setTofReference(e.target.value)} placeholder="500"/></label>
       <button type="button" disabled={cmdDisabled||!tofRefValid} onClick={()=>run({kind:'tof',action:'set',referenceMm:Math.round(tofRefNum)})}>{tx("오프셋 저장")}</button>
       <button type="button" disabled={cmdDisabled} onClick={()=>run({kind:'tof',action:'reset'})}>{tx("오프셋 초기화")}</button>
      </div>}
   </Section>

   <Section title="CdS 암전류 (다크) 보정" sub="CdS 센서 4개를 모두 가린 상태에서 캡처하세요. 가린 상태의 전압을 베이스라인으로 저장해 이후 값에서 뺍니다.">
    <div className="kv"><span>{tx("지금 전압 (CdS1–4)")}</span><b>{p.cdsVolts?p.cdsVolts.map(v=>fmt(v,3)).join(' / ')+' V':'—'}</b></div>
    <div className="kv"><span>{tx("저장된 베이스라인")}</span><b>{st?.cds?(st.cds.calibrated?st.cds.darkV.map(v=>fmt(v,3)).join(' / ')+' V':tx('보정되지 않음')):'—'}</b></div>
    {cdsOldFw
     ?<p className="mission-note">{tx("펌웨어 업데이트 필요: 거리센서·CdS 보정은 새 펌웨어에서만 동작합니다.")}</p>
     :<div className="action-row">
       <button type="button" disabled={cmdDisabled} onClick={()=>run({kind:'cds',action:'capture'})}>{tx("가린 상태 캡처")}</button>
       <button type="button" disabled={cmdDisabled} onClick={()=>run({kind:'cds',action:'reset'})}>{tx("베이스라인 초기화")}</button>
      </div>}
   </Section>

   <Section title="고도 기준점" sub="지금 위치의 기압을 0 m 기준으로 잡습니다. 대시보드에서만 계산하므로 위성 연결과 무관하게 동작합니다.">
    <div className="kv"><span>{tx("기준 기압 (0 m)")}</span><b>{altBaseline===null?'—':altBaseline.toFixed(1)+' hPa'}</b></div>
    <div className="action-row"><button type="button" onClick={()=>{resetAltitudeBaseline();setAltTick(t=>t+1);}}>{tx("현재 위치를 0 m로")}</button></div>
   </Section>

   <Section title="RTC 시간 동기화 (DS3231)" sub="위성의 시계를 지금 이 컴퓨터의 시간에 맞춥니다.">
    <div className="kv"><span>{tx("RTC / 장치 시간")}</span><b>{p.rtcTime??'—'}</b></div>
    <div className="kv"><span>{tx("동기화 상태")}</span><b>{tx(p.rtcStatusText??'RTC 상태 미수신')}</b></div>
    <div className="action-row"><button type="button" disabled={!p.connected||p.rtcBusy||!p.rtcSync} onClick={p.rtcSync}>{tx("RTC 동기화")}</button></div>
   </Section>

   <Section title="공장 보정 모듈" sub="아래 모듈은 공장에서 보정돼 나와 사용자 보정이 필요 없습니다. 상태만 보여줍니다.">
    <div className="kv"><span>{tx("환경 센서")}</span><b>{p.envSensor??'BME280'} · {fmt(p.temperature)} °C · {fmt(p.humidity,0)} % · {fmt(p.pressure,0)} hPa</b></div>
    <div className="kv"><span>{tx("전력 센서")}</span><b>{tx(p.inaMain?'INA'+p.inaMain:'모름')}{tx(" / ")}{tx(p.inaSolar?'INA'+p.inaSolar:'모름')} · {fmt(p.voltage,2)} V</b></div>
   </Section>
  </div>
 </div>;
}
