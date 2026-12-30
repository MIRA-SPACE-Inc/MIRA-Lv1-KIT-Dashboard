import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import ts from 'typescript';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-mission-'));
for(const file of ['model','engine','transport','firmware','export']){let code=ts.transpileModule(fs.readFileSync(`src/mission/${file}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;code=code.replace(/from '\.\/(model|engine|firmware)'/g,"from './$1.mjs'").replace(/from '\.\.\/lib\/session'/g,"from './session.mjs'").replace(/from '\.\.\/lib\/rawProtocol'/g,"from './rawProtocol.mjs'");fs.writeFileSync(path.join(temp,file+'.mjs'),code);}
{let code=ts.transpileModule(fs.readFileSync('src/lib/rawProtocol.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;fs.writeFileSync(path.join(temp,'rawProtocol.mjs'),code);}
{let code=ts.transpileModule(fs.readFileSync('src/lib/session.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;fs.writeFileSync(path.join(temp,'session.mjs'),code);}
{let code=ts.transpileModule(fs.readFileSync('src/lib/altitude.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;fs.writeFileSync(path.join(temp,'altitude.mjs'),code);}
{let code=ts.transpileModule(fs.readFileSync('src/lib/despike.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;fs.writeFileSync(path.join(temp,'despike.mjs'),code);}
{let code=ts.transpileModule(fs.readFileSync('src/lib/attitude.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;fs.writeFileSync(path.join(temp,'attitude.mjs'),code);}
const E=await import('file://'+path.join(temp,'engine.mjs'));
const M=await import('file://'+path.join(temp,'model.mjs'));
const T=await import('file://'+path.join(temp,'transport.mjs'));
// Live-path tests only: snapshots start empty and every value below is
// injected through the real transport ingest / engine tick, the same
// entry points device telemetry uses.
const reading=(value,now=100000)=>({value,valid:true,measuredAt:now,receivedAt:now,sequence:1,satelliteId:'MIRA-A01'});
const satellite=(now=100000,over={})=>({id:'MIRA-A01',role:'A',firmware:'test',uptimeMs:1000,sequence:1,measuredAt:now,receivedAt:now,clockSynced:true,valid:true,
 attitude:reading({roll:1,pitch:2,yaw:3,calibrated:true},now),
 battery:reading({voltage:3.9,percent:80},now),
 environment:reading({temperature:24,humidity:48,pressure:1013,sensor:'BME280'},now),
 distance:reading(.25,now),cds:reading([50,52,49,51],now),
 spectrum:reading({bands:[1,2,3,4,5,6,7,8],clear:36,nir:9,gain:1,integrationMs:10,saturated:false,source:'white',flickerHz:null,flickerValid:false},now),
 camera:{state:'idle'},missionStage:'test',...over});
function step(s,ms){for(let i=0;i<ms;i+=100){E.tick(s,s.now+Math.min(100,ms-i));if(s.A)for(const k of ['attitude','battery','environment','distance','cds','spectrum'])if(s.A[k])s.A[k].receivedAt=s.now;}}
{
 const s=M.initialSnapshot(100000);
 assert.equal(s.connected,false);assert.equal(s.A,null);assert.equal(s.B,null);assert.equal(s.link,'idle');
 const message={version:1,type:'telemetry',satellite:satellite()};
 assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),true);
 assert.equal(s.connected,true);assert.equal(s.A.id,'MIRA-A01');
 assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),false); // duplicate sequence
 message.satellite={...satellite(),sequence:2,id:'WRONG'};
 assert.equal(T.ingest(s,message,'MIRA-A01','MIRA-B02'),false); // wrong device id
 assert.equal(T.ingest(s,{version:1,type:'telemetry',satellite:{}},'MIRA-A01','MIRA-B02'),false);
}
{
 const s=M.initialSnapshot(100000);
 const invalid={version:1,type:'telemetry',satellite:{...satellite(),valid:false}};
 assert.equal(T.ingest(s,invalid,'MIRA-A01','MIRA-B02'),true);
 assert.equal(M.fresh(s.A.distance,s.now),false);assert.equal(M.fresh(s.A.attitude,s.now),false);
 E.startMission(s,'snapshot');const firstRun=s.mission.runId;const c=E.requestCommand(s,'capture');
 E.stopMission(s);s.now+=100;E.startMission(s,'filter');
 assert.equal(T.ingest(s,{version:1,type:'ack',commandId:c.id,status:'complete'},'MIRA-A01','MIRA-B02'),true);
 assert.equal(c.status,'ack');assert.equal(s.photos.length,0);
 const photo={version:1,type:'photo',commandId:c.id,satelliteId:'MIRA-A01',fileId:'test-photo',capturedAt:s.now,url:'http://device/photo.jpg'};
 assert.equal(T.ingest(s,photo,'MIRA-A01','MIRA-B02'),false); // unverified image rejected
 assert.equal(T.ingest(s,photo,'MIRA-A01','MIRA-B02','blob:verified'),true);
 assert.equal(c.status,'complete');assert.equal(s.photos[0].missionRun,firstRun);
}
{ // Command timeout: no device response within 8 s.
 const s=M.initialSnapshot(100000);const c=E.requestCommand(s,'capture');
 step(s,7900);assert.equal(c.status,'pending');
 step(s,200);assert.equal(c.status,'timeout');assert.equal(s.photos.length,0);
}
{ // Dock + sun missions pass only on fresh injected readings held 3 s.
 const s=M.initialSnapshot(100000);
 assert.equal(T.ingest(s,{version:1,type:'telemetry',satellite:satellite()},'MIRA-A01','MIRA-B02'),true);
 E.startMission(s,'dock');step(s,2900);assert.equal(s.mission.status,'running');
 step(s,200);assert.equal(s.mission.status,'success');
 E.startMission(s,'sun');step(s,3100);assert.equal(s.mission.status,'success');
 E.startMission(s,'dock');s.A.distance.valid=false;step(s,3500);
 assert.equal(s.mission.status,'running'); // invalid distance never passes
 E.stopMission(s);assert.equal(s.mission.status,'stopped');
}
{ // Spectral reference comparison on injected spectrum readings.
 const s=M.initialSnapshot(100000);
 assert.equal(T.ingest(s,{version:1,type:'telemetry',satellite:satellite()},'MIRA-A01','MIRA-B02'),true);
 E.startMission(s,'spectral');E.storeReference(s,'reference');
 s.A.spectrum.value={...s.A.spectrum.value,source:'led',gain:2};
 step(s,100);assert.equal(s.mission.status,'running');
 assert.match(M.spectralReason(s.A.spectrum,s.reference.reading,s.now),/불일치/);
 s.A.spectrum.value={...s.A.spectrum.value,gain:1};
 step(s,100);assert.equal(s.mission.status,'success');
}
{ // Hold-last-value: a sample missing a sensor keeps the previous value
  // on screen (valid:false so ACK/ERR timing is unchanged), null fields
  // inside a present reading are filled, and a new value replaces it.
  const reading=(value,valid=true,receivedAt=1000)=>({value,valid,measuredAt:receivedAt,receivedAt,sequence:1,satelliteId:'A'});
  const prev={battery:reading({voltage:3.9,percent:80,solarCurrent:.19}),environment:reading({temperature:24,humidity:48,pressure:1013,sensor:'BME280'}),distance:reading(2),cds:null,attitude:null,spectrum:null,color:null,rtcTempC:25};
  const next={battery:reading({voltage:3.88,percent:null,solarCurrent:null},true,1200),environment:null,distance:null,cds:null,attitude:null,spectrum:null,color:null,rtcTempC:null};
  M.holdLastValues(next,prev);
  assert.equal(next.battery.value.voltage,3.88); // new value wins
  assert.equal(next.battery.value.percent,80); // null field held
  assert.equal(next.battery.value.solarCurrent,.19);
  assert.equal(next.environment.value.temperature,24); // whole reading held
  assert.equal(next.environment.valid,false); // but not fresh: ERR after 1 s
  assert.equal(next.environment.receivedAt,1000);
  assert.equal(M.fresh(next.environment,1100),false);
  assert.equal(next.distance.value,2);
  assert.equal(next.rtcTempC,25);
  const freshNext={battery:reading({voltage:4.0,percent:90},true,1400),environment:reading({temperature:25,humidity:40,pressure:1010,sensor:'BME280'},true,1400)};
  M.holdLastValues(freshNext,next);
  assert.equal(freshNext.environment.value.temperature,25); // replaced by new value
  assert.equal(freshNext.environment.valid,true);
}
{ // Despike (display only): one-sample spikes vanish, a real step is
  // followed at full magnitude after one sample, null gaps stay null.
  const D=await import('file://'+path.join(temp,'despike.mjs'));
  assert.deepEqual(D.median3Series([3.9,3.9,3.4,3.9,3.9]),[3.9,3.9,3.9,3.9,3.9]); // battery sag spike
  assert.deepEqual(D.median3Series([0.3,0.3,1.7,0.3,0.3]),[0.3,0.3,0.3,0.3,0.3]); // TOF multipath spike
  assert.deepEqual(D.median3Series([50,50,90,90,90]),[50,50,90,90,90]); // real step: 1-sample delay, full size
  assert.deepEqual(D.median3Series([50,null,52,51]),[50,null,52,51]); // gap preserved, neighbours untouched
  assert.equal(D.recentMedian([80,79,40],v=>v),79); // newest is the spike: median wins
  assert.equal(D.recentMedian([80,40,40],v=>v),40); // sustained change shows
  assert.equal(D.recentMedian([null,77],v=>v),77); // first readings show immediately
  assert.equal(D.recentMedian([],v=>v),null);
}
console.log('PASS: despike median-of-3 (spike removed, step followed, gaps kept); hold-last-value display merge; live transport ingest ID/sequence/invalid/photo verification; command timeout; dock/sun/spectral missions on fresh readings');
{
 const F=await import('file://'+path.join(temp,'firmware.mjs'));
 assert.equal(F.FIRMWARE_POLL_MS,100); // pre-split single-loop cadence, kept as a named constant only
 assert.equal(F.FIRMWARE_SAMPLE_MS,200); // raw T publish cadence (5 Hz)
 assert.equal(F.ATTITUDE_POLL_MS,50); // raw A attitude poll every 50 ms (20 Hz, ESP32 load)
 assert.equal(F.TELEMETRY_POLL_MS,200); // full telemetry poll matches the 200 ms publish cadence
 assert.equal(F.RAW_LINE_DISPLAY_MS,1000); // raw line terminal appends once a second
 assert.equal(F.DISPLAY_CAMERA_MODEL,'OV2640');
 const sample={schema:'mira.cam-v1.sample',sequence:42,uptime_ms:123456,
  environment:{temperature_c:24.5,humidity_pct:40.1,pressure_hpa:1013.2},
  imu:{accel_g:[0,0,1],gyro_dps:[0,0,0],mag_counts:[100,0,0]},
  rtc:{status:'ok',local_time:'2026-12-11T22:00:00',clock_synced:false},
  power:{battery_v:3.9,load_a:0.35,bus_power_w:1.365,shunt_ohms:0.1,shunt_mv:35},
  cds_v:[1,2,3,4],
  color:{chip_id:68,model:'TCS34725',clear:1000,red:500,green:600,blue:400,gain:4,gain_code:1,integration_ms:24,integration_cycles:10,atime:246,saturation_limit:10240,signal_level_pct:9.8,clear_per_ms:41.7,normalized_clear:10.4,near_saturation:false,saturated:false,saturated_channels:[],name:'green',white_calibrated:false,preview_rgb:[170,204,136],config_applied:true,config_persisted:false,config_applied_uptime_ms:1000,samples_valid:120,samples_invalid:2,samples_saturated:1,i2c_errors:0,last_rgbc:[1000,500,600,400],last_sample_uptime_ms:123000,last_attempt_uptime_ms:123000},
  optical_status:{rgb_led_interval_ms:200,rgb_led:'applied',rgb_led_pwm:[255,170,190],tcs34725:'ok',ack_0x52:true,distance:'ok',led_ctl:'on',led_ctl_gpio:15,rgb_led_mode:'manual',rgb_led_manual_rgb:[255,0,0],rgb_led_blank_for_sample:true,tx:{active:false,result:'completed',symbols_sent:5,total:5,symbol_ms:100,started_uptime_ms:120000,last_duration_ms:512}},
  front_distance_raw_mm:450,front_distance_mm:450,
  white_calibration:{status:'idle',request_id:0,collected:0,target:10,stored:false,applied:false,white_rgb:[0,0,0]},
  led_white_balance:{green:170,blue:190},
  camera_ready:true,camera_model:'OV3660',camera_enabled:true,
  ap_ready:true,ap_clients:1,
  sensor_bus_enabled:true,sensor_bus_ready:true,sensor_bus_status:'ok',sensor_bus_scan_attempt:1,sensor_bus_sda:13,sensor_bus_scl:14,sensor_bus_ack:[104,105,118,68,82,41,72,65,50],
  ble_bridge:{enabled:false},
  status_led:{status:'ok',red:false,green:true,blue:true},
  satellite_ble:{ready:true,name:'MIRA-A01',collector:true,peer_count:0,peers:[]}};
 const now=200000;
 const sat=F.v1Satellite(sample,now);
 assert.ok(sat);
 assert.equal(sat.id,'MIRA-A01');
 assert.equal(sat.sequence,42);
 assert.equal(sat.environment.value.temperature,24.5);
 assert.equal(sat.environment.value.humidity,40.1);
 assert.equal(sat.environment.value.pressure,1013.2);
 assert.equal(sat.battery.value.voltage,3.9);
 assert.equal(sat.battery.value.percent,null); // BATTERY_LEVEL_V is all zeros: no level calibration
 assert.equal(sat.battery.value.loadCurrent,0.35); // INA226 measured load current
 assert.equal(sat.distance.value,0.45);
 assert.equal(sat.cds.value.length,4);
 assert.ok(Math.abs(sat.cds.value[0]-24.4140625)<1e-9); // CdS volts -> 0-100 relative, not lux
 assert.equal(sat.spectrum,null); // firmware sends no spectrum (AS7341) data
 assert.equal(sat.attitude,null); // firmware sends raw IMU only, no roll/pitch/yaw
 assert.equal(sat.cameraModel,'OV3660'); // firmware model; display label stays OV2640
 assert.equal(sat.rtc.status,'ok');
 assert.equal(sat.rtc.localTime,'2026-12-11T22:00:00');
 assert.equal(sat.clockSynced,false); // sample clock_synced is false
 assert.equal(F.v1Satellite({...structuredClone(sample),rtc:{status:'ok',local_time:'2026-12-11T22:00:00',clock_synced:true}},now).clockSynced,true); // POST /api/v1/rtc sets clock_synced
 assert.equal(sat.color.value.red,500);
 assert.equal(sat.color.value.model,'TCS34725'); // firmware chip model string (0x44)
 assert.equal(sat.color.value.chipId,68); // TCS34725 ID 0x44
 assert.equal(sat.color.value.name,'green');
 assert.equal(sat.color.value.gain,4);
 assert.equal(sat.color.value.integrationMs,24);
 assert.deepEqual(sat.color.value.previewRgb,[170,204,136]);
 assert.equal(sat.opticalStatus.ledCtl,'on'); // LED_CTL (GPIO15) illumination state
 assert.equal(sat.opticalStatus.ledCtlGpio,15);
 assert.deepEqual(sat.opticalStatus.rgbLedPwm,[255,170,190]); // LP5569 D7/D8 PWM
 assert.equal(sat.opticalStatus.rgbLed,'applied');
 assert.equal(sat.color.value.saturationLimit,10240); // VLOP readback fields
 assert.equal(sat.color.value.signalLevelPct,9.8);
 assert.equal(sat.vlop.samplesValid,120);
 assert.deepEqual(sat.vlop.lastRgbc,[1000,500,600,400]);
 assert.equal(sat.opticalStatus.rgbLedMode,'manual');
 assert.equal(sat.opticalStatus.tx.result,'completed');
 // TX-paused sample: no fresh RGBC, meta + last_rgbc still mapped
 const paused=F.v1Satellite({...structuredClone(sample),
   color:{chip_id:68,model:'TCS34725',gain:4,integration_ms:24,saturation_limit:10240,
     config_applied:true,config_applied_uptime_ms:1000,samples_valid:121,samples_invalid:2,
     samples_saturated:1,i2c_errors:0,last_rgbc:[1000,500,600,400],last_sample_uptime_ms:123000},
   optical_status:{...structuredClone(sample.optical_status),tcs34725:'tx_paused',rgb_led_mode:'tx',
     tx:{active:true,result:'running',symbols_sent:2,total:5,symbol_ms:100,started_uptime_ms:124000}}},now);
 assert.equal(paused.color,undefined); // no fresh RGBC during TX
 assert.equal(paused.vlop.samplesValid,121);
 assert.deepEqual(paused.vlop.lastRgbc,[1000,500,600,400]);
 assert.equal(paused.opticalStatus.tx.active,true);
 assert.equal(sat.opticalStatus.tcs34725,'ok');
 assert.deepEqual(sat.imu.accelG,[0,0,1]);
 assert.equal(sat.imuStatus,'ok'); // IMU payload present (old firmware: derived)
 // Firmware AHRS (Mahony 9-axis @ 100 Hz): filtered quaternion, corrected
 // gyro and filter status are parsed when present, rejected when invalid,
 // and absent on old firmware (dashboard falls back to raw computation).
 const ahrsSample=structuredClone(sample);
 ahrsSample.imu={...ahrsSample.imu,quat_xyzw:[0,0,0.5,0.8660254],gyro_dps_corr:[0.1,-0.2,0.05],ahrs:{filter:'mahony-9axis',rate_hz:100,kp:7.5,ki:1.7,gyro_bias_dps:[1.5,-0.5,0.25],accel_bias_g:[0.01,0,0],mag_offset_counts:[10,-20,5],mag_calibrated:false,still:true,ready:true}};
 const ahrsSat=F.v1Satellite(ahrsSample,now);
 assert.ok(ahrsSat.imu.quatXyzw.every((v,i)=>Math.abs(v-[0,0,0.5,0.8660254][i])<1e-6)); // unit norm passes through
 assert.deepEqual(ahrsSat.imu.gyroDpsCorr,[0.1,-0.2,0.05]); // bias-corrected gyro for dead reckoning
 assert.equal(ahrsSat.ahrs.filter,'mahony-9axis');
 assert.equal(ahrsSat.ahrs.rateHz,100);
 assert.equal(ahrsSat.ahrs.kp,7.5);
 assert.deepEqual(ahrsSat.ahrs.gyroBiasDps,[1.5,-0.5,0.25]);
 assert.equal(ahrsSat.ahrs.magCalibrated,false);
 assert.equal(ahrsSat.ahrs.still,true);
 const badQuat=structuredClone(sample);
 badQuat.imu={...badQuat.imu,quat_xyzw:[0,0,0,0]};
 assert.equal(F.v1Satellite(badQuat,now).imu.quatXyzw,undefined); // zero-norm quat rejected
 assert.equal(F.v1Satellite(sample,now).imu.quatXyzw,undefined); // old firmware: no quaternion
 assert.equal(F.v1Satellite(sample,now).ahrs,undefined); // old firmware: no filter status
 const noAck={...structuredClone(sample),imu:undefined,sensor_bus_ack:[104,118,68,82,41,72,65,50]};
 assert.equal(F.v1Satellite(noAck,now).imuStatus,'no_ack'); // 0x69 (105) missing from the bus scan
 const initFail={...structuredClone(sample),imu:undefined};
 assert.equal(F.v1Satellite(initFail,now).imuStatus,'init_failed'); // 105 ACKed but no imu payload
 const newFw={...structuredClone(sample),imu:undefined,imu_status:'no_ack'};
 assert.equal(F.v1Satellite(newFw,now).imuStatus,'no_ack'); // patched firmware reports its own status
 const wrongId={...structuredClone(sample),imu_status:'wrong_id'};
 assert.equal(F.v1Satellite(wrongId,now).imuStatus,'init_failed'); // wrong_id folds into init_failed
 const readFail={...structuredClone(sample),imu_status:'read_failed'};
 assert.equal(F.v1Satellite(readFail,now).imuStatus,'init_failed');
 const noAckList={...structuredClone(sample),imu:undefined,sensor_bus_ack:undefined};
 assert.equal(F.v1Satellite(noAckList,now).imuStatus,null); // no ack list at all: unknown
 assert.equal(F.v1Satellite({schema:'mira.cam-v1.sample',sequence:0,uptime_ms:0},now),null);
 assert.equal(F.v1Satellite({schema:'other',sequence:1,uptime_ms:0},now),null);
 assert.equal(F.v1Satellite(null,now),null);
 const net=F.v1Network(sample,now);
 assert.equal(net.apActive,true);assert.equal(net.apClients,1);assert.equal(net.staIp,null);
 // BLE peer -> Satellite B (read-only telemetry; no attitude/CdS/spectrum)
 const peerSample={...sample,satellite_ble:{ready:true,name:'MIRA-A01',collector:true,peer_count:1,peers:[{address:'AA:BB:CC:DD:EE:FF',name:'MIRA-B02',connected:true,rssi_at_scan:-55,age_ms:1200,telemetry:{sequence:7,temperature_c:23,humidity_pct:41,pressure_hpa:1012,battery_v:3.8,distance_mm:800,rgb:[10,20,30],camera_ready:true}}]}};
 const sat2=F.v1Satellite(peerSample,now);
 assert.equal(sat2.satelliteBle.peers.length,1);
 const peer=F.v1PeerSatellite(peerSample,sat2.satelliteBle.peers[0],now);
 assert.ok(peer);assert.equal(peer.id,'MIRA-B02');assert.equal(peer.role,'B');
 assert.equal(peer.distance.value,0.8);assert.equal(peer.battery.value.voltage,3.8);
 assert.equal(peer.attitude,null);assert.equal(peer.cds,null);assert.equal(peer.spectrum,null);
 assert.equal(peer.valid,true);
 const stalePeer=F.v1PeerSatellite(peerSample,{...sat2.satelliteBle.peers[0],age_ms:9000},now);
 assert.equal(stalePeer.valid,false);
 assert.equal(sat2.satelliteBle.ready,true);
 assert.equal(sat2.satelliteBle.collector,true);
 assert.equal(sat2.satelliteBle.peerCount,1);
 // Raw T줄에는 위성 이름이 없다: 이름 없이 오면 특정 이름을 지어내지 않는다.
 const noName=F.v1Satellite({...structuredClone(sample),satellite_ble:{ready:true,name:null,collector:false,peer_count:0,peers:[]}},now);
 assert.equal(noName.id,'MIRA 위성');
 assert.equal(noName.satelliteBle.name,null);
 assert.equal(noName.satelliteBle.collector,false);
 // 구 펌웨어 형태(enabled)도 계속 읽는다.
 const legacyBle=F.v1Satellite({...structuredClone(sample),satellite_ble:{enabled:true,collector:true,peers:[]}},now);
 assert.equal(legacyBle.satelliteBle.ready,true);
 assert.equal(legacyBle.satelliteBle.name,null);
}
{
 const F=await import('file://'+path.join(temp,'firmware.mjs'));
 const now=200000;
 // Raw 프로토콜: 문서 샘플 T 줄 -> fetch 파싱 -> 내부 모델 매핑
 const T_LINE='T,42,123456,24.5,40.1,1013.2,0.012,-0.008,0.998,0.12,-0.05,0.03,0.02,-0.01,0.005,120,-45,210,0.01,-0.006,0.999,18.2,-6.8,31.5,0.0,0.0,0.0,1.0,31.25,1,1,100.0,36.4,7,0,0,2026,12,12,20,45,10,24.5,0,1,3.92,62.0,0.35,1.372,35.0,219,5.1,0.12,0.612,12.0,219,3.955,1,1.25,0.84,2.1,0.32,1200,500,600,400,4,24.0,0,1,128,153,102,0,68,42.5,0,,0,0,255,170,190,0,0,0,0,1,1,0,0,0,0,0,100,450,450,0,1,0,0,0,10,0,0,,,,170,190,0,1,1,1,2640,1,1,1,1,0,0,12,1,1,0,,,,,,,,,,,,,,,,,,,,,,,,';
 const textRes=body=>({status:200,ok:true,text:async()=>body,json:async()=>JSON.parse(body)});
 const fetched=await F.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(T_LINE));
 assert.equal(fetched.raw.sequence,42);
 // 구 펌웨어 149칸: 촬영 토큰 값 없음(null)
 assert.deepEqual(fetched.raw.cameraTokens,{remaining:null,total:null});
 assert.deepEqual(F.v1Satellite(fetched.sample,now).cameraTokens,{remaining:null,total:null});
 assert.equal(fetched.raw.safeMode,null); // 구 펌웨어 149칸: 안전 모드 값 없음
 assert.equal(F.v1Satellite(fetched.sample,now).safeMode,null);
 // 새 펌웨어 151칸: 150=남은 토큰, 151=전체 토큰
 const fetched151=await F.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(T_LINE+',3,10'));
 assert.deepEqual(fetched151.raw.cameraTokens,{remaining:3,total:10});
 assert.equal(fetched151.sample.camera_tokens_remaining,3);
 assert.equal(fetched151.sample.camera_tokens_total,10);
 assert.deepEqual(F.v1Satellite(fetched151.sample,now).cameraTokens,{remaining:3,total:10});
 assert.equal(fetched151.raw.safeMode,null); // 구 펌웨어 151칸: 안전 모드 값 없음
 assert.equal(fetched151.sample.safe_mode,null);
 // 새 펌웨어 152칸: 152=안전 모드 0/1
 const fetched152=await F.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(T_LINE+',3,10,1'));
 assert.equal(fetched152.raw.safeMode,true);
 assert.equal(fetched152.sample.safe_mode,true);
 const safeSat=F.v1Satellite(fetched152.sample,now);
 assert.equal(safeSat.safeMode,true);
 assert.equal(safeSat.temperatureC,24.5); // 온도 단독 값 (팝업용)
 assert.deepEqual(safeSat.imuDetail.magCounts,[120,-45,210]); // 지자기 원값 16-18
 assert.deepEqual(safeSat.imuDetail.magUtCorr,[18.2,-6.8,31.5]); // 지자기 보정 22-24
 const fetched152Off=await F.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(T_LINE+',3,10,0'));
 assert.equal(F.v1Satellite(fetched152Off.sample,now).safeMode,false);
 const fetchedSpent=await F.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(T_LINE+',0,10'));
 assert.deepEqual(F.v1Satellite(fetchedSpent.sample,now).cameraTokens,{remaining:0,total:10});
 assert.equal(fetched.raw.power.chargeStateCode,1);
 const rsat=F.v1Satellite(fetched.sample,now);
 assert.equal(rsat.battery.value.voltage,3.92); // 레일 전압 실측
 assert.equal(rsat.battery.value.percent,62); // 잔량 추정
 assert.equal(rsat.battery.value.solarCurrent,0.12); // 솔라 전류 실측
 assert.equal(rsat.battery.value.chargeStateCode,1); // 솔라 충전 중 (추정)
 assert.equal(rsat.battery.value.terminalVoltageEst,3.955);
 assert.equal(rsat.battery.value.mainInaType,219);
 assert.equal(rsat.builtinLed,false); // T 90번 칸
 assert.equal(rsat.color.value.name,'white'); // 색 이름 코드 1
 assert.equal(rsat.color.value.model,'TCS34725'); // 칩 ID 68
 assert.equal(rsat.opticalStatus.ledCtl,'on');
 assert.equal(rsat.rtc.localTime,'2026-12-12T20:45:10');
 assert.equal(rsat.clockSynced,true);
 assert.equal(rsat.imuStatus,'ok');
 assert.equal(rsat.i2cAckCount,12);
 assert.equal(rsat.imuDetail.magFieldUt,36.4);
 assert.equal(rsat.satelliteBle.peers.length,0);
 assert.equal(rsat.satelliteBle.ready,true); // T 123번 칸: 외장 모듈 준비됨
 assert.equal(rsat.satelliteBle.collector,true); // T 124번 칸: Client 쪽
 assert.equal(rsat.satelliteBle.peerCount,0); // T 125번 칸
 assert.equal(rsat.satelliteBle.name,null); // Raw에는 이름 없음 (ext status로만 옴)
 assert.equal(rsat.id,'MIRA 위성'); // 하드코딩 이름 없음
 // 빠른 자세 A 줄 + 내장 LED 명령
 const A_LINE='A,12345,123450,1,0,0,0.707107,0.707107,1.25,-0.5,45,0.01,-0.006,0.999,18.2,-6.8,31.5,1,0,1,100,0,0,7';
 const att=await F.fetchFirmwareAttitude('http://192.168.4.1',async()=>textRes(A_LINE));
 assert.equal(att.sequence,12345);
 assert.deepEqual(att.gyroDpsCorr,[1.25,-0.5,45]);
 assert.equal(att.calibFlags,7);
 const notReady=await F.fetchFirmwareAttitude('http://192.168.4.1',async()=>textRes('A,1,10,0,,,,,,,,,,,,,,,,,,,,'));
 assert.equal(notReady,null); // ready=0: 마지막 자세 유지
 let ledBody=null;
 const led=await F.requestFirmwareBuiltinLed('http://192.168.4.1',true,async(url,init)=>{ledBody=JSON.parse(init.body);assert.match(url,/\/led\/builtin$/);return {status:200,ok:true,json:async()=>({on:true,gpio:4})};});
 assert.deepEqual(ledBody,{on:true});
 assert.equal(led.on,true);assert.equal(led.gpio,4);
 // 사진 촬영: 성공 JPEG, 토큰 소진 403은 전용 오류로 구분, 그 외 403/503은 일반 실패
 const jpegRes=()=>({status:200,ok:true,headers:{get:()=>'image/jpeg'},blob:async()=>new Blob([new Uint8Array([255,216,255])],{type:'image/jpeg'})});
 const photo=await F.fetchFirmwarePhoto('http://192.168.4.1',async()=>jpegRes());
 assert.equal(photo.type,'image/jpeg');
 const spentRes=body=>async()=>({status:403,ok:false,text:async()=>body});
 await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',spentRes('{"error":"camera_tokens_exhausted"}')),
   e=>F.isCameraTokensExhaustedError(e)&&e.status===403&&e.code==='camera_tokens_exhausted');
 await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',spentRes('camera_tokens_exhausted')),
   e=>F.isCameraTokensExhaustedError(e));
 await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',spentRes('{"error":"forbidden"}')),
   e=>!F.isCameraTokensExhaustedError(e)&&e.status===403);
 await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',async()=>({status:503,ok:false,text:async()=>''})),
   e=>!F.isCameraTokensExhaustedError(e)&&e.status===503);
 // 토큰 재부여: POST /camera/tokens/refill, 응답 개수 파싱, 구 펌웨어 404 구분
 let refillUrl=null,refillInit=null;
 const refill=await F.requestFirmwareCameraTokenRefill('http://192.168.4.1',async(url,init)=>{refillUrl=url;refillInit=init;return {status:200,ok:true,json:async()=>({ok:true,camera_tokens_remaining:10,camera_tokens_total:10})};});
 assert.match(refillUrl,/\/camera\/tokens\/refill$/);assert.equal(refillInit.method,'POST');
 assert.deepEqual(refill,{remaining:10,total:10});
 await assert.rejects(F.requestFirmwareCameraTokenRefill('http://192.168.4.1',async()=>({status:404,ok:false,json:async()=>({})})),
   e=>e.name==='FirmwareEndpointMissingError');
}
console.log('PASS: firmware v1 sample mapping (environment/battery-measured-current/CdS/spectrum-null/attitude-null/RTC/colour/IMU/imuStatus), invalid-sample rejection, AP-only network, BLE peer to Satellite B');
{
 const A=await import('file://'+path.join(temp,'attitude.mjs'));
 // Sun direction from the four CdS faces [+X,-X,+Y,-Y]: 0° east, 90° south.
 assert.equal(A.sunAzimuthDeg([80,20,50,50]),0);
 assert.equal(A.sunAzimuthDeg([50,50,80,20]),90);
 assert.equal(A.sunAzimuthDeg([20,80,50,50]),180);
 assert.equal(A.sunAzimuthDeg([50,50,20,80]),270);
 assert.equal(A.sunAzimuthDeg([50,50,50,50]),null); // flat: no direction
 assert.equal(A.sunAzimuthDeg([5,4,6,5]),null); // too dark
 assert.equal(A.sunAzimuthDeg(null),null);
 // Attitude page shows live readings only: no invented CdS values.
 const pages=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
 assert.ok(!/cds\?\.\[\d\] \?\? (72|34|58|21)/.test(pages));
 assert.ok(pages.includes('sunAzimuthDeg('));
 console.log('PASS: CdS sun azimuth (E/S/W/N, flat/dark/null) and no invented CdS fallbacks on the attitude page');
}
{
 // POST /api/v1/color/led-ctl client (mock fetch, no satellite needed).
 const F2=await import('file://'+path.join(temp,'firmware.mjs'));
 const calls=[];
 const okFetch=async (url,init)=>{calls.push({url,init});return {status:200,ok:true,json:async()=>({led_ctl:'off',gpio:15})};};
 const res=await F2.requestFirmwareLedCtl('http://192.168.4.1',false,okFetch);
 assert.equal(res.ledCtl,'off');assert.equal(res.gpio,15);
 assert.equal(calls.length,1);
 assert.ok(String(calls[0].url).includes('/api/v1/color/led-ctl'));
 assert.equal(calls[0].init.method,'POST');
 assert.equal(JSON.parse(calls[0].init.body).on,false);
 assert.equal(calls[0].init.headers['X-Mira-Client'],'dashboard');
 const unauth=async ()=>({status:401,ok:false,json:async()=>({})});
 await assert.rejects(F2.requestFirmwareLedCtl('http://192.168.4.1',true,unauth),/세션이 만료/);
 const bad=async ()=>({status:400,ok:false,json:async()=>({error:'invalid_led_ctl'})});
 await assert.rejects(F2.requestFirmwareLedCtl('http://192.168.4.1',true,bad),/invalid_led_ctl/);
 console.log('PASS: colour LED_CTL client (POST /api/v1/color/led-ctl, session expiry, error detail)');
}
{
 // AHRS calibration client: POST /api/v1/calib/gyro, /calib/accel
 // (one face per call), /calib/mag (start/save/reset) and
 // GET /api/v1/calib/status (mock fetch, no satellite needed).
 const F3=await import('file://'+path.join(temp,'firmware.mjs'));
 assert.equal(F3.FIRMWARE_CALIBRATION_SUPPORTED,true);
 assert.deepEqual(F3.CALIB_FACES,['px','nx','py','ny','pz','nz']);
 const calls=[];
 const mkFetch=(status,body)=>async (url,init)=>{calls.push({url,init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 let res=await F3.requestFirmwareGyroCalibration('http://192.168.4.1',mkFetch(202,{job_id:7,status:'running'}));
 assert.equal(res.jobId,7);assert.equal(res.status,'running');
 assert.ok(String(calls[0].url).includes('/api/v1/calib/gyro'));
 assert.equal(calls[0].init.method,'POST');
 assert.equal(calls[0].init.body,'{}');
 assert.equal(calls[0].init.headers['X-Mira-Client'],'dashboard');
 calls.length=0;
 res=await F3.requestFirmwareAccelCalibration('http://192.168.4.1','pz',mkFetch(202,{job_id:8,face:'pz',status:'running'}));
 assert.equal(res.jobId,8);assert.equal(res.face,'pz');
 assert.ok(String(calls[0].url).includes('/api/v1/calib/accel'));
 assert.equal(JSON.parse(calls[0].init.body).face,'pz');
 calls.length=0;
 const mag=await F3.requestFirmwareMagCalibration('http://192.168.4.1','save',mkFetch(200,{action:'save',status:'done',mag_offset_counts:[10.5,-20.2,5.0],mag_scale:[1.001,0.998,1.002]}));
 assert.equal(mag.action,'save');assert.equal(mag.status,'done');
 assert.deepEqual(mag.magOffsetCounts,[10.5,-20.2,5.0]);assert.deepEqual(mag.magScale,[1.001,0.998,1.002]);
 assert.ok(String(calls[0].url).includes('/api/v1/calib/mag'));
 assert.equal(JSON.parse(calls[0].init.body).action,'save');
 calls.length=0;
 const st=await F3.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,{schema:'mira.cam-v1.calib',job_id:8,job:0,status:'face_done',still:true,fusion_rate_hz:99.8,gyro:{calibrated:true,bias_dps:[1.5,-0.5,0.25]},accel:{calibrated:false,faces_done:[false,false,false,false,true,false],offset_g:[0.01,0,0],scale:[1,1,1]},mag:{calibrated:false,collecting:true,span_counts:[300,250,280],offset_counts:[0,0,0],scale:[1,1,1],field_ut:42.5}}));
 assert.equal(st.jobId,8);assert.equal(st.status,'face_done');assert.equal(st.still,true);
 assert.equal(st.fusionRateHz,99.8);
 assert.equal(st.gyro.calibrated,true);assert.deepEqual(st.gyro.biasDps,[1.5,-0.5,0.25]);
 assert.deepEqual(st.accel.facesDone,[false,false,false,false,true,false]);
 assert.equal(st.mag.collecting,true);assert.deepEqual(st.mag.spanCounts,[300,250,280]);assert.equal(st.mag.fieldUt,42.5);
 assert.ok(String(calls[0].url).includes('/api/v1/calib/status'));
 await assert.rejects(F3.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,{schema:'wrong'})),/올바르지 않습니다/);
 await assert.rejects(F3.requestFirmwareGyroCalibration('http://192.168.4.1',mkFetch(404,{error:'not_found'})),/calib\/gyro/);
 await assert.rejects(F3.requestFirmwareAccelCalibration('http://192.168.4.1','px',mkFetch(409,{error:'calib_busy'})),/calib_busy/);
 await assert.rejects(F3.requestFirmwareMagCalibration('http://192.168.4.1','save',mkFetch(409,{error:'mag_span_too_small'})),/mag_span_too_small/);
 await assert.rejects(F3.requestFirmwareGyroCalibration('http://192.168.4.1',mkFetch(401,{})),/세션이 만료/);
 // The old single-path client is gone: no code calls /api/v1/calibrate.
 const fw=fs.readFileSync('src/mission/firmware.ts','utf8');
 assert.ok(!/firmwareFetch\(baseUrl, '\/calibrate'/.test(fw));
 assert.ok(fw.includes("'/calib/gyro'")&&fw.includes("'/calib/accel'")&&fw.includes("'/calib/mag'")&&fw.includes("'/calib/status'"));
 const pages=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
 // Calibration UI is the shared popup now: attitude page and system
 // settings both open CalibrationPopup; the inline block is gone.
 assert.ok(pages.includes('센서 보정 열기')&&pages.includes('보정 열기'));
 assert.equal(pages.split('<CalibrationPopup ').length-1,2);
 const popup=fs.readFileSync('src/mission/CalibrationPopup.tsx','utf8');
 assert.ok(popup.includes('CALIB_FACES')&&popup.includes("useState<CalibFace>('nz')"));
 assert.ok(popup.includes('자기계 수집 시작')&&popup.includes('자기계 보정 저장')&&popup.includes('자기계 보정 초기화'));
 assert.ok(popup.includes('흰색 보정 실행')&&popup.includes('오프셋 저장')&&popup.includes('가린 상태 캡처'));
 assert.ok(popup.includes('공장 보정 모듈')&&popup.includes('Escape'));
 console.log('PASS: AHRS calibration client (gyro/accel face/mag start-save-reset/status, 404/409/401, no /calibrate) and shared calibration popup UI');
}
{
 // ToF offset / CdS dark / white-reset clients + calib status
 // safe_mode/tof/cds fields (absent on old firmware -> null).
 const F4=await import('file://'+path.join(temp,'firmware.mjs'));
 const calls=[];
 const mkFetch=(status,body)=>async (url,init)=>{calls.push({url,init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 const tof=await F4.requestFirmwareTofCalibration('http://192.168.4.1','set',500,mkFetch(200,{action:'set',offset_mm:20,calibrated:true,raw_mm:480,reference_mm:500}));
 assert.equal(tof.offsetMm,20);assert.equal(tof.rawMm,480);assert.equal(tof.calibrated,true);
 assert.ok(String(calls[0].url).includes('/api/v1/calib/tof'));
 assert.deepEqual(JSON.parse(calls[0].init.body),{action:'set',reference_mm:500});
 calls.length=0;
 const cds=await F4.requestFirmwareCdsCalibration('http://192.168.4.1','capture',mkFetch(200,{action:'capture',dark_v:[0.01,0.02,0.03,0.04],calibrated:true}));
 assert.deepEqual(cds.darkV,[0.01,0.02,0.03,0.04]);assert.equal(cds.calibrated,true);
 assert.ok(String(calls[0].url).includes('/api/v1/calib/cds'));
 calls.length=0;
 await F4.requestFirmwareWhiteReset('http://192.168.4.1',mkFetch(200,{ok:true,stored:false}));
 assert.ok(String(calls[0].url).includes('/api/v1/color/white/reset'));
 await assert.rejects(F4.requestFirmwareTofCalibration('http://192.168.4.1','set',500,mkFetch(404,{error:'not_found'})),/calib\/tof/);
 await assert.rejects(F4.requestFirmwareCdsCalibration('http://192.168.4.1','capture',mkFetch(409,{error:'cds_no_reading'})),/cds_no_reading/);
 await assert.rejects(F4.requestFirmwareTofCalibration('http://192.168.4.1','set',500,mkFetch(409,{error:'safe_mode'})),/safe_mode/);
 const base={schema:'mira.cam-v1.calib',job_id:1,job:0,status:'idle',still:true,fusion_rate_hz:100,gyro:{calibrated:true,bias_dps:[0,0,0]},accel:{calibrated:true,faces_done:[true,true,true,true,true,true],offset_g:[0,0,0],scale:[1,1,1]},mag:{calibrated:true,collecting:false,span_counts:[300,300,300],offset_counts:[0,0,0],scale:[1,1,1],field_ut:40}};
 const stNew=await F4.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,{...base,safe_mode:true,tof:{offset_mm:20,calibrated:true},cds:{dark_v:[0.01,0.02,0.03,0.04],calibrated:true}}));
 assert.equal(stNew.safeMode,true);assert.deepEqual(stNew.tof,{offsetMm:20,calibrated:true});
 assert.deepEqual(stNew.cds.darkV,[0.01,0.02,0.03,0.04]);assert.equal(stNew.cds.calibrated,true);
 const stOld=await F4.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,base));
 assert.equal(stOld.safeMode,null);assert.equal(stOld.tof,null);assert.equal(stOld.cds,null);
 console.log('PASS: ToF/CdS/white-reset calibration clients and calib status safe_mode/tof/cds (old firmware null)');
}
{
 // External Bluetooth module (BoT-nLE523) status client:
 // GET /api/v1/ble/ext/status with name/role/state/peer_address/rssi,
 // and old firmware without those fields (must stay null, not break).
 const F4=await import('file://'+path.join(temp,'firmware.mjs'));
 const mkFetch=(status,body)=>async ()=>({status,ok:status>=200&&status<300,json:async()=>body});
 const ext=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:true,rx_bytes:128,tx_bytes:64,last_rx_text:'Hello MIRA!',baud:9600,name:'MIRA-A01',role:'client',state:'connected',connected:true,peer_address:'AA:BB:CC:DD:EE:FF',rssi:-57}));
 assert.equal(ext.name,'MIRA-A01'); // 광고 이름 = 위성 이름 (펌웨어가 보낸 값)
 assert.equal(ext.role,'client');
 assert.equal(ext.state,'connected');
 assert.equal(ext.peerAddress,'AA:BB:CC:DD:EE:FF');
 assert.equal(ext.rssi,-57);
 assert.equal(ext.ready,true);assert.equal(ext.connectedPinHigh,true);assert.equal(ext.connected,true);
 assert.equal(ext.rxBytes,128);assert.equal(ext.baud,9600);
 // No peer connected: peer fields null, name/role/state still shown.
 const noPeer=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,rx_bytes:0,tx_bytes:0,last_rx_text:'',baud:9600,name:'MIRA-A01',role:'server',state:'advertising',peer_address:null,rssi:null}));
 assert.equal(noPeer.name,'MIRA-A01');assert.equal(noPeer.role,'server');
 assert.equal(noPeer.state,'advertising');
 assert.equal(noPeer.peerAddress,null);assert.equal(noPeer.rssi,null);
 // Regression: STATE pin reads high (polarity unverified) but the
 // firmware link state says not connected. `connected` must stay
 // false so the dashboard shows 연결 안 됨 and keeps 연결하기 enabled;
 // deriving it from the pin blocked connecting entirely.
 const pinHighNoLink=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:true,connected:false,connect_requested:false,name:'MIRA-A01',role:'client',state:'scanning',peer_name:'MIRA-B01',peer_address:'5C:F2:86:40:00:02',rssi:-48}));
 assert.equal(pinHighNoLink.connectedPinHigh,true);
 assert.equal(pinHighNoLink.connected,false);
 const pinOnlyRow=F4.buildBlePeerRows([],{peerName:'MIRA-B01',peerAddress:'5C:F2:86:40:00:02',rssi:-48,rssiAgeMs:100,connected:false});
 assert.equal(pinOnlyRow[0].connected,false);
 // Old firmware: added fields absent -> nulls, existing fields intact.
 const oldFw=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,rx_bytes:3,tx_bytes:2,last_rx_text:'hi',baud:9600}));
 assert.equal(oldFw.name,null);assert.equal(oldFw.role,null);assert.equal(oldFw.state,null);
 assert.equal(oldFw.peerAddress,null);assert.equal(oldFw.rssi,null);
 assert.equal(oldFw.rxBytes,3);assert.equal(oldFw.lastRxText,'hi');
 // Blank/garbage added fields never reach the screen as values.
 const blank=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:false,ready:false,connected_pin_high:false,name:'  ',role:7,state:'',peer_address:'',rssi:'-57'}));
 assert.equal(blank.name,null);assert.equal(blank.role,null);assert.equal(blank.state,null);
 assert.equal(blank.peerAddress,null);assert.equal(blank.rssi,null);
 // Role switch fields: satellite_role/collector/desired_name/role_source.
 const roleSt=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,rx_bytes:0,tx_bytes:0,last_rx_text:'',baud:9600,name:'MIRA-A01',role:'C',state:'scanning',peer_address:null,rssi:null,satellite_role:'mother',collector:true,desired_name:'MIRA-A01',role_source:'nvs'}));
 assert.equal(roleSt.satelliteRole,'mother');assert.equal(roleSt.collector,true);
 assert.equal(roleSt.desiredName,'MIRA-A01');assert.equal(roleSt.roleSource,'nvs');
 const slaveSt=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,name:'MIRA-B01',role:'S',state:'advertising',satellite_role:'slave',collector:false,desired_name:'MIRA-B01',role_source:'default'}));
 assert.equal(slaveSt.satelliteRole,'slave');assert.equal(slaveSt.collector,false);
 assert.equal(slaveSt.desiredName,'MIRA-B01');assert.equal(slaveSt.roleSource,'default');
 // Old firmware: role fields absent -> nulls (card estimates from role/name).
 assert.equal(oldFw.satelliteRole,null);assert.equal(oldFw.collector,null);
 assert.equal(oldFw.desiredName,null);assert.equal(oldFw.roleSource,null);
 // Garbage role fields never reach the screen as values.
 const badRole=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,satellite_role:'boss',collector:'yes',desired_name:'  ',role_source:7}));
 assert.equal(badRole.satelliteRole,null);assert.equal(badRole.collector,null);
 assert.equal(badRole.desiredName,null);assert.equal(badRole.roleSource,null);
 // POST /api/v1/ble/ext/role {role,name}: body, answer parsing, name
 // omitted when blank, name trimmed to 8 chars, 404 on old firmware.
 const roleCalls=[];
 const mkRoleFetch=(status,body)=>async (url,init={})=>{roleCalls.push({url:String(url),init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 const applied=await F4.requestFirmwareExtBleRole('http://192.168.4.1','slave','MIRA-B01',mkRoleFetch(200,{ok:true,role:'slave',name:'MIRA-B01',collector:false}));
 assert.equal(applied.ok,true);assert.equal(applied.role,'slave');
 assert.equal(applied.name,'MIRA-B01');assert.equal(applied.collector,false);
 assert.ok(roleCalls[0].url.includes('/api/v1/ble/ext/role'));
 assert.equal(roleCalls[0].init.method,'POST');
 assert.deepEqual(JSON.parse(roleCalls[0].init.body),{role:'slave',name:'MIRA-B01'});
 assert.equal(roleCalls[0].init.headers['X-Mira-Client'],'dashboard');
 roleCalls.length=0;
 await F4.requestFirmwareExtBleRole('http://192.168.4.1','mother',undefined,mkRoleFetch(200,{ok:true,role:'mother',name:'MIRA-A01',collector:true}));
 assert.deepEqual(JSON.parse(roleCalls[0].init.body),{role:'mother'});
 roleCalls.length=0;
 await F4.requestFirmwareExtBleRole('http://192.168.4.1','mother','  MIRA-A012345  ',mkRoleFetch(200,{ok:true,role:'mother',name:'MIRA-A01',collector:true}));
 assert.deepEqual(JSON.parse(roleCalls[0].init.body),{role:'mother',name:'MIRA-A01'});
 await assert.rejects(F4.requestFirmwareExtBleRole('http://192.168.4.1','slave','MIRA-B01',mkRoleFetch(404,{error:'not_found'})),/ble\/ext\/role/);
 await assert.rejects(F4.requestFirmwareExtBleRole('http://192.168.4.1','slave','MIRA-B01',mkRoleFetch(401,{})),/세션이 만료/);
 await assert.rejects(F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(404,{error:'not_found'})),/ble\/ext\/status/);
 await assert.rejects(F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(401,{})),/세션이 만료/);
 // POST /api/v1/ble/ext/name {name}: name-only change (role untouched),
 // trimmed to 8 chars, answer parsing, 404 on old firmware, 401.
 const nameCalls=[];
 const mkNameFetch=(status,body)=>async (url,init={})=>{nameCalls.push({url:String(url),init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 const renamed=await F4.requestFirmwareExtBleName('http://192.168.4.1','  MIRA-B012345  ',mkNameFetch(200,{ok:true,name:'MIRA-B01',role:'slave',collector:false}));
 assert.equal(renamed.ok,true);assert.equal(renamed.name,'MIRA-B01');
 assert.equal(renamed.role,'slave');assert.equal(renamed.collector,false);
 assert.ok(nameCalls[0].url.includes('/api/v1/ble/ext/name'));
 assert.equal(nameCalls[0].init.method,'POST');
 assert.deepEqual(JSON.parse(nameCalls[0].init.body),{name:'MIRA-B01'}); // no role field: name only
 assert.equal(nameCalls[0].init.headers['X-Mira-Client'],'dashboard');
 await assert.rejects(F4.requestFirmwareExtBleName('http://192.168.4.1','MIRA-B01',mkNameFetch(404,{error:'not_found'})),/ble\/ext\/name/);
 await assert.rejects(F4.requestFirmwareExtBleName('http://192.168.4.1','MIRA-B01',mkNameFetch(401,{})),/세션이 만료/);
 // Manual connect fields: peer_name/rssi_age_ms/connect_requested/
 // module_address/satellite_id; peer_address may name the
 // not-yet-connected candidate while rssi stays null (never invented).

 // 상대 위성 중복 방지: raw 텔레메트리 슬롯(이름/주소 없음)과
 // ext-status 상대(실제 이름/주소)는 같은 위성이므로 한 줄로 합쳐야
 // 합니다. 주소 표기(콜론/대소문자)가 달라도, 상대가 둘일 때도 마찬가지.
 const rawSlot={address:'',name:'상대 위성 1',connected:true,rssi_at_scan:-55,age_ms:800,
  telemetry:{sequence:0,temperature_c:24,humidity_pct:40,pressure_hpa:1013,battery_v:3.9,distance_mm:450,rgb:[1,2,3],camera_ready:true}};
 const statusPeer={peerName:'MIRA-B01',peerAddress:'5C:F2:86:40:00:02',rssi:-48,rssiAgeMs:300,connected:true};
 const merged=F4.buildBlePeerRows([rawSlot],statusPeer);
 assert.equal(merged.length,1); // 하나의 위성이 두 개로 뜨면 안 됨
 assert.equal(merged[0].name,'MIRA-B01');
 assert.equal(merged[0].address,'5C:F2:86:40:00:02');
 assert.equal(merged[0].rssi,-48);assert.equal(merged[0].rssiIsScan,false);
 assert.equal(merged[0].telemetry.temperature_c,24); // 텔레메트리 유지
 assert.equal(merged[0].connected,true);
 const fmtDiff=F4.buildBlePeerRows(
  [{address:'5cf286400002',name:'MIRA-B01',connected:false,rssi_at_scan:-60,age_ms:1000}],statusPeer);
 assert.equal(fmtDiff.length,1); // 주소 표기만 다른 같은 상대
 const twoPeers=F4.buildBlePeerRows([rawSlot,
  {address:'AA:BB:CC:DD:EE:FF',name:'MIRA-C01',connected:false,rssi_at_scan:-70,age_ms:2000}],statusPeer);
 assert.equal(twoPeers.length,2); // 다른 상대는 따로 남음
 assert.equal(twoPeers[0].name,'MIRA-B01');assert.equal(twoPeers[1].name,'MIRA-C01');
 const statusOnly=F4.buildBlePeerRows([],statusPeer);
 assert.equal(statusOnly.length,1);assert.equal(statusOnly[0].name,'MIRA-B01');
 const dupTelemetry=F4.buildBlePeerRows([
  {address:'5C:F2:86:40:00:02',name:'MIRA-B01',connected:true,rssi_at_scan:-55,age_ms:800},
  {address:'5cf286400002',name:'MIRA-B01',connected:true,rssi_at_scan:-54,age_ms:700}],null);
 assert.equal(dupTelemetry.length,1);
 // 받은 문구/텔레메트리 분리: 구 펌웨어의 섞인 버퍼에서도 상대
 // 텍스트만 남기고 MIRA1 줄은 따로, 모듈 알림은 버립니다.
 const mixed=F4.splitBleRxText(
  '+CONNECTED[5C:F2:86:40:00:02]\r\nMIRA Launchpad BLE test\r\n'+
  'MIRA1,7,24.50,40.10,1013.2,3.920,450,128,153,102,1,MIRA-B01\r\n'+
  '+5CF286400002,-44,MIRA-B01\r\n안녕하세요\r\nMIRA1,8,24.60,,1013.1,3.910,451,1,2,3,1,MIRA-B01');
 assert.equal(mixed.text,'MIRA Launchpad BLE test\n안녕하세요');
 assert.equal(mixed.telemetry.split('\n').length,2);
 assert.ok(mixed.telemetry.startsWith('MIRA1,7,'));
 const glued=F4.splitBleRxText('helloMIRA1,9,24.0,,1013,3.9,450,1,2,3,1,MIRA-B01');
 assert.equal(glued.text,'hello');assert.ok(glued.telemetry.startsWith('MIRA1,9,'));
 assert.deepEqual(F4.splitBleRxText(''),{text:'',telemetry:''});
 // 새 펌웨어 필드: last_rx_telemetry_text 파싱, 구 펌웨어는 ''.
 const splitFw=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,
  {enabled:true,ready:true,connected_pin_high:true,last_rx_text:'hello',last_rx_telemetry_text:'MIRA1,1,24,,1013,3.9,450,1,2,3,1,MIRA-B01'}));
 assert.equal(splitFw.lastRxText,'hello');
 assert.ok(splitFw.lastRxTelemetryText.startsWith('MIRA1,1,'));
 assert.equal(oldFw.lastRxTelemetryText,'');
 const cand=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:false,name:'MIRA-A01',role:'client',state:'scanning',peer_address:'AA:BB:CC:DD:EE:FF',peer_name:'MIRA-B01',rssi:null,rssi_age_ms:null,connect_requested:true,module_address:'11:22:33:44:55:66',satellite_id:'MIRA-A01'}));
 assert.equal(cand.peerName,'MIRA-B01');assert.equal(cand.peerAddress,'AA:BB:CC:DD:EE:FF');
 assert.equal(cand.rssi,null);assert.equal(cand.rssiAgeMs,null);
 assert.equal(cand.connectRequested,true);
 assert.equal(cand.moduleAddress,'11:22:33:44:55:66');assert.equal(cand.satelliteId,'MIRA-A01');
 const aged=await F4.fetchFirmwareExtBleStatus('http://192.168.4.1',mkFetch(200,{enabled:true,ready:true,connected_pin_high:true,rssi:-70,rssi_age_ms:250,connect_requested:false}));
 assert.equal(aged.rssi,-70);assert.equal(aged.rssiAgeMs,250);assert.equal(aged.connectRequested,false);
 // Old firmware: manual-connect fields absent -> nulls, not breakage.
 assert.equal(oldFw.connected,null);assert.equal(oldFw.peerName,null);assert.equal(oldFw.rssiAgeMs,null);
 assert.equal(oldFw.connectRequested,null);assert.equal(oldFw.moduleAddress,null);
 assert.equal(oldFw.satelliteId,null);
 // POST /api/v1/ble/ext/connect|disconnect {}: manual link buttons,
 // 404 on old firmware (buttons disabled), 401 session expired.
 const linkCalls=[];
 const mkLinkFetch=(status,body)=>async (url,init={})=>{linkCalls.push({url:String(url),init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 const conn=await F4.requestFirmwareExtBleConnect('http://192.168.4.1',mkLinkFetch(200,{ok:true}));
 assert.equal(conn.ok,true);
 assert.ok(linkCalls[0].url.includes('/api/v1/ble/ext/connect'));
 assert.equal(linkCalls[0].init.method,'POST');
 assert.deepEqual(JSON.parse(linkCalls[0].init.body),{});
 linkCalls.length=0;
 const disc=await F4.requestFirmwareExtBleDisconnect('http://192.168.4.1',mkLinkFetch(200,{ok:true}));
 assert.equal(disc.ok,true);
 assert.ok(linkCalls[0].url.includes('/api/v1/ble/ext/disconnect'));
 assert.deepEqual(JSON.parse(linkCalls[0].init.body),{});
 await assert.rejects(F4.requestFirmwareExtBleConnect('http://192.168.4.1',mkLinkFetch(404,{error:'not_found'})),/ble\/ext\/connect/);
 await assert.rejects(F4.requestFirmwareExtBleDisconnect('http://192.168.4.1',mkLinkFetch(404,{error:'not_found'})),/ble\/ext\/disconnect/);
 await assert.rejects(F4.requestFirmwareExtBleConnect('http://192.168.4.1',mkLinkFetch(401,{})),/세션이 만료/);
 // Satellite Wi-Fi (AP) settings: GET /api/v1/system/ap
 // {ssid,source,password_set} and POST {ssid,password?} ->
 // {ok,ssid,restarting:true}; omitted/empty password keeps the
 // current one (field left out), 400 validation, 404 old firmware.
 const ap=await F4.fetchFirmwareApSettings('http://192.168.4.1',mkFetch(200,{ssid:'MIRA-SAT',source:'nvs',password_set:true}));
 assert.equal(ap.ssid,'MIRA-SAT');assert.equal(ap.source,'nvs');assert.equal(ap.passwordSet,true);
 const apDefault=await F4.fetchFirmwareApSettings('http://192.168.4.1',mkFetch(200,{ssid:'MIRA-SAT'}));
 assert.equal(apDefault.source,null);assert.equal(apDefault.passwordSet,null); // absent fields stay null
 await assert.rejects(F4.fetchFirmwareApSettings('http://192.168.4.1',mkFetch(200,{source:'nvs'})),/올바르지 않습니다/);
 await assert.rejects(F4.fetchFirmwareApSettings('http://192.168.4.1',mkFetch(404,{error:'not_found'})),/system\/ap/);
 await assert.rejects(F4.fetchFirmwareApSettings('http://192.168.4.1',mkFetch(401,{})),/세션이 만료/);
 const apCalls=[];
 const mkApFetch=(status,body)=>async (url,init={})=>{apCalls.push({url:String(url),init});return {status,ok:status>=200&&status<300,json:async()=>body};};
 const apApplied=await F4.requestFirmwareApSettings('http://192.168.4.1','  MIRA-SAT-2  ','wifi-pass-1',mkApFetch(200,{ok:true,ssid:'MIRA-SAT-2',restarting:true}));
 assert.equal(apApplied.ok,true);assert.equal(apApplied.ssid,'MIRA-SAT-2');assert.equal(apApplied.restarting,true);
 assert.ok(apCalls[0].url.includes('/api/v1/system/ap'));
 assert.equal(apCalls[0].init.method,'POST');
 assert.deepEqual(JSON.parse(apCalls[0].init.body),{ssid:'MIRA-SAT-2',password:'wifi-pass-1'});
 assert.equal(apCalls[0].init.headers['X-Mira-Client'],'dashboard');
 apCalls.length=0;
 await F4.requestFirmwareApSettings('http://192.168.4.1','MIRA-SAT-3',undefined,mkApFetch(200,{ok:true,ssid:'MIRA-SAT-3',restarting:true}));
 assert.deepEqual(JSON.parse(apCalls[0].init.body),{ssid:'MIRA-SAT-3'}); // password omitted = keep current
 apCalls.length=0;
 await F4.requestFirmwareApSettings('http://192.168.4.1','MIRA-SAT-3','',mkApFetch(200,{ok:true,ssid:'MIRA-SAT-3',restarting:true}));
 assert.deepEqual(JSON.parse(apCalls[0].init.body),{ssid:'MIRA-SAT-3'}); // empty password also keeps current
 await assert.rejects(F4.requestFirmwareApSettings('http://192.168.4.1','MIRA-SAT-3','short',mkApFetch(400,{error:'password_too_short'})),/password_too_short/);
 await assert.rejects(F4.requestFirmwareApSettings('http://192.168.4.1','MIRA-SAT-3',undefined,mkApFetch(404,{error:'not_found'})),/system\/ap/);
 await assert.rejects(F4.requestFirmwareApSettings('http://192.168.4.1','MIRA-SAT-3',undefined,mkApFetch(401,{})),/세션이 만료/);
 // 접근 · BLE page wording: external module only, no collector/built-in
 // BLE phrasing, camera simultaneous use is stated.
 const pages=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
 assert.ok(!pages.includes('수집기'));
 assert.ok(pages.includes('BoT-nLE523'));
 assert.ok(pages.includes('카메라와 동시에 사용할 수'));
 assert.ok(pages.includes('extBleRoleLabel')&&pages.includes('extBleStateLabel'));
 // Role switch UI: main/sub (메인/서브) segment toggle, current role,
 // no legacy default name suggestion (MIRA-A01/MIRA-B01 shared names
 // are gone; empty field = keep the per-satellite auto name, editable,
 // max 8 chars), apply flow with feedback, old-firmware estimate +
 // 404 note. The old 마더/슬레이브 wording is gone everywhere on
 // screen; only the wire values mother/slave remain.
 assert.ok(pages.includes('ext-ble-role-seg')&&pages.includes('aria-pressed'));
 assert.ok(pages.includes('메인 위성 (수집자)')&&pages.includes('서브 위성'));
 assert.ok(!pages.includes('마더')&&!pages.includes('슬레이브'));
 assert.ok(pages.includes('현재 역할')&&pages.includes('역할 적용')&&pages.includes('적용 중…'));
 assert.ok(!pages.includes("mother:'MIRA-A01'")&&!pages.includes('EXT_BLE_DEFAULT_NAMES'));
 assert.ok(pages.includes('maxLength={8}'));
 assert.ok(pages.includes('두 위성의 역할이 서로 달라야 연결됩니다'));
 assert.ok(pages.includes('재부팅해도 유지됩니다'));
 assert.ok(pages.includes('구 펌웨어라 역할 전환을 지원하지 않습니다'));
 assert.ok(pages.includes('extBleCurrentRole')&&pages.includes('requestFirmwareExtBleRole'));
 // Name-only apply is a separate button/form from role apply, shared
 // by the 접근 · BLE card and the 시스템 설정 Bluetooth card; both
 // places show the current name.
 assert.ok(pages.includes('ExtBleRoleNameControls')&&pages.includes('requestFirmwareExtBleName'));
 assert.ok(pages.includes('이름만 적용')&&pages.includes('이름을 적용했습니다'));
 assert.ok(pages.includes('구 펌웨어라 이름 변경을 지원하지 않습니다'));
 assert.ok(pages.includes('BleSettingsCard')&&pages.includes('블루투스 이름 · 역할')&&pages.includes('현재 이름'));
 // 시스템 설정 AP Wi-Fi card: current SSID, new name/password (empty
 // password keeps current), validation guidance (8+ chars, differs
 // from the dashboard password, letters/digits mix irrelevant),
 // confirm step before applying, reconnect guidance after success
 // (new Wi-Fi name, dashboard login, 192.168.4.1), old-firmware 404.
 assert.ok(pages.includes('ApSettingsCard')&&pages.includes('fetchFirmwareApSettings')&&pages.includes('requestFirmwareApSettings'));
 assert.ok(pages.includes('현재 와이파이 이름')&&pages.includes('새 와이파이 이름')&&pages.includes('새 와이파이 비밀번호'));
 assert.ok(pages.includes('비우면 기존 비밀번호 유지'));
 assert.ok(pages.includes('비밀번호는 8자리 이상이어야 하고, 대시보드 로그인 비밀번호와 달라야 합니다. 영문·숫자 조합은 상관없습니다.'));
 assert.ok(pages.includes('정말 적용할까요?')&&pages.includes('확인하고 적용'));
 assert.ok(pages.includes('새 와이파이 이름으로 다시 접속한 뒤 대시보드에 로그인해 주세요. 주소는 192.168.4.1입니다.'));
 assert.ok(pages.includes('구 펌웨어라 와이파이 설정을 지원하지 않습니다'));
 assert.ok(pages.includes('<BleSettingsCard apiBase={p.apiBase}/>')&&pages.includes('<ApSettingsCard apiBase={p.apiBase}/>'));
 const fw=fs.readFileSync('src/mission/firmware.ts','utf8');
 assert.ok(!fw.includes("'MIRA-A01'"));
 assert.ok(!fw.includes('마더')&&!fw.includes('슬레이브'));
 assert.ok(fw.includes("'/ble/ext/name'")&&fw.includes("'/system/ap'"));
 // i18n: renamed main/sub keys in all six catalogs, no 마더/슬레이브
 // keys or values left (completeness itself is check-i18n's job).
 for(const lang of ['english','fr','hi','ja','ru','zh']){
  const catalog=fs.readFileSync(`src/i18n/${lang}.json`,'utf8');
  assert.ok(!catalog.includes('마더')&&!catalog.includes('슬레이브'),lang);
  assert.ok(catalog.includes('메인 위성 (수집자)')&&catalog.includes('서브 위성'),lang);
  assert.ok(catalog.includes('이름만 적용')&&catalog.includes('위성 와이파이 (AP) 설정'),lang);
 }
 console.log('PASS: ext Bluetooth module (BoT-nLE523) status client (name/role/state/peer/rssi, satellite_role/collector/desired_name/role_source, no-peer nulls, old-firmware nulls, 404/401), role switch POST /ble/ext/role, name-only POST /ble/ext/name, AP settings GET/POST /system/ap (password omitted=keep, 400/404/401), 메인/서브 wording everywhere and settings-page Bluetooth/AP cards');
}

{ // 텔레메트리 보관: 최근 1분만, CSV/JSON도 최근 1분만
 const X=await import('file://'+path.join(temp,'export.mjs'));
 const now=1000000;
 const s=M.initialSnapshot(now);
 s.history=[{time:now-61000,role:'A',satellite:satellite(now-61000)},{time:now-59000,role:'A',satellite:satellite(now-59000)},{time:now,role:'A',satellite:satellite(now)}];
 assert.equal(X.recentHistory(s,now).length,2);
 E.tick(s,now+2000); // 59초 전 샘플도 1분 지나 삭제
 assert.equal(s.history.length,1);
 assert.equal(s.history[0].time,now);
 const hook=fs.readFileSync('src/hooks/useMiraTelemetry.ts','utf8');
 assert.ok(hook.includes('TELEMETRY_RETENTION_MS = 60000'));
 assert.ok(!/localStorage|sessionStorage|indexedDB/.test(hook.replace(/never localStorage\/sessionStorage\/IndexedDB/g,'')));
 console.log('PASS: camera token refill + 60s telemetry retention');
}

{ // Relative altitude: high-pressure day on a desk must read ~0 m,
  // not a constant negative (old sea-level 1013.25 reference bug).
  const A=await import('file://'+path.join(temp,'altitude.mjs'));
  A.resetAltitudeBaseline();
  let alt=null;
  for(let i=0;i<10;i++) alt=A.observePressure(1025.0);
  assert.ok(Math.abs(alt)<0.01,'desk at 1025 hPa reads ~0, got '+alt);
  assert.equal(A.altitudeBaselinePressure(),1025.0);
  const up=A.observePressure(1013.0);
  assert.ok(up>90&&up<110,'12 hPa drop ~100 m up, got '+up);
  assert.ok(Math.abs(A.relativeAltitudeM(1025.0))<0.01);
  assert.equal(A.observePressure(null),null);
  assert.equal(A.observePressure(50),null);
  A.resetAltitudeBaseline();
  for(const p of [1025,1025,900,1025,1025,1025,1025,1025,1025,1025]) A.observePressure(p);
  assert.equal(A.altitudeBaselinePressure(),1025);
  assert.ok(Math.abs(A.observePressure(1025))<0.01);
  A.resetAltitudeBaseline();
  for(let i=0;i<10;i++) alt=A.observePressure(1000.0);
  assert.ok(Math.abs(alt)<0.01);
  assert.ok(Math.abs(A.seaLevelAltitudeM(1013.25))<0.01,'sea-level ref at 1013.25 = 0');
  assert.ok(A.seaLevelAltitudeM(1025)<-90&&A.seaLevelAltitudeM(1025)>-110,'1025 hPa desk is negative vs sea level');
  assert.equal(A.seaLevelAltitudeM(null),null);
  A.setAltitudeMode('seaLevel');assert.equal(A.getAltitudeMode(),'seaLevel');
  assert.ok(Math.abs(A.altitudeM(1013.25))<0.01);
  A.setAltitudeMode('relative');assert.equal(A.getAltitudeMode(),'relative');
  console.log('PASS: relative altitude baseline (desk ~0 m at any weather pressure, climb positive, spike-proof median, reset re-zeros)');
}

{ // Safe/low-power mode client + UI wiring.
  const F=await import('file://'+path.join(temp,'firmware.mjs'));
  assert.equal(F.SAFE_MODE_TELEMETRY_POLL_MS,2000);
  const calls=[];
  const mk=(status,body)=>async(url,init={})=>{calls.push({url:String(url),init});return {status,ok:status>=200&&status<300,json:async()=>body,text:async()=>JSON.stringify(body)};};
  const on=await F.requestFirmwareSafeMode('http://192.168.4.1',true,mk(200,{ok:true,safe_mode:true}));
  assert.deepEqual(on,{ok:true,safeMode:true});
  assert.ok(calls[0].url.includes('/api/v1/system/safe-mode'));
  assert.equal(calls[0].init.method,'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body),{enabled:true});
  assert.equal(calls[0].init.headers['X-Mira-Client'],'dashboard');
  const off=await F.requestFirmwareSafeMode('http://192.168.4.1',false,mk(200,{ok:true,safe_mode:false}));
  assert.deepEqual(off,{ok:true,safeMode:false});
  assert.deepEqual(JSON.parse(calls[1].init.body),{enabled:false});
  await assert.rejects(F.requestFirmwareSafeMode('http://192.168.4.1',true,mk(404,{error:'not_found'})),/system\/safe-mode/);
  await assert.rejects(F.requestFirmwareSafeMode('http://192.168.4.1',true,mk(401,{})),/세션이 만료/);
  await assert.rejects(F.requestFirmwareSafeMode('http://192.168.4.1',true,mk(200,{ok:true})),/올바르지 않습니다/);
  // Camera capture in safe mode: 409 safe_mode is its own error,
  // other 409s stay generic.
  const conflict=body=>async()=>({status:409,ok:false,text:async()=>body});
  await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',conflict('{"error":"safe_mode"}')),
    e=>F.isSafeModeCaptureError(e)&&e.status===409&&e.code==='safe_mode');
  await assert.rejects(F.fetchFirmwarePhoto('http://192.168.4.1',conflict('{"error":"busy"}')),
    e=>!F.isSafeModeCaptureError(e)&&e.status===409);
  // UI: settings card (toggle without confirm), camera disabled in
  // safe mode, right-side non-modal panel with release button and no
  // close (dashboard stays usable on the left),
  // topbar ON/SM/OFF, polling slows/pauses in safe mode.
  const pages=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
  assert.ok(pages.includes('SafeModeCard')&&pages.includes('안전 모드 (저전력)')&&pages.includes('requestFirmwareSafeMode'));
  assert.ok(pages.includes('안전 모드 켜기')&&pages.includes('안전 모드 끄기'));
  assert.ok(pages.includes('구 펌웨어라 안전 모드를 지원하지 않습니다'));
  assert.ok(pages.includes('CdS 값, 전력 전부')&&pages.includes('지자기 3축만'));
  assert.ok(pages.includes('거리센서와 컬러센서(LED 포함)는 비활성화'));
  assert.ok(pages.includes('tokensExhausted||safeMode')); // capture button disabled
  assert.ok(pages.includes('안전 모드 중이라 촬영할 수 없습니다'));
  const consoleSrc=fs.readFileSync('src/components/MissionConsole.tsx','utf8');
  assert.ok(consoleSrc.includes('SafeModeOverlay')&&consoleSrc.includes('안전모드 해제'));
  assert.ok(consoleSrc.includes("s.A?.safeMode===true&&<SafeModeOverlay")); // old firmware (null) never shows it
  assert.ok(!consoleSrc.includes('safeModeClose')&&!consoleSrc.includes('팝업 닫기'));
  assert.ok(consoleSrc.includes("safeModeOn?'SM':tofErr?'OFF':'ON'")); // topbar 3-state
  assert.ok(consoleSrc.includes('dot safe')&&consoleSrc.includes('link-safe'));
  const hook=fs.readFileSync('src/hooks/useMiraTelemetry.ts','utf8');
  assert.ok(hook.includes('safeModeRef')&&hook.includes('SAFE_MODE_TELEMETRY_POLL_MS'));
  const css=fs.readFileSync('src/mission/preview.css','utf8');
  assert.ok(css.includes('.safe-mode-overlay')&&css.includes('.app .topbar{position:relative;z-index:90}'));
  assert.ok(css.includes('.safe-mode-overlay{position:fixed;right:0')); // docked right, not full-screen
  assert.ok(!css.includes('.safe-mode-overlay{position:fixed;left:0'));
  assert.ok(css.includes('.app:has(.safe-mode-overlay) main{padding-right:424px}')); // content not hidden behind panel
  assert.ok(consoleSrc.includes('aria-modal="false"')); // non-modal: dashboard stays usable
  assert.ok(css.includes('b.link-safe{color:var(--amber)}')); // SM orange
  console.log('PASS: safe mode client (POST /system/safe-mode, 404/401/invalid), photo 409 safe_mode, settings card, camera disabled, right-side non-modal panel with release + no close, topbar ON/SM(orange)/OFF, safe polling 2s + attitude pause');
}
{ // Satellite auto-discovery across AP addresses (192.168.3.1 included).
  const S=await import('file://'+path.join(temp,'session.mjs'));
  const candidates=S.satelliteCandidates();
  assert.ok(candidates.includes('http://192.168.4.1'));
  assert.ok(candidates.includes('http://192.168.3.1'));
  assert.ok(candidates.indexOf('http://192.168.4.1')<candidates.indexOf('http://192.168.3.1'));
  assert.ok(!candidates.some(c=>c.includes('192.168.1.42')));
  assert.ok(!candidates.some(c=>c.includes('192.168.0.1')||c.includes('192.168.1.1'))); // no router probing
  // Dead candidate via proxy 502: no login POST is sent.
  let calls=0;
  const dead=await S.probeBaseUrlDetailed('http://192.168.4.1','u','p',100,async()=>{calls++;return {status:502,ok:false,headers:{get:n=>n==='x-mira-proxy-unreachable'?'1':null}};});
  assert.deepEqual(dead,{ok:false,reason:'unreachable'});
  assert.equal(calls,1);
  // 192.168.4.1 unreachable, 192.168.3.1 answers and accepts login.
  const found=await S.findSatellite('u','p',100,async(url,init)=>{
    if(String(url).includes('192.168.4.1'))throw new Error('unreachable');
    if(String(url).includes('192.168.3.1'))return init?.method==='POST'?{status:204,ok:true,headers:{get:()=>null}}:{status:401,ok:false,headers:{get:()=>null}};
    throw new Error('unexpected '+url);
  });
  assert.deepEqual(found,{baseUrl:'http://192.168.3.1',reason:null});
  // Vite proxy forwards per-candidate target, private hosts only.
  const viteCfg=fs.readFileSync('vite.config.ts','utf8');
  assert.ok(viteCfg.includes('__mira_target')&&viteCfg.includes('isPrivateHost'));
  assert.ok(viteCfg.includes('x-mira-proxy-unreachable'));
  assert.ok(viteCfg.includes('configurePreviewServer'));
  console.log('PASS: satellite auto-discovery candidates incl. 192.168.3.1, proxy-unreachable skips login POST, findSatellite falls through to 192.168.3.1, vite proxy per-target + private-host guard');
}
{
 // MPU9250 + MPU6500 dual support. Identity sources, in authority
 // order: calib/status imu{model,who_am_i,has_magnetometer,filter}
 // (the raw T line has no model field), firmware JSON imu.model,
 // then the raw-line contract (6500 leaves mag fields 16-18/22-24/
 // 33/36 blank while accel/gyro report ok). Old firmware (no model
 // anywhere) defaults to MPU9250 — it only ever supported that part.
 const F5=await import('file://'+path.join(temp,'firmware.mjs'));
 const M5=await import('file://'+path.join(temp,'model.mjs'));
 const now=300000;
 const base={schema:'mira.cam-v1.sample',sequence:7,uptime_ms:5000,
  environment:{temperature_c:24,humidity_pct:40,pressure_hpa:1013},
  rtc:{status:'ok',local_time:null,clock_synced:false},
  satellite_ble:{ready:true,name:'MIRA-X01',collector:true,peer_count:0,peers:[]}};
 // JSON imu.model MPU6500 (6-axis, fusion-6axis)
 const s6500=F5.v1Satellite({...structuredClone(base),
  imu:{model:'MPU6500',who_am_i:0x70,has_magnetometer:false,
   accel_g:[0,0,1],gyro_dps:[0,0,0],quat_xyzw:[0,0,0,1],
   ahrs:{filter:'fusion-6axis',rate_hz:100,mag_calibrated:false,still:true,ready:true}}},now);
 assert.equal(s6500.imuModel,'MPU6500');
 assert.equal(s6500.imuHasMagnetometer,false);
 assert.equal(s6500.imuWhoAmI,0x70);
 assert.equal(s6500.ahrs.filter,'fusion-6axis');
 assert.equal(s6500.imu.magCounts,null); // no mag data, not an error
 assert.equal(M5.imuMagnetometerAbsent(s6500),true);
 assert.equal(M5.imuModelLabel(s6500),'MPU6500 · 6축');
 // JSON imu.model MPU9250 (9-axis)
 const s9250=F5.v1Satellite({...structuredClone(base),
  imu:{model:'MPU9250',who_am_i:0x71,has_magnetometer:true,
   accel_g:[0,0,1],gyro_dps:[0,0,0],mag_counts:[100,0,0],
   ahrs:{filter:'fusion-9axis',rate_hz:100,mag_calibrated:true,still:true,ready:true}}},now);
 assert.equal(s9250.imuModel,'MPU9250');
 assert.equal(s9250.imuHasMagnetometer,true);
 assert.equal(M5.imuMagnetometerAbsent(s9250),false);
 assert.equal(M5.imuModelLabel(s9250),'MPU9250');
 // Old firmware: no model fields at all -> MPU9250 default (fact).
 const sOld=F5.v1Satellite({...structuredClone(base),
  imu:{accel_g:[0,0,1],gyro_dps:[0,0,0],mag_counts:[100,0,0]}},now);
 assert.equal(sOld.imuModel,'MPU9250');
 assert.equal(sOld.imuHasMagnetometer,true);
 // Explicit model:null (unidentified) stays unknown, label falls back.
 const sUnknown=F5.v1Satellite({...structuredClone(base),
  imu:{model:null,who_am_i:0,has_magnetometer:null,accel_g:[0,0,1],gyro_dps:[0,0,0]}},now);
 assert.equal(sUnknown.imuModel,null);
 assert.equal(sUnknown.imuWhoAmI,null); // who_am_i=0 means unidentified
 assert.equal(M5.imuMagnetometerAbsent(sUnknown),false); // no evidence -> no neutral claim
 assert.equal(M5.imuModelLabel(sUnknown),'MPU9250'); // pre-identification label defaults to the shipping MPU9250
 // Raw-inference debounce: one transient differing sample keeps the
 // identified model; a persistent difference (10 samples) switches.
 let st=M5.stableImuModel('MPU9250','MPU6500',0);
 assert.equal(st.model,'MPU9250');assert.equal(st.streak,1);
 st=M5.stableImuModel('MPU9250','MPU9250',st.streak);
 assert.equal(st.model,'MPU9250');assert.equal(st.streak,0);
 let streak=0,model='MPU9250';
 for(let i=0;i<10;i++){const r=M5.stableImuModel(model,'MPU6500',streak);model=r.model;streak=r.streak;}
 assert.equal(model,'MPU6500');assert.equal(streak,0);
 assert.equal(M5.stableImuModel(null,'MPU6500',0).model,'MPU6500');
 assert.equal(M5.stableImuModel('MPU6500',null,3).model,'MPU6500');
 // No MPU6500 supply notice anywhere: production units ship with the
 // MPU9250, so the attitude page and every catalog must be free of
 // the old supply-constraint wording. Dual support stays dynamic.
 const pages6500=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
 assert.ok(!pages6500.includes('수급 사정'));
 for(const lang of ['english','fr','hi','ja','ru','zh']){
  const catalog=fs.readFileSync(`src/i18n/${lang}.json`,'utf8');
  assert.ok(!catalog.includes('수급 사정'),lang);
 }
 // parseImuIdentity: model wins over a stray flag; flag alone identifies.
 assert.equal(F5.parseImuIdentity({model:'MPU6500',has_magnetometer:true}).hasMagnetometer,false);
 assert.equal(F5.parseImuIdentity({has_magnetometer:false}).model,'MPU6500');
 assert.equal(F5.parseImuIdentity(undefined).model,'MPU9250');
 // Raw T line, 6500: mag fields blank, accel/gyro ok, imu_status ok.
 const fields=Array(152).fill('');
 const set=(n,v)=>{fields[n-1]=String(v);};
 set(1,'T');set(2,9);set(3,6000);set(4,24);set(5,40);set(6,1013);
 set(7,0);set(8,0);set(9,1);set(10,0);set(11,0);set(12,0);
 set(13,0);set(14,0);set(15,0);set(19,0);set(20,0);set(21,1);
 set(25,0);set(26,0);set(27,0);set(28,1);set(29,31);set(30,1);set(32,100);
 set(121,0);set(150,10);set(151,10);set(152,0);
 const textRes=body=>({status:200,ok:true,text:async()=>body,json:async()=>JSON.parse(body)});
 const raw6500=await F5.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(fields.join(',')));
 assert.equal(raw6500.sample.imu.model,'MPU6500');
 assert.equal(raw6500.sample.imu.has_magnetometer,false);
 assert.equal(raw6500.sample.imu.ahrs.filter,'fusion-6axis');
 const rs6500=F5.v1Satellite(raw6500.sample,now);
 assert.equal(rs6500.imuModel,'MPU6500');
 assert.equal(rs6500.imuDetail.magUtCorr,null);
 // Same line with mag values present -> MPU9250 / fusion-9axis.
 set(16,120);set(17,-45);set(18,210);set(22,18.2);set(23,-6.8);set(24,31.5);set(33,36.4);set(36,0);
 const raw9250=await F5.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(fields.join(',')));
 assert.equal(raw9250.sample.imu.model,'MPU9250');
 assert.equal(raw9250.sample.imu.ahrs.filter,'fusion-9axis');
 // IMU not answering (status no_ack, no accel/gyro): model unknown.
 const dead=Array(152).fill('');dead[0]='T';dead[1]='10';dead[2]='7000';dead[120]='2';
 const rawDead=await F5.fetchFirmwareTelemetry('http://192.168.4.1',async()=>textRes(dead.join(',')));
 assert.equal(rawDead.sample.imu.model,null);
 assert.equal(F5.v1Satellite(rawDead.sample,now).imuModel,null);
 // Hold-last-value keeps the identified model across an unknown sample.
 const held=F5.v1Satellite(rawDead.sample,now);
 M5.holdLastValues(held,rs6500);
 assert.equal(held.imuModel,'MPU6500');
 assert.equal(held.imuHasMagnetometer,false);
 // calib/status with imu identity (6500, mag object omitted) parses
 // as neutral 해당 없음, not a malformed response.
 const mkFetch=(status,body)=>async()=>({status,ok:status>=200&&status<300,json:async()=>body});
 const cal6500=await F5.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,{
  schema:'mira.cam-v1.calib',job_id:0,job:0,status:'idle',still:true,fusion_rate_hz:100,
  gyro:{calibrated:true,bias_dps:[0,0,0]},
  accel:{calibrated:false,faces_done:[false,false,false,false,false,false],offset_g:[0,0,0],scale:[1,1,1]},
  imu:{model:'MPU6500',who_am_i:0x70,has_magnetometer:false,filter:'fusion-6axis',status:'ok'}}));
 assert.equal(cal6500.imuModel,'MPU6500');
 assert.equal(cal6500.imuHasMagnetometer,false);
 assert.equal(cal6500.imuWhoAmI,0x70);
 assert.equal(cal6500.imuFilter,'fusion-6axis');
 assert.equal(cal6500.mag.calibrated,false);
 // calib/status unidentified: model/filter null, who_am_i 0.
 const calUnknown=await F5.fetchFirmwareCalibStatus('http://192.168.4.1',mkFetch(200,{
  schema:'mira.cam-v1.calib',job_id:0,job:0,status:'idle',still:false,fusion_rate_hz:0,
  gyro:{calibrated:false,bias_dps:[0,0,0]},
  accel:{calibrated:false,faces_done:[false,false,false,false,false,false],offset_g:[0,0,0],scale:[1,1,1]},
  mag:{calibrated:false,collecting:false,span_counts:[0,0,0],offset_counts:[0,0,0],scale:[1,1,1],field_ut:0},
  imu:{model:null,who_am_i:0,has_magnetometer:null,filter:null,status:'not_started'}}));
 assert.equal(calUnknown.imuModel,null);
 assert.equal(calUnknown.imuWhoAmI,null);
 assert.equal(calUnknown.imuFilter,null);
 // 6500 mag calibration POST -> 409 magnetometer_not_present surfaces.
 await assert.rejects(F5.requestFirmwareMagCalibration('http://192.168.4.1','start',mkFetch(409,{error:'magnetometer_not_present'})),/magnetometer_not_present/);
 console.log('PASS: MPU9250/MPU6500 identity (JSON model, calib/status imu, raw mag-blank inference, old-firmware MPU9250 default, pre-identification label defaults to MPU9250, no supply notice, 409 magnetometer_not_present)');
}
