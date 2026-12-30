import {useEffect,useRef,useState} from 'react';
import type {MiraTelemetryFrame,MiraHealthData,AttitudeFrameRef} from '../hooks/useMiraTelemetry';
import type {Snapshot,MissionId,Role} from './model';
import {age,fresh,holdLastValues,stableImuModel} from './model';
import {resolveLiveAttitude} from '../lib/sensorAttitude';
import {AttitudeSequenceGate} from '../lib/attitudeStream';
import {initialSnapshot,tick,requestCommand,commandUpdate,addEvent,storeReference,startMission,stopMission} from './engine';
import {legacySatellite,legacyNetwork,v1Satellite,v1PeerSatellite,v1Network} from './transport';
import type {V1Sample,ImuIdentity} from './firmware';
import {isCameraTokensExhaustedError,isSafeModeCaptureError} from './firmware';
export interface MissionInput {data:MiraTelemetryFrame|null;receivedAt:number;device:string;health?:MiraHealthData|null;connection:string;capture:()=>Promise<void>;image:string;v1?:V1Sample|null;attitudeRef?:AttitudeFrameRef|null;
 /** IMU identity from GET /api/v1/calib/status imu{...} (polled every
  *  5 s by the host, also answers in safe mode). The raw T line has no
  *  model field, so this is the authoritative MPU9250/MPU6500 source;
  *  it overrides the raw-line mag-blank inference when present. */
 imuIdentity?:ImuIdentity|null}

