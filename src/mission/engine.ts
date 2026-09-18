import {initialSnapshot,age,fresh,peerFresh,spectralReason,attitudeErrors,missions} from './model';
import type {Snapshot,Role,Reading,Satellite,Spectrum,Command,MissionId,DemoControls,Photo} from './model';
export function addEvent(s:Snapshot,type:string,message:string,role:Role='A',commandId?:string){s.events.unshift({id:`e-${s.now}-${s.events.length}-${type}`,time:s.now,satelliteId:s[role]?.id??`MIRA-${role}0${role==='A'?1:2}`,type,message,commandId});s.events=s.events.slice(0,1000);}
function link(s:Snapshot,state:Snapshot['link'],message:string){if(s.link===state)return;s.link=state;s.stageSince=s.now;addEvent(s,'LINK',message,'B');}
export function disconnect(s:Snapshot,reason:string){link(s,'disconnected',reason);s.confirmed=false;s.nearSince=null;s.farSince=null;s.retryAt=s.now+3000;}
export function configure(s:Snapshot,changes:Partial<DemoControls>){if(s.mode!=='demo')return;const peerChanged=changes.peer!==undefined&&changes.peer!==s.controls.peer;s.controls={...s.controls,...changes};if(peerChanged){disconnect(s,'실험 대상 변경');s.B=null;s.commonZero=null;}if(changes.packetLoss!==undefined)addEvent(s,'EXPERIMENT',changes.packetLoss?'B 수신 중단 실험':'B 수신 재개 실험');}
function reading<T>(sat:Satellite,value:T,valid=true):Reading<T>{return {value,valid,measuredAt:sat.measuredAt,deviceTime:sat.uptimeMs,receivedAt:sat.receivedAt,sequence:sat.sequence,satelliteId:sat.id};}
const sources:Record<string,number[]>={daylight:[45,62,78,88,95,90,82,68],led:[25,92,45,63,85,78,57,32],warm:[12,20,33,47,65,84,96,89],dark:[1,1,1,1,1,1,1,1],white:[70,75,83,91,95,90,86,80],filter:[5,8,12,16,23,52,90,85]};
function sample(s:Snapshot,role:Role):Satellite {
 const c=s.controls,prev=s[role],peer=role==='B',offset=peer?250:0;
 const sat:Satellite={id:peer?'MIRA-B02':'MIRA-A01',role,firmware:'demo-2.0',uptimeMs:(prev?.uptimeMs??0)+200,sequence:(prev?.sequence??0)+1,measuredAt:s.now-offset,receivedAt:s.now,clockSynced:false,valid:true,attitude:null,cds:null,distance:null,spectrum:null,battery:null,environment:null,camera:prev?.camera??{state:'idle'},missionStage:s.mission?.status??'idle'};
 sat.attitude=reading(sat,{roll:c.roll+(peer&&!c.aligned?18:0),pitch:c.pitch+(peer&&!c.aligned?-12:0),yaw:c.yaw+(peer&&!c.aligned?20:0),calibrated:!!s.commonZero});
 sat.cds=reading(sat,[60+c.sun/2,60-c.sun/2,60+c.sun/3,60-c.sun/3].map(v=>Math.max(0,Math.min(100,v-(peer?2:0)))));
 sat.distance=reading(sat,peer?.7:c.distance,c.distanceValid&&!c.spectrumHold);
 const bands=(sources[c.source]??sources.daylight).map(v=>c.saturation?65535:Math.round(v*c.gain*c.integrationMs/100*32*(peer?.96:1)));
 const spec:Spectrum={bands,clear:bands.reduce((a,b)=>a+b,0),nir:Math.round(840*c.gain),gain:c.gain,integrationMs:c.integrationMs,saturated:c.saturation||bands.some(v=>v>=65535),source:c.source,flickerHz:c.source==='led'?100:null,flickerValid:c.source==='led'};
 sat.spectrum=reading(sat,spec);const voltage=c.lowBattery?3.12:3.94-(peer?.08:0)+Math.sin(s.now/10000)*.015;sat.battery=reading(sat,{voltage,percent:Math.max(0,Math.min(100,(voltage-3)/1.2*100))});
 sat.environment=reading(sat,{temperature:24+(peer?1:0)+Math.sin(s.now/8000)*.7,humidity:c.sensor==='BMP280'?null:47+Math.sin(s.now/10000),pressure:1012+Math.sin(s.now/18000),sensor:c.sensor});return sat;
}
export function svgPhoto(s:Snapshot):string {const dist=s.A?.distance?.value.toFixed(2)??'—';return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${s.stillResolution.split("×")[0]}" height="${s.stillResolution.split("×")[1]}" viewBox="0 0 1024 768"><rect width="1024" height="768" fill="#071629"/><path d="M0 560L1024 450M100 768L430 300M924 768L594 300" stroke="#294663" stroke-width="2"/><g transform="translate(512 360)"><path d="M-130-110L65-160L155-50L-40 0Z" fill="#516e88" stroke="#98bcda" stroke-width="4"/><path d="M-130-110L-40 0L-40 190L-130 80Z" fill="#24425e" stroke="#98bcda" stroke-width="4"/><path d="M-40 0L155-50L155 140L-40 190Z" fill="#163047" stroke="#98bcda" stroke-width="4"/><circle cx="60" cy="62" r="38" fill="#c6f58d"/><circle cx="60" cy="62" r="25" fill="#122339"/></g><path d="M462 384H562M512 334V434" stroke="#c6f58d" fill="none"/><text x="35" y="50" fill="#c6f58d" font-size="23" font-family="sans-serif">MIRA / SIMULATED IMAGE</text><text x="35" y="710" fill="#b0c9df" font-size="20" font-family="sans-serif">${new Date(s.now).toISOString()} / ${dist} m</text></svg>`);}
export function capturePhoto(s:Snapshot,command?:Command){const id=command?.id??`auto-${s.now}`;const photo:Photo={id,satelliteId:s.A?.id??'MIRA-A01',capturedAt:s.now,receivedAt:s.now,distance:fresh(s.A?.distance,s.now)?s.A!.distance!.value:null,url:svgPhoto(s),simulation:true,resolution:s.stillResolution,missionRun:command?.missionRun};s.photos.unshift(photo);s.photos=s.photos.slice(0,40);if(s.A)s.A.camera={state:'ready',capturedAt:s.now,fileId:id};addEvent(s,'PHOTO','모의 사진 수신 · '+id,'A',command?.id);}
let serial=0;
export function requestCommand(s:Snapshot,action:string,target:Role='A',args:Record<string,unknown>={}):Command {const cmd:Command={missionRun:s.mission?.status==='running'?s.mission.runId:undefined,id:`cmd-${s.now}-${++serial}`,action,target,args,status:'pending',requestedAt:s.now,updatedAt:s.now,message:'요청 중'};s.commands.unshift(cmd);s.commands=s.commands.slice(0,150);addEvent(s,'REQUEST',action,target,cmd.id);return cmd;}
export function commandUpdate(s:Snapshot,id:string,status:Command['status'],message:string){const cmd=s.commands.find(c=>c.id===id);if(!cmd||['complete','failed','timeout'].includes(cmd.status))return;cmd.status=status;cmd.updatedAt=s.now;cmd.message=message;addEvent(s,status.toUpperCase(),message,cmd.target,id);if(status==='failed'&&cmd.action==='capture'&&s.A)s.A.camera.state='error';}
function completeDemoCommand(s:Snapshot,c:Command){
 if(c.action==='ble.connect'){if(s.link!=='confirm'||!s.confirmed||s.controls.peer!=='registered'||!fresh(s.A?.distance,s.now)||s.controls.distance>1||s.controls.spectrumHold){commandUpdate(s,c.id,'failed','등록·거리·사용자 확인 조건 미충족');return;}s.linkEpoch=s.now;link(s,'connecting','연결 요청 수락 · 첫 유효 프레임 대기');}
 if(c.action==='ble.disconnect')disconnect(s,'사용자 연결 해제');
 if(c.action==='capture'){capturePhoto(s,c);}
 if(c.action==='attitude.zero'){if(!fresh(s.A?.attitude,s.now)||!peerFresh(s)||!fresh(s.B?.attitude,s.now)){commandUpdate(s,c.id,'failed','A/B 신선한 자세가 필요합니다.');return;}s.commonZero={A:{...s.A!.attitude!.value},B:{...s.B!.attitude!.value},quaternionA:s.A!.attitude!.value.quaternion,quaternionB:s.B!.attitude!.value.quaternion,at:s.now};addEvent(s,'CALIBRATION','A/B 공통 영점 설정 · Demo 자기장 보정 완료');}
 commandUpdate(s,c.id,'complete','Demo 완료 · '+c.action);
}
export function storeReference(s:Snapshot,kind:'reference'|'dark'|'white',role:Role='A'){const r=s[role]?.spectrum;if(!fresh(r,s.now)||r!.value.saturated){addEvent(s,'ERROR','신선하고 비포화인 분광값이 필요합니다.');return;}if(kind==='dark'&&r!.value.source!=='dark'||kind==='white'&&r!.value.source!=='white'){addEvent(s,'ERROR',kind==='dark'?'암전 광원을 선택해 주세요.':'흰색 기준판 광원을 선택해 주세요.');return;}s[kind]={reading:structuredClone(r!),role,storedAt:s.now};addEvent(s,'REFERENCE',kind+' 기준 저장',role);}
export function startMission(s:Snapshot,id:MissionId){if(s.mission?.status==='running')stopMission(s);s.mission={id,runId:`mission-${s.now}-${++serial}`,status:'running',startedAt:s.now,holdSince:null,progress:0,message:missions.find(m=>m.id===id)!.condition,sawStale:false,sawTimeout:false,snapshotTriggered:false,previousDistance:fresh(s.A?.distance,s.now)?s.A!.distance!.value:null};addEvent(s,'MISSION','시작 · '+id);}
export function stopMission(s:Snapshot){if(s.mission?.status!=='running')return;s.mission.status='stopped';s.mission.endedAt=s.now;s.mission.message='사용자가 중지했습니다.';s.missions.unshift({...s.mission});addEvent(s,'MISSION','중지 · '+s.mission.id);}
export function checkMission(s:Snapshot){const m=s.mission;if(!m||m.status!=='running')return;let ok=false,hold=true;const d=s.A?.distance,validDistance=fresh(d,s.now)&&!s.controls.spectrumHold;
 if(m.id==='rendezvous')ok=peerFresh(s)&&s.confirmed;
 if(m.id==='dock')ok=validDistance&&d!.value>=.2&&d!.value<=.3;
 if(m.id==='snapshot'){hold=false;const entered=validDistance&&d!.value<=.5&&m.previousDistance!==null&&m.previousDistance>.5;if(entered&&!m.snapshotTriggered){m.snapshotTriggered=true;requestCommand(s,'capture','A',{reason:'distance-entry'});}m.previousDistance=validDistance?d!.value:null;ok=s.photos.some(p=>p.missionRun===m.runId);const cmd=s.commands.find(c=>c.action==='capture'&&c.requestedAt>=m.startedAt);if(cmd&&['failed','timeout'].includes(cmd.status)){m.status='failed';m.endedAt=s.now;m.message='촬영 명령 실패 또는 타임아웃';s.missions.unshift({...m});addEvent(s,'MISSION',m.message);return;}}
 if(m.id==='spectral'){hold=false;ok=!!s.reference&&!spectralReason(s.A?.spectrum,s.reference.reading,s.now)&&s.A!.spectrum!.value.source!==s.reference.reading.value.source;}
 if(m.id==='formation'){const errors=attitudeErrors(s);ok=peerFresh(s)&&fresh(s.A?.attitude,s.now)&&fresh(s.B?.attitude,s.now)&&!!s.A!.attitude!.value.calibrated&&!!s.B!.attitude!.value.calibrated&&!!errors&&errors.every(v=>Math.abs(v)<=5);}
 if(m.id==='sun'){const v=s.A?.cds;ok=fresh(v,s.now)&&Math.min(...v!.value)>=10&&Math.max(...v!.value)-Math.min(...v!.value)<=8;}
 if(m.id==='recovery'){hold=false;if(s.link==='stale')m.sawStale=true;if(s.link==='timeout')m.sawTimeout=true;ok=m.sawStale&&m.sawTimeout&&peerFresh(s)&&s.B!.receivedAt>s.linkEpoch;}
 if(m.id==='filter'){hold=false;const a=s.A?.spectrum,dark=s.dark,white=s.white;ok=!!dark&&!!white&&dark.storedAt>=m.startedAt&&white.storedAt>dark.storedAt&&fresh(a,s.now)&&!a!.value.saturated&&a!.value.source==='filter'&&[dark,white].every(r=>r.reading.valid&&!r.reading.value.saturated&&r.reading.value.gain===a!.value.gain&&r.reading.value.integrationMs===a!.value.integrationMs)&&s.photos.some(p=>p.missionRun===m.runId&&p.capturedAt>=white.storedAt);}
 if(!ok){m.holdSince=null;m.progress=0;return;}if(m.holdSince===null)m.holdSince=s.now;m.progress=hold?Math.min(100,(s.now-m.holdSince)/3000*100):100;
 if(m.progress>=100){m.status='success';m.endedAt=s.now;m.message='성공 조건 충족 · '+missions.find(v=>v.id===m.id)!.title;s.missions.unshift({...m});addEvent(s,'MISSION',m.message);}
}
export function tick(s:Snapshot,now:number){s.now=now;
 for(const c of s.commands){if(!['pending','ack'].includes(c.status))continue;const elapsed=now-c.requestedAt;if(elapsed>=8000){commandUpdate(s,c.id,'timeout','8초 동안 완료 응답 없음');continue;}if(s.mode==='demo'&&s.controls.commandFault!=='timeout'){if(c.status==='pending'&&elapsed>=150)commandUpdate(s,c.id,'ack','장치 요청 수락 (Demo)');if(elapsed>=400){if(s.controls.commandFault==='failed')commandUpdate(s,c.id,'failed','Demo 오류 응답');else completeDemoCommand(s,c);}}}
 if(s.mode==='demo'){
  const c=s.controls;s.connected=true;
  s.network={staIp:['sta','both'].includes(c.network)?'192.168.1.42':null,apActive:['ap','ap-wait','both'].includes(c.network),apClients:c.network==='ap'?1:0,reportedAt:now};
  if(now-s.lastSample>=200){s.lastSample=now;s.A=sample(s,'A');s.history.push({time:now,role:'A',satellite:structuredClone(s.A)});
   if(['connecting','receiving','stale'].includes(s.link)&&!c.packetLoss&&now-s.stageSince>=400){s.B=sample(s,'B');s.rssi=-54;link(s,'receiving','첫 유효 데이터 수신 · 정상 수신');s.history.push({time:now,role:'B',satellite:structuredClone(s.B)});}
  }
  if(['connecting','receiving','stale'].includes(s.link)){
   const delay=s.B&&s.B.receivedAt>=s.linkEpoch?age(s.B,now):now-s.linkEpoch;
   if(delay>=5000){link(s,'timeout','B 5초 미수신 · 타임아웃');s.retryAt=now+3000;s.confirmed=false;s.nearSince=null;}
   else if(delay>=3000)link(s,'stale','B 3초 미수신 · 마지막 값 표시');
   if(c.distanceValid&&!c.spectrumHold&&c.distance>1.2){if(s.farSince===null)s.farSince=now;if(now-s.farSince>=1000)disconnect(s,'전방 거리 1.20 m 초과 1초 · 접근 링크 해제');}else s.farSince=null;
  }else if(now>=s.retryAt){
   if(!c.distanceValid||c.spectrumHold||c.distance>1){s.nearSince=null;s.confirmed=false;if(['scanning','confirm','blocked'].includes(s.link))link(s,'idle','유효 접근 판정 보류');}
   else {if(s.nearSince===null)s.nearSince=now;if(['idle','disconnected','timeout','blocked'].includes(s.link)&&now-s.nearSince>=500)link(s,'scanning','거리 ≤ 1.00 m 0.5초 · 등록 위성 탐색');
    if(s.link==='scanning'&&now-s.stageSince>=500){if(c.peer==='registered')link(s,'confirm','수업 CLASS-01 / MIRA-B02 / MIRA-SENSOR 일치 · 대상 확인 필요');else{link(s,'blocked','미등록 ID·그룹·서비스 또는 일반 물체 · 연결 차단');s.retryAt=now+3000;s.nearSince=null;}}
   }
  }
 }
 s.history=s.history.slice(-3000);checkMission(s);return s;
}
export {initialSnapshot};
