export type Role = 'A' | 'B';
export type LinkState = 'idle'|'scanning'|'blocked'|'confirm'|'connecting'|'receiving'|'stale'|'timeout'|'disconnected';
export type Quaternion = [number,number,number,number]; // x,y,z,w; right-handed body→world
export type RPY = {roll:number;pitch:number;yaw:number};
export interface Reading<T> { value:T; valid:boolean; measuredAt:number; deviceTime?:number; receivedAt:number; sequence:number; satelliteId:string }
export interface Spectrum { bands:number[]; clear:number; nir:number; gain:number; integrationMs:number; saturated:boolean; source:string; flickerHz:number|null; flickerValid:boolean }
export interface Satellite {
 id:string; role:Role; firmware:string; uptimeMs:number; sequence:number; measuredAt:number; receivedAt:number; clockSynced:boolean; valid:boolean;
 attitude:Reading<RPY & {quaternion?:Quaternion; calibrated:boolean}>|null;
 cds:Reading<number[]>|null; distance:Reading<number>|null; spectrum:Reading<Spectrum>|null;
 battery:Reading<{voltage:number;percent:number}>|null;
 environment:Reading<{temperature:number;humidity:number|null;pressure:number;sensor:'BME280'|'BMP280'}>|null;
 camera:{state:'idle'|'capturing'|'ready'|'error';capturedAt?:number;fileId?:string}; missionStage:string;
}
export interface Network {staIp:string|null;apActive:boolean;apClients:number;reportedAt:number}
export type CommandStatus='pending'|'ack'|'complete'|'failed'|'timeout';
export interface Command {missionRun?:string;id:string;action:string;target:Role;args:Record<string,unknown>;status:CommandStatus;requestedAt:number;updatedAt:number;message:string}
export interface Event {id:string;time:number;satelliteId:string;type:string;message:string;commandId?:string}
export interface Photo {id:string;satelliteId:string;capturedAt:number;receivedAt:number;distance:number|null;url:string;simulation:boolean;resolution:string;missionRun?:string}
export type MissionId='rendezvous'|'dock'|'snapshot'|'spectral'|'formation'|'sun'|'recovery'|'filter';
export interface Mission {id:MissionId;runId:string;status:'running'|'success'|'failed'|'stopped';startedAt:number;endedAt?:number;holdSince:number|null;progress:number;message:string;sawStale:boolean;sawTimeout:boolean;snapshotTriggered:boolean;previousDistance:number|null}
export interface Reference {reading:Reading<Spectrum>;role:Role;storedAt:number}
export interface DemoControls {distance:number;distanceValid:boolean;spectrumHold:boolean;peer:'registered'|'unregistered'|'wrong-group'|'wrong-service'|'wall';packetLoss:boolean;lowBattery:boolean;network:'sta'|'ap'|'ap-wait'|'both'|'none';sensor:'BME280'|'BMP280';source:string;gain:number;integrationMs:number;saturation:boolean;roll:number;pitch:number;yaw:number;sun:number;aligned:boolean;commandFault:'none'|'failed'|'timeout'}
export interface Snapshot {mode:'demo'|'live';now:number;A:Satellite|null;B:Satellite|null;link:LinkState;rssi:number|null;network:Network|null;confirmed:boolean;linkEpoch:number;retryAt:number;nearSince:number|null;farSince:number|null;stageSince:number;controls:DemoControls;commands:Command[];events:Event[];photos:Photo[];mission:Mission|null;missions:Mission[];reference:Reference|null;dark:Reference|null;white:Reference|null;commonZero:{A:RPY;B:RPY;quaternionA?:Quaternion;quaternionB?:Quaternion;at:number}|null;history:{time:number;role:Role;satellite:Satellite}[];error:string;connected:boolean;lastSample:number;previewResolution:string;stillResolution:string;previewOn:boolean;peerImageUrl:string;peerPreviewOn:boolean}
export const missions:{id:MissionId;title:string;page:string;condition:string}[]=[
 {id:'rendezvous',title:'근접 통신 랑데부',page:'approach',condition:'등록 위성 연결 후 신선하고 유효한 데이터 3초 수신'},
 {id:'dock',title:'도킹 접근 연습',page:'approach',condition:'유효 거리 0.20–0.30 m를 3초 유지'},
 {id:'snapshot',title:'접근 순간 포착',page:'camera',condition:'0.50 m 바깥에서 안으로 진입 후 사진 1장 수신'},
 {id:'spectral',title:'빛의 지문 수집',page:'spectrum',condition:'같은 Gain·적분시간에서 서로 다른 광원 비교'},
 {id:'formation',title:'두 위성 자세 맞추기',page:'attitude',condition:'공통 영점·보정 후 각 축 오차 5° 이하 3초 유지'},
 {id:'sun',title:'태양 방향 찾기',page:'attitude',condition:'CdS 4방향 차이 8%p 이하, 밝기 10% 이상 3초 유지 (Demo 기준)'},
 {id:'recovery',title:'통신 장애 복구',page:'approach',condition:'3초 경고·5초 타임아웃을 거친 후 새 패킷으로 재연결'},
 {id:'filter',title:'색 필터·반사 비교',page:'spectrum',condition:'미션 시작 후 암전 → 흰색 기준판 → 색 필터 측정·사진 기록'},
];
export const initialControls:DemoControls={distance:2,distanceValid:true,spectrumHold:false,peer:'registered',packetLoss:false,lowBattery:false,network:'sta',sensor:'BME280',source:'daylight',gain:1,integrationMs:100,saturation:false,roll:5,pitch:3,yaw:12,sun:28,aligned:false,commandFault:'none'};
export function initialSnapshot(mode:'demo'|'live',now=Date.now()):Snapshot{return {mode,now,A:null,B:null,link:'idle',rssi:null,network:null,confirmed:false,linkEpoch:now,retryAt:0,nearSince:null,farSince:null,stageSince:now,controls:{...initialControls},commands:[],events:[],photos:[],mission:null,missions:[],reference:null,dark:null,white:null,commonZero:null,history:[],error:'',connected:mode==='demo',lastSample:0,previewResolution:'320×240',stillResolution:'1024×768',previewOn:false,peerImageUrl:'',peerPreviewOn:false};}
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
