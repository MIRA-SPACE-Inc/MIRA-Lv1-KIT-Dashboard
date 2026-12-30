import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const compile = source => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText).toString('base64')}`;
const attitudeUrl=compile(fs.readFileSync('src/lib/attitude.ts','utf8'));
const {normalizeAngle180,lerpAngleDeg,toFiniteNumber}=await import(attitudeUrl);
const sensorUrl=compile(fs.readFileSync('src/lib/sensorAttitude.ts','utf8').replace('"./attitude"',JSON.stringify(attitudeUrl)));
const {computeSensorAttitude,normalizeFirmwareQuat,rpyFromQuaternion,resolveLiveAttitude}=await import(sensorUrl);
assert.equal(normalizeAngle180(361),1);
assert.equal(normalizeAngle180(-361),-1);
assert.equal(lerpAngleDeg(179,-179,.5),-180);
assert.equal(lerpAngleDeg(-179,179,.5),-180);
assert.equal(toFiniteNumber(''),null);
assert.equal(toFiniteNumber(null),null);
assert.equal(toFiniteNumber('invalid'),null);
assert.equal(toFiniteNumber('0'),0);
const input={ax:0,ay:0,az:1,gz:0,mx:0,my:0,mz:0,dtSec:.1};
const zero={roll:0,pitch:0,yaw:0};
assert.deepEqual(computeSensorAttitude(input,zero),zero);
assert.equal(computeSensorAttitude({...input,ay:1,az:0},zero).roll,90);
assert.equal(computeSensorAttitude({...input,ax:-1,az:0},zero).pitch,90);
assert.equal(computeSensorAttitude({...input,gz:20},zero).yaw,2);
assert.equal(computeSensorAttitude({...input,ax:0,ay:0,az:0},zero),null);
assert.equal(computeSensorAttitude({...input,ax:null},zero),null);
assert.equal(computeSensorAttitude({...input,gz:100,dtSec:20},zero).yaw,25);
// Firmware AHRS quaternion (Mahony 9-axis @ 100 Hz): validated, then
// preferred over the dashboard's own accel/mag computation; an invalid
// quaternion falls back to the dashboard path instead of rendering garbage.
assert.deepEqual(normalizeFirmwareQuat([0,0,0,1.5]),[0,0,0,1]); // non-unit norm is normalised
assert.equal(normalizeFirmwareQuat([0,0,0,0]),null); // zero norm
assert.equal(normalizeFirmwareQuat([0,0,0,10]),null); // norm far from 1
assert.equal(normalizeFirmwareQuat([0,0,0]),null); // wrong length
assert.equal(normalizeFirmwareQuat([0,0,NaN,1]),null);
assert.deepEqual(rpyFromQuaternion([0,0,0,1]),{roll:0,pitch:0,yaw:0});
assert.equal(rpyFromQuaternion([0,0,Math.sin(Math.PI/4),Math.cos(Math.PI/4)]).yaw,90); // 90 deg yaw
{ // Firmware quaternion wins: 90 deg yaw from the quat, not from raw gyro.
  const r=resolveLiveAttitude({accelG:[0,0,1],gyroDps:[0,0,0],magCounts:[0,0,0],quatXyzw:[0,0,Math.sin(Math.PI/4),Math.cos(Math.PI/4)]},zero,.2,true);
  assert.equal(r.value.source,'firmware');
  assert.equal(r.value.yaw,90);
  assert.equal(r.value.calibrated,true); // magCalibrated passes through
  assert.deepEqual(r.value.quaternion,[0,0,Math.sin(Math.PI/4),Math.cos(Math.PI/4)]);
}
{ // No quaternion (old firmware): dashboard computation, same as before.
  const r=resolveLiveAttitude({accelG:[0,0,1],gyroDps:[0,0,0],magCounts:[0,0,0]},zero,.1);
  assert.equal(r.value.source,'dashboard');
  assert.deepEqual(r.value,{roll:0,pitch:0,yaw:0,calibrated:false,source:'dashboard'});
  assert.equal(r.value.quaternion,undefined);
}
{ // Invalid quaternion: falls back to the dashboard path, never nulls the attitude.
  const r=resolveLiveAttitude({accelG:[0,0,1],gyroDps:[0,0,0],magCounts:[0,0,0],quatXyzw:[0,0,0,0]},zero,.1);
  assert.equal(r.value.source,'dashboard');
  const r2=resolveLiveAttitude({accelG:[0,0,1],quatXyzw:[0,0,0,0]},zero,.1);
  assert.equal(r2.value.source,'dashboard'); // accel alone still yields an attitude (yaw holds)
  assert.equal(resolveLiveAttitude({quatXyzw:[0,0,0,0]},zero,.1),null); // no accel at all: nothing to compute
}
// NOTE: useMiraTelemetry no longer has normalizeTelemetryFrame (removed
// in the firmware-real-connection rewrite); the old slice-based test of
// it was deleted instead of kept failing. Telemetry mapping is covered
// by scripts/check-mission.mjs (firmware v1 sample mapping).
// 5 Hz attitude smoother (src/lib/attitudeSmoother.ts): interpolation
// between samples, gyro dead reckoning, drift correction, snap rule.
const smootherUrl=compile(fs.readFileSync('src/lib/attitudeSmoother.ts','utf8'));
const {AttitudeSmoother,quatAngleDeg,quatFromAxisAngle,slerpQuat,predictQuat,ATTITUDE_SMOOTHING,ATTITUDE_PREDICT_MAX_MS}=await import(smootherUrl);
assert.equal(ATTITUDE_SMOOTHING,18); // lowered from 30 (rest tremble); see the manual §3.5.2 for re-tuning
const streamUrl=compile(fs.readFileSync('src/lib/attitudeStream.ts','utf8'));
const {AttitudeSequenceGate,MagFieldMonitor}=await import(streamUrl);
const zDeg=d=>quatFromAxisAngle([0,0,1],d*Math.PI/180);
const approx=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<=eps,`${a} ~= ${b}`);
{ // Interpolation: a 10 deg step moves continuously and lands on target.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0); // first sample snaps
  s.updateTarget(zDeg(10),null,200); // 200 ms later: interp 160 ms
  approx(quatAngleDeg(s.update(200,0),zDeg(0)),0);
  approx(quatAngleDeg(s.update(280,0),zDeg(10)),5,0.01); // smoothstep(0.5)=0.5
  approx(quatAngleDeg(s.update(360,0),zDeg(10)),0);
  approx(quatAngleDeg(s.update(400,0),zDeg(10)),0); // holds at target
}
{ // Continuity: no frame during interpolation jumps more than ~1.5 deg
  // for a 10 deg step (the old instant copy jumped the full 10 deg).
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0);
  s.updateTarget(zDeg(10),null,200);
  let prev=s.update(200,0),maxStep=0;
  for(let t=216;t<=360;t+=16){const q=s.update(t,0);maxStep=Math.max(maxStep,quatAngleDeg(prev,q));prev=q;}
  assert.ok(maxStep<1.6,`max frame step ${maxStep} deg`);
}
{ // Gyro dead reckoning: after interpolation ends, the model keeps
  // turning along the last gyro rate, then stops 250 ms after the sample.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,90],0);
  s.updateTarget(zDeg(10),[0,0,90],200);
  s.update(360,0); // interpolation done at 10 deg
  const drifted=s.update(400,0.04); // 40 ms at 90 deg/s -> +3.6 deg
  approx(quatAngleDeg(drifted,zDeg(10)),3.6,0.01);
  const capped=s.update(1000,0.5); // past the 250 ms cap: no more drift
  approx(quatAngleDeg(capped,zDeg(10)),3.6,0.01);
}
{ // Drift correction: the dead-reckoned overshoot is absorbed by the
  // next interpolation — no snap, ends exactly on the new target.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,90],0);
  s.updateTarget(zDeg(10),[0,0,90],200);
  s.update(360,0);
  s.update(400,0.04); // displayed now ~13.6 deg (overshoot)
  s.updateTarget(zDeg(10),[0,0,0],400); // new sample says 10 deg
  let prev=s.current,maxStep=0;
  for(let t=416;t<=560;t+=16){const q=s.update(t,0);maxStep=Math.max(maxStep,quatAngleDeg(prev,q));prev=q;}
  assert.ok(maxStep<1.2,`correction max frame step ${maxStep} deg`);
  approx(quatAngleDeg(s.update(560,0),zDeg(10)),0);
}
{ // Large jump snaps instead of swinging through (zero reset).
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0);
  s.updateTarget(zDeg(100),null,200);
  approx(quatAngleDeg(s.update(200,0),zDeg(100)),0);
}
{ // Gyro deadband: 1 deg/s at rest integrates nothing.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,1],0);
  s.updateTarget(zDeg(10),[0,0,1],200);
  s.update(360,0);
  approx(quatAngleDeg(s.update(400,0.04),zDeg(10)),0);
}
{ // Shortest path: target = -q is the same orientation, no motion.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0);
  const neg=zDeg(10).map(v=>-v);
  s.updateTarget(neg,null,200);
  approx(quatAngleDeg(s.update(280,0),zDeg(10)),5,0.01);
  approx(slerpQuat(zDeg(0),neg,0.5)[3],Math.cos(2.5*Math.PI/180),1e-9); // 5 deg rotation -> w = cos(2.5 deg)
}
{ // Measured interval adapts the interpolation window (300 ms apart
  // -> 160 ms clamp, so halfway is at 80 ms into the move; 20 ms apart
  // -> 16 ms floor).
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0);
  s.updateTarget(zDeg(10),null,300);
  approx(s.interpolationMs,160);
  approx(quatAngleDeg(s.update(380,0),zDeg(10)),5,0.01);
  const fast=new AttitudeSmoother();
  fast.updateTarget(zDeg(0),null,0,20);
  fast.updateTarget(zDeg(10),null,20,20);
  approx(fast.interpolationMs,16);
}
{ // Prediction (dead reckoning on arrival): gyro x frame age, capped,
  // skipped while still / below deadband.
  approx(quatAngleDeg(predictQuat(zDeg(0),[0,0,90],20),zDeg(1.8)),0,0.01); // 90 deg/s x 20 ms
  approx(quatAngleDeg(predictQuat(zDeg(0),[0,0,90],500),zDeg(90*ATTITUDE_PREDICT_MAX_MS/1000)),0,0.01); // 60 ms cap
  approx(quatAngleDeg(predictQuat(zDeg(0),[0,0,90],20,true),zDeg(0)),0); // still: no invented motion
  approx(quatAngleDeg(predictQuat(zDeg(0),[0,0,1],20),zDeg(0)),0); // deadband
  approx(quatAngleDeg(predictQuat(zDeg(10),null,20),zDeg(10)),0); // no gyro
}
{ // 20 ms cadence tracking: constant 90 deg/s rotation, raw A targets
  // every 20 ms (frame age 20 ms, predicted), render frames every
  // 16.7 ms — displayed lag stays small and per-frame steps smooth
  // (no staircase: ideal step is 90/60 = 1.5 deg).
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,90],0,20);
  let prev=null,maxStep=0,maxLag=0,nextSample=20;
  for(let t=16.7;t<=1000;t+=16.7){
    while(nextSample<=t){
      const frameDeg=90*(nextSample-20)/1000; // computed 20 ms before arrival
      s.updateTarget(predictQuat(zDeg(frameDeg),[0,0,90],20),[0,0,90],nextSample,20);
      nextSample+=20;
    }
    const q=s.update(t,0.0167);
    if(prev&&t>100)maxStep=Math.max(maxStep,quatAngleDeg(prev,q));
    prev=q;
    if(t>100)maxLag=Math.max(maxLag,quatAngleDeg(q,zDeg(90*t/1000)));
  }
  assert.ok(maxStep<2.2,`20ms cadence max frame step ${maxStep} deg`);
  assert.ok(maxLag<3,`20ms cadence max lag ${maxLag} deg`);
}
{ // Sequence gate: duplicates and reversed frames drop, forward
  // frames apply, a sequence reset WITH an uptime regression is a
  // firmware restart and is accepted.
  const g=new AttitudeSequenceGate();
  assert.equal(g.accept(100,10000),'ok');
  assert.equal(g.accept(100,10100),'duplicate');
  assert.equal(g.accept(105,10500),'ok');
  assert.equal(g.accept(103,10600),'reversed');
  assert.equal(g.accept(104,10650),'reversed'); // still below last applied 105
  assert.equal(g.accept(3,2000),'restart'); // reboot: seq reset + uptime fell back
  assert.equal(g.accept(8,2500),'ok');
  assert.equal(g.accept(4,2600),'reversed');
}
{ // Magnetic-interference monitor: learns a baseline, warns on a
  // large norm jump, adapts back when the field returns.
  const m=new MagFieldMonitor();
  for(let i=0;i<10;i++) assert.equal(m.check([60,0,80]).interference,false); // norm 100 baseline
  assert.equal(m.check([120,0,160]).interference,true); // norm 200: a magnet next to the satellite
  assert.equal(m.check([60,0,80]).interference,false); // field back to normal
  assert.equal(m.check([0,0,0]).interference,false); // no mag data: never warns
}
{ // Still freeze: while the firmware reports still, sub-0.5 deg
  // target noise holds the model; a real move still goes through.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0,50,true);
  s.updateTarget(zDeg(0.2),null,50,50,true);
  approx(quatAngleDeg(s.update(100,0.016),zDeg(0)),0);
  s.updateTarget(zDeg(10),null,200,50,true); // 10 deg while still: moves (measured 150 ms -> interp 120 ms, halfway at 260 ms)
  approx(quatAngleDeg(s.update(260,0),zDeg(10)),5,0.01);
}
{ // Still pauses gyro dead reckoning: at rest the gyro rate is bias
  // noise and must not integrate into drift.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,90],0,50,true);
  s.updateTarget(zDeg(10),[0,0,90],200,50,true);
  s.update(360,0);
  approx(quatAngleDeg(s.update(400,0.04),zDeg(10)),0);
}
{ // Micro-step settle (ATTITUDE_SMOOTHING = 18/s): a 1 deg step
  // converges exponentially and lands on target — nothing is
  // discarded, so a slow rotation tracked as a run of micro-steps
  // still arrives.
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),null,0);
  s.updateTarget(zDeg(1),null,200);
  for(let t=216;t<=360;t+=16) s.update(t,0.016);
  approx(quatAngleDeg(s.update(360,0.016),zDeg(1)),0,0.1);
  const slow=new AttitudeSmoother();
  slow.updateTarget(zDeg(0),null,0);
  let now=0;
  for(let step=1;step<=40;step++){ now+=50; slow.updateTarget(zDeg(step*0.5),null,now,50); for(let f=0;f<3;f++){ now+=16; slow.update(now,0.016); } }
  approx(quatAngleDeg(slow.current,zDeg(20)),0,1); // 40 x 0.5 deg = 20 deg total, tracked
}
{ // 360 deg continuity: 350 deg -> 10 deg takes the 20 deg short
  // path, never the 340 deg long way round; yaw 350 deg and yaw
  // -10 deg are the same orientation.
  approx(quatAngleDeg(zDeg(350),zDeg(10)),20,1e-9);
  approx(quatAngleDeg(slerpQuat(zDeg(350),zDeg(10),0.5),zDeg(0)),0,1e-9);
  approx(quatAngleDeg(quatFromAxisAngle([0,0,1],350*Math.PI/180),quatFromAxisAngle([0,0,1],-10*Math.PI/180)),0,1e-9);
}
{ // Upside-down inversion: roll 180 deg round-trips through the
  // quaternion (no Euler gimbal lock), pitch 90 deg reads as 90 deg.
  const inv=rpyFromQuaternion(quatFromAxisAngle([1,0,0],Math.PI));
  assert.ok(Math.abs(Math.abs(inv.roll)-180)<1e-9,`inverted roll ${inv.roll}`);
  approx(Math.abs(inv.pitch),0,1e-9);
  approx(rpyFromQuaternion(quatFromAxisAngle([0,1,0],Math.PI/2)).pitch,90,1e-9);
}
const glb=fs.readFileSync('public/models/mira-lv1.glb');
assert.equal(glb.readUInt32LE(0),0x46546c67);assert.equal(glb.readUInt32LE(4),2);assert.equal(glb.readUInt32LE(8),glb.length);
const json=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)).toString());
assert.ok(json.meshes.length>0);assert.ok(json.accessors.every(a=>!a.min||a.min.every(Number.isFinite)));
console.log('PASS: angle wrapping, sensor orientation, gyro integration, missing data, GLB integrity, attitude smoother (interpolation, gyro dead reckoning, drift correction, snap, deadband, shortest path, still freeze, micro-step settle at smoothing 18, 360 deg continuity, upside-down inversion), firmware AHRS quaternion (validate, prefer, fallback), attitude stream (sequence gate, magnetic-interference monitor), gyro prediction + 20 ms cadence tracking');

// ACK/ERR hysteresis, time based: failures must continue for 1 s or
// more before ERR (one bad 200 ms sample never flips a row, and
// neither do four); recovery needs 200 ms of good readings (two good
// samples at 5 Hz); re-rendering the same sample does not advance a
// pending flip; a silent link counts as failure from the first
// missed sample, so ERR lands ~1.2 s after the last sample received.
const ackUrl=compile(fs.readFileSync('src/lib/ackHysteresis.ts','utf8'));
const {AckHysteresis,sampleObservation}=await import(ackUrl);
const h=new AckHysteresis();
const feed=(ok,receivedAt,now=receivedAt)=>{const o=sampleObservation(ok,receivedAt,now);return h.update('bme',o.ok,o.observedAt,o.runSince);};
assert.equal(feed(true,0),true);        // first observation decides
assert.equal(feed(false,200),true);     // single failure: still ACK
assert.equal(feed(false,200,350),true); // same sample re-render: no advance
assert.equal(feed(true,400),true);      // recovered: pending cleared
assert.equal(feed(false,600),true);     // failure run starts
assert.equal(feed(false,800),true);
assert.equal(feed(false,1000),true);
assert.equal(feed(false,1200),true);
assert.equal(feed(false,1400),true);    // 800 ms of failure: still ACK
assert.equal(feed(false,1600),false);   // 1 s of continuous failure: ERR
assert.equal(feed(true,1800),false);    // one good sample: still ERR
assert.equal(feed(true,2000),true);     // 200 ms of good readings: ACK again
// A good sample inside a failure run restarts the 1 s clock.
assert.equal(feed(false,2200),true);
assert.equal(feed(false,3000),true);    // 800 ms in
assert.equal(feed(true,3200),true);     // blip of good: run cleared
assert.equal(feed(false,3400),true);
assert.equal(feed(false,4200),true);    // only 800 ms since restart
assert.equal(feed(false,4400),false);   // 1 s since restart: ERR
// Silent link: last sample good at 4600, then nothing arrives.
assert.equal(feed(true,4600),false);    // recovery run starts
assert.equal(feed(true,4800),true);     // ACK again
assert.equal(feed(true,4800,5400),true);// 600 ms silence: grace, still ACK
assert.equal(feed(true,4800,5600),true);// silent, failure run from 5000: 600 ms
assert.equal(feed(true,4800,5800),true);// 800 ms of silence failure
assert.equal(feed(true,4800,6000),false);// 1 s after first missed sample: ERR
// A late sample arriving before the 1 s mark clears the pending ERR.
const h2=new AckHysteresis();
const feed2=(ok,receivedAt,now=receivedAt)=>{const o=sampleObservation(ok,receivedAt,now);return h2.update('tof',o.ok,o.observedAt,o.runSince);};
assert.equal(feed2(true,0),true);
assert.equal(feed2(true,0,800),true);   // silent 800 ms: pending, not ERR
assert.equal(feed2(true,1000),true);    // late sample arrives: cleared
assert.equal(feed2(false,1200),true);   // sensor failure run starts fresh
assert.equal(feed2(false,2000),true);   // 800 ms: still ACK
assert.equal(feed2(false,2200),false);  // 1 s: ERR
assert.deepEqual(sampleObservation(true,null,5000),{ok:true,observedAt:5000,runSince:5000});
console.log('PASS: ACK/ERR hysteresis (ERR only after 1 s of continuous failure, ACK after 200 ms of good readings, silent link ERRs 1 s after the first missed sample)');
// Camera ACK must require a live satellite: before the first sample
// `a?.camera?.state !== 'error'` is true (undefined), so the overview
// showed camera ACK while every other row was ERR and disconnected.
// The telemetry table likewise hardcoded camera ok:true.
const pagesSrc=fs.readFileSync('src/mission/LaunchpadPages.tsx','utf8');
assert.ok(!pagesSrc.includes("ack('camera',a?.camera?.state!=='error')"),'camera ACK must not be true with no satellite');
assert.ok(pagesSrc.includes("ack('camera',s.connected&&a!==null&&a.camera.state!=='error')"),'camera ACK requires connected satellite');
assert.ok(!pagesSrc.includes("{sensor:'카메라',what:'캡처 상태',value:docking?'도킹 모드':'대기',unit:'—',ok:true}"),'telemetry camera row must not hardcode ACK');
console.log('PASS: camera ACK requires a connected satellite (overview + telemetry table)');

// Connection hysteresis: one failed 200 ms telemetry poll must not
// flip the dashboard to DISCONNECTED. Both 1 s since the last success
// AND 3+ consecutive failures are required; before the first success
// 5 consecutive failures decide.
const connUrl=compile(fs.readFileSync('src/lib/connectionHysteresis.ts','utf8'));
const {shouldDisconnect}=await import(connUrl);
assert.equal(shouldDisconnect({now:1200,lastOkAt:1000,consecutiveFailures:1}),false); // single failure
assert.equal(shouldDisconnect({now:1600,lastOkAt:1000,consecutiveFailures:3}),false); // 600 ms: still LIVE
assert.equal(shouldDisconnect({now:2200,lastOkAt:1000,consecutiveFailures:2}),false); // old but only 2 fails
assert.equal(shouldDisconnect({now:2000,lastOkAt:1000,consecutiveFailures:5}),true);  // 1 s + 5 fails
assert.equal(shouldDisconnect({now:5000,lastOkAt:0,consecutiveFailures:4}),false);    // never connected yet
assert.equal(shouldDisconnect({now:5000,lastOkAt:0,consecutiveFailures:5}),true);
console.log('PASS: connection hysteresis (single telemetry failure stays LIVE, DISCONNECTED only after 1 s since last success + 3 consecutive failures)');

// Chart segments: nulls and receive-time gaps break the line; points
// keep their real receive times (x is mapped from time by callers).
const segUrl=compile(fs.readFileSync('src/lib/chartSegments.ts','utf8'));
const {chartSegments}=await import(segUrl);
assert.deepEqual(
  chartSegments([
    {time:0,value:1},{time:200,value:2},{time:400,value:null},
    {time:600,value:3},{time:800,value:4},
    {time:3000,value:5},{time:3200,value:6}, // 2.2 s gap: break
    {time:3400,value:null},{time:3600,value:7}, // lone point dropped
  ],600).map(seg=>seg.map(p=>p.value)),
  [[1,2],[3,4],[5,6]],
);
assert.equal(chartSegments([{time:0,value:1},{time:1000,value:2}],2500).length,1); // 1 s BLE cadence joins
console.log('PASS: chart segments (null and time-gap breaks, no bridging across outages)');

// 50 ms attitude cadence tracking (poll relaxed 20 ms -> 50 ms to
// unload the ESP32): constant 90 deg/s, raw A targets every 50 ms
// with 40 ms frame age (predicted), render every 16.7 ms. The
// interval-based interpolation (80% of 50 ms) + gyro dead reckoning
// must keep steps smooth (ideal 1.5 deg/frame) and lag small.
{
  const s=new AttitudeSmoother();
  s.updateTarget(zDeg(0),[0,0,90],0,50);
  let prev=null,maxStep=0,maxLag=0,nextSample=50;
  for(let t=16.7;t<=2000;t+=16.7){
    while(nextSample<=t){
      const frameDeg=90*(nextSample-40)/1000; // computed 40 ms before arrival
      s.updateTarget(predictQuat(zDeg(frameDeg),[0,0,90],40),[0,0,90],nextSample,50);
      nextSample+=50;
    }
    const q=s.update(t,0.0167);
    if(prev&&t>200)maxStep=Math.max(maxStep,quatAngleDeg(prev,q));
    prev=q;
    if(t>200)maxLag=Math.max(maxLag,quatAngleDeg(q,zDeg(90*t/1000)));
  }
  console.log(`50ms cadence: maxStep=${maxStep.toFixed(2)}deg maxLag=${maxLag.toFixed(2)}deg`);
  assert.ok(maxStep<2.2,`50ms cadence max frame step ${maxStep} deg`);
  assert.ok(maxLag<3,`50ms cadence max lag ${maxLag} deg`);
}
console.log('PASS: 50 ms attitude cadence tracking (smooth steps, small lag at 90 deg/s)');
