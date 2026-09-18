import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import ts from 'typescript';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-mission-'));
for(const file of ['model','engine','transport']){let code=ts.transpileModule(fs.readFileSync(`src/mission/${file}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;code=code.replace(/from '\.\/(model|engine)'/g,"from './$1.mjs'");fs.writeFileSync(path.join(temp,file+'.mjs'),code);}
const E=await import('file://'+path.join(temp,'engine.mjs'));
const M=await import('file://'+path.join(temp,'model.mjs'));
const T=await import('file://'+path.join(temp,'transport.mjs'));
const make=()=>{const s=E.initialSnapshot('demo',100000);E.tick(s,100000);return s;};
function step(s,ms){for(let i=0;i<ms;i+=100)E.tick(s,s.now+Math.min(100,ms-i));}
function connect(s){E.configure(s,{distance:.8,peer:'registered',packetLoss:false});step(s,1200);assert.equal(s.link,'confirm');s.confirmed=true;E.requestCommand(s,'ble.connect','B');step(s,1000);assert.equal(s.link,'receiving');assert.ok(M.peerFresh(s));}
{
 const s=make();E.configure(s,{distance:1});step(s,500);assert.equal(s.link,'idle');step(s,100);assert.equal(s.link,'scanning');step(s,500);assert.equal(s.link,'confirm');E.requestCommand(s,'ble.connect','B');step(s,500);assert.equal(s.commands[0].status,'failed');assert.equal(s.B,null);
 s.confirmed=true;E.requestCommand(s,'ble.connect','B');step(s,500);assert.equal(s.link,'connecting');assert.equal(s.B,null);step(s,500);assert.equal(s.link,'receiving');
 E.configure(s,{distance:1.21});step(s,1000);assert.equal(s.link,'receiving');step(s,100);assert.equal(s.link,'disconnected');const previous=s.B;assert.ok(previous);E.configure(s,{distance:.8});step(s,2900);assert.equal(s.link,'disconnected');step(s,1200);assert.equal(s.link,'confirm');assert.equal(M.peerFresh(s),false);
}
for(const peer of ['unregistered','wrong-group','wrong-service','wall']){const s=make();E.configure(s,{distance:.8,peer});step(s,4300);assert.equal(s.link,'blocked');assert.equal(s.B,null);}
for(const changes of [{distanceValid:false},{spectrumHold:true}]){const s=make();E.configure(s,{distance:.8,...changes});step(s,5000);assert.equal(s.link,'idle');}
{
 const s=make();connect(s);E.startMission(s,'recovery');E.configure(s,{packetLoss:true});step(s,3100);assert.equal(s.link,'stale');assert.equal(M.peerFresh(s),false);step(s,2000);assert.equal(s.link,'timeout');assert.ok(s.B);assert.equal(s.mission.sawTimeout,true);E.configure(s,{packetLoss:false});step(s,4200);assert.equal(s.link,'confirm');assert.equal(M.peerFresh(s),false);s.confirmed=true;E.requestCommand(s,'ble.connect','B');step(s,1200);assert.equal(s.mission.status,'success');
}
{
 const s=make();connect(s);E.startMission(s,'rendezvous');step(s,2900);assert.equal(s.mission.status,'running');step(s,200);assert.equal(s.mission.status,'success');
 E.startMission(s,'dock');E.configure(s,{distance:.25});step(s,2000);E.configure(s,{distanceValid:false});step(s,1500);assert.equal(s.mission.status,'running');E.configure(s,{distanceValid:true});step(s,3300);assert.equal(s.mission.status,'success');
 E.startMission(s,'dock');step(s,500);E.stopMission(s);step(s,4000);assert.equal(s.mission.status,'stopped');
}
{
 const s=make();E.startMission(s,'snapshot');E.configure(s,{distance:.4});step(s,1000);assert.equal(s.mission.status,'success');assert.equal(s.photos.length,1);step(s,5000);assert.equal(s.photos.length,1);
 const f=make();E.configure(f,{commandFault:'failed'});E.startMission(f,'snapshot');E.configure(f,{distance:.4});step(f,1000);assert.equal(f.mission.status,'failed');assert.equal(f.photos.length,0);
}
{
 const s=make();E.startMission(s,'spectral');E.storeReference(s,'reference');E.configure(s,{source:'led',gain:2});step(s,400);assert.equal(s.mission.status,'running');assert.match(M.spectralReason(s.A.spectrum,s.reference.reading,s.now),/불일치/);E.configure(s,{gain:1});step(s,300);assert.equal(s.mission.status,'success');step(s,4000);assert.match(M.spectralReason(s.A.spectrum,s.reference.reading,s.now),/오래된/);
}
{
 const s=make();connect(s);E.startMission(s,'formation');step(s,4000);assert.equal(s.mission.status,'running');E.requestCommand(s,'attitude.zero');step(s,3500);assert.equal(s.mission.status,'success');
 E.startMission(s,'sun');E.configure(s,{sun:0});step(s,3400);assert.equal(s.mission.status,'success');
 E.startMission(s,'filter');E.configure(s,{source:'dark'});step(s,200);E.storeReference(s,'dark');E.configure(s,{source:'white'});step(s,200);E.storeReference(s,'white');E.configure(s,{source:'filter'});step(s,200);E.requestCommand(s,'capture');step(s,700);assert.equal(s.mission.status,'success');
}
{
 const s=make();E.configure(s,{commandFault:'timeout'});E.requestCommand(s,'capture');step(s,8100);assert.equal(s.commands[0].status,'timeout');assert.equal(s.photos.length,0);E.configure(s,{network:'ap-wait',sensor:'BMP280'});step(s,200);assert.equal(s.network.apActive,true);assert.equal(s.network.staIp,null);assert.equal(s.network.apClients,0);assert.equal(s.A.environment.value.humidity,null);
}
{
 const demo=make(),s=M.initialSnapshot('live',100000);const message={version:1,type:'telemetry',satellite:structuredClone(demo.A)};assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),true);assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),false);message.satellite.id='WRONG';assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),false);assert.equal(T.ingest(s,{version:1,type:'telemetry',satellite:{}},'MIRA-A01','MIRA-B02'),false);
}
{
 const demo=make(),s=M.initialSnapshot('live',100000);
 const invalid={version:1,type:'telemetry',satellite:{...structuredClone(demo.A),valid:false}};
 assert.equal(T.ingest(s,invalid,'MIRA-A01','MIRA-B02'),true);
 assert.equal(M.fresh(s.A.distance,s.now),false);assert.equal(M.fresh(s.A.attitude,s.now),false);
 E.startMission(s,'snapshot');const firstRun=s.mission.runId;const c=E.requestCommand(s,'capture');
 E.stopMission(s);s.now+=100;E.startMission(s,'filter');
 assert.equal(T.ingest(s,{version:1,type:'ack',commandId:c.id,status:'complete'},'MIRA-A01','MIRA-B02'),true);
 assert.equal(c.status,'ack');assert.equal(s.photos.length,0);
 const photo={version:1,type:'photo',commandId:c.id,satelliteId:'MIRA-A01',fileId:'test-photo',capturedAt:s.now,url:'http://device/photo.jpg'};
 assert.equal(T.ingest(s,photo,'MIRA-A01','MIRA-B02'),false);
 assert.equal(T.ingest(s,photo,'MIRA-A01','MIRA-B02','blob:verified'),true);
 assert.equal(c.status,'complete');assert.equal(s.photos[0].missionRun,firstRun);
}
console.log('PASS: BLE boundary/hysteresis/confirmation/registry/invalid/hold/stale/timeout/retry; all 8 missions; command failure/timeout; spectral mismatch/staleness; AP LEDs/BMP280; live ID/sequence validation');
