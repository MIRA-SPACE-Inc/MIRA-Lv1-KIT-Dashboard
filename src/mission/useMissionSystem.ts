import {useEffect,useRef,useState} from 'react';
import type {MiraTelemetryFrame,MiraHealthData} from '../hooks/useMiraTelemetry';
import type {Snapshot,DemoControls,MissionId,Role} from './model';
import {age,fresh} from './model';
import {initialSnapshot,tick,configure,requestCommand,commandUpdate,addEvent,storeReference,startMission,stopMission} from './engine';
import {Esp32Transport,ingest,legacySatellite,legacyNetwork} from './transport';
export interface MissionInput {demo:boolean;data:MiraTelemetryFrame|null;receivedAt:number;device:string;health?:MiraHealthData|null;connection:string;capture:()=>Promise<void>;image:string}
export function useMissionSystem(input:MissionInput){
 const state=useRef<Snapshot>(initialSnapshot(input.demo?'demo':'live'));
 const [snapshot,setSnapshot]=useState<Snapshot>(()=>structuredClone(state.current));
 const live=useRef<Esp32Transport|null>(null),latest=useRef(input),sent=useRef(new Set<string>()),lastLegacy=useRef(0),lastImage=useRef('');latest.current=input;
 const urls=useRef(new Set<string>()),generation=useRef(0);
 const ids=useRef({A:'MIRA-A01',B:'MIRA-B02'}),extended=useRef(false);
 const lastPublished=useRef(0);
 const publish=()=>{lastPublished.current=Date.now();const s=state.current;setSnapshot({...structuredClone({...s,history:[]}),history:s.history.slice()});};
 useEffect(()=>{state.current=initialSnapshot(input.demo?'demo':'live');sent.current.clear();lastLegacy.current=0;extended.current=false;live.current?.close();live.current=null;publish();},[input.demo]);
 function sendUnsent(){const s=state.current;for(const c of s.commands){if(c.status!=='pending'||sent.current.has(c.id)||s.mode==='demo')continue;sent.current.add(c.id);
  if(extended.current){try{live.current?.send(c);if(!live.current)throw new Error('연결을 설정하세요.');}catch(e){commandUpdate(s,c.id,'failed',String(e));}}
  else if(c.action==='capture'){
   commandUpdate(s,c.id,'ack','기존 /capture HTTP 요청 전송 · 사진 응답 대기');
   void latest.current.capture().then(()=>{if(state.current===s)commandUpdate(s,c.id,'ack','기존 /capture 응답 완료 · 이미지 보관 검증 대기');publish();}).catch(e=>{commandUpdate(s,c.id,'failed',String(e));publish();});
  }else commandUpdate(s,c.id,'failed','현재 기존 펌웨어에는 이 명령이 없습니다. 확장 프로토콜을 연결하세요.');
 }}
 useEffect(()=>{const timer=setInterval(()=>{const s=state.current;s.now=Date.now();const p=latest.current;
  if(s.mode==='live'){
   if(!extended.current){s.connected=['LIVE','FALLBACK_HTTP'].includes(p.connection);if(p.data&&p.receivedAt!==lastLegacy.current){lastLegacy.current=p.receivedAt;const camera=s.A?.camera;s.A=legacySatellite(p.data,p.device||'MIRA-A01',p.receivedAt,(s.A?.sequence??0)+1);if(camera)s.A.camera=camera;s.history.push({time:p.receivedAt,role:'A',satellite:structuredClone(s.A)});}s.network=legacyNetwork(p.health,s.now);if(!s.connected)s.error='기존 ESP32 연결 실패 또는 연결 대기 · 자동 Demo 전환 없음';else s.error='';}
   if(s.B&&['receiving','stale'].includes(s.link)){if(age(s.B,s.now)>=5000)s.link='timeout';else if(age(s.B,s.now)>=3000)s.link='stale';}
   if(!extended.current&&p.image&&p.image!==lastImage.current){lastImage.current=p.image;const cmd=s.commands.find(c=>c.action==='capture'&&c.requestedAt>s.now-10000);if(cmd){const missionRun=cmd.missionRun;void fetch(p.image).then(r=>r.blob()).then(async blob=>{if(!blob.size||!blob.type.startsWith('image/'))throw new Error('이미지 응답이 아닙니다.');const bitmap=await createImageBitmap(blob);bitmap.close();if(state.current!==s)return;const url=URL.createObjectURL(blob);urls.current.add(url);s.photos.unshift({id:cmd.id,satelliteId:s.A?.id??p.device,capturedAt:s.now,receivedAt:s.now,distance:fresh(s.A?.distance,s.now)?s.A!.distance!.value:null,url,resolution:'장치 응답',simulation:false,missionRun});s.photos=s.photos.slice(0,40);if(s.A)s.A.camera={state:'ready',capturedAt:s.now,fileId:cmd.id};commandUpdate(s,cmd.id,'complete','이미지 수신 및 보관 검증 완료');addEvent(s,'PHOTO','기존 펌웨어 사진 수신 · 촬영 시각은 브라우저 수신 시각으로 대체');publish();}).catch(()=>{commandUpdate(s,cmd.id,'failed','사진 보관 실패');addEvent(s,'ERROR','사진 보관 실패');publish();});}}

  }
  tick(s,s.now);sendUnsent();if(Date.now()-lastPublished.current>=200)publish();},100);return()=>{clearInterval(timer);live.current?.close();generation.current++;for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();};},[]);
 function command(action:string,target:Role='A',args:Record<string,unknown>={}){const c=requestCommand(state.current,action,target,args);sendUnsent();publish();return c.id;}
 return {s:snapshot,configure:(c:Partial<DemoControls>)=>{configure(state.current,c);publish();},command,
 confirm:(value:boolean)=>{state.current.confirmed=value;publish();},
 reference:(kind:'reference'|'dark'|'white',role:Role='A')=>{storeReference(state.current,kind,role);publish();},clearReference:()=>{state.current.reference=null;publish();},
 start:(id:MissionId)=>{startMission(state.current,id);publish();},stop:()=>{stopMission(state.current);publish();},
 set:(changes:Partial<Pick<Snapshot,'previewOn'|'previewResolution'|'stillResolution'|'peerImageUrl'|'peerPreviewOn'>>)=>{Object.assign(state.current,changes);publish();},
 connect:(url:string,A:string,B:string)=>{if(state.current.mode==='demo')return;live.current?.close();const connectionGeneration=++generation.current;state.current.A=null;state.current.B=null;state.current.connected=false;state.current.link='idle';state.current.linkEpoch=Date.now();state.current.commonZero=null;state.current.reference=null;state.current.dark=null;state.current.white=null;state.current.error='연결 중';ids.current={A,B};extended.current=true;
  live.current=new Esp32Transport(url,value=>{const s=state.current;if(connectionGeneration!==generation.current)return;s.now=Date.now();
   if(value&&typeof value==='object'&&'type' in value&&value.type==='photo'&&'url' in value&&typeof value.url==='string'){
    const event=value as {url:string;commandId?:string};
    void (async()=>{try{const device=new URL(url),imageUrl=new URL(event.url);if(!['http:','https:'].includes(imageUrl.protocol)||imageUrl.host!==device.host)throw new Error('사진은 연결한 ESP32와 같은 호스트에서 수신해야 합니다.');const response=await fetch(imageUrl,{signal:AbortSignal.timeout(7000)});if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw new Error('유효한 이미지 응답이 아닙니다.');const blob=await response.blob();if(!blob.size)throw new Error('빈 이미지입니다.');const bitmap=await createImageBitmap(blob);bitmap.close();if(connectionGeneration!==generation.current)return;const image=URL.createObjectURL(blob);if(ingest(s,value,ids.current.A,ids.current.B,image)){urls.current.add(image);}else{URL.revokeObjectURL(image);addEvent(s,'REJECT','사진 ID·대상·명령 일치 실패');}publish();}catch(e){addEvent(s,'ERROR','사진 수신 실패: '+String(e));if(event.commandId)commandUpdate(s,event.commandId,'failed','이미지 수신 또는 디코딩 실패');publish();}})();return;
   }
   if(!ingest(s,value,ids.current.A,ids.current.B))addEvent(s,'REJECT','형식·ID·sequence 또는 연결 상태가 맞지 않는 프레임 제외');publish();},(connected,error)=>{if(connectionGeneration!==generation.current)return;state.current.connected=connected;state.current.error=error;if(!connected){state.current.link='disconnected';state.current.linkEpoch=Date.now();}publish();});publish();},

 legacy:()=>{generation.current++;live.current?.close();live.current=null;extended.current=false;state.current.A=null;state.current.B=null;state.current.link='idle';lastLegacy.current=0;publish();}
 };
}
export type MissionSystem=ReturnType<typeof useMissionSystem>;
