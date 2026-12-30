import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToString} from 'react-dom/server';
globalThis.matchMedia=()=>({matches:false});
globalThis.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
globalThis.sessionStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
globalThis.document={documentElement:{lang:'ko',dataset:{},style:{}},addEventListener:()=>{},removeEventListener:()=>{},createElement:()=>({style:{},click:()=>{}})};
Object.defineProperty(globalThis,'navigator',{value:{languages:['ko-KR'],language:'ko-KR'},configurable:true});
globalThis.window=globalThis;
globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
globalThis.HTMLElement=class{};
globalThis.screen={orientation:{addEventListener:()=>{},removeEventListener:()=>{}}};
globalThis.addEventListener=()=>{};globalThis.removeEventListener=()=>{};
globalThis.getComputedStyle=()=>({overflow:'visible',overflowX:'visible',overflowY:'visible'});
globalThis.devicePixelRatio=1;
const server=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom'});
try{
 const {default:MissionConsole}=await server.ssrLoadModule('/src/components/MissionConsole.tsx');
 const {MiraThemeProvider}=await server.ssrLoadModule('/src/theme.tsx');
 const noop=()=>{};
 const base={data:null,samples:[],attitude:{roll:0,pitch:0,yaw:0},zeroOffset:{roll:0,pitch:0,yaw:0},connection:'DISCONNECTED',device:'test-device',events:[],image:'',tokens:0,busy:false,led:false,unoLed:false,calibration:'NORMAL',capture:noop,toggleLed:noop,toggleUnoLed:noop,toggleLedCtl:noop,zero:noop,calibrate:noop,rtc:noop,grant:noop,exportMission:noop,exportEvents:noop,exportImage:noop,command:'',setCommand:noop,sendCommand:noop};
 const render=props=>renderToString(React.createElement(MiraThemeProvider,null,React.createElement(MissionConsole,props)));
 const empty=render(base);assert.ok(empty.includes('AWAITING TELEMETRY'));assert.ok(empty.includes('ERR'));assert.ok(empty.includes('—'));assert.ok(!empty.includes('NaN'));assert.ok(!empty.includes('SIMULATION'));
 const frame={ax:'0',ay:'0',az:'1',gx:'0',gy:'0',gz:'0',mx:'0',my:'0',mz:'0',roll:'179',pitch:'-20',yaw:'359',temp:'25.5',pressure:'1013',altitude:'34.6',humidity:'42',battRaw:'612',lightRaw:'480'};
 const live=render({...base,data:frame,samples:[{time:Date.now(),frame}],attitude:{roll:179,pitch:-20,yaw:359},connection:'LIVE'});assert.ok(!live.includes('SIMULATION'));assert.ok(!live.includes('NaN'));assert.ok(live.includes('종합 관제'));assert.ok(!live.includes('SIMULATION'));
 console.log('PASS: empty/disconnected and live dashboard render, truthful session labels, no NaN values');
}finally{await server.close();}
