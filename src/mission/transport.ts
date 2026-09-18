import type {MiraTelemetryFrame,MiraHealthData} from '../hooks/useMiraTelemetry';
import type {Snapshot,Satellite,Reading,Role,Command,Network} from './model';
import {addEvent,commandUpdate} from './engine';
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const number=(v:unknown)=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function legacySatellite(frame:MiraTelemetryFrame,id:string,receivedAt:number,sequence:number):Satellite {
 const make=<T>(value:T,valid=true):Reading<T>=>({value,valid,measuredAt:receivedAt,receivedAt,sequence,satelliteId:id});
 const roll=number(frame.roll),pitch=number(frame.pitch),yaw=number(frame.yaw),raw=number(frame.battRaw),temp=number(frame.temp),pressure=number(frame.pressure),humidity=number(frame.humidity);
 const v=raw===null?null:raw/1023*6.6;
 return {id,role:'A',firmware:'legacy / 미보고',uptimeMs:0,sequence,measuredAt:receivedAt,receivedAt,clockSynced:false,valid:true,
 attitude:roll!==null&&pitch!==null&&yaw!==null?make({roll,pitch,yaw,calibrated:frame.calStatus==='NORMAL'}):null,
 battery:v===null?null:make({voltage:v,percent:Math.max(0,Math.min(100,(v-3)/1.2*100))}),
 environment:temp===null||pressure===null?null:make({temperature:temp,pressure,humidity,sensor:humidity===null?'BMP280':'BME280'}),
 cds:null,distance:null,spectrum:null,camera:{state:'idle'},missionStage:'미보고'};
}
export function legacyNetwork(health:MiraHealthData|null|undefined,now:number):Network|null {if(!health||typeof health.ap_active!=='boolean'||typeof health.ap_clients!=='number'||!health.receivedAt||now-health.receivedAt>=3000)return null;return {staIp:health.wifi_connected&&health.ip?health.ip:null,apActive:health.ap_active,apClients:health.ap_clients,reportedAt:health.receivedAt};}
// The extended wire contract is a proposal; legacy firmware keeps its existing adapter.
function parseSatellite(raw:unknown,receivedAt:number):Satellite|null {
 if(!record(raw)||!['A','B'].includes(String(raw.role))||typeof raw.id!=='string'||!raw.id||!finite(raw.sequence)||!Number.isInteger(raw.sequence)||raw.sequence<0||!finite(raw.measuredAt)||typeof raw.valid!=='boolean')return null;
 const role=raw.role as Role,id=raw.id,sequence=raw.sequence;
 const read=<T>(key:string,check:(v:Record<string,unknown>)=>boolean):Reading<T>|null=>{
  const r=raw[key];if(r===null||r===undefined)return null;if(!record(r)||!record(r.value)||typeof r.valid!=='boolean'||!finite(r.measuredAt)||!check(r.value))return null;
  return {value:r.value as T,valid:r.valid&&raw.valid===true,measuredAt:r.measuredAt,deviceTime:finite(r.deviceTime)?r.deviceTime:undefined,receivedAt,sequence,satelliteId:id};
 };
 const sat:Satellite={id,role,sequence,measuredAt:raw.measuredAt,receivedAt,valid:raw.valid,firmware:typeof raw.firmware==='string'?raw.firmware:'unknown',uptimeMs:finite(raw.uptimeMs)?raw.uptimeMs:0,clockSynced:raw.clockSynced===true,attitude:null,battery:null,environment:null,distance:null,cds:null,spectrum:null,camera:{state:'idle'},missionStage:typeof raw.missionStage==='string'?raw.missionStage:'unknown'};
 sat.attitude=read('attitude',v=>['roll','pitch','yaw'].every(k=>finite(v[k]))&&typeof v.calibrated==='boolean'&&(v.quaternion===undefined||(Array.isArray(v.quaternion)&&v.quaternion.length===4&&v.quaternion.every(finite)&&Math.hypot(...v.quaternion)>.001)));
 sat.battery=read('battery',v=>finite(v.voltage)&&finite(v.percent)&&v.percent>=0&&v.percent<=100);
 sat.environment=read('environment',v=>finite(v.temperature)&&finite(v.pressure)&&(v.humidity===null||finite(v.humidity))&&['BME280','BMP280'].includes(String(v.sensor)));
 if(sat.environment?.value.sensor==='BMP280')sat.environment.value.humidity=null;
 sat.spectrum=read('spectrum',v=>Array.isArray(v.bands)&&v.bands.length===8&&v.bands.every(x=>finite(x)&&x>=0)&&finite(v.clear)&&finite(v.nir)&&finite(v.gain)&&v.gain>0&&finite(v.integrationMs)&&v.integrationMs>0&&typeof v.saturated==='boolean'&&typeof v.source==='string'&&(v.flickerHz===null||finite(v.flickerHz))&&typeof v.flickerValid==='boolean');
 for(const key of ['distance','cds'] as const){const r=raw[key];if(record(r)&&typeof r.valid==='boolean'&&finite(r.measuredAt)){
  if(key==='distance'&&finite(r.value)&&r.value>=0)sat.distance={value:r.value,valid:r.valid&&raw.valid===true,measuredAt:r.measuredAt,receivedAt,sequence,satelliteId:id};
  if(key==='cds'&&Array.isArray(r.value)&&r.value.length===4&&r.value.every(v=>finite(v)&&v>=0&&v<=100))sat.cds={value:r.value as number[],valid:r.valid&&raw.valid===true,measuredAt:r.measuredAt,receivedAt,sequence,satelliteId:id};
 }}
 if(record(raw.camera)&&['idle','capturing','ready','error'].includes(String(raw.camera.state)))sat.camera={state:raw.camera.state as Satellite['camera']['state'],capturedAt:finite(raw.camera.capturedAt)?raw.camera.capturedAt:undefined,fileId:typeof raw.camera.fileId==='string'?raw.camera.fileId:undefined};
 return sat;
}
export function ingest(s:Snapshot,input:unknown,expectedA:string,expectedB:string,verifiedImageUrl?:string):boolean {
 if(!record(input)||input.version!==1)return false;
 if(input.type==='telemetry'){
  const sat=parseSatellite(input.satellite,s.now);if(!sat)return false;
  if(sat.id!==(sat.role==='A'?expectedA:expectedB))return false;
  const previous=s[sat.role];if(previous&&sat.sequence<=previous.sequence&&sat.uptimeMs>=previous.uptimeMs)return false;
  if(sat.role==='B'&&!['connecting','receiving','stale'].includes(s.link))return false;
  s[sat.role]=sat;s.history.push({time:s.now,role:sat.role,satellite:structuredClone(sat)});s.connected=true;
  if(sat.role==='B'&&sat.valid){s.link='receiving';}return true;
 }
 if(input.type==='status'){
  const net=input.network;if(record(net)&&(net.staIp===null||typeof net.staIp==='string')&&typeof net.apActive==='boolean'&&finite(net.apClients))s.network={staIp:net.staIp,apActive:net.apActive,apClients:net.apClients,reportedAt:s.now};
  const ble=input.ble;if(record(ble)&&['idle','scanning','blocked','confirm','connecting','receiving','stale','timeout','disconnected'].includes(String(ble.state))){
   if(ble.peerId!==expectedB&&['connecting','receiving','stale'].includes(String(ble.state)))return false;
   const reported=ble.state as Snapshot['link'];if(reported==='connecting'&&s.link!=='connecting')s.linkEpoch=s.now;
   if(['disconnected','timeout'].includes(reported))s.linkEpoch=s.now;s.link=reported==='receiving'&&(!s.B||s.B.receivedAt<s.linkEpoch)?'connecting':reported;
   s.confirmed=ble.confirmed===true;s.rssi=finite(ble.rssi)?ble.rssi:null;
  }return true;
 }
 if(input.type==='ack'&&typeof input.commandId==='string'&&['ack','complete','failed'].includes(String(input.status))){const pending=s.commands.find(c=>c.id===input.commandId);if(!pending)return false;if(input.status==='complete'&&pending.action==='capture'){commandUpdate(s,pending.id,'ack','장치 촬영 완료 보고 · 이미지 검증 대기');return true;}if(input.status==='complete'&&pending?.action==='attitude.zero'&&s.A?.attitude&&s.B?.attitude){s.commonZero={A:{...s.A.attitude.value},B:{...s.B.attitude.value},quaternionA:s.A.attitude.value.quaternion,quaternionB:s.B.attitude.value.quaternion,at:s.now};}commandUpdate(s,input.commandId,input.status as Command['status'],typeof input.message==='string'?input.message:String(input.status));return true;}
 if(input.type==='photo'&&typeof input.commandId==='string'&&typeof input.fileId==='string'&&finite(input.capturedAt)&&typeof input.url==='string'){
  if(!verifiedImageUrl)return false;const cmd=s.commands.find(c=>c.id===input.commandId&&c.action==='capture'&&c.target==='A');if(!cmd||['failed','timeout'].includes(cmd.status)||input.satelliteId!==expectedA)return false;
  if(!/^https?:\/\//.test(input.url))return false;
  if(!s.photos.some(p=>p.id===input.fileId))s.photos.unshift({id:input.fileId,satelliteId:expectedA,capturedAt:input.capturedAt,receivedAt:s.now,url:verifiedImageUrl,distance:finite(input.distance)?input.distance:null,simulation:false,resolution:s.stillResolution,missionRun:cmd.missionRun});
  s.photos=s.photos.slice(0,40);commandUpdate(s,cmd.id,'complete','사진 이미지 수신 및 검증 완료');if(s.A)s.A.camera={state:'ready',capturedAt:input.capturedAt,fileId:input.fileId};addEvent(s,'PHOTO','사진 파일 메타데이터 수신 · '+input.fileId);return true;
 }return false;
}
export class Esp32Transport {
 private ws:WebSocket|null=null;
 constructor(privateUrl:string,onMessage:(value:unknown)=>void,onState:(connected:boolean,error:string)=>void){
  try{const url=new URL(privateUrl);if(!['ws:','wss:'].includes(url.protocol))throw new Error('ws:// 또는 wss:// 주소가 필요합니다.');this.ws=new WebSocket(url);this.ws.onopen=()=>onState(true,'');this.ws.onmessage=e=>{try{onMessage(JSON.parse(e.data));}catch{onState(true,'JSON 메시지를 해석하지 못했습니다.');}};this.ws.onerror=()=>onState(false,'ESP32 WebSocket 연결 실패');this.ws.onclose=()=>onState(false,'ESP32 연결 종료 · 다시 연결을 선택하세요.');}catch(e){onState(false,e instanceof Error?e.message:'연결 실패');}
 }
 send(c:Command){if(this.ws?.readyState!==WebSocket.OPEN)throw new Error('ESP32 연결이 열리지 않았습니다.');this.ws.send(JSON.stringify({version:1,type:'command',commandId:c.id,action:c.action,target:c.target,args:c.args,requestedAt:c.requestedAt}));}
 close(){if(this.ws){this.ws.onclose=null;this.ws.onerror=null;this.ws.onmessage=null;this.ws.close();this.ws=null;}}
}
