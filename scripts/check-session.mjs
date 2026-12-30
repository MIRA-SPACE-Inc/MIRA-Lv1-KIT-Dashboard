import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const code=ts.transpileModule(fs.readFileSync('src/lib/session.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const {readSession,saveSession,sessionUrl,readLastBaseUrl,saveLastBaseUrl,satelliteCandidates,findSatelliteBaseUrl,findSatellite,probeBaseUrl,PROBE_GET_TIMEOUT_MS,PROBE_POST_TIMEOUT_MS}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const map=new Map();globalThis.sessionStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
assert.equal(readSession('',sessionStorage),null);
assert.equal(readSession('',sessionStorage),null);
assert.equal(readSession('?login=1',sessionStorage),null);
assert.equal(sessionUrl('http://localhost/?tab=overview'),'/');
const device={mode:'device',creds:{baseUrl:'http://device',user:'test',pass:'test-only'}};
saveSession(device);assert.deepEqual(readSession('',sessionStorage),device);
assert.equal(readSession('?login=1',sessionStorage),null);
assert.equal(sessionUrl('http://localhost/?tab=overview'),'/');
saveSession(null);assert.equal(readSession('',sessionStorage),null);
map.set('mira.session','bad-json');assert.equal(readSession('',sessionStorage),null);
map.set('mira.session',JSON.stringify({mode:'device',creds:{}}));assert.equal(readSession('',sessionStorage),null);
// Remembered device address (localStorage): no hard-coded default IP.
const lastStore=new Map();const lastStorage={getItem:k=>lastStore.get(k)??null,setItem:(k,v)=>lastStore.set(k,v),removeItem:k=>lastStore.delete(k)};
assert.equal(readLastBaseUrl(lastStorage),'');
saveLastBaseUrl('http://192.168.4.1:80',lastStorage);
assert.equal(readLastBaseUrl(lastStorage),'http://192.168.4.1:80');
saveLastBaseUrl('not a url ???',lastStorage);
assert.equal(readLastBaseUrl(lastStorage),'http://192.168.4.1:80');
lastStore.set('mira.lastBaseUrl','garbage :::');assert.equal(readLastBaseUrl(lastStorage),'');
// Satellite discovery (no address input): the remembered address is tried
// first, then the AP example address from the docs. 192.168.1.42 is never
// a candidate.
globalThis.localStorage={getItem:k=>lastStore.get(k)??null,setItem:(k,v)=>lastStore.set(k,v),removeItem:k=>lastStore.delete(k)};
lastStore.set('mira.lastBaseUrl','http://10.0.0.9:80');
assert.deepEqual(satelliteCandidates(),['http://10.0.0.9:80','http://192.168.4.1']);
const seen=[];
const stubOk=async url=>{seen.push(url);return {ok:url.startsWith('http://10.0.0.9/api/v1/session')};};
assert.equal(await findSatelliteBaseUrl('MIRA-A01','pw',2000,stubOk),'http://10.0.0.9:80');
assert.equal(seen.length,1);
assert.ok(seen[0].startsWith('http://10.0.0.9/api/v1/session'));
// GET 401 then POST 204 (login creates the session): the probe must fall
// through to POST with HTTP Basic + X-Mira-Client: dashboard.
const postCalls=[];
const stubPost=async (url,init={})=>{postCalls.push({url,method:init.method??'GET',headers:init.headers??{}});if((init.method??'GET')==='POST')return {ok:url.endsWith('/api/v1/session')};return {ok:false};};
assert.equal(await findSatelliteBaseUrl('MIRA-A01','pw',2000,stubPost),'http://10.0.0.9:80');
assert.equal(postCalls.length,2);
assert.equal(postCalls[1].method,'POST');
assert.equal(postCalls[1].headers['X-Mira-Client'],'dashboard');
assert.ok(String(postCalls[1].headers.Authorization??'').startsWith('Basic '));
// The AP address (the Vite proxy target) is probed same-origin.
const stubAp=async url=>({ok:url==='/api/v1/session'});
assert.equal(await findSatelliteBaseUrl('MIRA-A01','pw',2000,stubAp),'http://192.168.4.1');
const stubNone=async ()=>({ok:false});
assert.equal(await findSatelliteBaseUrl('MIRA-A01','pw',2000,stubNone),null);
lastStore.delete('mira.lastBaseUrl');
assert.deepEqual(satelliteCandidates(),['http://192.168.4.1']);
assert.ok(!satelliteCandidates().join(' ').includes('192.168.1.42'));
// Candidate de-duplication: the remembered address and the AP address can
// be the same satellite written two ways; it must be probed only once.
for(const remembered of ['http://192.168.4.1:80','http://192.168.4.1/','192.168.4.1','http://192.168.4.1:80/']){
  lastStore.set('mira.lastBaseUrl',remembered);
  assert.deepEqual(satelliteCandidates(),[remembered],remembered);
}
lastStore.set('mira.lastBaseUrl','http://10.0.0.9:8080');
assert.deepEqual(satelliteCandidates(),['http://10.0.0.9:8080','http://192.168.4.1']);
// Separate GET/POST timeouts: the login POST has its own, longer budget,
// so a slow session-check GET cannot starve it (regression: GET 1500ms +
// POST 800ms used to fail against one shared 2000ms timer).
assert.equal(PROBE_GET_TIMEOUT_MS,2000);
assert.equal(PROBE_POST_TIMEOUT_MS,5000);
const delayed=(ms,value,signal)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>resolve(value),ms);
  signal?.addEventListener?.('abort',()=>{clearTimeout(timer);reject(new Error('aborted'));});
});
lastStore.delete('mira.lastBaseUrl');
// Scaled-down timings: GET uses most of its budget, POST needs longer
// than the GET budget that remains. With one shared timer this fails.
const stubSlow=async (url,init={})=>{
  if((init.method??'GET')==='POST')return delayed(300,{ok:true,status:204},init.signal);
  return delayed(150,{ok:false,status:401},init.signal);
};
assert.deepEqual(await findSatellite('MIRA-A01','pw',200,stubSlow,1000),{baseUrl:'http://192.168.4.1',reason:null});
// Failure reasons: a satellite that answers 401/403 to the login POST is
// a credentials failure; no answer at all is unreachable.
const stub401=async (url,init={})=>((init.method??'GET')==='POST'?{ok:false,status:401}:{ok:false,status:401});
assert.deepEqual(await findSatellite('MIRA-A01','wrong',2000,stub401),{baseUrl:null,reason:'credentials'});
const stub403=async (url,init={})=>((init.method??'GET')==='POST'?{ok:false,status:403}:{ok:false,status:401});
assert.deepEqual(await findSatellite('MIRA-A01','wrong',2000,stub403),{baseUrl:null,reason:'credentials'});
const stubDown=async ()=>{throw new TypeError('Failed to fetch');};
assert.deepEqual(await findSatellite('MIRA-A01','pw',2000,stubDown),{baseUrl:null,reason:'unreachable'});
// A POST that never answers times out as unreachable, within its budget.
const stubHangPost=async (url,init={})=>((init.method??'GET')==='POST'?delayed(10000,{ok:true,status:204},init.signal):{ok:false,status:401});
const hangStart=Date.now();
assert.deepEqual(await findSatellite('MIRA-A01','pw',2000,stubHangPost,200),{baseUrl:null,reason:'unreachable'});
assert.ok(Date.now()-hangStart<2000,'POST timeout must bound the wait');
// Mixed candidates: first unreachable, second rejects the password. The
// satellite was found, so the reason is credentials, not unreachable.
lastStore.set('mira.lastBaseUrl','http://10.0.0.9:80');
const stubMixed=async (url,init={})=>{
  if(url.startsWith('http://10.0.0.9'))throw new TypeError('Failed to fetch');
  return (init.method??'GET')==='POST'?{ok:false,status:401}:{ok:false,status:401};
};
assert.deepEqual(await findSatellite('MIRA-A01','wrong',2000,stubMixed),{baseUrl:null,reason:'credentials'});
// A credentials failure on the first candidate does not stop the search.
const stubSecondOk=async (url,init={})=>{
  if(url.startsWith('http://10.0.0.9'))return {ok:false,status:401};
  return (init.method??'GET')==='POST'?{ok:true,status:204}:{ok:false,status:401};
};
assert.deepEqual(await findSatellite('MIRA-A01','pw',2000,stubSecondOk),{baseUrl:'http://192.168.4.1',reason:null});
assert.equal(await probeBaseUrl('http://192.168.4.1','MIRA-A01','pw',2000,stub401),false);
lastStore.delete('mira.lastBaseUrl');
console.log('PASS: device-first entry, ?login=1 forces login, same-tab device restoration, authenticated route normalization, explicit disconnect, invalid storage, remembered last device address, satellite discovery order and probe, candidate de-duplication, separate GET/POST timeouts, credentials vs unreachable failure reasons');