const UNSUPPORTED='펌웨어 미지원: 이 명령은 이 펌웨어에 없습니다.';
export function useMissionSystem(input:MissionInput){
 const state=useRef<Snapshot>(initialSnapshot());
 const [snapshot,setSnapshot]=useState<Snapshot>(()=>structuredClone(state.current));
 const latest=useRef(input),sent=useRef(new Set<string>()),lastLegacy=useRef(0),lastImage=useRef(''),lastV1Key=useRef('');latest.current=input;
 const urls=useRef(new Set<string>()),generation=useRef(0);
 const lastPublished=useRef(0);
 const lastSampleAt=useRef(0);
 const lastFastAttSeq=useRef<number|null>(null);
 const imuModelStreak=useRef(0);
 const fastAttGate=useRef(new AttitudeSequenceGate());
 const publish=()=>{lastPublished.current=Date.now();const s=state.current;setSnapshot({...structuredClone({...s,history:[]}),history:s.history.slice()});};
 function sendUnsent(){const s=state.current;for(const c of s.commands){if(c.status!=='pending'||sent.current.has(c.id))continue;sent.current.add(c.id);
  if(c.action==='capture'){
   commandUpdate(s,c.id,'ack','/api/v1/photo 요청 전송 · JPEG 응답 대기');
   void latest.current.capture().then(()=>{if(state.current===s)commandUpdate(s,c.id,'ack','/api/v1/photo 응답 완료 · 이미지 보관 검증 대기');publish();}).catch(e=>{commandUpdate(s,c.id,'failed',isCameraTokensExhaustedError(e)?'촬영 토큰 소진으로 촬영 요청이 거부됐습니다 (HTTP 403 · camera_tokens_exhausted).':isSafeModeCaptureError(e)?'안전 모드 중이라 촬영할 수 없습니다. 시스템 설정에서 안전 모드를 끄세요.':String(e));publish();});
  }else commandUpdate(s,c.id,'failed',UNSUPPORTED+' 확장 프로토콜을 연결하세요.');
 }}
 useEffect(()=>{const timer=setInterval(()=>{const s=state.current;s.now=Date.now();const p=latest.current;
  // New-sample signal: receivedAt is the last telemetry-history time,
  // which only advances when a new firmware sequence arrives
  // (useMiraTelemetry dedupes re-reads). A new sample publishes the
  // snapshot immediately so the attitude/light/spectrum/battery/
  // environment graphs move on every sample instead of waiting for the
  // heartbeat below.
  const sampleAt=p.receivedAt||0;const isNewSample=sampleAt!==0&&sampleAt!==lastSampleAt.current;
  let isNewAttitude=false;
  {
   s.connected=p.connection==='LIVE';
   if(p.v1){
    const receivedAt=p.receivedAt||s.now;
    const camera=s.A?.camera;
    const next=v1Satellite(p.v1,receivedAt);
    if(next){
     if(p.imuIdentity?.model){
      next.imuModel=p.imuIdentity.model;
      next.imuHasMagnetometer=p.imuIdentity.hasMagnetometer;
      next.imuWhoAmI=p.imuIdentity.whoAmI;
      imuModelStreak.current=0;
      if(p.imuIdentity.filter&&next.ahrs)next.ahrs.filter=p.imuIdentity.filter;
     }else if(s.A?.imuModel&&next.imuModel&&next.imuModel!==s.A.imuModel){
      // Raw-line inference only: one transient blank-mag sample must
      // not flip the identified model (see stableImuModel). Until the
      // differing inference persists, keep the previous identity.
      const stable=stableImuModel(s.A.imuModel,next.imuModel,imuModelStreak.current);
      imuModelStreak.current=stable.streak;
      if(stable.model!==next.imuModel){
       next.imuModel=stable.model;
       next.imuHasMagnetometer=stable.model==='MPU9250';
      }
     }else imuModelStreak.current=0;
     // Live path: prefer the firmware AHRS quaternion (Mahony 9-axis,
     // 100 Hz, bias-corrected — MiraCamV1.ino publishes imu.quat_xyzw);
     // without it, fall back to computing roll/pitch/yaw here from the
     // raw accel/gyro/mag (old firmware). Either way the attitude value
     // keeps its quaternion when one exists, so the 3D viewer and the
     // common-zero logic render from it and the PR #16 slerp smoother
     // still interpolates between samples — only the target changes.
     if(next.imu){
      const prev=s.A?.attitude?.value??{roll:0,pitch:0,yaw:0};
      const resolved=resolveLiveAttitude(next.imu,prev,
       (receivedAt-(s.A?.receivedAt??receivedAt))/1000,
       next.ahrs?.magCalibrated??false);
      if(resolved)next.attitude={value:{...resolved.value},valid:true,measuredAt:receivedAt,receivedAt,sequence:next.sequence,satelliteId:next.id};
     }
     // Only a genuinely new sample replaces s.A and enters history.
     // This tick runs every 100 ms while telemetry arrives every
     // 200 ms; re-ingesting the same sample duplicated every history
     // entry, so one-sample sensor spikes appeared twice in a row in
     // the charts (and defeated median despiking). receivedAt only
     // advances on a new firmware sequence (useMiraTelemetry dedupes
     // re-reads); the sequence in the key covers a same-ms restart.
     const v1Key=`${receivedAt}:${next.sequence}`;
     if(v1Key!==lastV1Key.current){lastV1Key.current=v1Key;
      if(camera&&camera.state==='ready'&&next.camera.state!=='error')next.camera=camera;holdLastValues(next,s.A);s.A=next;s.history.push({time:receivedAt,role:'A',satellite:structuredClone(next)});}}
    s.network=v1Network(p.v1,receivedAt);
    const peers=next?.satelliteBle?.peers??[];
    const livePeer=peers.find(peer=>peer.connected&&(peer.age_ms??Infinity)<3000);
    const wasReceiving=s.link==='receiving';
    if(livePeer&&livePeer.telemetry){const b=v1PeerSatellite(p.v1,livePeer,receivedAt);if(b){holdLastValues(b,s.B);s.B=b;s.rssi=livePeer.rssi_at_scan;if(!wasReceiving)s.linkEpoch=receivedAt;s.link='receiving';}}
    else if(peers.length){s.link='stale';s.rssi=peers[0].rssi_at_scan;}
    else {s.B=null;s.link='idle';s.rssi=null;}
    if(!s.connected)s.error='위성 연결 실패 또는 연결 대기';else s.error='';
   }else if(!p.data){s.error=s.connected?'':'위성 연결 실패 또는 연결 대기';}
   if(p.data&&p.receivedAt!==lastLegacy.current&&!p.v1){lastLegacy.current=p.receivedAt;const camera=s.A?.camera;const legacyNext=legacySatellite(p.data,p.device||'MIRA 위성',p.receivedAt,(s.A?.sequence??0)+1);holdLastValues(legacyNext,s.A);s.A=legacyNext;if(camera)s.A.camera=camera;s.history.push({time:p.receivedAt,role:'A',satellite:structuredClone(s.A)});s.network=legacyNetwork(p.health,s.now);if(!s.connected)s.error='기존 위성 연결 실패 또는 연결 대기';else s.error='';}
   if(s.B&&['receiving','stale'].includes(s.link)){if(age(s.B,s.now)>=5000)s.link='timeout';else if(age(s.B,s.now)>=3000)s.link='stale';}
   if(p.image&&p.image!==lastImage.current){lastImage.current=p.image;const cmd=s.commands.find(c=>c.action==='capture'&&c.requestedAt>s.now-10000);if(cmd){const missionRun=cmd.missionRun;void fetch(p.image).then(r=>r.blob()).then(async blob=>{if(!blob.size||!blob.type.startsWith('image/'))throw new Error('이미지 응답이 아닙니다.');const bitmap=await createImageBitmap(blob);bitmap.close();if(state.current!==s)return;const url=URL.createObjectURL(blob);urls.current.add(url);s.photos.unshift({id:cmd.id,satelliteId:s.A?.id??p.device,capturedAt:s.now,receivedAt:s.now,distance:fresh(s.A?.distance,s.now)?s.A!.distance!.value:null,url,resolution:'장치 응답',missionRun});s.photos=s.photos.slice(0,40);if(s.A)s.A.camera={state:'ready',capturedAt:s.now,fileId:cmd.id};commandUpdate(s,cmd.id,'complete','이미지 수신 및 보관 검증 완료');addEvent(s,'PHOTO','펌웨어 사진 수신 · 촬영 시각은 브라우저 수신 시각으로 대체');publish();}).catch(()=>{commandUpdate(s,cmd.id,'failed','사진 보관 실패');addEvent(s,'ERROR','사진 보관 실패');publish();});}}

  }
  // Fast attitude stream (GET /api/v1/attitude raw `A`, 50 ms, read from
  // the ref so this 100 ms engine tick never forces 20 Hz renders; the
  // 3D viewer reads the same ref every render frame), applied AFTER the
  // telemetry block above so it wins over the 200 ms quaternion: when a
  // newer AHRS frame arrived, overwrite s.A.attitude with the fresh
  // quaternion + bias-corrected gyro and publish immediately, so the
  // attitude page, the flight instruments and the 3D viewer move on the
  // 100 ms engine tick instead of the 200 ms telemetry cadence. No
  // history entry is pushed per attitude frame (that would flood the
  // 60 s chart window); history still advances only on telemetry
  // samples. When the stream stalls its sequence stops changing, this
  // block stops firing, and the telemetry quaternion takes over again —
  // the last attitude stays on screen either way.
  const fast=p.attitudeRef?.current??null;
  if(fast&&s.A&&fast.sequence!==lastFastAttSeq.current){
   // The hook already gates sequences, but this engine tick also
   // reads the frame — a stale tick must not overwrite a newer
   // attitude with an older one, and a firmware restart (sequence
   // reset + uptime regression) must be accepted, not dropped.
   const verdict=fastAttGate.current.accept(fast.sequence,fast.uptimeMs);
   if(verdict==='ok'||verdict==='restart'){
   lastFastAttSeq.current=fast.sequence;
   const prev=s.A.attitude?.value??{roll:0,pitch:0,yaw:0};
   const resolved=resolveLiveAttitude({quatXyzw:fast.quat,gyroDps:fast.gyroDpsCorr},prev,0,fast.magCalibrated);
   if(resolved){
    const receivedAt=fast.receivedAt;
    s.A.attitude={value:{...resolved.value},valid:true,measuredAt:receivedAt,receivedAt,sequence:fast.sequence,satelliteId:s.A.id};
    if(fast.gyroDpsCorr&&s.A.imu)s.A.imu.gyroDpsCorr=[...fast.gyroDpsCorr];
    isNewAttitude=true;
   }
   }
  }
  if(p.imuIdentity?.model&&s.A&&(s.A.imuModel!==p.imuIdentity.model||s.A.imuHasMagnetometer!==p.imuIdentity.hasMagnetometer)){
   s.A.imuModel=p.imuIdentity.model;s.A.imuHasMagnetometer=p.imuIdentity.hasMagnetometer;s.A.imuWhoAmI=p.imuIdentity.whoAmI;
   if(p.imuIdentity.filter&&s.A.ahrs)s.A.ahrs.filter=p.imuIdentity.filter;
  }
  tick(s,s.now);sendUnsent();if(isNewSample||isNewAttitude){if(isNewSample)lastSampleAt.current=sampleAt;publish();}else if(Date.now()-lastPublished.current>=200)publish();},100);return()=>{clearInterval(timer);generation.current++;for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();};},[]);
 function command(action:string,target:Role='A',args:Record<string,unknown>={}){const c=requestCommand(state.current,action,target,args);sendUnsent();publish();return c.id;}
 /** Reset Orientation for satellite A only (attitude page / settings).
  *  Unlike the engine 'attitude.zero' command — which needs fresh A
  *  AND B attitudes for the A/B comparison mission — this works with a
  *  single live satellite: the current absolute attitude (quaternion
  *  included) becomes the new zero, so the 3D viewer and the RPY
  *  readouts show 0/0/0 until the satellite moves. The zero is applied
  *  in quaternion space (displayOrientation: q_rel = q0^-1 * q), never
  *  by subtracting Euler angles, so it stays correct through 360 deg
  *  yaw and past pitch ±90 deg. B keeps its previous zero when there
  *  is one; otherwise B is zeroed to its own current attitude when
  *  available (a B that has never reported has no attitude to display
  *  anyway, so the placeholder value is never shown). */
 function zeroA(){const s=state.current;const a=s.A?.attitude?.value;if(!a)return;const prev=s.commonZero;s.commonZero={A:{...a},B:prev?.B??(s.B?.attitude?.value?{...s.B.attitude.value}:{...a}),quaternionA:s.A!.attitude!.value.quaternion,quaternionB:prev?.quaternionB??s.B?.attitude?.value.quaternion,at:Date.now()};addEvent(s,'CALIBRATION','A 기준 자세를 0으로 설정');publish();}
 /** Absolute mode: clear the common zero so the viewer and the RPY
  *  readouts show the device-frame attitude again. */
 function clearZero(){state.current.commonZero=null;publish();}
 return {s:snapshot,command,zeroA,clearZero,
 confirm:(value:boolean)=>{state.current.confirmed=value;publish();},
 reference:(kind:'reference'|'dark'|'white',role:Role='A')=>{storeReference(state.current,kind,role);publish();},clearReference:()=>{state.current.reference=null;publish();},
 start:(id:MissionId)=>{startMission(state.current,id);publish();},stop:()=>{stopMission(state.current);publish();},
 set:(changes:Partial<Pick<Snapshot,'previewOn'|'previewResolution'|'stillResolution'|'peerImageUrl'|'peerPreviewOn'>>)=>{Object.assign(state.current,changes);publish();},
 };
}
export type MissionSystem=ReturnType<typeof useMissionSystem>;
