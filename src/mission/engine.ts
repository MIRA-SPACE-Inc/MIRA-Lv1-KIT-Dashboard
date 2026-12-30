import {initialSnapshot,fresh,peerFresh,spectralReason,attitudeErrors,missions} from './model';
import type {Snapshot,Role,Command,MissionId} from './model';
export function addEvent(s:Snapshot,type:string,message:string,role:Role='A',commandId?:string){s.events.unshift({id:`e-${s.now}-${s.events.length}-${type}`,time:s.now,satelliteId:s[role]?.id??`MIRA-${role}0${role==='A'?1:2}`,type,message,commandId});s.events=s.events.slice(0,1000);}
function link(s:Snapshot,state:Snapshot['link'],message:string){if(s.link===state)return;s.link=state;s.stageSince=s.now;addEvent(s,'LINK',message,'B');}
export function disconnect(s:Snapshot,reason:string){link(s,'disconnected',reason);s.confirmed=false;s.nearSince=null;s.farSince=null;s.retryAt=s.now+3000;}
let serial=0;
export function requestCommand(s:Snapshot,action:string,target:Role='A',args:Record<string,unknown>={}):Command {const cmd:Command={missionRun:s.mission?.status==='running'?s.mission.runId:undefined,id:`cmd-${s.now}-${++serial}`,action,target,args,status:'pending',requestedAt:s.now,updatedAt:s.now,message:'요청 중'};s.commands.unshift(cmd);s.commands=s.commands.slice(0,150);addEvent(s,'REQUEST',action,target,cmd.id);return cmd;}
export function commandUpdate(s:Snapshot,id:string,status:Command['status'],message:string){const cmd=s.commands.find(c=>c.id===id);if(!cmd||['complete','failed','timeout'].includes(cmd.status))return;cmd.status=status;cmd.updatedAt=s.now;cmd.message=message;addEvent(s,status.toUpperCase(),message,cmd.target,id);if(status==='failed'&&cmd.action==='capture'&&s.A)s.A.camera.state='error';}
export function storeReference(s:Snapshot,kind:'reference'|'dark'|'white',role:Role='A'){const r=s[role]?.spectrum;if(!fresh(r,s.now)||r!.value.saturated){addEvent(s,'ERROR','신선하고 비포화인 분광값이 필요합니다.');return;}s[kind]={reading:structuredClone(r!),role,storedAt:s.now};addEvent(s,'REFERENCE',kind+' 기준 저장',role);}
export function startMission(s:Snapshot,id:MissionId){if(s.mission?.status==='running')stopMission(s);s.mission={id,runId:`mission-${s.now}-${++serial}`,status:'running',startedAt:s.now,holdSince:null,progress:0,message:missions.find(m=>m.id===id)!.condition,sawStale:false,sawTimeout:false,snapshotTriggered:false,previousDistance:fresh(s.A?.distance,s.now)?s.A!.distance!.value:null};addEvent(s,'MISSION','시작 · '+id);}
export function stopMission(s:Snapshot){if(s.mission?.status!=='running')return;s.mission.status='stopped';s.mission.endedAt=s.now;s.mission.message='사용자가 중지했습니다.';s.missions.unshift({...s.mission});addEvent(s,'MISSION','중지 · '+s.mission.id);}
export function checkMission(s:Snapshot){const m=s.mission;if(!m||m.status!=='running')return;let ok=false,hold=true;const d=s.A?.distance,validDistance=fresh(d,s.now);
 if(m.id==='rendezvous')ok=peerFresh(s)&&s.confirmed;
 if(m.id==='dock')ok=validDistance&&d!.value>=.2&&d!.value<=.3;
 if(m.id==='snapshot'){hold=false;const entered=validDistance&&d!.value<=.5&&m.previousDistance!==null&&m.previousDistance>.5;if(entered&&!m.snapshotTriggered){m.snapshotTriggered=true;requestCommand(s,'capture','A',{reason:'distance-entry'});}m.previousDistance=validDistance?d!.value:null;ok=s.photos.some(p=>p.missionRun===m.runId);const cmd=s.commands.find(c=>c.action==='capture'&&c.requestedAt>=m.startedAt);if(cmd&&['failed','timeout'].includes(cmd.status)){m.status='failed';m.endedAt=s.now;m.message=cmd.message.includes('camera_tokens_exhausted')?cmd.message:'촬영 명령 실패 또는 타임아웃';s.missions.unshift({...m});addEvent(s,'MISSION',m.message);return;}}
 if(m.id==='spectral'){hold=false;ok=!!s.reference&&!spectralReason(s.A?.spectrum,s.reference.reading,s.now)&&s.A!.spectrum!.value.source!==s.reference.reading.value.source;}
 if(m.id==='formation'){const errors=attitudeErrors(s);ok=peerFresh(s)&&fresh(s.A?.attitude,s.now)&&fresh(s.B?.attitude,s.now)&&!!s.A!.attitude!.value.calibrated&&!!s.B!.attitude!.value.calibrated&&!!errors&&errors.every(v=>Math.abs(v)<=5);}
 if(m.id==='sun'){const v=s.A?.cds;ok=fresh(v,s.now)&&Math.min(...v!.value)>=10&&Math.max(...v!.value)-Math.min(...v!.value)<=8;}
 if(m.id==='recovery'){hold=false;if(s.link==='stale')m.sawStale=true;if(s.link==='timeout')m.sawTimeout=true;ok=m.sawStale&&m.sawTimeout&&peerFresh(s)&&s.B!.receivedAt>s.linkEpoch;}
 if(m.id==='filter'){hold=false;const a=s.A?.spectrum,dark=s.dark,white=s.white;ok=!!dark&&!!white&&dark.storedAt>=m.startedAt&&white.storedAt>dark.storedAt&&fresh(a,s.now)&&!a!.value.saturated&&[dark,white].every(r=>r.reading.valid&&!r.reading.value.saturated&&r.reading.value.gain===a!.value.gain&&r.reading.value.integrationMs===a!.value.integrationMs)&&s.photos.some(p=>p.missionRun===m.runId&&p.capturedAt>=white.storedAt);}
 if(!ok){m.holdSince=null;m.progress=0;return;}if(m.holdSince===null)m.holdSince=s.now;m.progress=hold?Math.min(100,(s.now-m.holdSince)/3000*100):100;
 if(m.progress>=100){m.status='success';m.endedAt=s.now;m.message='성공 조건 충족 · '+missions.find(v=>v.id===m.id)!.title;s.missions.unshift({...m});addEvent(s,'MISSION',m.message);}
}
export function tick(s:Snapshot,now:number){s.now=now;
 for(const c of s.commands){if(!['pending','ack'].includes(c.status))continue;const elapsed=now-c.requestedAt;if(elapsed>=8000)commandUpdate(s,c.id,'timeout','8초 동안 완료 응답 없음');}
 // Telemetry retention is the last 60 s only (in memory, never
 // persisted in browser storage): frames older than 60 s are deleted
 // on every tick, even if the stream has stalled. 600 is a safety cap.
 s.history=s.history.filter(h=>h.time>now-60000).slice(-600);checkMission(s);return s;
}
export {initialSnapshot};
